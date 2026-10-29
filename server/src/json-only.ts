import type { IncomingHttpHeaders } from 'node:http'
import type { RequestHandler } from 'express'
import { unsupportedMediaType } from './errors'

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Writes that carry a body must be JSON (ticket 07). Bodiless writes such as archive or delete send
 * no Content-Type, so they pass: there is nothing to misread. Reads are not checked.
 */
export function requireJsonBody(): RequestHandler {
  return (req, _res, next) => {
    if (WRITE_METHODS.has(req.method) && hasBody(req.headers) && !req.is('application/json')) {
      next(unsupportedMediaType())
      return
    }
    next()
  }
}

function hasBody(headers: IncomingHttpHeaders): boolean {
  if (headers['transfer-encoding'] !== undefined) return true
  const length = headers['content-length']
  return length !== undefined && length !== '0'
}
