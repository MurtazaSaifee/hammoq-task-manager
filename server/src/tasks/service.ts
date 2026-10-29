import type { ClientSession, Connection, Types } from 'mongoose'
import {
  ACTIVE_TASK_LIMIT,
  STATUSES,
  compareBoardOrder,
  nextDueDate,
  rankAtTop,
  rankBetween,
  rankSequence,
  taskDraftSchema,
  taskToDraft,
  type ParsedTaskDraft,
  type ParsedTaskMove,
  type ParsedTaskPatch,
  type Recurrence,
  type Status,
  type Task,
  type TaskMoveResponse,
  type TaskUpdateResponse,
} from '@task-manager/shared'
import { conflict, notFound, taskLimitReached, validationError } from '../errors'
import { taskModel, type TaskRecord } from './model'

/**
 * The task service owns every persistence rule: owner scoping, views, board order, ranking,
 * versions, the archive/trash lifecycle, moves and recurrence. Routes call it; nothing else touches
 * the Task model. A status change and the occurrence it spawns share one transaction (ADR-0003).
 */
export interface TaskService {
  listBoard(ownerId: string): Promise<Task[]>
  listArchive(ownerId: string): Promise<Task[]>
  listTrash(ownerId: string): Promise<Task[]>
  create(ownerId: string, draft: ParsedTaskDraft): Promise<Task>
  update(ownerId: string, id: string, patch: ParsedTaskPatch): Promise<TaskUpdateResponse>
  archive(ownerId: string, id: string): Promise<Task>
  unarchive(ownerId: string, id: string): Promise<Task>
  /** Archives every done task on the board. Returns the tasks archived, in board order. */
  archiveDone(ownerId: string): Promise<Task[]>
  /** Moves a task to the Trash. It keeps archivedAt, so restoring returns it to the Archive. */
  trash(ownerId: string, id: string): Promise<Task>
  restore(ownerId: string, id: string): Promise<Task>
  /** Removes a task for good. Only a task in the Trash can be deleted this way. */
  deleteForever(ownerId: string, id: string): Promise<void>
  move(ownerId: string, taskId: string, move: ParsedTaskMove): Promise<TaskMoveResponse>
}

const STALE_TASK_MESSAGE = 'This task was changed somewhere else. Reload to see the latest version.'
const STALE_BOARD_MESSAGE = 'The board changed while you were moving this task. Reload and try again.'

/** A task in a column, reduced to what placing another task needs. */
interface Slot {
  _id: Types.ObjectId
  rank: string
}

/** A task that repeats and has a due date: the only kind that spawns an occurrence (ADR-0003). */
type RecurringTask = TaskRecord & { dueDate: string; recurrence: Recurrence }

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

/** Throws NOT_FOUND for an id that cannot name a task (see OBJECT_ID). */
function requireTaskId(id: string): void {
  if (!OBJECT_ID.test(id)) throw notFound()
}

export interface TaskServiceOptions {
  /** Most active (board) tasks one owner can hold. Defaults to ACTIVE_TASK_LIMIT (ADR-0005). */
  activeTaskLimit?: number
}

