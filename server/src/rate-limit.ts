import { isIP } from 'node:net'
import type { Request, RequestHandler } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { rateLimited } from './errors'

export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000
export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 120
export const DEFAULT_RATE_LIMIT_MAX_WRITES = 30

export interface RateLimitOptions {
  windowMs?: number
  maxRequests?: number
  maxWrites?: number
}

const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Extracts the viewer IP from `CloudFront-Viewer-Address` (`<ip>:<port>`), falling back to
 * `req.ip` when running locally or in tests without CloudFront.
 */
export function extractViewerIp(req: Request): string {
  const header = req.headers['cloudfront-viewer-address']
  const raw = Array.isArray(header) ? header[0] : header
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    const bracketedMatch = /^\[([^\]]+)\](?::\d+)?$/.exec(trimmed)
    const candidate = bracketedMatch ? bracketedMatch[1]! : trimmed.replace(/:\d+$/, '')
    if (isIP(candidate) !== 0) {
      return ipKeyGenerator(candidate)
    }
  }
  const fallback = req.ip
  if (fallback && isIP(fallback) !== 0) {
    return ipKeyGenerator(fallback)
  }
  return 'unknown'
}

/**
 * In-memory per-Lambda-instance rate limiters ($0, zero external dependencies).
 * Applies a generous overall ceiling on `/api/*` and a stricter cap on state-changing writes.
 */
export function createRateLimiters(options: RateLimitOptions = {}): RequestHandler[] {
  const windowMs = options.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS
  const maxRequests = options.maxRequests ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS
  const maxWrites = options.maxWrites ?? DEFAULT_RATE_LIMIT_MAX_WRITES

  const common = {
    windowMs,
    standardHeaders: true,
    legacyHeaders: false,
    validate: {
      xForwardedForHeader: false,
      forwardedHeader: false,
      keyGeneratorIpFallback: false,
    },
    handler: (_req: Request, _res: unknown, next: (err?: unknown) => void) => {
      next(rateLimited())
    },
  } as const

  const overall = rateLimit({
    ...common,
    limit: maxRequests,
    keyGenerator: (req) => `api:${extractViewerIp(req)}`,
  })

  const writes = rateLimit({
    ...common,
    limit: maxWrites,
    skip: (req) => READ_ONLY_METHODS.has(req.method),
    keyGenerator: (req) => `write:${extractViewerIp(req)}`,
  })

  return [overall, writes]
}
