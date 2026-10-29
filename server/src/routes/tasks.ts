import { Router } from 'express'
import { z } from 'zod'
import { taskDraftSchema, taskMoveSchema, taskPatchSchema, taskViewSchema, type Task } from '@task-manager/shared'
import { validationError } from '../errors'
import type { TaskService } from '../tasks/service'

/** Strict like the bodies: an unknown key such as view[$ne] is refused, not ignored. */
const listQuerySchema = z.strictObject({ view: taskViewSchema.default('board') })

const VIEW_LISTS = {
  board: (tasks: TaskService, ownerId: string) => tasks.listBoard(ownerId),
  archive: (tasks: TaskService, ownerId: string) => tasks.listArchive(ownerId),
  trash: (tasks: TaskService, ownerId: string) => tasks.listTrash(ownerId),
} as const

export function createTasksRouter(tasks: TaskService): Router {
  const router = Router()

  router.get('/tasks', async (req, res) => {
    const query = listQuerySchema.safeParse(req.query)
    if (!query.success) throw validationError(query.error.issues, 'Invalid list request')

    const list: Task[] = await VIEW_LISTS[query.data.view](tasks, req.ownerId!)
    res.json({ tasks: list })
  })

  router.post('/tasks', async (req, res) => {
    const draft = taskDraftSchema.safeParse(req.body)
    if (!draft.success) throw validationError(draft.error.issues)

    const task = await tasks.create(req.ownerId!, draft.data)
    res.status(201).json({ task })
  })

  router.post('/tasks/:id/move', async (req, res) => {
    const move = taskMoveSchema.safeParse(req.body)
    if (!move.success) throw validationError(move.error.issues)

    res.json(await tasks.move(req.ownerId!, req.params.id, move.data))
  })

  router.patch('/tasks/:id', async (req, res) => {
    const patch = taskPatchSchema.safeParse(req.body)
    if (!patch.success) throw validationError(patch.error.issues)

    const task = await tasks.update(req.ownerId!, req.params.id, patch.data)
    res.json({ task })
  })

  router.post('/tasks/archive-done', async (req, res) => {
    const archived = await tasks.archiveDone(req.ownerId!)
    res.json({ tasks: archived })
  })

  router.post('/tasks/:id/archive', async (req, res) => {
    const task = await tasks.archive(req.ownerId!, req.params.id)
    res.json({ task })
  })

  router.post('/tasks/:id/unarchive', async (req, res) => {
    const task = await tasks.unarchive(req.ownerId!, req.params.id)
    res.json({ task })
  })

  router.delete('/tasks/:id', async (req, res) => {
    const task = await tasks.trash(req.ownerId!, req.params.id)
    res.json({ task })
  })

  router.post('/tasks/:id/restore', async (req, res) => {
    const task = await tasks.restore(req.ownerId!, req.params.id)
    res.json({ task })
  })

  router.delete('/tasks/:id/permanent', async (req, res) => {
    await tasks.deleteForever(req.ownerId!, req.params.id)
    res.status(204).end()
  })

  return router
}
