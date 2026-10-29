import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { apiErrorBodySchema, taskResponseSchema, tasksResponseSchema, type Task } from '@task-manager/shared'
import { browserFor, startTestHarness, type TestHarness } from './helpers/test-app'

// Archive and Trash (ADR-0004). Expected values are literals from the spec and ticket 05.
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

async function createTask(owner: Owner, body: Record<string, unknown>): Promise<Task> {
  const res = await owner.post('/api/tasks').send(body)
  expect(res.status).toBe(201)
  return taskResponseSchema.parse(res.body).task
}

async function viewOf(owner: Owner, view: 'board' | 'archive' | 'trash'): Promise<Task[]> {
  const res = await owner.get(`/api/tasks?view=${view}`)
  expect(res.status).toBe(200)
  return tasksResponseSchema.parse(res.body).tasks
}

const titlesIn = (tasks: Task[]) => tasks.map((task) => task.title)

describe('view membership (ADR-0004)', () => {
  it('moves an archived task off the board and into the archive view only', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Old plan', status: 'todo' })

    const res = await owner.post(`/api/tasks/${task.id}/archive`)
    expect(res.status).toBe(200)

    expect(titlesIn(await viewOf(owner, 'board'))).toEqual([])
    expect(titlesIn(await viewOf(owner, 'archive'))).toEqual(['Old plan'])
    expect(titlesIn(await viewOf(owner, 'trash'))).toEqual([])
  })

  it('moves a trashed task into the trash view only', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Bin me', status: 'todo' })

    const res = await owner.delete(`/api/tasks/${task.id}`)
    expect(res.status).toBe(200)

    expect(titlesIn(await viewOf(owner, 'board'))).toEqual([])
    expect(titlesIn(await viewOf(owner, 'archive'))).toEqual([])
    expect(titlesIn(await viewOf(owner, 'trash'))).toEqual(['Bin me'])
  })

  it('keeps an archived then trashed task in the trash, not the archive', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Both', status: 'todo' })
    await owner.post(`/api/tasks/${task.id}/archive`)
    await owner.delete(`/api/tasks/${task.id}`)

    expect(titlesIn(await viewOf(owner, 'archive'))).toEqual([])
    expect(titlesIn(await viewOf(owner, 'trash'))).toEqual(['Both'])
  })

  it('returns archive and trash in board order (column, then rank) like the board', async () => {
    const owner = browserFor(harness.app)
    const done = await createTask(owner, { title: 'finished', status: 'done' })
    const doing = await createTask(owner, { title: 'doing', status: 'in_progress' })
    const planned = await createTask(owner, { title: 'planned', status: 'todo' })
    for (const task of [done, doing, planned]) await owner.post(`/api/tasks/${task.id}/archive`)

    expect(titlesIn(await viewOf(owner, 'archive'))).toEqual(['planned', 'doing', 'finished'])
  })

  it('rejects an unknown view, and still defaults to the board', async () => {
    const owner = browserFor(harness.app)
    await createTask(owner, { title: 'Visible', status: 'todo' })
    expect(titlesIn(await viewOf(owner, 'board'))).toEqual(['Visible'])

    const res = await owner.get('/api/tasks?view=everything')
    expect(res.status).toBe(400)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('VALIDATION_ERROR')
  })
})