export function createTaskService(connection: Connection, options: TaskServiceOptions = {}): TaskService {
  const TaskModel = taskModel(connection)
  const activeTaskLimit = options.activeTaskLimit ?? ACTIVE_TASK_LIMIT

  /**
   * Refuses to put one more task on the board once the owner is at the cap (ticket 07). Only
   * create, unarchive and restore add a board task, so only they call this.
   * Check-then-write is not atomic, so two racing creates at 499 could both succeed. That is
   * acceptable for a single-owner personal app.
   */
  async function assertRoomOnBoard(ownerId: string): Promise<void> {
    const active = await TaskModel.countDocuments({ ownerId, ...VIEW_FILTER.board })
    if (active >= activeTaskLimit) throw taskLimitReached(activeTaskLimit)
  }

  /**
   * Runs `work` in one transaction (ADR-0003). A status change and the occurrence it spawns commit
   * together or not at all. An error thrown by `work` aborts the transaction and is rethrown.
   */
  async function inTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await connection.startSession()
    try {
      return await session.withTransaction(() => work(session))
    } finally {
      await session.endSession()
    }
  }

  /** Rank for a task placed at the top of a status column (lowest rank among board tasks). */
  async function rankAtTopOf(ownerId: string, status: Status, session?: ClientSession): Promise<string> {
    const top = await TaskModel.findOne({ ownerId, status, ...VIEW_FILTER.board })
      .sort({ rank: 1 })
      .session(session ?? null)
      .lean<TaskRecord>()
    return rankAtTop(top?.rank ?? null)
  }

  /**
   * The next occurrence of a recurring task that has just been completed. It is created in the
   * caller's transaction. It copies the content, resets the checklist, moves the due date forward,
   * and goes at the top of To do with version 0, the same as a created task.
   */
  async function spawnOccurrence(ownerId: string, completed: RecurringTask, session: ClientSession): Promise<Task> {
    const [record] = await TaskModel.create(
      [
        {
          ownerId,
          title: completed.title,
          description: completed.description,
          status: 'todo' as const,
          priority: completed.priority,
          dueDate: nextDueDate(completed.dueDate, completed.recurrence),
          tags: [...completed.tags],
          subtasks: completed.subtasks.map((item) => ({ id: item.id, title: item.title, done: false })),
          recurrence: { frequency: completed.recurrence.frequency, interval: completed.recurrence.interval },
          rank: await rankAtTopOf(ownerId, 'todo', session),
          version: 0,
        },
      ],
      { session },
    )
    return toTask(record!.toObject())
  }

  /** One owned task, trashed or not, or NOT_FOUND. Ownership is enforced here, never by the route. */
  async function loadOwned(ownerId: string, id: string): Promise<TaskRecord> {
    requireTaskId(id)
    const record = await TaskModel.findOne({ _id: id, ownerId }).lean<TaskRecord>()
    if (!record) throw notFound()
    return record
  }

  /** One owned task outside the Trash, or NOT_FOUND. Ordinary edits, archive and trash all start here. */
  async function findLive(ownerId: string, id: string, session?: ClientSession): Promise<TaskRecord> {
    requireTaskId(id)
    const record = await TaskModel.findOne({ _id: id, ownerId, ...NOT_TRASHED })
      .session(session ?? null)
      .lean<TaskRecord>()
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
    const updated = await TaskModel.findOneAndUpdate(
      { _id: id, ownerId, ...from },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: 'after' },
    ).lean<TaskRecord>()
    if (!updated) throw notFound()
    return toTask(updated)
  }

  /** Lists one view in board order (column, then rank, then id), the same order the client sorts by. */
  async function listView(ownerId: string, view: keyof typeof VIEW_FILTER): Promise<Task[]> {
    const records = await TaskModel.find({ ownerId, ...VIEW_FILTER[view] }).lean<TaskRecord[]>()
    return records.sort(boardOrder).map(toTask)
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
      await assertRoomOnBoard(ownerId)
      const record = await TaskModel.create({
        ownerId,
        ...draft,
        rank: await rankAtTopOf(ownerId, draft.status),
        version: 0,
      })
      return toTask(record.toObject())
    },

    async update(ownerId, id, patch) {
      return inTransaction(async (session) => {
        // A trashed task is not reachable by ordinary edits (only restore or permanent delete).
        const current = await findLive(ownerId, id, session)

        // Merge the changes into the stored draft, then check the whole result. Rules that span
        // fields (recurrence needs a due date) are therefore enforced on partial updates too.
        const { version, ...changes } = patch
        const merged = taskDraftSchema.safeParse({ ...taskToDraft(toTask(current)), ...changes })
        if (!merged.success) throw validationError(merged.error.issues)
        const next = merged.data

        // A status change puts the task at the top of its new column. Other edits keep the rank.
        // archivedAt is not part of the draft, so an edit never changes whether a task is archived.
        const rank =
          next.status === current.status ? current.rank : await rankAtTopOf(ownerId, next.status, session)

        // Compare-and-set on the version the client read. Missing match plus existing task is a conflict.
        const updated = await TaskModel.findOneAndUpdate(
          { _id: id, ownerId, version, ...NOT_TRASHED },
          { $set: { ...next, rank }, $inc: { version: 1 } },
          { returnDocument: 'after', session },
        ).lean<TaskRecord>()

        if (!updated) {
          const stillExists = await TaskModel.exists({ _id: id, ownerId, ...NOT_TRASHED }).session(session)
          throw stillExists ? conflict() : notFound()
        }

        const spawned = completesRecurringTask(current, updated)
          ? await spawnOccurrence(ownerId, updated, session)
          : undefined
        return { task: toTask(updated), spawned }
      })
    },

    async archive(ownerId, id) {
      const current = await findLive(ownerId, id)
      if (current.archivedAt) return toTask(current) // already archived: nothing to change
      return transition(ownerId, id, { ...NOT_TRASHED, archivedAt: null }, { archivedAt: new Date() })
    },

    async unarchive(ownerId, id) {
      const current = await findLive(ownerId, id)
      if (!current.archivedAt) return toTask(current) // not archived: nothing to change
      await assertRoomOnBoard(ownerId)
      const rank = await rankAtTopOf(ownerId, current.status)
      return transition(
        ownerId,
        id,
        { ...NOT_TRASHED, archivedAt: { $ne: null } },
        { archivedAt: null, rank },
      )
    },

    async archiveDone(ownerId) {
      // One transaction: either every done task is archived or none is, so a failure never leaves
      // the board half cleared (ADR-0003). The filter repeats `status: 'done'` so a task moved
      // out of Done after it was read is not archived by this request.
      return inTransaction(async (session) => {
        const done = await TaskModel.find({ ownerId, status: 'done', ...VIEW_FILTER.board })
          .session(session)
          .lean<TaskRecord[]>()
        if (done.length === 0) return []
        const ids = done.map((record) => record._id)

        await TaskModel.updateMany(
          { _id: { $in: ids }, ownerId, status: 'done', ...VIEW_FILTER.board },
          { $set: { archivedAt: new Date() }, $inc: { version: 1 } },
          { session },
        )
        const archived = await TaskModel.find({ _id: { $in: ids }, ownerId, ...VIEW_FILTER.archive })
          .session(session)
          .lean<TaskRecord[]>()
        return archived.sort(boardOrder).map(toTask)
      })
    },

    async trash(ownerId, id) {
      await findLive(ownerId, id)
      return transition(ownerId, id, NOT_TRASHED, { deletedAt: new Date() })
    },

    async restore(ownerId, id) {
      const current = await loadOwned(ownerId, id)
      if (!current.deletedAt) throw notFound() // only a task in the Trash can be restored
      // A task that was archived before it was trashed comes back to the Archive, not the board, so
      // it adds no active task and the cap does not apply.
      if (!current.archivedAt) await assertRoomOnBoard(ownerId)
      const rank = await rankAtTopOf(ownerId, current.status)
      return transition(ownerId, id, { deletedAt: { $ne: null } }, { deletedAt: null, rank })
    },

    async deleteForever(ownerId, id) {
      requireTaskId(id)
      const result = await TaskModel.deleteOne({ _id: id, ownerId, deletedAt: { $ne: null } })
      if (result.deletedCount === 0) throw notFound()
    },

    // Only a task on the board can be moved. An archived or trashed task is not found there.
    async move(ownerId, taskId, move) {
      requireTaskId(taskId)

      return inTransaction(async (session) => {
        const current = await TaskModel.findOne({ _id: taskId, ownerId, ...VIEW_FILTER.board })
          .session(session)
          .lean<TaskRecord>()
        if (!current) throw notFound()
        if (current.version !== move.version) throw conflict(STALE_TASK_MESSAGE)
        if (move.prevId === taskId) throw selfNeighbour('prevId')
        if (move.nextId === taskId) throw selfNeighbour('nextId')

        // The target column without the moved task, in board order.
        const others = (
          await TaskModel.find({ ownerId, status: move.status, ...VIEW_FILTER.board, _id: { $ne: taskId } })
            .session(session)
            .lean<TaskRecord[]>()
        )
          .sort(boardOrder)
          .map(toSlot)

        // Two racing creates can leave equal ranks. No key sorts strictly between equal keys, so
        // renumber the column first. Order is kept; only the rank strings change.
        const renumbered = hasRankTie(others) ? renumber(others) : null
        const column = renumbered ?? others

        const prev = await findNeighbour(TaskModel, ownerId, column, move.prevId, session)
        const next = await findNeighbour(TaskModel, ownerId, column, move.nextId, session)
        // Both ends empty is only a valid placement into an empty column; otherwise the client is stale.
        if (!prev && !next && column.length > 0) throw conflict(STALE_BOARD_MESSAGE)
        // Neighbours must still be in board order (prev above next), or there is no slot between them.
        if (prev && next && prev.rank >= next.rank) throw conflict(STALE_BOARD_MESSAGE)

        if (renumbered) {
          await TaskModel.bulkWrite(
            renumbered.map((slot) => ({
              updateOne: { filter: { _id: slot._id, ownerId }, update: { $set: { rank: slot.rank } } },
            })),
            { session },
          )
        }

        const rank = rankBetween(prev?.rank ?? null, next?.rank ?? null)
        const updated = await TaskModel.findOneAndUpdate(
          { _id: taskId, ownerId, version: move.version, ...VIEW_FILTER.board },
          { $set: { status: move.status, rank }, $inc: { version: 1 } },
          { returnDocument: 'after', session },
        ).lean<TaskRecord>()

        // The version check is atomic. Losing the race means the task changed (or went) since we read it.
        if (!updated) {
          const stillExists = await TaskModel.exists({ _id: taskId, ownerId }).session(session)
          throw stillExists ? conflict(STALE_TASK_MESSAGE) : notFound()
        }

        const spawned = completesRecurringTask(current, updated)
          ? await spawnOccurrence(ownerId, updated, session)
          : undefined
        return { task: toTask(updated), spawned }
      })
    },
  }
}

