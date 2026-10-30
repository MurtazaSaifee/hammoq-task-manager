import type { ReactNode } from 'react'
import { dueLabel, type Task } from '@task-manager/shared'
import { STATUS_LABEL } from '../board/labels'
import { TagLabel } from '../filters/TagLabel'
import { PriorityBars } from '../ui/PriorityBars'

interface TaskRowProps {
  task: Task
  /** The calendar date due labels are computed against (`YYYY-MM-DD`). */
  today: string
  /** The row's actions, such as Unarchive, Restore or Delete forever. */
  children: ReactNode
}

/**
 * One archived or trashed task. It shows the same metadata as a board card (priority, due date, checklist
 * progress, tags), with the due date in a neutral tone: a filed task is not urgent. The title is plain text,
 * because the drawer only loads board tasks, so an archived or trashed task has nothing to open.
 */
export function TaskRow({ task, today, children }: TaskRowProps) {
  const total = task.subtasks.length
  const done = task.subtasks.filter((item) => item.done).length
  const due = task.dueDate ? dueLabel(task.dueDate, today) : null

  return (
    <li className="flex items-start gap-3 rounded-md border border-pc-line bg-pc-surface px-3 py-2.5 text-[13px] text-pc-ink">
      <div className="min-w-0 flex-1">
        <span data-task-title className="block break-words">
          {task.title}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-pc-muted">
          <PriorityBars priority={task.priority} />
          {due && task.dueDate && (
            <time dateTime={task.dueDate} className="tabular-nums">
              {due.text}
            </time>
          )}
          {total > 0 && <span className="tabular-nums">{`${done}/${total}`}</span>}
          {task.tags.map((tag) => (
            <span key={tag} title={tag} className="min-w-0">
              <TagLabel tag={tag} />
            </span>
          ))}
        </span>
      </div>
      <span className="shrink-0 pt-0.5 text-[12px] text-pc-muted">{STATUS_LABEL[task.status]}</span>
      {children}
    </li>
  )
}
