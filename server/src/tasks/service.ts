import type { Connection, Types } from 'mongoose'
import {
  compareBoardOrder,
  rankAtTop,
  rankBetween,
  rankSequence,
  type ParsedTaskDraft,
  type ParsedTaskMove,
  type Task,
  type TaskMoveResponse,
} from '@task-manager/shared'
import { conflict, notFound, validationError } from '../errors'
import { taskModel, type TaskRecord } from './model'

/**
 * The task service owns every persistence rule: owner scoping, board order, ranking.
 * Routes call it; nothing else touches the Task model. Later tickets add archive, trash,
 * recurrence and the active-task cap here.
 */
export interface TaskService {
  listBoard(ownerId: string): Promise<Task[]>
  create(ownerId: string, draft: ParsedTaskDraft): Promise<Task>
  move(ownerId: string, taskId: string, move: ParsedTaskMove): Promise<TaskMoveResponse>
}

const STALE_TASK_MESSAGE = 'This task was changed somewhere else. Reload to see the latest version.'
const STALE_BOARD_MESSAGE = 'The board changed while you were moving this task. Reload and try again.'

/** A task in a column, reduced to what placing another task needs. */
interface Slot {
  _id: Types.ObjectId
  rank: string
}

export function createTaskService(connection: Connection): TaskService {
  const Task = taskModel(connection)

  return {
    async listBoard(ownerId) {
      const records = await Task.find({ ownerId }).lean<TaskRecord[]>()
      records.sort(boardOrder)
      return records.map(toTask)
    },

    async create(ownerId, draft) {
      // The top of a column is its lowest rank. A new task goes just above it.
      const currentTop = await Task.findOne({ ownerId, status: draft.status })
        .sort({ rank: 1 })
        .lean<TaskRecord>()
      const record = await Task.create({
        ownerId,
        title: draft.title,
        status: draft.status,
        rank: rankAtTop(currentTop?.rank ?? null),
        version: 0,
      })
      return toTask(record.toObject())
    },

    async move(ownerId, taskId, move) {
      if (!isObjectId(taskId)) throw notFound('Task not found')
      const current = await Task.findOne({ _id: taskId, ownerId }).lean<TaskRecord>()
      if (!current) throw notFound('Task not found')
      if (current.version !== move.version) throw conflict(STALE_TASK_MESSAGE)
      if (move.prevId === taskId) throw selfNeighbour('prevId')
      if (move.nextId === taskId) throw selfNeighbour('nextId')

      // The target column without the moved task, in board order.
      const others = (await Task.find({ ownerId, status: move.status, _id: { $ne: taskId } }).lean<TaskRecord[]>())
        .sort(boardOrder)
        .map(toSlot)

      // Two racing creates can leave equal ranks. No key sorts strictly between equal keys, so
      // renumber the column first. Order is kept; only the rank strings change.
      const renumbered = hasRankTie(others) ? renumber(others) : null
      const column = renumbered ?? others

      const prev = await findNeighbour(Task, ownerId, column, move.prevId)
      const next = await findNeighbour(Task, ownerId, column, move.nextId)
      // Both ends empty is only a valid placement into an empty column; otherwise the client is stale.
      if (!prev && !next && column.length > 0) throw conflict(STALE_BOARD_MESSAGE)
      // Neighbours must still be in board order (prev above next), or there is no slot between them.
      if (prev && next && prev.rank >= next.rank) throw conflict(STALE_BOARD_MESSAGE)

      if (renumbered) {
        await Task.bulkWrite(
          renumbered.map((slot) => ({
            updateOne: { filter: { _id: slot._id, ownerId }, update: { $set: { rank: slot.rank } } },
          })),
        )
      }

      const rank = rankBetween(prev?.rank ?? null, next?.rank ?? null)
      const updated = await Task.findOneAndUpdate(
        { _id: taskId, ownerId, version: move.version },
        { $set: { status: move.status, rank }, $inc: { version: 1 } },
        { returnDocument: 'after' },
      ).lean<TaskRecord>()

      // The version check is atomic. Losing the race means the task changed (or went) since we read it.
      if (!updated) {
        const stillExists = await Task.exists({ _id: taskId, ownerId })
        throw stillExists ? conflict(STALE_TASK_MESSAGE) : notFound('Task not found')
      }
      return { task: toTask(updated) }
    },
  }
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
): Promise<Slot | undefined> {
  if (id === null) return undefined
  const found = column.find((slot) => slot._id.toString() === id)
  if (found) return found
  if (!isObjectId(id)) throw notFound('Neighbour task not found')
  const exists = await Task.exists({ _id: id, ownerId })
  if (!exists) throw notFound('Neighbour task not found')
  throw conflict(STALE_BOARD_MESSAGE)
}

function selfNeighbour(path: 'prevId' | 'nextId') {
  return validationError([{ path: [path], message: 'A task cannot be placed next to itself' }])
}

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i

/** Ids that cannot be ObjectIds are simply not found. Passing them to Mongoose would throw a 500. */
function isObjectId(id: string): boolean {
  return OBJECT_ID_PATTERN.test(id)
}

export function toTask(record: TaskRecord): Task {
  return {
    id: record._id.toString(),
    title: record.title,
    status: record.status,
    rank: record.rank,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  }
}
