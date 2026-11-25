import { Schema, type Connection, type Model, type Types } from 'mongoose'
import {
  FREQUENCIES,
  PRIORITIES,
  STATUSES,
  TITLE_MAX_LENGTH,
  type ChecklistItem,
  type Priority,
  type Recurrence,
  type Status,
} from '@task-manager/shared'

/** Persisted shape. ownerId is stored but never returned by the API. */
export interface TaskRecord {
  _id: Types.ObjectId
  ownerId: string
  title: string
  description: string
  status: Status
  priority: Priority
  dueDate: string | null
  tags: string[]
  subtasks: ChecklistItem[]
  recurrence: Recurrence | null
  rank: string
  version: number
  archivedAt: Date | null
  deletedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

const checklistItemSchema = new Schema<ChecklistItem>(
  {
    id: { type: String, required: true },
    title: { type: String, required: true },
    done: { type: Boolean, required: true, default: false },
  },
  { _id: false },
)

const recurrenceSchema = new Schema<Recurrence>(
  {
    frequency: { type: String, enum: FREQUENCIES, required: true },
    interval: { type: Number, required: true },
  },
  { _id: false },
)

const taskSchema = new Schema<TaskRecord>(
  {
    ownerId: { type: String, required: true },
    title: { type: String, required: true, maxlength: TITLE_MAX_LENGTH },
    description: { type: String, default: '' },
    status: { type: String, required: true, enum: STATUSES },
    priority: { type: String, enum: PRIORITIES, default: 'medium' },
    dueDate: { type: String, default: null },
    tags: { type: [String], default: [] },
    subtasks: { type: [checklistItemSchema], default: [] },
    recurrence: { type: recurrenceSchema, default: null },
    rank: { type: String, required: true },
    version: { type: Number, required: true, default: 0 },
    archivedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
)

/** Anonymous demo tasks expire 30 days after their last update so Atlas M0 storage stays bounded. */
export const TASK_TTL_SECONDS = 30 * 24 * 60 * 60

// Every view query filters by owner and the view's deletedAt/archivedAt, then reads a column in rank
// order (spec: tasks collection).
taskSchema.index({ ownerId: 1, deletedAt: 1, archivedAt: 1, status: 1, rank: 1 })
taskSchema.index({ updatedAt: 1 }, { expireAfterSeconds: TASK_TTL_SECONDS })

/** Returns the Task model bound to this connection (safe to call more than once). */
export function taskModel(connection: Connection): Model<TaskRecord> {
  return (connection.models.Task as Model<TaskRecord> | undefined) ?? connection.model<TaskRecord>('Task', taskSchema)
}
