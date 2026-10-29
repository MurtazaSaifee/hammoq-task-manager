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
 * The task service owns every persistence rule: owner scoping, views, board order, ranking,
 * versions and the archive/trash lifecycle. Routes call it; nothing else touches the Task model.
 * Later tickets add moves, recurrence and the active-task cap here.
 */
export interface TaskService {
  listBoard(ownerId: string): Promise<Task[]>
  listArchive(ownerId: string): Promise<Task[]>
  listTrash(ownerId: string): Promise<Task[]>
  create(ownerId: string, draft: ParsedTaskDraft): Promise<Task>
  update(ownerId: string, id: string, patch: ParsedTaskPatch): Promise<Task>
  archive(ownerId: string, id: string): Promise<Task>
  unarchive(ownerId: string, id: string): Promise<Task>
  /** Archives every done task on the board. Returns the tasks archived, in board order. */
  archiveDone(ownerId: string): Promise<Task[]>
  /** Moves a task to the Trash. It keeps archivedAt, so restoring returns it to the Archive. */
  trash(ownerId: string, id: string): Promise<Task>
  restore(ownerId: string, id: string): Promise<Task>
  /** Removes a task for good. Only a task in the Trash can be deleted this way. */
  deleteForever(ownerId: string, id: string): Promise<void>
}

/** Which tasks each view shows (ADR-0004). Missing fields count as null, so old documents match. */
const VIEW_FILTER = {
  board: { archivedAt: null, deletedAt: null },
  archive: { archivedAt: { $ne: null }, deletedAt: null },
  trash: { deletedAt: { $ne: null } },
} as const

/** Tasks outside the Trash: the only ones ordinary actions can reach. */
const NOT_TRASHED = { deletedAt: null } as const

/** A Mongo ObjectId in hex. Anything else can't name a task, so it is simply not found. */
const OBJECT_ID = /^[0-9a-f]{24}$/i

