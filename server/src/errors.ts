import type { ErrorCode } from '@task-manager/shared'

/**
 * An error the client is meant to see: a status, a contract code and a message that is safe to show.
 * Anything that is not an AppError becomes a generic INTERNAL 500 (see error-handler.ts).
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

/** A task the owner cannot see or name: the same answer whether it is missing, trashed or someone else's. */
export function notFound(message = 'Task not found'): AppError {
  return new AppError(404, 'NOT_FOUND', message)
}

/**
 * The client's view is stale (ADR-0005): the task changed since it was read, or a neighbour it
 * named is no longer where it was.
 */
export function conflict(
  message = 'This task was changed in another tab. Reload it to see the latest version.',
): AppError {
  return new AppError(409, 'CONFLICT', message)
}

/** A request body that is not valid JSON (body-parser). */
export function malformedJson(message = 'Request body must be valid JSON'): AppError {
  return new AppError(400, 'VALIDATION_ERROR', message)
}

/** A request body over the 16 KB limit (ADR-0005), answered before any handler runs. */
export function payloadTooLarge(message = 'Request body is too large'): AppError {
  return new AppError(413, 'PAYLOAD_TOO_LARGE', message)
}

/** ADR-0006 origin lock: the request did not come through CloudFront. Says nothing about why. */
export function forbidden(message = 'Forbidden'): AppError {
  return new AppError(403, 'FORBIDDEN', message)
}

/** Per-IP rate limit exceeded on /api/*. */
export function rateLimited(message = 'Too many requests. Please slow down and try again.'): AppError {
  return new AppError(429, 'RATE_LIMITED', message)
}

/** Writes that carry a body must be JSON (ticket 07). Reported before the body is read. */
export function unsupportedMediaType(
  message = 'Requests that change data must use Content-Type: application/json',
): AppError {
  return new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', message)
}

/**
 * The owner already has the most active tasks (ADR-0005). The message says what to do, since the
 * user can only make room by archiving.
 */
export function taskLimitReached(limit: number): AppError {
  return new AppError(
    422,
    'TASK_LIMIT_REACHED',
    `You already have ${limit} active tasks, which is the most the board can hold. Archive some tasks to make room.`,
  )
}

export interface IssueLike {
  path: PropertyKey[]
  message: string
}

/** Turns Zod issues into `details` entries that name the field: `{ path, message }`. */
export function validationError(issues: IssueLike[], message = 'Some fields are invalid'): AppError {
  const details = issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }))
  return new AppError(400, 'VALIDATION_ERROR', message, details)
}
