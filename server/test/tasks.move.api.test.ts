import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  apiErrorBodySchema,
  taskMoveResponseSchema,
  taskResponseSchema,
  tasksResponseSchema,
  type Status,
  type Task,
} from '@task-manager/shared'
import { browserFor, startTestHarness, type TestHarness } from './helpers/test-app'

// Move seam: POST /api/tasks/:id/move through the real app and a real replica set.
// Board order is column order (To do, In progress, Done), then rank, then id.
let harness: TestHarness

beforeAll(async () => {
  harness = await startTestHarness()
}, 180_000)

afterEach(async () => {
  await harness.reset()
})

afterAll(async () => {
  await harness.stop()
})

type Owner = ReturnType<typeof browserFor>

async function create(owner: Owner, title: string, status: Status = 'todo'): Promise<Task> {
  const res = await owner.post('/api/tasks').send({ title, status })
  expect(res.status).toBe(201)
  return taskResponseSchema.parse(res.body).task
}

function move(
  owner: Owner,
  id: string,
  body: { version: number; status: Status; prevId: string | null; nextId: string | null },
) {
  return owner.post(`/api/tasks/${id}/move`).send(body)
}

async function boardOf(owner: Owner): Promise<Task[]> {
  const res = await owner.get('/api/tasks?view=board')
  return tasksResponseSchema.parse(res.body).tasks
}

const titlesOf = async (owner: Owner) => (await boardOf(owner)).map((t) => t.title)

/** Titles in board order, each prefixed with the column it sits in. */
const titlesByColumn = async (owner: Owner) =>
  (await boardOf(owner)).map((t) => `${t.status}:${t.title}`)

describe('POST /api/tasks/:id/move: placement', () => {
  it('moves a task to the top of its own column', async () => {
    const owner = browserFor(harness.app)
    const a = await create(owner, 'a')
    await create(owner, 'b')
    const c = await create(owner, 'c')
    // Board is c, b, a. Move a to the top, above c.
    const res = await move(owner, a.id, { version: 0, status: 'todo', prevId: null, nextId: c.id })

    expect(res.status).toBe(200)
    expect(await titlesOf(owner)).toEqual(['a', 'c', 'b'])
  })

  it('moves a task to the bottom of its own column', async () => {
    const owner = browserFor(harness.app)
    const c = await create(owner, 'c')
    await create(owner, 'b')
    const a = await create(owner, 'a')
    // Board is a, b, c. Move a to the bottom, below c.
    await move(owner, a.id, { version: 0, status: 'todo', prevId: c.id, nextId: null })
    expect(await titlesOf(owner)).toEqual(['b', 'c', 'a'])
  })

  it('places a task between two neighbours in its own column', async () => {
    const owner = browserFor(harness.app)
    const a = await create(owner, 'a')
    const b = await create(owner, 'b')
    const c = await create(owner, 'c')
    // Board is c, b, a. Move a between c and b.
    await move(owner, a.id, { version: 0, status: 'todo', prevId: c.id, nextId: b.id })
    expect(await titlesOf(owner)).toEqual(['c', 'a', 'b'])
  })

  it('moves a task to another column, placed between its new neighbours', async () => {
    const owner = browserFor(harness.app)
    const mover = await create(owner, 'mover', 'todo')
    const doing1 = await create(owner, 'doing-1', 'in_progress')
    const doing2 = await create(owner, 'doing-2', 'in_progress')
    // In progress is doing-2, doing-1. Drop mover between them.
    const res = await move(owner, mover.id, {
      version: 0,
      status: 'in_progress',
      prevId: doing2.id,
      nextId: doing1.id,
    })

    expect(res.status).toBe(200)
    expect(taskMoveResponseSchema.parse(res.body).task).toMatchObject({ id: mover.id, status: 'in_progress' })
    expect(await titlesByColumn(owner)).toEqual([
      'in_progress:doing-2',
      'in_progress:mover',
      'in_progress:doing-1',
    ])
  })

  it('moves a task into an empty column', async () => {
    const owner = browserFor(harness.app)
    const only = await create(owner, 'only', 'todo')
    const res = await move(owner, only.id, { version: 0, status: 'done', prevId: null, nextId: null })

    expect(res.status).toBe(200)
    expect(taskMoveResponseSchema.parse(res.body).task.status).toBe('done')
    expect(await titlesByColumn(owner)).toEqual(['done:only'])
  })

  it('moves a task to the top of a column that already has tasks', async () => {
    const owner = browserFor(harness.app)
    const mover = await create(owner, 'mover', 'todo')
    const finished = await create(owner, 'finished', 'done')
    await move(owner, mover.id, { version: 0, status: 'done', prevId: null, nextId: finished.id })
    expect(await titlesByColumn(owner)).toEqual(['done:mover', 'done:finished'])
  })

  it('returns the moved task with a bumped version, no ownerId and no spawned field', async () => {
    const owner = browserFor(harness.app)
    const a = await create(owner, 'shape')
    const res = await move(owner, a.id, { version: 0, status: 'in_progress', prevId: null, nextId: null })

    expect(res.status).toBe(200)
    expect(res.body).not.toHaveProperty('spawned')
    const { task } = taskMoveResponseSchema.parse(res.body)
    expect(task.version).toBe(1)
    expect(task).not.toHaveProperty('ownerId')
  })

  it('keeps the new order when the board is read back (the order is stored, not just shown)', async () => {
    const owner = browserFor(harness.app)
    const a = await create(owner, 'a')
    const b = await create(owner, 'b')
    await move(owner, a.id, { version: 0, status: 'todo', prevId: null, nextId: b.id })
    expect(await titlesOf(owner)).toEqual(['a', 'b'])
  })
})