describe('archive and unarchive', () => {
  it('bumps the version and stamps archivedAt on archive', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Stamp me', status: 'todo' })

    const res = await owner.post(`/api/tasks/${task.id}/archive`)
    const archived = taskResponseSchema.parse(res.body).task
    expect(archived.archivedAt).toEqual(expect.any(String))
    expect(archived.deletedAt).toBeNull()
    expect(archived.version).toBe(task.version + 1)
    expect(archived).not.toHaveProperty('ownerId')
  })

  it('archiving an archived task is a no-op: same version and archivedAt', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Once', status: 'todo' })
    const first = taskResponseSchema.parse((await owner.post(`/api/tasks/${task.id}/archive`)).body).task

    const again = await owner.post(`/api/tasks/${task.id}/archive`)
    expect(again.status).toBe(200)
    const second = taskResponseSchema.parse(again.body).task
    expect(second.archivedAt).toBe(first.archivedAt)
    expect(second.version).toBe(first.version)
  })

  it('unarchive returns the task to the top of its original column', async () => {
    const owner = browserFor(harness.app)
    const older = await createTask(owner, { title: 'older', status: 'in_progress' })
    await owner.post(`/api/tasks/${older.id}/archive`)
    await createTask(owner, { title: 'newer', status: 'in_progress' })
    await createTask(owner, { title: 'other column', status: 'todo' })

    const res = await owner.post(`/api/tasks/${older.id}/unarchive`)
    expect(res.status).toBe(200)
    expect(taskResponseSchema.parse(res.body).task).toMatchObject({ archivedAt: null, status: 'in_progress' })

    const board = await viewOf(owner, 'board')
    // Column order first (todo before in_progress), then rank: older is back at the top of in_progress.
    expect(titlesIn(board)).toEqual(['other column', 'older', 'newer'])
    expect(titlesIn(await viewOf(owner, 'archive'))).toEqual([])
  })

  it('unarchive ranks above tasks that were already at the top, so it lands first', async () => {
    const owner = browserFor(harness.app)
    const archivedTask = await createTask(owner, { title: 'was archived', status: 'todo' })
    await owner.post(`/api/tasks/${archivedTask.id}/archive`)
    await createTask(owner, { title: 'current top', status: 'todo' })

    await owner.post(`/api/tasks/${archivedTask.id}/unarchive`)
    expect(titlesIn(await viewOf(owner, 'board'))).toEqual(['was archived', 'current top'])
  })

  it('unarchiving a task that is not archived is a no-op', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Still here', status: 'todo' })

    const res = await owner.post(`/api/tasks/${task.id}/unarchive`)
    expect(res.status).toBe(200)
    expect(taskResponseSchema.parse(res.body).task.version).toBe(task.version)
  })

  it('archive-done archives every done task, returns them, and leaves other columns alone', async () => {
    const owner = browserFor(harness.app)
    const done1 = await createTask(owner, { title: 'done one', status: 'done' })
    await createTask(owner, { title: 'done two', status: 'done' })
    await createTask(owner, { title: 'still doing', status: 'in_progress' })

    const res = await owner.post('/api/tasks/archive-done')
    expect(res.status).toBe(200)
    expect(titlesIn(tasksResponseSchema.parse(res.body).tasks)).toEqual(['done two', 'done one'])

    expect(titlesIn(await viewOf(owner, 'board'))).toEqual(['still doing'])
    expect(titlesIn(await viewOf(owner, 'archive'))).toEqual(['done two', 'done one'])
    const archivedOne = (await viewOf(owner, 'archive')).find((task) => task.id === done1.id)
    expect(archivedOne?.version).toBe(done1.version + 1)
  })

  it('archive-done with no done tasks returns an empty list', async () => {
    const owner = browserFor(harness.app)
    await createTask(owner, { title: 'todo only', status: 'todo' })
    const res = await owner.post('/api/tasks/archive-done')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ tasks: [] })
  })

  it('archive-done is all or nothing: a failure after the update leaves every done task on the board', async () => {
    const owner = browserFor(harness.app)
    await createTask(owner, { title: 'done one', status: 'done' })
    await createTask(owner, { title: 'done two', status: 'done' })

    // find() call 1 reads the done tasks, call 2 re-reads the archived ones after the update.
    const realFind = harness.model.find.bind(harness.model) as (...args: unknown[]) => unknown
    let calls = 0
    const spy = vi.spyOn(harness.model, 'find').mockImplementation(((...args: unknown[]) => {
      calls += 1
      if (calls === 2) throw new Error('database hiccup after the update')
      return realFind(...args)
    }) as unknown as typeof harness.model.find)

    const res = await owner.post('/api/tasks/archive-done')
    spy.mockRestore()

    expect(res.status).toBe(500)
    expect(titlesIn(await viewOf(owner, 'board'))).toEqual(['done two', 'done one'])
    expect(await viewOf(owner, 'archive')).toEqual([])
  })

  it('archive-done only writes to tasks that are still done and on the board', async () => {
    const owner = browserFor(harness.app)
    await createTask(owner, { title: 'done one', status: 'done' })

    const spy = vi.spyOn(harness.model, 'updateMany')
    const res = await owner.post('/api/tasks/archive-done')

    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'done', archivedAt: null, deletedAt: null }),
      expect.anything(),
      expect.anything(),
    )
    spy.mockRestore()
  })
})

