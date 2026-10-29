import type { Express } from 'express'
import serverlessHttp from 'serverless-http'
import { ORIGIN_VERIFY_HEADER, originHeaderMatches } from '../origin-verify'
import { forbidden } from '../errors'

export interface LambdaDependencies {
  /**
   * Reads the origin secret. Cheap, so it runs first on every cold start and is cached once it
   * succeeds. A failure is not cached, so the next request tries again.
   */
  loadOriginSecret: () => Promise<string>
  /**
   * Builds the app (connects to Mongo). Runs once per cold start, and only for requests that
   * passed the origin check, so the raw execute-api URL never triggers a database connection.
   */
  buildApp: (originSecret: string) => Promise<Express>
}

export type LambdaHandler = (event: unknown, context: unknown) => Promise<unknown>

type ServerlessHandler = (event: unknown, context: unknown) => Promise<unknown>

/**
 * Wraps the Express app for API Gateway (HTTP API, payload format 2.0).
 *
 * Order per request: load the origin secret, check the X-Origin-Verify header (403 FORBIDDEN if it
 * is wrong), then build the app if needed and hand the request to it. If the origin secret or the
 * app cannot be loaded, every request gets the generic 500 JSON instead of a crash, and the next
 * request tries again. The static site is served by S3, so it is unaffected.
 */
export function createLambdaHandler(deps: LambdaDependencies): LambdaHandler {
  let secret: Promise<string> | undefined
  let ready: Promise<ServerlessHandler> | undefined

  function getOriginSecret(): Promise<string> {
    if (!secret) {
      secret = deps.loadOriginSecret()
      secret.catch(() => {
        secret = undefined
      })
    }
    return secret
  }

  function getHandler(originSecret: string): Promise<ServerlessHandler> {
    if (!ready) {
      ready = deps.buildApp(originSecret).then((app) => serverlessHttp(app) as ServerlessHandler)
      // A failed start must not be cached: clear it so the next request retries.
      ready.catch(() => {
        ready = undefined
      })
    }
    return ready
  }

  return async (event, context) => {
    try {
      const originSecret = await getOriginSecret()
      if (!originHeaderMatches(originHeader(event), originSecret)) return errorResponse(forbidden())

      const handler = await getHandler(originSecret)
      return await handler(event, context)
    } catch (err) {
      console.error('Lambda could not start the API or handle the request', err)
      return errorResponse(internalError())
    }
  }
}

/** API Gateway lower-cases header names in the event, but match regardless of case to be safe. */
function originHeader(event: unknown): unknown {
  const headers = (event as { headers?: unknown } | null | undefined)?.headers
  if (!headers || typeof headers !== 'object') return undefined
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === ORIGIN_VERIFY_HEADER) return value
  }
  return undefined
}

function internalError() {
  return { status: 500, code: 'INTERNAL', message: 'Something went wrong. Please try again.' } as const
}

/** The same JSON error body the Express error mapper writes (ADR-0005). */
function errorResponse(error: { status: number; code: string; message: string }) {
  return {
    statusCode: error.status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ error: { code: error.code, message: error.message } }),
  }
}