describe('POST /api/tasks/:id/move: owner isolation', () => {
  it('rejects a neighbour that belongs to another owner with 404 NOT_FOUND', async () => {
    const alice = browserFor(harness.app)
    const bob = browserFor(harness.app)
    const aliceTask = await create(alice, 'alice-only')
    const bobTask = await create(bob, 'bob-task')

    const res = await move(bob, bobTask.id, { version: 0, status: 'todo', prevId: aliceTask.id, nextId: null })

    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
    expect(await titlesOf(bob)).toEqual(['bob-task'])
    expect(await titlesOf(alice)).toEqual(['alice-only'])
  })

  it('treats a task that belongs to another owner as missing: 404, not 403, and nothing changes', async () => {
    const alice = browserFor(harness.app)
    const bob = browserFor(harness.app)
    const aliceTask = await create(alice, 'alice-only', 'todo')

    const res = await move(bob, aliceTask.id, { version: 0, status: 'done', prevId: null, nextId: null })

    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
    expect(await titlesByColumn(alice)).toEqual(['todo:alice-only'])
  })

  it('returns 404 for a task id that does not exist', async () => {
    const owner = browserFor(harness.app)
    const res = await move(owner, '64b000000000000000000000', {
      version: 0,
      status: 'todo',
      prevId: null,
      nextId: null,
    })
    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
  })

  it('returns 404, never 500, for a malformed task id', async () => {
    const owner = browserFor(harness.app)
    const res = await move(owner, 'not-an-id', { version: 0, status: 'todo', prevId: null, nextId: null })
    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
  })

  it('returns 404, never 500, for a malformed neighbour id', async () => {
    const owner = browserFor(harness.app)
    const a = await create(owner, 'a')
    const res = await move(owner, a.id, { version: 0, status: 'todo', prevId: 'not-an-id', nextId: null })
    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
  })
})

