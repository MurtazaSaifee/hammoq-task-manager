import type { Task } from '@task-manager/shared'
import { PriorityBars } from '../ui/PriorityBars'
import { tagColor } from './tagColor'

interface TaskCardProps {
  task: Task
  onOpen: (id: string) => void
}

/** One task on the board: the whole card opens the drawer. Meta rows only appear when they have content. */
export function TaskCard({ task, onOpen }: TaskCardProps) {
  const total = task.subtasks.length
  const done = task.subtasks.filter((item) => item.done).length

  return (
    <li className="rounded-md border border-pc-line bg-pc-surface text-[13px] text-pc-ink hover:border-pc-line-strong">
      <button
        type="button"
        onClick={() => onOpen(task.id)}
        className="flex w-full flex-col gap-1.5 rounded-md px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-pc-accent"
      >
        <span className="flex items-start gap-2">
          {/* The title comes first in the DOM so it leads the card's accessible name; CSS puts the bars first. */}
          <span className="min-w-0 break-words">{task.title}</span>
          <span className="order-first">
            <PriorityBars priority={task.priority} />
          </span>
        </span>

        {(task.dueDate || total > 0 || task.tags.length > 0) && (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-[12px] text-pc-muted">
            {task.dueDate && <span className="tabular-nums">{task.dueDate}</span>}
            {total > 0 && <span className="tabular-nums">{`${done}/${total}`}</span>}
            {task.tags.map((tag) => (
              <span key={tag} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-full" style={{ background: tagColor(tag) }} />
                {tag}
              </span>
            ))}
          </span>
        )}
      </button>
    </li>
  )
}
