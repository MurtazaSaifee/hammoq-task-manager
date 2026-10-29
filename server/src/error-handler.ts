import type { ErrorRequestHandler } from 'express'
import { AppError } from './errors'

/**
 * The single place errors become HTTP responses (ADR-0005). Unexpected errors are logged in
 * full on the server and returned to the client as a generic INTERNAL message.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    })
    return
  }

  // Body-parser errors (malformed JSON, oversized body) carry an HTTP status and a `type`.
  const parseError = toBodyParserError(err)
  if (parseError) {
    res.status(parseError.status).json({ error: parseError.body })
    return
  }

  console.error('Unhandled error', err)
  res.status(500).json({
    error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' },
  })
}

function toBodyParserError(err: unknown) {
  if (!err || typeof err !== 'object' || !('type' in err) || typeof err.type !== 'string') return undefined
  if (err.type === 'entity.parse.failed') {
    return {
      status: 400,
      body: { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON' },
    }
  }
  if (err.type === 'entity.too.large') {
    return {
      status: 413,
      body: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' },
    }
  }
  return undefined
}
