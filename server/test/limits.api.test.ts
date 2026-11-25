import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { apiErrorBodySchema, taskResponseSchema, tasksResponseSchema, type Task } from '@task-manager/shared'
import {
  DEFAULT_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_RATE_LIMIT_MAX_WRITES,
  DEFAULT_RATE_LIMIT_WINDOW_MS,
} from '../src/rate-limit'
import { TASK_TTL_SECONDS } from '../src/tasks/model'
import { browserFor, startTestHarness, type TestHarness } from './helpers/test-app'

// Limits and hardening (ticket 07, ADR-0005, ADR-0006). Expected values are literals from the
// spec and ADRs, never recomputed from the code under test.

const ORIGIN_SECRET = 'origin-secret-for-tests'

type Owner = ReturnType<typeof browserFor>

async function createTask(owner: Owner, body: Record<string, unknown>): Promise<Task> {
  const res = await owner.post('/api/tasks').send(body)
  expect(res.status).toBe(201)
  return taskResponseSchema.parse(res.body).task
}

async function boardTitles(owner: Owner): Promise<string[]> {
  const res = await owner.get('/api/tasks?view=board')
  expect(res.status).toBe(200)
  return tasksResponseSchema.parse(res.body).tasks.map((task) => task.title)
}

describe('active-task cap (ADR-0005)', () => {
  let harness: TestHarness

  beforeAll(async () => {
    harness = await startTestHarness({ activeTaskLimit: 2 })
  }, 180_000)

  afterEach(async () => {
    await harness.reset()
  })

  afterAll(async () => {
    await harness.stop()
  })

  it('refuses a create once the board holds the limit, with TASK_LIMIT_REACHED and a way out', async () => {
    const owner = browserFor(harness.app)
    await createTask(owner, { title: 'One' })
    await createTask(owner, { title: 'Two' })

    const res = await owner.post('/api/tasks').send({ title: 'Three' })

    expect(res.status).toBe(422)
    const body = apiErrorBodySchema.parse(res.body)
    expect(body.error.code).toBe('TASK_LIMIT_REACHED')
    expect(body.error.message).toMatch(/2 active tasks/)
    expect(body.error.message).toMatch(/archive/i)
    expect(await boardTitles(owner)).toEqual(['Two', 'One'])
  })

  it('counts only board tasks: archived and trashed tasks free up room', async () => {
    const owner = browserFor(harness.app)
    const first = await createTask(owner, { title: 'First' })
    await createTask(owner, { title: 'Second' })
    await owner.post(`/api/tasks/${first.id}/archive`).expect(200)

    await createTask(owner, { title: 'Third' }) // board: Second, Third

    const trashed = await owner.get('/api/tasks?view=board').then((r) => tasksResponseSchema.parse(r.body).tasks)
    const second = trashed.find((task) => task.title === 'Second')!
    await owner.delete(`/api/tasks/${second.id}`).expect(200) // board: Third

    await createTask(owner, { title: 'Fourth' }) // board: Third, Fourth

    const refused = await owner.post('/api/tasks').send({ title: 'Fifth' })
    expect(refused.status).toBe(422)
    expect(apiErrorBodySchema.parse(refused.body).error.code).toBe('TASK_LIMIT_REACHED')
  })

  it('refuses unarchive when the task would return to a full board', async () => {
    const owner = browserFor(harness.app)
    const archived = await createTask(owner, { title: 'Parked' })
    await owner.post(`/api/tasks/${archived.id}/archive`).expect(200)
    await createTask(owner, { title: 'A' })
    await createTask(owner, { title: 'B' })

    const res = await owner.post(`/api/tasks/${archived.id}/unarchive`)

    expect(res.status).toBe(422)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('TASK_LIMIT_REACHED')
    expect(await boardTitles(owner)).toEqual(['B', 'A'])
  })

  it('refuses restore when the task would return to a full board', async () => {
    const owner = browserFor(harness.app)
    const trashed = await createTask(owner, { title: 'Bin' })
    await owner.delete(`/api/tasks/${trashed.id}`).expect(200)
    await createTask(owner, { title: 'A' })
    await createTask(owner, { title: 'B' })

    const res = await owner.post(`/api/tasks/${trashed.id}/restore`)

    expect(res.status).toBe(422)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('TASK_LIMIT_REACHED')
    const trash = await owner.get('/api/tasks?view=trash').then((r) => tasksResponseSchema.parse(r.body).tasks)
    expect(trash.map((task) => task.title)).toEqual(['Bin'])
  })

  it('lets an archived-then-trashed task be restored to the Archive even when the board is full', async () => {
    // Restoring it does not put it on the board, so the cap does not apply.
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Both' })
    await owner.post(`/api/tasks/${task.id}/archive`).expect(200)
    await owner.delete(`/api/tasks/${task.id}`).expect(200)
    await createTask(owner, { title: 'A' })
    await createTask(owner, { title: 'B' })

    const res = await owner.post(`/api/tasks/${task.id}/restore`)

    expect(res.status).toBe(200)
    expect(await boardTitles(owner)).toEqual(['B', 'A'])
  })

  it('still allows a status change to done at the limit, because no task is added', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'A' })
    await createTask(owner, { title: 'B' })

    const res = await owner.patch(`/api/tasks/${task.id}`).send({ version: task.version, status: 'done' })

    expect(res.status).toBe(200)
  })
})

