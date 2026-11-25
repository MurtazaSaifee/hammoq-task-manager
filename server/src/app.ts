import express, { type Express } from 'express'
import helmet from 'helmet'
import { errorHandler } from './error-handler'
import { notFound } from './errors'
import { requireJsonBody } from './json-only'
import { originVerify } from './origin-verify'
import { ownerCookie } from './owner'
import { createRateLimiters, type RateLimitOptions } from './rate-limit'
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
   * When undefined (local dev and tests) the origin check is skipped (ADR-0006).
   */
  originSecret?: string
  /**
   * Per-IP in-memory rate limits on /api/*. Enabled by default; tests pass false when making
   * hundreds of sequential writes from localhost.
   */
  rateLimit?: false | RateLimitOptions
  tasks: TaskService
}

/**
 * Builds the API. Helmet headers go on every response. Under /api the order is: origin verify,
 * per-IP rate limiting, JSON-only writes with a 16 KB body limit, owner cookie, routes, then the
 * error mapper. Requests failing origin verify or rate limiting never get an owner cookie.
 */
export function createApp(config: AppConfig): Express {
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet())

  const api = express.Router()
  api.use(originVerify(config.originSecret))
  if (config.rateLimit !== false) {
    api.use(createRateLimiters(config.rateLimit))
  }
  api.use(requireJsonBody())
  api.use(express.json({ limit: '16kb' }))
  api.use(ownerCookie(config.secureCookie ?? true))
  api.use(createTasksRouter(config.tasks))
  api.use((req, _res, next) => {
    next(notFound(`No API route for ${req.method} ${req.path}`))
  })

  app.use('/api', api)
  app.use(errorHandler)
  return app
}
