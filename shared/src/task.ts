import { z } from 'zod'
import { normalizeTag } from './tag'

/** Columns in board order: left to right. The API sorts by this order, then by rank. */
export const STATUSES = ['todo', 'in_progress', 'done'] as const
export const statusSchema = z.enum(STATUSES)
export type Status = z.infer<typeof statusSchema>

export const PRIORITIES = ['low', 'medium', 'high'] as const
export const prioritySchema = z.enum(PRIORITIES)
export type Priority = z.infer<typeof prioritySchema>

export const FREQUENCIES = ['daily', 'weekly', 'monthly'] as const

/** The views GET /api/tasks?view= understands (ADR-0004). Board is the default. */
export const TASK_VIEWS = ['board', 'archive', 'trash'] as const
export const taskViewSchema = z.enum(TASK_VIEWS)
export type TaskView = z.infer<typeof taskViewSchema>

// ADR-0003 limits. Exported so the client can show them and tests can name them.
export const TITLE_MAX_LENGTH = 200
export const DESCRIPTION_MAX_LENGTH = 2000
export const TAGS_MAX_COUNT = 10
export const TAG_MAX_LENGTH = 30
export const CHECKLIST_MAX_ITEMS = 50
export const CHECKLIST_TITLE_MAX_LENGTH = 200
export const CHECKLIST_ID_MAX_LENGTH = 64
export const RECURRENCE_MAX_INTERVAL = 365
/** ADR-0005: the most active (board) tasks one owner can hold. Archived and trashed tasks don't count. */
export const ACTIVE_TASK_LIMIT = 500

const titleSchema = z
  .string()
  .trim()
  .min(1, 'Title is required')
  .max(TITLE_MAX_LENGTH, `Title must be ${TITLE_MAX_LENGTH} characters or fewer`)

const descriptionSchema = z
  .string()
  .max(DESCRIPTION_MAX_LENGTH, `Notes must be ${DESCRIPTION_MAX_LENGTH} characters or fewer`)

/** Date-only (ADR-0003). z.iso.date also rejects impossible calendar days such as 2026-02-30. */
const dueDateSchema = z.iso.date('Due date must be a date in the form YYYY-MM-DD')

const tagSchema = z
  .string()
  .transform(normalizeTag)
  .pipe(
    z
      .string()
      .min(1, 'Tags cannot be empty')
      .max(TAG_MAX_LENGTH, `Tags must be ${TAG_MAX_LENGTH} characters or fewer`),
  )

/** Tags are normalised, then duplicates are dropped, keeping the first occurrence. */
const tagsSchema = z
  .array(tagSchema)
  .max(TAGS_MAX_COUNT, `A task can have at most ${TAGS_MAX_COUNT} tags`)
  .transform((tags) => [...new Set(tags)])

export const checklistItemSchema = z.strictObject({
  id: z.string().min(1).max(CHECKLIST_ID_MAX_LENGTH),
  title: z
    .string()
    .trim()
    .min(1, 'Checklist items cannot be empty')
    .max(CHECKLIST_TITLE_MAX_LENGTH, `Checklist items must be ${CHECKLIST_TITLE_MAX_LENGTH} characters or fewer`),
  done: z.boolean(),
})
export type ChecklistItem = z.infer<typeof checklistItemSchema>

const subtasksSchema = z
  .array(checklistItemSchema)
  .max(CHECKLIST_MAX_ITEMS, `A checklist can have at most ${CHECKLIST_MAX_ITEMS} items`)

export const recurrenceSchema = z.strictObject({
  frequency: z.enum(FREQUENCIES),
  interval: z
    .number()
    .int('Repeat interval must be a whole number')
    .min(1, 'Repeat interval must be at least 1')
    .max(RECURRENCE_MAX_INTERVAL, `Repeat interval must be ${RECURRENCE_MAX_INTERVAL} or less`),
})
export type Recurrence = z.infer<typeof recurrenceSchema>

/** ADR-0003: a recurring task needs a due date, so the next occurrence is always well defined. */
function requireDueDateForRecurrence(
  draft: { dueDate: string | null; recurrence: Recurrence | null },
  ctx: z.RefinementCtx,
) {
  if (draft.recurrence && !draft.dueDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['recurrence'],
      message: 'Repeating needs a due date',
      input: draft.recurrence,
    })
  }
}

/**
 * What a client may create a task with. Strict: unknown keys (ownerId, rank, version, id, the
 * timestamps, archivedAt, deletedAt) are rejected, so clients can never set fields the server owns.
 */
export const taskDraftSchema = z
  .strictObject({
    title: titleSchema,
    description: descriptionSchema.default(''),
    status: statusSchema.default('todo'),
    priority: prioritySchema.default('medium'),
    dueDate: dueDateSchema.nullable().default(null),
    tags: tagsSchema.default([]),
    subtasks: subtasksSchema.default([]),
    recurrence: recurrenceSchema.nullable().default(null),
  })
  .superRefine(requireDueDateForRecurrence)
export type TaskDraft = z.input<typeof taskDraftSchema>
export type ParsedTaskDraft = z.output<typeof taskDraftSchema>

/**
 * What a client may change on an existing task: any subset of the draft fields, plus the
 * `version` it read. The merged result is checked with taskDraftSchema, so rules that span
 * fields (recurrence needs a due date) still hold after a partial update.
 */
export const taskPatchSchema = z
  .strictObject({
    title: titleSchema,
    description: descriptionSchema,
    status: statusSchema,
    priority: prioritySchema,
    dueDate: dueDateSchema.nullable(),
    tags: tagsSchema,
    subtasks: subtasksSchema,
    recurrence: recurrenceSchema.nullable(),
  })
  .partial()
  .extend({ version: z.number().int().nonnegative() })
export type TaskPatch = z.input<typeof taskPatchSchema>
export type ParsedTaskPatch = z.output<typeof taskPatchSchema>

/** A task as the API returns it. ownerId is never included. */
export const taskSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  status: statusSchema,
  priority: prioritySchema,
  dueDate: dueDateSchema.nullable(),
  tags: z.array(z.string()),
  subtasks: z.array(checklistItemSchema),
  recurrence: recurrenceSchema.nullable(),
  rank: z.string(),
  version: z.number().int().nonnegative(),
  archivedAt: z.iso.datetime().nullable(),
  deletedAt: z.iso.datetime().nullable(),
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

/** The editable part of a task, in the shape a draft or patch takes. */
export function taskToDraft(task: Task): ParsedTaskDraft {
  return {
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    tags: [...task.tags],
    subtasks: task.subtasks.map((item) => ({ ...item })),
    recurrence: task.recurrence ? { ...task.recurrence } : null,
  }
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

/** A PATCH answer. `spawned` is set only when the save completed a recurring task (ticket 04). */
export const taskUpdateResponseSchema = taskMoveResponseSchema
export type TaskUpdateResponse = TaskMoveResponse

/** ADR-0005 error contract. */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CONFLICT',
  'TASK_LIMIT_REACHED',
  'FORBIDDEN',
  'RATE_LIMITED',
  'UNSUPPORTED_MEDIA_TYPE',
  'PAYLOAD_TOO_LARGE',
  'INTERNAL',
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
