import type { ClientSession, Connection, Types } from 'mongoose'
import {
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
import { conflict, notFound, validationError } from '../errors'
import { taskModel, type TaskRecord } from './model'

/**
 * The task service owns every persistence rule: owner scoping, board order, ranking, versions.
 * Routes call it; nothing else touches the Task model. Later tickets add archive, trash and the
 * active-task cap here.
 */
export interface TaskService {
  listBoard(ownerId: string): Promise<Task[]>
  create(ownerId: string, draft: ParsedTaskDraft): Promise<Task>
  update(ownerId: string, id: string, patch: ParsedTaskPatch): Promise<TaskUpdateResponse>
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

/** Board tasks are neither archived nor deleted. Missing fields count as null, so old documents match. */
const ACTIVE = { archivedAt: null, deletedAt: null } as const

/** A Mongo ObjectId in hex. Anything else can't name a task, so it is simply not found. */
const OBJECT_ID = /^[0-9a-f]{24}$/i

export function createTaskService(connection: Connection): TaskService {
  const Task = taskModel(connection)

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

  /** Rank for a task placed at the top of a status column (lowest rank among active tasks). */
  async function rankAtTopOf(ownerId: string, status: Status, session?: ClientSession): Promise<string> {
    const top = await Task.findOne({ ownerId, status, ...ACTIVE }).sort({ rank: 1 }).session(session ?? null).lean<TaskRecord>()
    return rankAtTop(top?.rank ?? null)
  }

  /**
   * The next occurrence of a recurring task that has just been completed. It is created in the
   * caller's transaction. It copies the content, resets the checklist, moves the due date forward,
   * and goes at the top of To do with version 0, the same as a created task.
   */
  async function spawnOccurrence(ownerId: string, completed: RecurringTask, session: ClientSession): Promise<Task> {
    const [record] = await Task.create(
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

  return {
    async listBoard(ownerId) {
      const records = await Task.find({ ownerId, ...ACTIVE }).lean<TaskRecord[]>()
      records.sort(boardOrder)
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

      return inTransaction(async (session) => {
        const current = await Task.findOne({ _id: id, ownerId }).session(session).lean<TaskRecord>()
        if (!current) throw notFound()

        // Merge the changes into the stored draft, then check the whole result. Rules that span
        // fields (recurrence needs a due date) are therefore enforced on partial updates too.
        const { version, ...changes } = patch
        const merged = taskDraftSchema.safeParse({ ...taskToDraft(toTask(current)), ...changes })
        if (!merged.success) throw validationError(merged.error.issues)
        const next = merged.data

        // A status change puts the task at the top of its new column. Other edits keep the rank.
        const rank =
          next.status === current.status ? current.rank : await rankAtTopOf(ownerId, next.status, session)

        // Compare-and-set on the version the client read. Missing match plus existing task is a conflict.
        const updated = await Task.findOneAndUpdate(
          { _id: id, ownerId, version },
          { $set: { ...next, rank }, $inc: { version: 1 } },
          { returnDocument: 'after', session },
        ).lean<TaskRecord>()

        if (!updated) {
          const stillExists = await Task.exists({ _id: id, ownerId }).session(session)
          throw stillExists ? conflict() : notFound()
        }

        const spawned = completesRecurringTask(current, updated)
          ? await spawnOccurrence(ownerId, updated, session)
          : undefined
        return { task: toTask(updated), spawned }
      })
    },

    async move(ownerId, taskId, move) {
      if (!OBJECT_ID.test(taskId)) throw notFound('Task not found')

      return inTransaction(async (session) => {
        const current = await Task.findOne({ _id: taskId, ownerId }).session(session).lean<TaskRecord>()
        if (!current) throw notFound('Task not found')
        if (current.version !== move.version) throw conflict(STALE_TASK_MESSAGE)
        if (move.prevId === taskId) throw selfNeighbour('prevId')
        if (move.nextId === taskId) throw selfNeighbour('nextId')

        // The target column without the moved task, in board order.
        const others = (
          await Task.find({ ownerId, status: move.status, ...ACTIVE, _id: { $ne: taskId } })
            .session(session)
            .lean<TaskRecord[]>()
        )
          .sort(boardOrder)
          .map(toSlot)

        // Two racing creates can leave equal ranks. No key sorts strictly between equal keys, so
        // renumber the column first. Order is kept; only the rank strings change.
        const renumbered = hasRankTie(others) ? renumber(others) : null
        const column = renumbered ?? others

        const prev = await findNeighbour(Task, ownerId, column, move.prevId, session)
        const next = await findNeighbour(Task, ownerId, column, move.nextId, session)
        // Both ends empty is only a valid placement into an empty column; otherwise the client is stale.
        if (!prev && !next && column.length > 0) throw conflict(STALE_BOARD_MESSAGE)
        // Neighbours must still be in board order (prev above next), or there is no slot between them.
        if (prev && next && prev.rank >= next.rank) throw conflict(STALE_BOARD_MESSAGE)

        if (renumbered) {
          await Task.bulkWrite(
            renumbered.map((slot) => ({
              updateOne: { filter: { _id: slot._id, ownerId }, update: { $set: { rank: slot.rank } } },
            })),
            { session },
          )
        }

        const rank = rankBetween(prev?.rank ?? null, next?.rank ?? null)
        const updated = await Task.findOneAndUpdate(
          { _id: taskId, ownerId, version: move.version },
          { $set: { status: move.status, rank }, $inc: { version: 1 } },
          { returnDocument: 'after', session },
        ).lean<TaskRecord>()

        // The version check is atomic. Losing the race means the task changed (or went) since we read it.
        if (!updated) {
          const stillExists = await Task.exists({ _id: taskId, ownerId }).session(session)
          throw stillExists ? conflict(STALE_TASK_MESSAGE) : notFound('Task not found')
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
  Task: ReturnType<typeof taskModel>,
  ownerId: string,
  column: Slot[],
  id: string | null,
  session: ClientSession,
): Promise<Slot | undefined> {
  if (id === null) return undefined
  const found = column.find((slot) => slot._id.toString() === id)
  if (found) return found
  if (!OBJECT_ID.test(id)) throw notFound('Neighbour task not found')
  const exists = await Task.exists({ _id: id, ownerId }).session(session)
  if (!exists) throw notFound('Neighbour task not found')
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
