import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { apiErrorBodySchema, taskResponseSchema, tasksResponseSchema, type Task } from '@task-manager/shared'
import { browserFor, startTestHarness, type TestHarness } from './helpers/test-app'

// Full task model (ADR-0003) and PATCH /api/tasks/:id (ADR-0005). Expected values are literals.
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

const app = () => harness.app

async function createTask(owner: ReturnType<typeof browserFor>, body: Record<string, unknown>): Promise<Task> {
  const res = await owner.post('/api/tasks').send(body)
  expect(res.status).toBe(201)
  return taskResponseSchema.parse(res.body).task
}

async function boardOf(owner: ReturnType<typeof browserFor>): Promise<Task[]> {
  const res = await owner.get('/api/tasks?view=board')
  return tasksResponseSchema.parse(res.body).tasks
}

describe('POST /api/tasks with the full draft', () => {
  it('returns every field of the task, with the defaults filled in and archive and trash markers null', async () => {
    const task = await createTask(browserFor(app()), { title: 'Full' })
    expect(task).toMatchObject({
      title: 'Full',
      description: '',
      status: 'todo',
      priority: 'medium',
      dueDate: null,
      tags: [],
      subtasks: [],
      recurrence: null,
      version: 0,
      archivedAt: null,
      deletedAt: null,
    })
    expect(task).not.toHaveProperty('ownerId')
  })

  it('stores every property a draft sets', async () => {
    const owner = browserFor(app())
    const task = await createTask(owner, {
      title: 'Plan trip',
      description: 'Book flights first',
      status: 'in_progress',
      priority: 'high',
      dueDate: '2026-11-02',
      tags: ['Travel', '#Money'],
      subtasks: [{ id: 'step-1', title: 'Compare fares', done: true }],
      recurrence: { frequency: 'weekly', interval: 2 },
    })

    expect(task).toMatchObject({
      description: 'Book flights first',
      status: 'in_progress',
      priority: 'high',
      dueDate: '2026-11-02',
      tags: ['travel', 'money'],
      subtasks: [{ id: 'step-1', title: 'Compare fares', done: true }],
      recurrence: { frequency: 'weekly', interval: 2 },
    })
    const [stored] = await boardOf(owner)
    expect(stored).toMatchObject({ dueDate: '2026-11-02', tags: ['travel', 'money'] })
  })

  it.each([
    ['ownerId', 'someone'],
    ['rank', 'a0'],
    ['version', 5],
    ['archivedAt', '2026-10-29T10:00:00.000Z'],
    ['deletedAt', '2026-10-29T10:00:00.000Z'],
  ])('rejects %s in a draft and creates nothing', async (field, value) => {
    const owner = browserFor(app())
    const res = await owner.post('/api/tasks').send({ title: 'sneaky', [field]: value })
    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
    expect(await boardOf(owner)).toEqual([])
  })

  it('rejects a recurrence without a due date and names the field', async () => {
    const res = await browserFor(app())
      .post('/api/tasks')
      .send({ title: 'Water plants', recurrence: { frequency: 'daily', interval: 1 } })
    expect(res.status).toBe(400)
    expect(JSON.stringify(res.body.error.details)).toContain('recurrence')
  })
})

describe('draft validation rules through the API', () => {
  it.each([
    ['title', { title: '' }],
    ['title', { title: 'a'.repeat(201) }],
    ['description', { title: 'x', description: 'n'.repeat(2001) }],
    ['priority', { title: 'x', priority: 'urgent' }],
    ['status', { title: 'x', status: 'archived' }],
    ['dueDate', { title: 'x', dueDate: '2026-02-30' }],
    ['dueDate', { title: 'x', dueDate: '11/02/2026' }],
    ['tags', { title: 'x', tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }],
    ['tags', { title: 'x', tags: ['t'.repeat(31)] }],
    ['subtasks', { title: 'x', subtasks: Array.from({ length: 51 }, (_, i) => ({ id: `${i}`, title: 's', done: false })) }],
    ['subtasks', { title: 'x', subtasks: [{ id: 'a', title: '   ', done: false }] }],
    ['recurrence', { title: 'x', dueDate: '2026-11-02', recurrence: { frequency: 'yearly', interval: 1 } }],
    ['recurrence', { title: 'x', dueDate: '2026-11-02', recurrence: { frequency: 'daily', interval: 0 } }],
  ])('rejects an invalid %s and says which field', async (field, body) => {
    const res = await browserFor(app()).post('/api/tasks').send(body)
    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
    expect(JSON.stringify(res.body.error.details)).toContain(field)
  })
})