export function createTaskService(connection: Connection): TaskService {
  const Task = taskModel(connection)

  /** Rank for a task placed at the top of a status column (lowest rank among board tasks). */
  async function rankAtTopOf(ownerId: string, status: Status): Promise<string> {
    const top = await Task.findOne({ ownerId, status, ...VIEW_FILTER.board }).sort({ rank: 1 }).lean<TaskRecord>()
    return rankAtTop(top?.rank ?? null)
  }

  /** One owned task, or NOT_FOUND. Ownership is enforced here, never by the route. */
  async function loadOwned(ownerId: string, id: string): Promise<TaskRecord> {
    if (!OBJECT_ID.test(id)) throw notFound()
    const record = await Task.findOne({ _id: id, ownerId }).lean<TaskRecord>()
    if (!record) throw notFound()
    return record
  }

  /**
   * Applies a state change to one owned task if it is still in the state `from` requires, and
   * bumps the version so a stale tab's copy fails its next PATCH with a conflict (ADR-0005).
   * A task that changed under us no longer matches, so it is reported as not found.
   */
  async function transition(
    ownerId: string,
    id: string,
    from: Record<string, unknown>,
    set: Record<string, unknown>,
  ): Promise<Task> {
    const updated = await Task.findOneAndUpdate(
      { _id: id, ownerId, ...from },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: 'after' },
    ).lean<TaskRecord>()
    if (!updated) throw notFound()
    return toTask(updated)
  }

  /** Lists one view, in board order: column first, then rank (plain string comparison). */
  async function listView(ownerId: string, view: keyof typeof VIEW_FILTER): Promise<Task[]> {
    const records = await Task.find({ ownerId, ...VIEW_FILTER[view] }).lean<TaskRecord[]>()
    const columnIndex = (status: string) => STATUSES.indexOf(status as (typeof STATUSES)[number])
    records.sort((a, b) => columnIndex(a.status) - columnIndex(b.status) || compareRanks(a.rank, b.rank))
    return records.map(toTask)
  }

  return {
    listBoard(ownerId) {
      return listView(ownerId, 'board')
    },

    listArchive(ownerId) {
      return listView(ownerId, 'archive')
    },

    listTrash(ownerId) {
      return listView(ownerId, 'trash')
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

      // A trashed task is not reachable by ordinary edits (only restore or permanent delete).
      const current = await Task.findOne({ _id: id, ownerId, ...NOT_TRASHED }).lean<TaskRecord>()
      if (!current) throw notFound()

      // Merge the changes into the stored draft, then check the whole result. Rules that span
      // fields (recurrence needs a due date) are therefore enforced on partial updates too.
      const { version, ...changes } = patch
      const merged = taskDraftSchema.safeParse({ ...taskToDraft(toTask(current)), ...changes })
      if (!merged.success) throw validationError(merged.error.issues)
      const next = merged.data

      // A status change puts the task at the top of its new column. Other edits keep the rank.
      // archivedAt is not part of the draft, so an edit never changes whether a task is archived.
      const rank =
        next.status === current.status ? current.rank : await rankAtTopOf(ownerId, next.status)

      // Compare-and-set on the version the client read. Missing match plus existing task is a conflict.
      const updated = await Task.findOneAndUpdate(
        { _id: id, ownerId, version, ...NOT_TRASHED },
        { $set: { ...next, rank }, $inc: { version: 1 } },
        { returnDocument: 'after' },
      ).lean<TaskRecord>()

      if (!updated) {
        const stillExists = await Task.exists({ _id: id, ownerId, ...NOT_TRASHED })
        throw stillExists ? conflict() : notFound()
      }
      return toTask(updated)
    },

    async archive(ownerId, id) {
      const current = await loadOwned(ownerId, id)
      if (current.deletedAt) throw notFound()
      if (current.archivedAt) return toTask(current) // already archived: nothing to change
      return transition(ownerId, id, { ...NOT_TRASHED, archivedAt: null }, { archivedAt: new Date() })
    },

    async unarchive(ownerId, id) {
      const current = await loadOwned(ownerId, id)
      if (current.deletedAt) throw notFound()
      if (!current.archivedAt) return toTask(current) // not archived: nothing to change
      const rank = await rankAtTopOf(ownerId, current.status)
      return transition(
        ownerId,
        id,
        { ...NOT_TRASHED, archivedAt: { $ne: null } },
        { archivedAt: null, rank },
      )
    },

    async archiveDone(ownerId) {
      const done = await Task.find({ ownerId, status: 'done', ...VIEW_FILTER.board }).lean<TaskRecord[]>()
      if (done.length === 0) return []
      const ids = done.map((record) => record._id)

      await Task.updateMany(
        { _id: { $in: ids }, ownerId, ...VIEW_FILTER.board },
        { $set: { archivedAt: new Date() }, $inc: { version: 1 } },
      )
      const archived = await Task.find({
        _id: { $in: ids },
        ownerId,
        ...VIEW_FILTER.archive,
      }).lean<TaskRecord[]>()
      archived.sort((a, b) => compareRanks(a.rank, b.rank))
      return archived.map(toTask)
    },

    async trash(ownerId, id) {
      const current = await loadOwned(ownerId, id)
      if (current.deletedAt) throw notFound()
      return transition(ownerId, id, NOT_TRASHED, { deletedAt: new Date() })
    },

    async restore(ownerId, id) {
      const current = await loadOwned(ownerId, id)
      if (!current.deletedAt) throw notFound() // only a task in the Trash can be restored
      const rank = await rankAtTopOf(ownerId, current.status)
      return transition(ownerId, id, { deletedAt: { $ne: null } }, { deletedAt: null, rank })
    },

    async deleteForever(ownerId, id) {
      if (!OBJECT_ID.test(id)) throw notFound()
      const result = await Task.deleteOne({ _id: id, ownerId, deletedAt: { $ne: null } })
      if (result.deletedCount === 0) throw notFound()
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
