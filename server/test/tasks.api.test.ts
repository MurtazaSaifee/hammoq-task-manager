import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { apiErrorBodySchema, taskSchema, tasksResponseSchema, taskResponseSchema } from '@task-manager/shared'
import { browserFor, startTestHarness, type TestHarness } from './helpers/test-app'

// Board order is column order (To do, In progress, Done), then rank. Expected values are literals.
let harness: TestHarness

beforeAll(async () => {
  harness = await startTestHarness()
}, 180_000)

afterEach(async () => {
  await harness.reset()
  vi.restoreAllMocks()
})

afterAll(async () => {
  await harness.stop()
})

const titlesOf = (body: unknown) => tasksResponseSchema.parse(body).tasks.map((t) => t.title)

/** The owner cookie line from a response, if the response set one. */
function ownerSetCookie(res: { headers: Record<string, unknown> }): string | undefined {
  const raw = res.headers['set-cookie']
  const cookies = Array.isArray(raw) ? (raw as string[]) : []
  return cookies.find((c) => c.startsWith('owner='))
}

describe('GET /api/tasks?view=board', () => {
  it('returns an empty list for a new owner', async () => {
    const owner = browserFor(harness.app)
    const res = await owner.get('/api/tasks?view=board')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ tasks: [] })
  })

  it('issues an owner cookie on the first request, with the agreed attributes', async () => {
    const res = await request(harness.app).get('/api/tasks?view=board')
    const cookie = ownerSetCookie(res)
    expect(cookie).toBeDefined()
    expect(cookie).toMatch(/^owner=[0-9a-f]{32};/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Max-Age=31536000/)
    expect(cookie).not.toMatch(/Secure/i) // harness runs over plain HTTP
  })

  it('keeps the same owner on later requests instead of issuing a new cookie', async () => {
    const owner = browserFor(harness.app)
    await owner.get('/api/tasks?view=board')
    const again = await owner.get('/api/tasks?view=board')
    expect(again.headers['set-cookie']).toBeUndefined()
  })

  it('rejects an unknown view with a validation error', async () => {
    const res = await browserFor(harness.app).get('/api/tasks?view=everything')
    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
  })

  it('breaks rank ties by id, the same order the client uses', async () => {
    const owner = browserFor(harness.app)
    const first = taskResponseSchema.parse((await owner.post('/api/tasks').send({ title: 'first' })).body).task
    const second = taskResponseSchema.parse((await owner.post('/api/tasks').send({ title: 'second' })).body).task
    await harness.setRank(first.id, 'a5')
    await harness.setRank(second.id, 'a5')

    const res = await owner.get('/api/tasks?view=board')
    const ids = tasksResponseSchema.parse(res.body).tasks.map((t) => t.id)
    expect(ids).toEqual([first.id, second.id].sort())
  })
})

describe('Mongo indexes (spec: tasks collection)', () => {
  it('indexes ownerId, deletedAt, archivedAt, status and rank, in that order, plus the updatedAt TTL index', () => {
    const keys = harness.model.schema.indexes().map(([fields]) => Object.keys(fields).join(','))
    expect(keys).toEqual(['ownerId,deletedAt,archivedAt,status,rank', 'updatedAt'])
  })
})

describe('POST /api/tasks', () => {
  it('creates a task and returns 201 with the task contract, without ownerId', async () => {
    const owner = browserFor(harness.app)
    const res = await owner.post('/api/tasks').send({ title: 'Buy milk', status: 'in_progress' })

    expect(res.status).toBe(201)
    const { task } = taskResponseSchema.parse(res.body)
    expect(task).toMatchObject({ title: 'Buy milk', status: 'in_progress', version: 0 })
    expect(task).not.toHaveProperty('ownerId')
    expect(taskSchema.parse(task)).toEqual(task)
  })

  it('defaults the status to To do and trims the title', async () => {
    const owner = browserFor(harness.app)
    const res = await owner.post('/api/tasks').send({ title: '  Read book  ' })
    expect(res.status).toBe(201)
    expect(res.body.task).toMatchObject({ title: 'Read book', status: 'todo' })
  })

  it('makes the created task visible on the board after a reload', async () => {
    const owner = browserFor(harness.app)
    await owner.post('/api/tasks').send({ title: 'Persisted', status: 'todo' })
    const board = await owner.get('/api/tasks?view=board')
    expect(titlesOf(board.body)).toEqual(['Persisted'])
  })

  it('ranks a new task at the top of its column, so the newest comes first', async () => {
    const owner = browserFor(harness.app)
    await owner.post('/api/tasks').send({ title: 'first', status: 'todo' })
    await owner.post('/api/tasks').send({ title: 'second', status: 'todo' })
    await owner.post('/api/tasks').send({ title: 'third', status: 'todo' })

    const board = await owner.get('/api/tasks?view=board')
    expect(titlesOf(board.body)).toEqual(['third', 'second', 'first'])
  })

  it('orders the board by column (To do, In progress, Done) before rank', async () => {
    const owner = browserFor(harness.app)
    await owner.post('/api/tasks').send({ title: 'finished', status: 'done' })
    await owner.post('/api/tasks').send({ title: 'doing', status: 'in_progress' })
    await owner.post('/api/tasks').send({ title: 'planned', status: 'todo' })

    const board = await owner.get('/api/tasks?view=board')
    expect(titlesOf(board.body)).toEqual(['planned', 'doing', 'finished'])
  })

  it('ranks independently per column: a new To do task does not move other columns', async () => {
    const owner = browserFor(harness.app)
    await owner.post('/api/tasks').send({ title: 'doing-old', status: 'in_progress' })
    await owner.post('/api/tasks').send({ title: 'todo-new', status: 'todo' })
    await owner.post('/api/tasks').send({ title: 'doing-new', status: 'in_progress' })

    const board = await owner.get('/api/tasks?view=board')
    expect(titlesOf(board.body)).toEqual(['todo-new', 'doing-new', 'doing-old'])
  })
})

