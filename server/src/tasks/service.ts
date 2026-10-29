import type { Connection } from 'mongoose'
import {
  STATUSES,
  rankAtTop,
  taskDraftSchema,
  taskToDraft,
  type ParsedTaskDraft,
  type ParsedTaskPatch,
  type Status,
  type Task,
} from '@task-manager/shared'
import { conflict, notFound, validationError } from '../errors'
import { taskModel, type TaskRecord } from './model'

/**
 * The task service owns every persistence rule: owner scoping, board order, ranking, versions.
 * Routes call it; nothing else touches the Task model. Later tickets add archive, trash, moves,
 * recurrence and the active-task cap here.
 */
export interface TaskService {
  listBoard(ownerId: string): Promise<Task[]>
  create(ownerId: string, draft: ParsedTaskDraft): Promise<Task>
  update(ownerId: string, id: string, patch: ParsedTaskPatch): Promise<Task>
}

/** Board tasks are neither archived nor deleted. Missing fields count as null, so old documents match. */
const ACTIVE = { archivedAt: null, deletedAt: null } as const

/** A Mongo ObjectId in hex. Anything else can't name a task, so it is simply not found. */
const OBJECT_ID = /^[0-9a-f]{24}$/i

export function createTaskService(connection: Connection): TaskService {
  const Task = taskModel(connection)

  /** Rank for a task placed at the top of a status column (lowest rank among active tasks). */
  async function rankAtTopOf(ownerId: string, status: Status): Promise<string> {
    const top = await Task.findOne({ ownerId, status, ...ACTIVE }).sort({ rank: 1 }).lean<TaskRecord>()
    return rankAtTop(top?.rank ?? null)
  }

  return {
    async listBoard(ownerId) {
      const records = await Task.find({ ownerId, ...ACTIVE }).lean<TaskRecord[]>()
      // Board order is column order, then rank. Plain string comparison on rank.
      const columnIndex = (status: string) => STATUSES.indexOf(status as (typeof STATUSES)[number])
      records.sort((a, b) => columnIndex(a.status) - columnIndex(b.status) || compareRanks(a.rank, b.rank))
      return records.map(toTask)
    },

    async create(ownerId, draft) {
      const record = await Task.create({
        ownerId,
        ...draft,
        rank: await rankAtTopOf(ownerId, draft.status),
        version: 0,
      })
      return toTask(record.toObject())
    },

    async update(ownerId, id, patch) {
      if (!OBJECT_ID.test(id)) throw notFound()

      const current = await Task.findOne({ _id: id, ownerId }).lean<TaskRecord>()
      if (!current) throw notFound()

      // Merge the changes into the stored draft, then check the whole result. Rules that span
      // fields (recurrence needs a due date) are therefore enforced on partial updates too.
      const { version, ...changes } = patch
      const merged = taskDraftSchema.safeParse({ ...taskToDraft(toTask(current)), ...changes })
      if (!merged.success) throw validationError(merged.error.issues)
      const next = merged.data

      // A status change puts the task at the top of its new column. Other edits keep the rank.
      const rank =
        next.status === current.status ? current.rank : await rankAtTopOf(ownerId, next.status)

      // Compare-and-set on the version the client read. Missing match plus existing task is a conflict.
      const updated = await Task.findOneAndUpdate(
        { _id: id, ownerId, version },
        { $set: { ...next, rank }, $inc: { version: 1 } },
        { new: true },
      ).lean<TaskRecord>()

      if (!updated) {
        const stillExists = await Task.exists({ _id: id, ownerId })
        throw stillExists ? conflict() : notFound()
      }
      return toTask(updated)
    },
  }
}

function compareRanks(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function toTask(record: TaskRecord): Task {
  return {
    id: record._id.toString(),
    title: record.title,
    description: record.description,
    status: record.status,
    priority: record.priority,
    dueDate: record.dueDate,
    tags: [...record.tags],
    subtasks: record.subtasks.map((item) => ({ id: item.id, title: item.title, done: item.done })),
    recurrence: record.recurrence ? { frequency: record.recurrence.frequency, interval: record.recurrence.interval } : null,
    rank: record.rank,
    version: record.version,
    archivedAt: record.archivedAt ? record.archivedAt.toISOString() : null,
    deletedAt: record.deletedAt ? record.deletedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  }
}