describe('trash, restore and permanent delete', () => {
  it('trashing an active task sets deletedAt and bumps the version', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Trash me', status: 'todo' })

    const res = await owner.delete(`/api/tasks/${task.id}`)
    const trashed = taskResponseSchema.parse(res.body).task
    expect(trashed.deletedAt).toEqual(expect.any(String))
    expect(trashed.archivedAt).toBeNull()
    expect(trashed.version).toBe(task.version + 1)
  })

  it('restore puts a trashed task back on the board at the top of its column', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Come back', status: 'in_progress' })
    await owner.delete(`/api/tasks/${task.id}`)
    await createTask(owner, { title: 'Newer', status: 'in_progress' })

    const res = await owner.post(`/api/tasks/${task.id}/restore`)
    expect(res.status).toBe(200)
    expect(taskResponseSchema.parse(res.body).task).toMatchObject({ deletedAt: null, archivedAt: null })

    expect(titlesIn(await viewOf(owner, 'board'))).toEqual(['Come back', 'Newer'])
    expect(titlesIn(await viewOf(owner, 'trash'))).toEqual([])
  })

  it('trashing an archived task keeps archivedAt, so restoring puts it back in the archive', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Archived then bin', status: 'todo' })
    await owner.post(`/api/tasks/${task.id}/archive`)
    await owner.delete(`/api/tasks/${task.id}`)

    const res = await owner.post(`/api/tasks/${task.id}/restore`)
    expect(taskResponseSchema.parse(res.body).task.archivedAt).toEqual(expect.any(String))
    expect(titlesIn(await viewOf(owner, 'archive'))).toEqual(['Archived then bin'])
    expect(titlesIn(await viewOf(owner, 'board'))).toEqual([])
  })

  it('restore fails with 404 for a task that is not in the trash', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Not trashed', status: 'todo' })

    const res = await owner.post(`/api/tasks/${task.id}/restore`)
    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
  })

  it('permanent delete removes a task that is in the trash', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Gone for good', status: 'todo' })
    await owner.delete(`/api/tasks/${task.id}`)

    const res = await owner.delete(`/api/tasks/${task.id}/permanent`)
    expect(res.status).toBe(204)
    expect(titlesIn(await viewOf(owner, 'trash'))).toEqual([])

    const again = await owner.post(`/api/tasks/${task.id}/restore`)
    expect(again.status).toBe(404)
  })

  it('permanent delete fails with 404 on a task that is not in the trash, and removes nothing', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Still active', status: 'todo' })

    const res = await owner.delete(`/api/tasks/${task.id}/permanent`)
    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
    expect(titlesIn(await viewOf(owner, 'board'))).toEqual(['Still active'])
  })

  it('permanent delete fails with 404 on an archived task', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Archived only', status: 'todo' })
    await owner.post(`/api/tasks/${task.id}/archive`)

    const res = await owner.delete(`/api/tasks/${task.id}/permanent`)
    expect(res.status).toBe(404)
    expect(titlesIn(await viewOf(owner, 'archive'))).toEqual(['Archived only'])
  })
})