describe('owner isolation (ADR-0002)', () => {
  it('a second owner sees an empty board while the first owner has tasks', async () => {
    const alice = browserFor(harness.app)
    const bob = browserFor(harness.app)
    await alice.post('/api/tasks').send({ title: 'Alice only', status: 'todo' })

    const bobBoard = await bob.get('/api/tasks?view=board')
    expect(bobBoard.body).toEqual({ tasks: [] })

    const aliceBoard = await alice.get('/api/tasks?view=board')
    expect(titlesOf(aliceBoard.body)).toEqual(['Alice only'])
  })

  it('each owner ranks within their own list, so one owner never pushes another down', async () => {
    const alice = browserFor(harness.app)
    const bob = browserFor(harness.app)
    await alice.post('/api/tasks').send({ title: 'a1', status: 'todo' })
    await bob.post('/api/tasks').send({ title: 'b1', status: 'todo' })
    await alice.post('/api/tasks').send({ title: 'a2', status: 'todo' })

    expect(titlesOf((await alice.get('/api/tasks?view=board')).body)).toEqual(['a2', 'a1'])
    expect(titlesOf((await bob.get('/api/tasks?view=board')).body)).toEqual(['b1'])
  })
})

describe('error contract (ADR-0005)', () => {
  it('returns 400 VALIDATION_ERROR naming the title field for a blank title', async () => {
    const res = await browserFor(harness.app).post('/api/tasks').send({ title: '   ' })
    expect(res.status).toBe(400)
    const body = apiErrorBodySchema.parse(res.body)
    expect(body.error.code).toBe('VALIDATION_ERROR')
    expect(body.error.message).toEqual(expect.any(String))
    expect(JSON.stringify(body.error.details)).toContain('title')
  })

  it('rejects a client-supplied ownerId and creates nothing', async () => {
    const owner = browserFor(harness.app)
    const res = await owner.post('/api/tasks').send({ title: 'sneaky', ownerId: 'someone-else' })
    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
    expect(titlesOf((await owner.get('/api/tasks?view=board')).body)).toEqual([])
  })

  it('returns 400 VALIDATION_ERROR for a malformed JSON body', async () => {
    const res = await browserFor(harness.app)
      .post('/api/tasks')
      .set('Content-Type', 'application/json')
      .send('{"title": ')
    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
  })

  it('returns 404 NOT_FOUND in the same shape for an unknown API route', async () => {
    const res = await browserFor(harness.app).get('/api/nope')
    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
  })

  it('returns a generic 500 INTERNAL with no stack trace or internal message', async () => {
    const boom = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = await startTestHarness({
      wrapService: (real) => ({
        ...real,
        listBoard: async () => {
          throw new Error('connection to db-internal-host:27017 refused')
        },
      }),
    })
    try {
      const res = await browserFor(broken.app).get('/api/tasks?view=board')
      expect(res.status).toBe(500)
      const body = apiErrorBodySchema.parse(res.body)
      expect(body.error.code).toBe('INTERNAL')
      const text = JSON.stringify(res.body)
      expect(text).not.toContain('db-internal-host')
      expect(text).not.toMatch(/\bat\s.+\(.+:\d+:\d+\)/) // no stack frames
      expect(text).not.toContain('stack')
      expect(boom).toHaveBeenCalled() // details go to the server log only
    } finally {
      await broken.stop()
    }
  }, 180_000)
})

describe('secure cookie default', () => {
  it('sets the Secure flag on the owner cookie unless the config turns it off', async () => {
    const secure = await startTestHarness({ secureCookie: true })
    try {
      const res = await request(secure.app).get('/api/tasks?view=board')
      const cookie = ownerSetCookie(res)
      expect(cookie).toMatch(/Secure/i)
    } finally {
      await secure.stop()
    }
  }, 180_000)
})