describe('POST /api/tasks/:id/move: version and neighbour checks', () => {
  it('gives 409 CONFLICT for a stale version, and the board does not change', async () => {
    const owner = browserFor(harness.app)
    const a = await create(owner, 'a')
    const b = await create(owner, 'b')
    // Board is b, a. The first move succeeds and bumps a to version 1.
    await move(owner, a.id, { version: 0, status: 'todo', prevId: null, nextId: b.id })
    expect(await titlesOf(owner)).toEqual(['a', 'b'])

    // A second tab still holds version 0 for a, and tries to move it to the bottom.
    const stale = await move(owner, a.id, { version: 0, status: 'todo', prevId: b.id, nextId: null })

    expect(stale.status).toBe(409)
    expect(apiErrorBodySchema.parse(stale.body).error.code).toBe('CONFLICT')
    expect(await titlesOf(owner)).toEqual(['a', 'b'])
  })

  it('gives 409 CONFLICT when a neighbour is no longer in the target column', async () => {
    const owner = browserFor(harness.app)
    const a = await create(owner, 'a', 'todo')
    const finished = await create(owner, 'finished', 'done')

    const res = await move(owner, a.id, { version: 0, status: 'todo', prevId: finished.id, nextId: null })

    expect(res.status).toBe(409)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('CONFLICT')
    expect(await titlesByColumn(owner)).toEqual(['todo:a', 'done:finished'])
  })

  it('gives 409 CONFLICT when the neighbours are in the opposite order to the board', async () => {
    const owner = browserFor(harness.app)
    const first = await create(owner, 'first')
    const second = await create(owner, 'second')
    const mover = await create(owner, 'mover')
    // Board is mover, second, first. The client claims first sits above second: a stale view.
    const res = await move(owner, mover.id, { version: 0, status: 'todo', prevId: first.id, nextId: second.id })

    expect(res.status).toBe(409)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('CONFLICT')
    expect(await titlesOf(owner)).toEqual(['mover', 'second', 'first'])
  })

  it('rejects a task placed next to itself with 400 VALIDATION_ERROR', async () => {
    const owner = browserFor(harness.app)
    const a = await create(owner, 'a')
    const res = await move(owner, a.id, { version: 0, status: 'todo', prevId: a.id, nextId: null })
    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
  })
})

describe('POST /api/tasks/:id/move: request validation', () => {
  it.each([
    ['a missing version', { status: 'todo', prevId: null, nextId: null }],
    ['an unknown status', { version: 0, status: 'archived', prevId: null, nextId: null }],
    ['a client-supplied rank', { version: 0, status: 'todo', prevId: null, nextId: null, rank: 'a0' }],
    ['a client-supplied ownerId', { version: 0, status: 'todo', prevId: null, nextId: null, ownerId: 'x' }],
    ['a missing neighbour key', { version: 0, status: 'todo', prevId: null }],
  ])('rejects %s with 400 VALIDATION_ERROR and moves nothing', async (_label, body) => {
    const owner = browserFor(harness.app)
    const a = await create(owner, 'a')
    const res = await owner.post(`/api/tasks/${a.id}/move`).send(body)
    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
    expect(await titlesByColumn(owner)).toEqual(['todo:a'])
  })
})

describe('POST /api/tasks/:id/move: rank ties from racing creates', () => {
  it('places a task strictly between two tied neighbours', async () => {
    const owner = browserFor(harness.app)
    const p = await create(owner, 'p')
    const n = await create(owner, 'n')
    const z = await create(owner, 'z')
    // Force p and n onto the same rank, as two racing creates can.
    await harness.setRank(p.id, 'a5')
    await harness.setRank(n.id, 'a5')

    const res = await move(owner, z.id, { version: 0, status: 'todo', prevId: p.id, nextId: n.id })

    expect(res.status).toBe(200)
    expect(await titlesOf(owner)).toEqual(['p', 'z', 'n'])
  })

  it('places a task at the bottom after a tied pair, without a 500', async () => {
    const owner = browserFor(harness.app)
    const p = await create(owner, 'p')
    const n = await create(owner, 'n')
    const z = await create(owner, 'z')
    await harness.setRank(p.id, 'a5')
    await harness.setRank(n.id, 'a5')

    const res = await move(owner, z.id, { version: 0, status: 'todo', prevId: n.id, nextId: null })

    expect(res.status).toBe(200)
    expect(await titlesOf(owner)).toEqual(['p', 'n', 'z'])
  })

  it('keeps the column in a strict order after a tie is resolved, so later moves land correctly', async () => {
    const owner = browserFor(harness.app)
    const p = await create(owner, 'p')
    const n = await create(owner, 'n')
    const z = await create(owner, 'z')
    await harness.setRank(p.id, 'a5')
    await harness.setRank(n.id, 'a5')
    await move(owner, z.id, { version: 0, status: 'todo', prevId: p.id, nextId: n.id })

    // The board is now p, z, n. Move n to the top, above p.
    await move(owner, n.id, { version: 0, status: 'todo', prevId: null, nextId: p.id })
    expect(await titlesOf(owner)).toEqual(['n', 'p', 'z'])
  })
})