describe('active-task cap default (ADR-0005: 500)', () => {
  let harness: TestHarness

  beforeAll(async () => {
    harness = await startTestHarness()
  }, 180_000)

  afterAll(async () => {
    await harness.stop()
  })

  it('allows 500 active tasks and refuses the 501st', async () => {
    const owner = browserFor(harness.app)
    for (let i = 0; i < 500; i++) {
      const res = await owner.post('/api/tasks').send({ title: `Task ${i}` })
      if (res.status !== 201) throw new Error(`create ${i} failed with ${res.status}`)
    }

    const refused = await owner.post('/api/tasks').send({ title: 'Task 500' })

    expect(refused.status).toBe(422)
    expect(apiErrorBodySchema.parse(refused.body).error.code).toBe('TASK_LIMIT_REACHED')
    await harness.reset()
  }, 120_000)
})

describe('origin verification (ADR-0006)', () => {
  let harness: TestHarness

  beforeAll(async () => {
    harness = await startTestHarness({ originSecret: ORIGIN_SECRET })
  }, 180_000)

  afterEach(async () => {
    await harness.reset()
  })

  afterAll(async () => {
    await harness.stop()
  })

  it('answers 403 FORBIDDEN without the X-Origin-Verify header, and issues no owner cookie', async () => {
    const res = await browserFor(harness.app).get('/api/tasks?view=board')

    expect(res.status).toBe(403)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('FORBIDDEN')
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it('answers 403 FORBIDDEN for a write without the header, and creates nothing', async () => {
    const res = await browserFor(harness.app).post('/api/tasks').send({ title: 'Sneaky' })

    expect(res.status).toBe(403)
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it('answers 403 FORBIDDEN for a wrong header value', async () => {
    const res = await browserFor(harness.app)
      .get('/api/tasks?view=board')
      .set('X-Origin-Verify', 'guessed-secret')

    expect(res.status).toBe(403)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('FORBIDDEN')
  })

  it('answers 403 for a value that differs only by a prefix of the secret', async () => {
    const res = await browserFor(harness.app)
      .get('/api/tasks?view=board')
      .set('X-Origin-Verify', ORIGIN_SECRET.slice(0, -1))

    expect(res.status).toBe(403)
  })

  it('serves requests that carry the matching header', async () => {
    const owner = browserFor(harness.app)

    const res = await owner.get('/api/tasks?view=board').set('X-Origin-Verify', ORIGIN_SECRET)

    expect(res.status).toBe(200)
    expect(tasksResponseSchema.parse(res.body).tasks).toEqual([])
  })
})

describe('request limits: content type, size and shape', () => {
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

  it('refuses a write sent as text/plain with 415 UNSUPPORTED_MEDIA_TYPE', async () => {
    const res = await browserFor(harness.app)
      .post('/api/tasks')
      .set('Content-Type', 'text/plain')
      .send('{"title":"sneaky"}')

    expect(res.status).toBe(415)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('UNSUPPORTED_MEDIA_TYPE')
  })

  it('refuses a form-encoded write with 415', async () => {
    const res = await browserFor(harness.app)
      .post('/api/tasks')
      .type('form')
      .send({ title: 'form' })

    expect(res.status).toBe(415)
  })

  it('accepts application/json with a charset parameter', async () => {
    const res = await browserFor(harness.app)
      .post('/api/tasks')
      .set('Content-Type', 'application/json; charset=utf-8')
      .send('{"title":"charset ok"}')

    expect(res.status).toBe(201)
  })

  it('accepts a bodiless write such as archive, which sends no Content-Type', async () => {
    const owner = browserFor(harness.app)
    const created = await owner.post('/api/tasks').send({ title: 'Park me' })
    const id = taskResponseSchema.parse(created.body).task.id

    const res = await owner.post(`/api/tasks/${id}/archive`)

    expect(res.status).toBe(200)
  })

  it('rejects a body over 16 KB with 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await browserFor(harness.app)
      .post('/api/tasks')
      .send({ title: 'x'.repeat(20 * 1024) })

    expect(res.status).toBe(413)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('rejects malformed JSON with 400', async () => {
    const res = await browserFor(harness.app)
      .post('/api/tasks')
      .set('Content-Type', 'application/json')
      .send('{"title":')

    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
  })

  it.each([
    ['an operator in title', { title: { $gt: '' } }],
    ['an operator in notes', { title: 'ok', description: { $ne: null } }],
    ['an ownerId smuggled in', { title: 'ok', ownerId: 'someone-else' }],
    ['a version smuggled in', { title: 'ok', version: 9 }],
    ['a rank smuggled in', { title: 'ok', rank: 'a0' }],
  ])('rejects a create with %s with 400', async (_label, body) => {
    const res = await browserFor(harness.app).post('/api/tasks').send(body)

    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
  })

  it('rejects an operator inside a PATCH with 400', async () => {
    const owner = browserFor(harness.app)
    const task = taskResponseSchema.parse((await owner.post('/api/tasks').send({ title: 'Real' })).body).task

    const res = await owner.patch(`/api/tasks/${task.id}`).send({ version: 0, title: { $ne: null } })

    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
  })

  it('rejects an operator in a move with 400', async () => {
    const owner = browserFor(harness.app)
    const task = taskResponseSchema.parse((await owner.post('/api/tasks').send({ title: 'Real' })).body).task

    const res = await owner
      .post(`/api/tasks/${task.id}/move`)
      .send({ version: 0, status: 'todo', prevId: { $gt: '' }, nextId: null })

    expect(res.status).toBe(400)
  })

  it('rejects an operator in the view query with 400', async () => {
    const res = await browserFor(harness.app).get('/api/tasks?view[$ne]=board')

    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
  })

  it('rejects a repeated view query with 400', async () => {
    const res = await browserFor(harness.app).get('/api/tasks?view=board&view=trash')

    expect(res.status).toBe(400)
  })

  it('sends security headers on API responses', async () => {
    const res = await browserFor(harness.app).get('/api/tasks?view=board')

    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-frame-options']).toBeDefined()
    expect(res.headers['x-powered-by']).toBeUndefined()
  })
})

describe('internal errors never leak', () => {
  it('returns a generic 500 with no message, stack or path from the failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const harness = await startTestHarness({
      wrapService: (real) => ({
        ...real,
        async create() {
          throw new Error('connect ECONNREFUSED mongodb://admin:hunter2@10.0.0.5 at /var/task/service.js:42')
        },
      }),
    })
    try {
      const res = await browserFor(harness.app).post('/api/tasks').send({ title: 'boom' })

      expect(res.status).toBe(500)
      expect(res.body).toEqual({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } })
      expect(res.text).not.toMatch(/hunter2|ECONNREFUSED|service\.js|\bat \//)
    } finally {
      await harness.stop()
      consoleError.mockRestore()
    }
  }, 180_000)
})

describe('per-IP rate limiting and demo TTL index', () => {
  let harness: TestHarness

  beforeAll(async () => {
    harness = await startTestHarness({
      originSecret: ORIGIN_SECRET,
      rateLimit: { windowMs: 60_000, maxRequests: 6, maxWrites: 3 },
    })
  }, 180_000)

  afterEach(async () => {
    await harness.reset()
  })

  afterAll(async () => {
    await harness.stop()
  })

  it('uses generous human defaults (120 req/min overall, 30 writes/min)', () => {
    expect(DEFAULT_RATE_LIMIT_WINDOW_MS).toBe(60_000)
    expect(DEFAULT_RATE_LIMIT_MAX_REQUESTS).toBe(120)
    expect(DEFAULT_RATE_LIMIT_MAX_WRITES).toBe(30)
  })

  it('creates a 30-day TTL index on updatedAt so demo data stays bounded', async () => {
    await harness.model.syncIndexes()
    const indexes = await harness.model.collection.indexes()
    const ttlIndex = indexes.find((idx) => idx.key?.updatedAt === 1)

    expect(ttlIndex).toBeDefined()
    expect(ttlIndex?.expireAfterSeconds).toBe(TASK_TTL_SECONDS)
    expect(TASK_TTL_SECONDS).toBe(30 * 24 * 60 * 60)
  })

  it('throttles writes per CloudFront-Viewer-Address IP (ignoring port) with ADR-0005 429', async () => {
    const client = browserFor(harness.app)
    for (let i = 0; i < 3; i++) {
      const ok = await client
        .post('/api/tasks')
        .set('X-Origin-Verify', ORIGIN_SECRET)
        .set('CloudFront-Viewer-Address', `198.51.100.10:${41000 + i}`)
        .send({ title: `Task ${i}` })
      expect(ok.status).toBe(201)
      expect(ok.headers['ratelimit-limit']).toBeDefined()
    }

    const blocked = await browserFor(harness.app)
      .post('/api/tasks')
      .set('X-Origin-Verify', ORIGIN_SECRET)
      .set('CloudFront-Viewer-Address', '198.51.100.10:49999')
      .send({ title: 'Over write limit' })

    expect(blocked.status).toBe(429)
    expect(blocked.headers['retry-after']).toBeDefined()
    expect(blocked.headers['set-cookie']).toBeUndefined()
    expect(apiErrorBodySchema.parse(blocked.body).error.code).toBe('RATE_LIMITED')

    const otherIp = await browserFor(harness.app)
      .post('/api/tasks')
      .set('X-Origin-Verify', ORIGIN_SECRET)
      .set('CloudFront-Viewer-Address', '198.51.100.11:41000')
      .send({ title: 'Different IP still allowed' })
    expect(otherIp.status).toBe(201)
  })

  it('handles IPv6 CloudFront-Viewer-Address values and enforces the overall read cap', async () => {
    for (let i = 0; i < 6; i++) {
      const ok = await browserFor(harness.app)
        .get('/api/tasks?view=board')
        .set('X-Origin-Verify', ORIGIN_SECRET)
        .set('CloudFront-Viewer-Address', `2001:db8::42:${50000 + i}`)
      expect(ok.status).toBe(200)
    }

    const blocked = await browserFor(harness.app)
      .get('/api/tasks?view=board')
      .set('X-Origin-Verify', ORIGIN_SECRET)
      .set('CloudFront-Viewer-Address', '2001:db8::42:59999')

    expect(blocked.status).toBe(429)
    expect(apiErrorBodySchema.parse(blocked.body).error.code).toBe('RATE_LIMITED')
  })

  it('returns 403 before rate limiting when X-Origin-Verify is missing', async () => {
    const res = await browserFor(harness.app)
      .get('/api/tasks?view=board')
      .set('CloudFront-Viewer-Address', '2001:db8::42:59999')

    expect(res.status).toBe(403)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('FORBIDDEN')
  })
})
