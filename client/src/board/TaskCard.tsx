import type { Task } from '@task-manager/shared'

/** One task on the board. Ticket 02 adds priority, due date, tags and checklist progress. */
export function TaskCard({ task }: { task: Task }) {
  return (
    <li className="rounded-md border border-pc-line bg-pc-surface px-3 py-2 text-[13px] text-pc-ink">
      {task.title}
    </li>
  )
}
