import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import {
  STATUSES,
  rankAtTop,
  taskDraftSchema,
  taskPatchSchema,
  taskToDraft,
  taskViewSchema,
  type Status,
  type Task,
} from '@task-manager/shared'

/**
 * In-memory fake of the API contract, served by Mock Service Worker in client tests.
 *
 * It follows docs/adr/0004 and 0005 and the shared schemas: it validates drafts and patches with the
 * shared schemas, ranks tasks at the top of their column among board tasks, enforces the version check
 * on PATCH (409), refuses ordinary edits to a trashed task (404), and implements the Archive and Trash
 * lifecycle with the same rules as the server (ticket 05).
 *
 * Usage in a test:
 *   fakeApi.seed([{ title: 'Ship it', status: 'in_progress', tags: ['work'] }])
 *   fakeApi.seed([{ title: 'Old', status: 'done', archivedAt: '2026-10-01T09:00:00.000Z' }])
 *   fakeApi.changeElsewhere(id, { title: 'Edited in another tab' })   // bumps the version
 *   mswServer.use(http.post('/api/tasks', () => ...))                  // one-off failures
 * Handlers and stored tasks are reset after every test by test/setup.ts.
 */

export type SeedTask = Pick<Task, 'title' | 'status'> & Partial<Task>

const columnIndex = (status: Status) => STATUSES.indexOf(status)
const compareRanks = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const byBoardOrder = (a: Task, b: Task) => columnIndex(a.status) - columnIndex(b.status) || compareRanks(a.rank, b.rank)

/** Which tasks each view shows (ADR-0004). */
const IN_VIEW = {
  board: (t: Task) => t.archivedAt === null && t.deletedAt === null,
  archive: (t: Task) => t.archivedAt !== null && t.deletedAt === null,
  trash: (t: Task) => t.deletedAt !== null,
} as const

const onBoard = IN_VIEW.board
const notTrashed = (t: Task) => t.deletedAt === null

const apiError = (status: number, code: string, message: string, details?: unknown) =>
  HttpResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status })

const notFound = () => apiError(404, 'NOT_FOUND', 'Not found')

const validationDetails = (issues: { path: PropertyKey[]; message: string }[]) =>
  issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }))