describe('trashed tasks are invisible to ordinary actions', () => {
  it('PATCH, archive, unarchive, trash and move-style updates on a trashed task return 404', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'In bin', status: 'todo' })
    await owner.delete(`/api/tasks/${task.id}`)

    const patch = await owner.patch(`/api/tasks/${task.id}`).send({ version: task.version + 1, title: 'Edited' })
    expect(patch.status).toBe(404)
    expect((await owner.post(`/api/tasks/${task.id}/archive`)).status).toBe(404)
    expect((await owner.post(`/api/tasks/${task.id}/unarchive`)).status).toBe(404)
    expect((await owner.delete(`/api/tasks/${task.id}`)).status).toBe(404)
  })

  it('a trashed task stays unchanged after the rejected PATCH', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Untouched', status: 'todo' })
    await owner.delete(`/api/tasks/${task.id}`)
    await owner.patch(`/api/tasks/${task.id}`).send({ version: task.version + 1, title: 'Edited' })

    expect(titlesIn(await viewOf(owner, 'trash'))).toEqual(['Untouched'])
  })
})

describe('PATCH on an archived task', () => {
  it('still saves edits and keeps the task archived', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Before', status: 'todo' })
    const archived = taskResponseSchema.parse((await owner.post(`/api/tasks/${task.id}/archive`)).body).task

    const res = await owner.patch(`/api/tasks/${task.id}`).send({ version: archived.version, title: 'After' })
    expect(res.status).toBe(200)
    expect(taskResponseSchema.parse(res.body).task).toMatchObject({ title: 'After', archivedAt: archived.archivedAt })
    expect(titlesIn(await viewOf(owner, 'archive'))).toEqual(['After'])
  })

  it('a stale PATCH after archive is a conflict, so another tab never overwrites an archive', async () => {
    const owner = browserFor(harness.app)
    const task = await createTask(owner, { title: 'Stale', status: 'todo' })
    await owner.post(`/api/tasks/${task.id}/archive`)

    const res = await owner.patch(`/api/tasks/${task.id}`).send({ version: task.version, title: 'Late edit' })
    expect(res.status).toBe(409)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('CONFLICT')
  })
})

describe('owner isolation for archive and trash', () => {
  it('another owner gets 404 for every archive and trash action, and the task stays put', async () => {
    const alice = browserFor(harness.app)
    const bob = browserFor(harness.app)
    const task = await createTask(alice, { title: 'Alice only', status: 'done' })

    expect((await bob.post(`/api/tasks/${task.id}/archive`)).status).toBe(404)
    expect((await bob.post(`/api/tasks/${task.id}/unarchive`)).status).toBe(404)
    expect((await bob.delete(`/api/tasks/${task.id}`)).status).toBe(404)
    expect((await bob.post(`/api/tasks/${task.id}/restore`)).status).toBe(404)
    expect((await bob.delete(`/api/tasks/${task.id}/permanent`)).status).toBe(404)

    expect(titlesIn(await viewOf(alice, 'board'))).toEqual(['Alice only'])
    expect(await viewOf(bob, 'archive')).toEqual([])
    expect(await viewOf(bob, 'trash')).toEqual([])
  })

  it('archive-done only archives the caller\'s own done tasks', async () => {
    const alice = browserFor(harness.app)
    const bob = browserFor(harness.app)
    await createTask(alice, { title: 'alice done', status: 'done' })
    await createTask(bob, { title: 'bob done', status: 'done' })

    const res = await alice.post('/api/tasks/archive-done')
    expect(titlesIn(tasksResponseSchema.parse(res.body).tasks)).toEqual(['alice done'])
    expect(titlesIn(await viewOf(bob, 'board'))).toEqual(['bob done'])
  })

  it('returns 404 NOT_FOUND for a malformed id rather than an error', async () => {
    const res = await browserFor(harness.app).post('/api/tasks/not-an-id/archive')
    expect(res.status).toBe(404)
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND')
  })
})