/**
 * True when a save or move takes a recurring task with a due date into Done from another column.
 * A task that is already done never spawns again, so editing history is safe.
 */
function completesRecurringTask(before: TaskRecord, after: TaskRecord): after is RecurringTask {
  return before.status !== 'done' && after.status === 'done' && Boolean(after.recurrence && after.dueDate)
}

/** Board order is defined once in shared, so the client sorts exactly as the server does. */
function boardOrder(a: TaskRecord, b: TaskRecord): number {
  return compareBoardOrder(
    { status: a.status, rank: a.rank, id: a._id.toString() },
    { status: b.status, rank: b.rank, id: b._id.toString() },
  )
}

function toSlot(record: TaskRecord): Slot {
  return { _id: record._id, rank: record.rank }
}

/** Sorted by rank then id, so tied ranks are adjacent. One adjacent pair is enough to spot a tie. */
function hasRankTie(sorted: Slot[]): boolean {
  return sorted.some((slot, i) => i > 0 && sorted[i - 1]!.rank === slot.rank)
}

function renumber(sorted: Slot[]): Slot[] {
  const ranks = rankSequence(sorted.length)
  return sorted.map((slot, i) => ({ _id: slot._id, rank: ranks[i]! }))
}

/**
 * Resolves a neighbour id inside the target column. An id that is not in the column is 404 if it
 * is not one of the owner's tasks (nothing to reveal), and 409 if it is, because the board moved.
 */
async function findNeighbour(
  TaskModel: ReturnType<typeof taskModel>,
  ownerId: string,
  column: Slot[],
  id: string | null,
  session: ClientSession,
): Promise<Slot | undefined> {
  if (id === null) return undefined
  const found = column.find((slot) => slot._id.toString() === id)
  if (found) return found
  requireTaskId(id)
  const exists = await TaskModel.exists({ _id: id, ownerId }).session(session)
  if (!exists) throw notFound()
  throw conflict(STALE_BOARD_MESSAGE)
}

function selfNeighbour(path: 'prevId' | 'nextId') {
  return validationError([{ path: [path], message: 'A task cannot be placed next to itself' }])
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