describe('PATCH /api/tasks/:id', () => {
  it('updates the fields sent, increments the version, and returns the task', async () => {
    const owner = browserFor(app())
    const created = await createTask(owner, { title: 'Draft' })

    const res = await owner
      .patch(`/api/tasks/${created.id}`)
      .send({ version: 0, title: 'Final', priority: 'high', dueDate: '2026-11-02', tags: ['Work'] })

    expect(res.status).toBe(200)
    expect(taskResponseSchema.parse(res.body).task).toMatchObject({
      id: created.id,
      title: 'Final',
      priority: 'high',
      dueDate: '2026-11-02',
      tags: ['work'],
      version: 1,
    })
    expect(res.body.task).not.toHaveProperty('ownerId')
  })

  it('leaves fields that were not sent unchanged', async () => {
    const owner = browserFor(app())
    const created = await createTask(owner, { title: 'Keep', description: 'stays', priority: 'low' })

    await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, title: 'Kept' })

    const [task] = await boardOf(owner)
    expect(task).toMatchObject({ title: 'Kept', description: 'stays', priority: 'low', version: 1 })
  })

  it('saves a checklist and keeps the item ids the client chose', async () => {
    const owner = browserFor(app())
    const created = await createTask(owner, { title: 'Steps' })
    const subtasks = [
      { id: 'a1', title: 'First', done: true },
      { id: 'a2', title: 'Second', done: false },
    ]

    const res = await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, subtasks })
    expect(res.body.task.subtasks).toEqual(subtasks)
  })

  it('clears a due date with null', async () => {
    const owner = browserFor(app())
    const created = await createTask(owner, { title: 'Dated', dueDate: '2026-11-02' })
    const res = await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, dueDate: null })
    expect(res.body.task.dueDate).toBeNull()
  })

  it('rejects a clear of the due date while a recurrence still needs it', async () => {
    const owner = browserFor(app())
    const created = await createTask(owner, {
      title: 'Monthly',
      dueDate: '2026-11-02',
      recurrence: { frequency: 'monthly', interval: 1 },
    })

    const res = await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, dueDate: null })
    expect(res.status).toBe(400)
    expect(JSON.stringify(res.body.error.details)).toContain('recurrence')
    const [stored] = await boardOf(owner)
    expect(stored).toMatchObject({ dueDate: '2026-11-02', version: 0 })
  })

  it('applies the same field rules as a create', async () => {
    const owner = browserFor(app())
    const created = await createTask(owner, { title: 'Rules' })
    const res = await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, title: '   ' })
    expect(res.status).toBe(400)
    expect(JSON.stringify(res.body.error.details)).toContain('title')
  })

  it.each([
    ['ownerId', 'someone-else'],
    ['rank', 'zz'],
    ['id', 'other'],
    ['createdAt', '2020-01-01T00:00:00.000Z'],
  ])('rejects %s in the body', async (field, value) => {
    const owner = browserFor(app())
    const created = await createTask(owner, { title: 'Guarded' })
    const res = await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, [field]: value })
    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
  })

  it('requires a version', async () => {
    const owner = browserFor(app())
    const created = await createTask(owner, { title: 'No version' })
    const res = await owner.patch(`/api/tasks/${created.id}`).send({ title: 'Changed' })
    expect(res.status).toBe(400)
  })

  it('returns 409 CONFLICT for a stale version and changes nothing', async () => {
    const owner = browserFor(app())
    const created = await createTask(owner, { title: 'Race' })
    await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, title: 'First writer' })

    const stale = await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, title: 'Second writer' })

    expect(stale.status).toBe(409)
    expect(apiErrorBodySchema.parse(stale.body).error.code).toBe('CONFLICT')
    const [task] = await boardOf(owner)
    expect(task).toMatchObject({ title: 'First writer', version: 1 })
  })

  it('returns 404 NOT_FOUND for another owner\'s task, and leaves that task alone', async () => {
    const alice = browserFor(app())
    const bob = browserFor(app())
    const aliceTask = await createTask(alice, { title: 'Alice private' })

    const res = await bob.patch(`/api/tasks/${aliceTask.id}`).send({ version: 0, title: 'Hijacked' })

    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
    const [task] = await boardOf(alice)
    expect(task).toMatchObject({ title: 'Alice private', version: 0 })
  })

  it('returns 404 for an id that does not exist or is not an id at all', async () => {
    const owner = browserFor(app())
    await createTask(owner, { title: 'Real' })
    expect((await owner.patch('/api/tasks/507f1f77bcf86cd799439011').send({ version: 0 })).status).toBe(404)
    expect((await owner.patch('/api/tasks/not-an-id').send({ version: 0 })).status).toBe(404)
  })

  it('moves a task to the top of its new column when its status changes', async () => {
    const owner = browserFor(app())
    await createTask(owner, { title: 'doing-old', status: 'in_progress' })
    await createTask(owner, { title: 'doing-new', status: 'in_progress' })
    const mover = await createTask(owner, { title: 'mover', status: 'todo' })

    await owner.patch(`/api/tasks/${mover.id}`).send({ version: 0, status: 'in_progress' })

    const board = await boardOf(owner)
    expect(board.map((t) => t.title)).toEqual(['mover', 'doing-new', 'doing-old'])
    expect(board[0]).toMatchObject({ status: 'in_progress', version: 1 })
  })

  it('keeps the rank when the status does not change', async () => {
    const owner = browserFor(app())
    const first = await createTask(owner, { title: 'first' })
    await createTask(owner, { title: 'second' })
    const rankBefore = (await boardOf(owner)).find((t) => t.id === first.id)!.rank

    await owner.patch(`/api/tasks/${first.id}`).send({ version: 0, title: 'renamed', status: 'todo' })

    const after = (await boardOf(owner)).find((t) => t.id === first.id)!
    expect(after.rank).toBe(rankBefore)
  })

  it('rejects a second save made with the version it read before the first save', async () => {
    const owner = browserFor(app())
    const created = await createTask(owner, { title: 'Two tabs' })

    const tabA = await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, priority: 'high' })
    const tabB = await owner.patch(`/api/tasks/${created.id}`).send({ version: 0, priority: 'low' })

    expect(tabA.status).toBe(200)
    expect(tabB.status).toBe(409)
    const [task] = await boardOf(owner)
    expect(task?.priority).toBe('high')
  })
})
