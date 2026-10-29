import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  apiErrorBodySchema,
  taskMoveResponseSchema,
  taskResponseSchema,
  taskUpdateResponseSchema,
  tasksResponseSchema,
  type Recurrence,
  type Status,
  type Task,
} from '@task-manager/shared'
import { browserFor, startTestHarness, type TestHarness } from './helpers/test-app'

// Recurrence (ticket 04, ADR-0003) through both trigger paths: PATCH and move. Expected values are
// literals, worked out by hand. Board order is column order, then rank, then id.
let harness: TestHarness

beforeAll(async () => {
  harness = await startTestHarness()
}, 180_000)

afterEach(async () => {
  vi.restoreAllMocks()
  await harness.reset()
})

afterAll(async () => {
  await harness.stop()
})

type Owner = ReturnType<typeof browserFor>

async function create(owner: Owner, body: Record<string, unknown>): Promise<Task> {
  const res = await owner.post('/api/tasks').send(body)
  expect(res.status).toBe(201)
  return taskResponseSchema.parse(res.body).task
}

async function patch(owner: Owner, id: string, body: Record<string, unknown>) {
  return owner.patch(`/api/tasks/${id}`).send(body)
}

async function move(owner: Owner, id: string, body: { version: number; status: Status; prevId: string | null; nextId: string | null }) {
  return owner.post(`/api/tasks/${id}/move`).send(body)
}

async function boardOf(owner: Owner): Promise<Task[]> {
  const res = await owner.get('/api/tasks?view=board')
  return tasksResponseSchema.parse(res.body).tasks
}

const WEEKLY_EVERY_TWO: Recurrence = { frequency: 'weekly', interval: 2 }

describe('PATCH to done spawns the next occurrence', () => {
  it('creates an occurrence at the top of To do with the copied fields, reset checklist and a new id', async () => {
    const owner = browserFor(harness.app)
    const existing = await create(owner, { title: 'Existing todo' })
    const recurring = await create(owner, {
      title: 'Water plants',
      description: 'Ferns too',
      status: 'in_progress',
      priority: 'high',
      dueDate: '2026-10-29',
      tags: ['home'],
      subtasks: [
        { id: 'fill', title: 'Fill can', done: true },
        { id: 'soil', title: 'Check soil', done: false },
      ],
      recurrence: WEEKLY_EVERY_TWO,
    })

    const res = await patch(owner, recurring.id, { version: 0, status: 'done' })
    expect(res.status).toBe(200)
    const body = taskUpdateResponseSchema.parse(res.body)

    // The completed task stays in Done as history, with its version bumped.
    expect(body.task).toMatchObject({ id: recurring.id, status: 'done', dueDate: '2026-10-29', version: 1 })

    // The next occurrence: new id, due two weeks later, fields copied, checklist unticked.
    expect(body.spawned).toMatchObject({
      title: 'Water plants',
      description: 'Ferns too',
      status: 'todo',
      priority: 'high',
      dueDate: '2026-11-12',
      tags: ['home'],
      recurrence: WEEKLY_EVERY_TWO,
      subtasks: [
        { id: 'fill', title: 'Fill can', done: false },
        { id: 'soil', title: 'Check soil', done: false },
      ],
      version: 0,
    })
    expect(body.spawned!.id).not.toBe(recurring.id)

    // Ranked at the top of To do: above the task that was already there.
    const board = await boardOf(owner)
    const todo = board.filter((t) => t.status === 'todo')
    expect(todo.map((t) => t.title)).toEqual(['Water plants', 'Existing todo'])
    expect(todo[0]!.id).toBe(body.spawned!.id)
    expect(todo[0]!.rank < existing.rank).toBe(true)
    expect(board.filter((t) => t.status === 'done').map((t) => t.id)).toEqual([recurring.id])
  })

  it('moves the due date forward with month-end clamping', async () => {
    const owner = browserFor(harness.app)
    const monthly = await create(owner, {
      title: 'Pay rent',
      status: 'in_progress',
      dueDate: '2026-01-31',
      recurrence: { frequency: 'monthly', interval: 1 },
    })

    const res = await patch(owner, monthly.id, { version: 0, status: 'done' })
    expect(taskUpdateResponseSchema.parse(res.body).spawned).toMatchObject({ dueDate: '2026-02-28' })
  })

  it('does not spawn when the task has no recurrence', async () => {
    const owner = browserFor(harness.app)
    const plain = await create(owner, { title: 'One off', dueDate: '2026-10-29' })

    const res = await patch(owner, plain.id, { version: 0, status: 'done' })
    expect(res.status).toBe(200)
    expect(taskUpdateResponseSchema.parse(res.body).spawned).toBeUndefined()
    expect(await boardOf(owner)).toHaveLength(1)
  })

  it('does not spawn again when a task that is already done is edited', async () => {
    const owner = browserFor(harness.app)
    const done = await create(owner, {
      title: 'Done already',
      status: 'done',
      dueDate: '2026-10-29',
      recurrence: { frequency: 'daily', interval: 1 },
    })

    const res = await patch(owner, done.id, { version: 0, title: 'Done, retitled' })
    expect(res.status).toBe(200)
    expect(taskUpdateResponseSchema.parse(res.body).spawned).toBeUndefined()
    expect(await boardOf(owner)).toHaveLength(1)
  })
})

