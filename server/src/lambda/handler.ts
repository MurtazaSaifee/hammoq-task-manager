import type { Express } from 'express'
import serverlessHttp from 'serverless-http'

/** Builds the app once per cold start: loads secrets, connects to Mongo, calls createApp. */
export type AppFactory = () => Promise<Express>

export type LambdaHandler = (event: unknown, context: unknown) => Promise<unknown>

/**
 * Wraps the Express app for API Gateway (HTTP API, payload format 2.0). If the app cannot be
 * built (for example the Mongo URI parameter does not exist yet), every request gets the generic
 * 500 JSON instead of a crash, and the next request tries again. The static site is served by
 * S3, so it is unaffected.
 */
export function createLambdaHandler(buildApp: AppFactory): LambdaHandler {
  let ready: Promise<(event: unknown, context: unknown) => Promise<unknown>> | undefined

  function getHandler() {
    if (!ready) {
      ready = buildApp().then((app) => serverlessHttp(app) as (event: unknown, context: unknown) => Promise<unknown>)
      // A failed start must not be cached: clear it so the next request retries.
      ready.catch(() => {
        ready = undefined
      })
    }
    return ready
  }

  return async (event, context) => {
    try {
      const handler = await getHandler()
      return await handler(event, context)
    } catch (err) {
      console.error('Lambda could not start the API or handle the request', err)
      return internalErrorResponse()
    }
  }
}

function internalErrorResponse() {
  return {
    statusCode: 500,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' },
    }),
  }
}
