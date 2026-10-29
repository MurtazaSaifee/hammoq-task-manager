import type { Connection } from 'mongoose'
import { STATUSES, rankAtTop, type ParsedTaskDraft, type Task } from '@task-manager/shared'
import { taskModel, type TaskRecord } from './model'

/**
 * The task service owns every persistence rule: owner scoping, board order, ranking.
 * Routes call it; nothing else touches the Task model. Later tickets add archive, trash,
 * moves, recurrence and the active-task cap here.
 */
export interface TaskService {
  listBoard(ownerId: string): Promise<Task[]>
  create(ownerId: string, draft: ParsedTaskDraft): Promise<Task>
}

export function createTaskService(connection: Connection): TaskService {
  const Task = taskModel(connection)

  return {
    async listBoard(ownerId) {
      const records = await Task.find({ ownerId }).lean<TaskRecord[]>()
      // Board order is column order, then rank. Plain string comparison on rank.
      const columnIndex = (status: string) => STATUSES.indexOf(status as (typeof STATUSES)[number])
      records.sort((a, b) => columnIndex(a.status) - columnIndex(b.status) || compareRanks(a.rank, b.rank))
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
  }
}

function compareRanks(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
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
