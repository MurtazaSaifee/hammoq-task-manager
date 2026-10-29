import { Router } from 'express'
import { taskDraftSchema, taskMoveSchema, type Task } from '@task-manager/shared'
import { z } from 'zod'
import { validationError } from '../errors'
import type { TaskService } from '../tasks/service'

/** Views the API knows. Ticket 05 adds 'archive' and 'trash'. */
const viewSchema = z.enum(['board']).default('board')

export function createTasksRouter(tasks: TaskService): Router {
  const router = Router()

  router.get('/tasks', async (req, res) => {
    const view = viewSchema.safeParse(req.query.view)
    if (!view.success) throw validationError(view.error.issues, 'Unknown view')

    const list: Task[] = await tasks.listBoard(req.ownerId!)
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

  return router
}
