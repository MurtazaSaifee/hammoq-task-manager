import { Schema, type Connection, type Model, type Types } from 'mongoose'
import { STATUSES, TITLE_MAX_LENGTH, type Status } from '@task-manager/shared'

/** Persisted shape. ownerId is stored but never returned by the API. */
export interface TaskRecord {
  _id: Types.ObjectId
  ownerId: string
  title: string
  status: Status
  rank: string
  version: number
  createdAt: Date
  updatedAt: Date
  // Later tickets add: description, priority, dueDate, tags, subtasks, recurrence,
  // archivedAt, deletedAt. Board queries will filter on archivedAt/deletedAt once they exist.
}

const taskSchema = new Schema<TaskRecord>(
  {
    ownerId: { type: String, required: true },
    title: { type: String, required: true, maxlength: TITLE_MAX_LENGTH },
    status: { type: String, required: true, enum: STATUSES },
    rank: { type: String, required: true },
    version: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
)

// Every query is scoped by owner first; rank ordering is needed within an owner's column.
taskSchema.index({ ownerId: 1, status: 1, rank: 1 })

/** Returns the Task model bound to this connection (safe to call more than once). */
export function taskModel(connection: Connection): Model<TaskRecord> {
  return (connection.models.Task as Model<TaskRecord> | undefined) ?? connection.model<TaskRecord>('Task', taskSchema)
}
