import { createHash, timingSafeEqual } from 'node:crypto'
import type { RequestHandler } from 'express'
import { forbidden } from './errors'

/** The header CloudFront adds to every origin request (ADR-0006). Its value is a shared secret. */
export const ORIGIN_VERIFY_HEADER = 'x-origin-verify'

/**
 * True when the header value is the origin secret. Shared by the Express middleware and the Lambda
 * handler, which checks before it builds the app.
 *
 * Both values are hashed before comparing. Digests are always the same length, so timingSafeEqual
 * never leaks the secret's length or how many leading characters matched.
 */
export function originHeaderMatches(given: unknown, secret: string): boolean {
  return typeof given === 'string' && timingSafeEqual(digest(given), digest(secret))
}

/**
 * Rejects requests that did not come through CloudFront, so CloudFront's edge protections can't be
 * bypassed by calling the raw execute-api URL. When no secret is configured (local dev and tests)
 * the check is skipped.
 */
export function originVerify(secret: string | undefined): RequestHandler {
  if (secret === undefined) return (_req, _res, next) => next()

  return (req, _res, next) => {
    if (originHeaderMatches(req.headers[ORIGIN_VERIFY_HEADER], secret)) return next()
    next(forbidden())
  }
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}
