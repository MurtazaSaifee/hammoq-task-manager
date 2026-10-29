import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import {
  STATUSES,
  compareBoardOrder,
  rankAtTop,
  rankBetween,
  taskDraftSchema,
  taskMoveSchema,
  type Status,
  type Task,
} from '@task-manager/shared'

/**
 * In-memory fake of the API contract, served by Mock Service Worker in client tests.
 *
 * It follows docs/adr/0005 and the shared schemas: it validates drafts with taskDraftSchema,
 * ranks new tasks at the top of their column, returns the board in column order then rank, and
 * applies moves with taskMoveSchema (version check, neighbours in the target column).
 * Later tickets extend it (PATCH, archive, trash) alongside the API.
 *
 * Usage in a test:
 *   fakeApi.seed([{ title: 'Ship it', status: 'in_progress' }])   // pre-existing tasks
 *   mswServer.use(http.post('/api/tasks', () => ...))              // one-off failures
 *   fakeApi.move(id, body)                                         // the move contract, for a handler to reuse
 * Handlers and stored tasks are reset after every test by test/setup.ts.
 */

type SeedTask = { title: string; status: Status }
type FakeResponse = { status: number; body: Record<string, unknown> }

const columnIndex = (status: Status) => STATUSES.indexOf(status)
const byBoardOrder = (a: Task, b: Task) => compareBoardOrder(a, b)

function fakeError(status: number, code: string, message: string): FakeResponse {
  return { status, body: { error: { code, message } } }
}

export function createFakeApi() {
  let stored: Task[] = []
  let counter = 0

  function insert(title: string, status: Status): Task {
    const columnTop = stored
      .filter((t) => t.status === status)
      .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))[0]
    const now = new Date().toISOString()
    const task: Task = {
      id: `task-${++counter}`,
      title,
      status,
      rank: rankAtTop(columnTop?.rank ?? null),
      version: 0,
      createdAt: now,
      updatedAt: now,
    }
    stored.push(task)
    return task
  }

  /** The server's move contract: stale versions are 409, neighbours must be in the target column. */
  function move(id: string, body: unknown): FakeResponse {
    const parsed = taskMoveSchema.safeParse(body)
    if (!parsed.success) return fakeError(400, 'VALIDATION_ERROR', 'Some fields are invalid')
    const task = stored.find((t) => t.id === id)
    if (!task) return fakeError(404, 'NOT_FOUND', 'Task not found')

    const move = parsed.data
    if (task.version !== move.version) {
      return fakeError(409, 'CONFLICT', 'This task was changed somewhere else. Reload to see the latest version.')
    }
    const column = stored
      .filter((t) => t.status === move.status && t.id !== id)
      .sort(byBoardOrder)
    const prev = move.prevId === null ? undefined : column.find((t) => t.id === move.prevId)
    const next = move.nextId === null ? undefined : column.find((t) => t.id === move.nextId)
    if ((move.prevId !== null && !prev) || (move.nextId !== null && !next)) {
      return fakeError(409, 'CONFLICT', 'The board changed while you were moving this task. Reload and try again.')
    }

    task.rank = rankBetween(prev?.rank ?? null, next?.rank ?? null)
    task.status = move.status
    task.version += 1
    task.updatedAt = new Date().toISOString()
    return { status: 200, body: { task: { ...task } } }
  }

  const handlers = [
    http.get('/api/tasks', ({ request }) => {
      const view = new URL(request.url).searchParams.get('view') ?? 'board'
      if (view !== 'board') {
        return HttpResponse.json(
          { error: { code: 'VALIDATION_ERROR', message: 'Unknown view' } },
          { status: 400 },
        )
      }
      return HttpResponse.json({ tasks: [...stored].sort(byBoardOrder) })
    }),

    http.post('/api/tasks', async ({ request }) => {
      const body: unknown = await request.json().catch(() => undefined)
      const parsed = taskDraftSchema.safeParse(body)
      if (!parsed.success) {
        return HttpResponse.json(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Some fields are invalid',
              details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
            },
          },
          { status: 400 },
        )
      }
      const task = insert(parsed.data.title, parsed.data.status)
      return HttpResponse.json({ task }, { status: 201 })
    }),

    http.post('/api/tasks/:id/move', async ({ request, params }) => {
      const body: unknown = await request.json().catch(() => undefined)
      const res = move(String(params.id), body)
      return HttpResponse.json(res.body, { status: res.status })
    }),
  ]

  return {
    handlers,
    seed(tasks: SeedTask[]) {
      for (const t of tasks) insert(t.title, t.status)
    },
    move,
    tasks: () => [...stored],
    reset() {
      stored = []
      counter = 0
    },
  }
}

export const fakeApi = createFakeApi()
export const mswServer = setupServer(...fakeApi.handlers)
