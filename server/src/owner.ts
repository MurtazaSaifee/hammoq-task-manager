import { randomBytes } from 'node:crypto'
import type { RequestHandler } from 'express'

/**
 * Owner identity (ADR-0002). The `owner` cookie holds a random 128-bit id, issued on the first
 * request that doesn't have a valid one. It is never read from the body or the URL.
 */
export const OWNER_COOKIE = 'owner'
export const OWNER_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000

const OWNER_ID_PATTERN = /^[0-9a-f]{32}$/

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ownerId?: string
    }
  }
}

export function ownerCookie(secure: boolean): RequestHandler {
  return (req, res, next) => {
    const existing = readCookie(req.headers.cookie, OWNER_COOKIE)
    if (existing && OWNER_ID_PATTERN.test(existing)) {
      req.ownerId = existing
    } else {
      const ownerId = randomBytes(16).toString('hex')
      res.cookie(OWNER_COOKIE, ownerId, {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        maxAge: OWNER_MAX_AGE_MS,
        path: '/',
      })
      req.ownerId = ownerId
    }
    next()
  }
}

/** Minimal Cookie-header lookup. Owner ids are hex, so no decoding is needed. */
function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return undefined
}
