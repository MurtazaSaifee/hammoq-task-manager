import type { ErrorRequestHandler } from 'express'
import { AppError, malformedJson, payloadTooLarge } from './errors'

/**
 * The single place errors become HTTP responses (ADR-0005). Unexpected errors are logged in
 * full on the server and returned to the client as a generic INTERNAL message.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const appError = err instanceof AppError ? err : bodyParserError(err)
  if (appError) {
    res.status(appError.status).json({
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details !== undefined ? { details: appError.details } : {}),
      },
    })
    return
  }

  console.error('Unhandled error', err)
  res.status(500).json({
    error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' },
  })
}

/** Body-parser errors (malformed JSON, oversized body) carry an HTTP status and a `type`. */
function bodyParserError(err: unknown): AppError | undefined {
  if (!err || typeof err !== 'object' || !('type' in err) || typeof err.type !== 'string') return undefined
  if (err.type === 'entity.parse.failed') return malformedJson()
  if (err.type === 'entity.too.large') return payloadTooLarge()
  return undefined
}
