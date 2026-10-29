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

export function notFound(message = 'Not found'): AppError {
  return new AppError(404, 'NOT_FOUND', message)
}

/** The request was based on a stale view: a version or neighbour no longer matches the database. */
export function conflict(message: string): AppError {
  return new AppError(409, 'CONFLICT', message)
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
