import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import {
  STATUSES,
  rankAtTop,
  taskDraftSchema,
  type Status,
  type Task,
} from '@task-manager/shared'

/**
 * In-memory fake of the API contract, served by Mock Service Worker in client tests.
 *
 * It follows docs/adr/0005 and the shared schemas: it validates drafts with taskDraftSchema,
 * ranks new tasks at the top of their column, and returns the board in column order then rank.
 * Later tickets extend it (PATCH, move, archive, trash) alongside the API.
 *
 * Usage in a test:
 *   fakeApi.seed([{ title: 'Ship it', status: 'in_progress' }])   // pre-existing tasks
 *   mswServer.use(http.post('/api/tasks', () => ...))              // one-off failures
 * Handlers and stored tasks are reset after every test by test/setup.ts.
 */

type SeedTask = { title: string; status: Status }

const columnIndex = (status: Status) => STATUSES.indexOf(status)
const byBoardOrder = (a: Task, b: Task) =>
  columnIndex(a.status) - columnIndex(b.status) || (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0)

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
  ]

  return {
    handlers,
    seed(tasks: SeedTask[]) {
      for (const t of tasks) insert(t.title, t.status)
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