export function createFakeApi() {
  let stored: Task[] = []
  let counter = 0

  /** Rank for a task placed at the top of a column, ignoring one task (the one being moved). */
  function rankAtColumnTop(status: Status, exceptId?: string): string {
    const top = stored
      .filter((t) => t.status === status && onBoard(t) && t.id !== exceptId)
      .sort((a, b) => compareRanks(a.rank, b.rank))[0]
    return rankAtTop(top?.rank ?? null)
  }

  function insert(seed: SeedTask): Task {
    const now = new Date().toISOString()
    const task: Task = {
      id: `task-${++counter}`,
      description: '',
      priority: 'medium',
      dueDate: null,
      tags: [],
      subtasks: [],
      recurrence: null,
      archivedAt: null,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
      ...seed,
      rank: rankAtColumnTop(seed.status),
      version: 0,
    }
    stored.push(task)
    return task
  }

  /** Stores a change to one task and bumps its version, as the server does on every write. */
  function save(id: string, changes: Partial<Task>): Task {
    const index = stored.findIndex((t) => t.id === id)
    const current = stored[index]!
    const next: Task = {
      ...current,
      ...changes,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    }
    stored[index] = next
    return next
  }

  const find = (id: string) => stored.find((t) => t.id === id)

  const handlers = [
    http.get('/api/tasks', ({ request }) => {
      const view = taskViewSchema.safeParse(new URL(request.url).searchParams.get('view') ?? 'board')
      if (!view.success) {
        return apiError(400, 'VALIDATION_ERROR', 'Unknown view')
      }
      return HttpResponse.json({ tasks: stored.filter(IN_VIEW[view.data]).sort(byBoardOrder) })
    }),

    http.post('/api/tasks', async ({ request }) => {
      const body: unknown = await request.json().catch(() => undefined)
      const parsed = taskDraftSchema.safeParse(body)
      if (!parsed.success) {
        return apiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', validationDetails(parsed.error.issues))
      }
      const task = insert(parsed.data)
      return HttpResponse.json({ task }, { status: 201 })
    }),

    http.patch('/api/tasks/:id', async ({ request, params }) => {
      const body: unknown = await request.json().catch(() => undefined)
      const patch = taskPatchSchema.safeParse(body)
      if (!patch.success) {
        return apiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', validationDetails(patch.error.issues))
      }
      const current = find(String(params.id))
      if (!current || !notTrashed(current)) return notFound()

      const { version, ...changes } = patch.data
      const merged = taskDraftSchema.safeParse({ ...taskToDraft(current), ...changes })
      if (!merged.success) {
        return apiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', validationDetails(merged.error.issues))
      }
      if (version !== current.version) {
        return apiError(409, 'CONFLICT', 'This task was changed in another tab. Reload it to see the latest version.')
      }

      const next = merged.data
      const updated = save(current.id, {
        ...next,
        rank: next.status === current.status ? current.rank : rankAtColumnTop(next.status, current.id),
      })
      return HttpResponse.json({ task: updated })
    }),

    http.post('/api/tasks/archive-done', () => {
      const done = stored.filter((t) => t.status === 'done' && onBoard(t)).sort(byBoardOrder)
      const archived = done.map((t) => save(t.id, { archivedAt: new Date().toISOString() }))
      return HttpResponse.json({ tasks: archived })
    }),

    http.post('/api/tasks/:id/archive', ({ params }) => {
      const current = find(String(params.id))
      if (!current || !notTrashed(current)) return notFound()
      // Archiving an archived task changes nothing, so the version does not move.
      if (current.archivedAt) return HttpResponse.json({ task: current })
      return HttpResponse.json({ task: save(current.id, { archivedAt: new Date().toISOString() }) })
    }),

    http.post('/api/tasks/:id/unarchive', ({ params }) => {
      const current = find(String(params.id))
      if (!current || !notTrashed(current)) return notFound()
      if (!current.archivedAt) return HttpResponse.json({ task: current })
      const rank = rankAtColumnTop(current.status, current.id)
      return HttpResponse.json({ task: save(current.id, { archivedAt: null, rank }) })
    }),

    http.delete('/api/tasks/:id', ({ params }) => {
      const current = find(String(params.id))
      if (!current || !notTrashed(current)) return notFound()
      return HttpResponse.json({ task: save(current.id, { deletedAt: new Date().toISOString() }) })
    }),

    http.post('/api/tasks/:id/restore', ({ params }) => {
      const current = find(String(params.id))
      if (!current || notTrashed(current)) return notFound()
      const rank = rankAtColumnTop(current.status, current.id)
      return HttpResponse.json({ task: save(current.id, { deletedAt: null, rank }) })
    }),

    http.delete('/api/tasks/:id/permanent', ({ params }) => {
      const current = find(String(params.id))
      if (!current || notTrashed(current)) return notFound()
      stored = stored.filter((t) => t.id !== current.id)
      return new HttpResponse(null, { status: 204 })
    }),
  ]

  return {
    handlers,
    seed(tasks: SeedTask[]) {
      for (const t of tasks) insert(t)
    },
    /** Another tab saves a change: the task's version moves on, so this tab's copy is stale. */
    changeElsewhere(id: string, changes: Partial<Task>) {
      const index = stored.findIndex((t) => t.id === id)
      if (index === -1) throw new Error(`No fake task ${id}`)
      const current = stored[index]!
      stored[index] = { ...current, ...changes, version: current.version + 1, updatedAt: new Date().toISOString() }
    },
    tasks: () => [...stored],
    reset() {
      stored = []
      counter = 0
    },
  }
}

export const fakeApi = createFakeApi()
export const mswServer = setupServer(...fakeApi.handlers)