describe('move to done spawns the next occurrence', () => {
  it('creates the occurrence when a recurring task is dragged into Done', async () => {
    const owner = browserFor(harness.app)
    const recurring = await create(owner, {
      title: 'Stretch',
      dueDate: '2026-10-29',
      recurrence: { frequency: 'daily', interval: 1 },
    })

    const res = await move(owner, recurring.id, { version: 0, status: 'done', prevId: null, nextId: null })
    expect(res.status).toBe(200)
    const body = taskMoveResponseSchema.parse(res.body)

    expect(body.task).toMatchObject({ status: 'done', version: 1 })
    expect(body.spawned).toMatchObject({ title: 'Stretch', status: 'todo', dueDate: '2026-10-30', version: 0 })

    const board = await boardOf(owner)
    expect(board.filter((t) => t.status === 'todo').map((t) => t.title)).toEqual(['Stretch'])
    expect(board.filter((t) => t.status === 'done').map((t) => t.title)).toEqual(['Stretch'])
  })

  it('does not spawn when a recurring task moves between To do and In progress', async () => {
    const owner = browserFor(harness.app)
    const recurring = await create(owner, {
      title: 'Stretch',
      dueDate: '2026-10-29',
      recurrence: { frequency: 'daily', interval: 1 },
    })

    const res = await move(owner, recurring.id, { version: 0, status: 'in_progress', prevId: null, nextId: null })
    expect(taskMoveResponseSchema.parse(res.body).spawned).toBeUndefined()
    expect(await boardOf(owner)).toHaveLength(1)
  })
})

describe('a failure part way through the spawn leaves no partial state', () => {
  it('rolls back the PATCH: the task is not done and no occurrence exists', async () => {
    const owner = browserFor(harness.app)
    const recurring = await create(owner, {
      title: 'Water plants',
      status: 'in_progress',
      dueDate: '2026-10-29',
      recurrence: WEEKLY_EVERY_TWO,
    })
    // The status update has already run inside the transaction when the spawn is attempted.
    vi.spyOn(harness.model, 'create').mockRejectedValueOnce(new Error('Simulated failure after the update'))

    const res = await patch(owner, recurring.id, { version: 0, status: 'done' })
    expect(res.status).toBe(500)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('INTERNAL')

    const board = await boardOf(owner)
    expect(board).toHaveLength(1)
    expect(board[0]).toMatchObject({ id: recurring.id, status: 'in_progress', version: 0 })
  })

  it('rolls back the move: the task stays in its column and no occurrence exists', async () => {
    const owner = browserFor(harness.app)
    const recurring = await create(owner, {
      title: 'Water plants',
      dueDate: '2026-10-29',
      recurrence: WEEKLY_EVERY_TWO,
    })
    vi.spyOn(harness.model, 'create').mockRejectedValueOnce(new Error('Simulated failure after the update'))

    const res = await move(owner, recurring.id, { version: 0, status: 'done', prevId: null, nextId: null })
    expect(res.status).toBe(500)

    const board = await boardOf(owner)
    expect(board).toHaveLength(1)
    expect(board[0]).toMatchObject({ id: recurring.id, status: 'todo', version: 0 })
  })
})
