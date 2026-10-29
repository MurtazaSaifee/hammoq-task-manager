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

/**
 * The client's view is stale (ADR-0005): the task changed since it was read, or a neighbour it
 * named is no longer where it was.
 */
export function conflict(
  message = 'This task was changed in another tab. Reload it to see the latest version.',
): AppError {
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
