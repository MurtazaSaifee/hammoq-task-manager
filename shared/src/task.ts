import { z } from 'zod'

/** Columns in board order: left to right. The API sorts by this order, then by rank. */
export const STATUSES = ['todo', 'in_progress', 'done'] as const
export const statusSchema = z.enum(STATUSES)
export type Status = z.infer<typeof statusSchema>

export const TITLE_MAX_LENGTH = 200

/**
 * What a client may send to create a task. Strict: unknown keys (ownerId, rank, version, ...)
 * are rejected, so clients can never set fields the server owns.
 */
export const taskDraftSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1, 'Title is required')
    .max(TITLE_MAX_LENGTH, `Title must be ${TITLE_MAX_LENGTH} characters or fewer`),
  status: statusSchema.default('todo'),
})
export type TaskDraft = z.input<typeof taskDraftSchema>
export type ParsedTaskDraft = z.output<typeof taskDraftSchema>

/** A task as the API returns it. ownerId is never included. */
export const taskSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: statusSchema,
  rank: z.string(),
  version: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type Task = z.infer<typeof taskSchema>

/**
 * Board order: column (To do, In progress, Done), then rank, then id. Plain string comparison on
 * rank. The id breaks ties, so a board with racing creates still has one stable order.
 */
export function compareBoardOrder(
  a: { status: Status; rank: string; id: string },
  b: { status: Status; rank: string; id: string },
): number {
  return (
    STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) ||
    compareStrings(a.rank, b.rank) ||
    compareStrings(a.id, b.id)
  )
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export const tasksResponseSchema = z.object({ tasks: z.array(taskSchema) })
export const taskResponseSchema = z.object({ task: taskSchema })

/**
 * What a client sends to move a task: the version it last saw, the target column, and the tasks
 * that will sit either side of it (null at the top or bottom). Strict, like taskDraftSchema:
 * clients never send a rank, the server computes it from the neighbours.
 */
export const taskMoveSchema = z.strictObject({
  version: z.number().int().nonnegative(),
  status: statusSchema,
  prevId: z.string().min(1).nullable(),
  nextId: z.string().min(1).nullable(),
})
export type TaskMove = z.input<typeof taskMoveSchema>
export type ParsedTaskMove = z.output<typeof taskMoveSchema>

/** `spawned` is set only when the move created a recurring occurrence (ticket 04). */
export const taskMoveResponseSchema = z.object({
  task: taskSchema,
  spawned: taskSchema.optional(),
})
export type TaskMoveResponse = z.infer<typeof taskMoveResponseSchema>

/** ADR-0005 error contract. */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CONFLICT',
  'INTERNAL',
  'PAYLOAD_TOO_LARGE',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
})
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>
