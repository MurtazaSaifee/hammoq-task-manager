import {
  STATUSES,
  hasActiveFilters,
  matchesFilters,
  type Status,
  type Task,
  type TaskFilters,
} from '@task-manager/shared'
import { Column } from './Column'
import { useBoard } from './useBoard'

function groupByStatus(tasks: Task[]): Record<Status, Task[]> {
  const groups: Record<Status, Task[]> = { todo: [], in_progress: [], done: [] }
  for (const task of tasks) groups[task.status].push(task)
  return groups
}

interface BoardProps {
  onOpenTask: (id: string) => void
  filters: TaskFilters
  /** The calendar date that due labels and the due filters are computed against (`YYYY-MM-DD`). */
  today: string
  onClearFilters: () => void
}

export function Board({ onOpenTask, filters, today, onClearFilters }: BoardProps) {
  const board = useBoard()

  if (board.isPending) {
    return <p role="status" className="text-[13px] text-pc-muted">Loading your board…</p>
  }
  if (board.isError) {
    return (
      <p role="alert" className="text-[13px] text-pc-danger">
        Couldn&apos;t load your tasks. Refresh the page to try again.
      </p>
    )
  }

  const tasks = board.data
  const visible = tasks.filter((task) => matchesFilters(task, filters, today))
  const groups = groupByStatus(visible)
  const filtering = hasActiveFilters(filters)
  const hidden = tasks.length - visible.length

  return (
    <div className="flex flex-col gap-4">
      {tasks.length === 0 && (
        <p className="text-[13px] text-pc-muted">
          Your board is empty. Press + in To do, type a title and press Enter to add your first task.
        </p>
      )}
      {filtering && (
        <p role="status" className="text-[12px] text-pc-muted">
          <span className="tabular-nums">{hidden} hidden</span>
          {' · '}
          <button
            type="button"
            onClick={onClearFilters}
            className="text-pc-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-pc-accent"
          >
            Clear filters
          </button>
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {STATUSES.map((status) => (
          <Column
            key={status}
            status={status}
            tasks={groups[status]}
            filtering={filtering}
            today={today}
            onOpenTask={onOpenTask}
          />
        ))}
      </div>
    </div>
  )
}
