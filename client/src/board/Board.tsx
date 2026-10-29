import { STATUSES, type Status, type Task } from '@task-manager/shared'
import { Column } from './Column'
import { useBoard } from './useBoard'

function groupByStatus(tasks: Task[]): Record<Status, Task[]> {
  const groups: Record<Status, Task[]> = { todo: [], in_progress: [], done: [] }
  for (const task of tasks) groups[task.status].push(task)
  return groups
}

interface BoardProps {
  onOpenTask: (id: string) => void
}

export function Board({ onOpenTask }: BoardProps) {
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
  const groups = groupByStatus(tasks)

  return (
    <div className="flex flex-col gap-4">
      {tasks.length === 0 && (
        <p className="text-[13px] text-pc-muted">
          Your board is empty. Press + in To do, type a title and press Enter to add your first task.
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {STATUSES.map((status) => (
          <Column key={status} status={status} tasks={groups[status]} onOpenTask={onOpenTask} />
        ))}
      </div>
    </div>
  )
}
