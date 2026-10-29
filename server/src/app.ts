import express, { type Express } from 'express'
import { errorHandler } from './error-handler'
import { notFound } from './errors'
import { ownerCookie } from './owner'
import { createTasksRouter } from './routes/tasks'
import type { TaskService } from './tasks/service'

export interface AppConfig {
  /**
   * Sets the Secure flag on the owner cookie. Defaults to true; local dev and tests pass false
   * because they run over plain HTTP.
   */
  secureCookie?: boolean
  /**
   * Value of the X-Origin-Verify header that CloudFront adds. Loaded from SSM in the Lambda.
   * Unused until ticket 07 adds the origin-verify middleware.
   */
  originSecret?: string
  tasks: TaskService
}

/**
 * Builds the API. Mounted under /api: owner cookie, JSON-only body parsing with a size limit,
 * routes, then the error mapper. Ticket 07 adds origin verification and rate limits here.
 */
export function createApp(config: AppConfig): Express {
  const app = express()
  app.disable('x-powered-by')

  const api = express.Router()
  api.use(ownerCookie(config.secureCookie ?? true))
  api.use(express.json({ limit: '16kb' }))
  api.use(createTasksRouter(config.tasks))
  api.use((req, _res, next) => {
    next(notFound(`No API route for ${req.method} ${req.path}`))
  })

  app.use('/api', api)
  app.use(errorHandler)
  return app
}
