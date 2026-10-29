import { useState } from 'react'
import type { Status, Task } from '@task-manager/shared'
import { StatusGlyph } from '../ui/StatusGlyph'
import { useTaskActions } from '../views/useTaskActions'
import { EMPTY_COLUMN_TEXT, STATUS_LABEL } from './labels'
import { QuickAdd } from './QuickAdd'
import { TaskCard } from './TaskCard'

interface ColumnProps {
  status: Status
  tasks: Task[]
  onOpenTask: (id: string) => void
}

export function Column({ status, tasks, onOpenTask }: ColumnProps) {
  const label = STATUS_LABEL[status]
  const headingId = `column-${status}`
  const [adding, setAdding] = useState(false)
  const actions = useTaskActions()

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-h-48 flex-col rounded-lg border border-pc-line bg-pc-surface"
    >
      <header className="flex items-center gap-2 border-b border-pc-line px-3 py-2.5">
        <span aria-hidden="true">
          <StatusGlyph status={status} />
        </span>
        <h2 id={headingId} className="text-sm font-semibold text-pc-ink">
          {label}
        </h2>
        <span className="text-[12px] tabular-nums text-pc-muted">{tasks.length}</span>
        <div className="ml-auto flex items-center gap-1">
          {status === 'done' && tasks.length > 0 && (
            <button
              type="button"
              onClick={() => void actions.archiveDone()}
              className="rounded-md px-2 py-1 text-[12px] text-pc-muted hover:bg-pc-canvas hover:text-pc-ink focus-visible:outline-2 focus-visible:outline-pc-accent"
            >
              Archive all
            </button>
          )}
          <button
            type="button"
            aria-label={`Add task to ${label}`}
            onClick={() => setAdding(true)}
            className="flex size-6 items-center justify-center rounded-md text-base leading-none text-pc-muted hover:bg-pc-canvas hover:text-pc-ink focus-visible:outline-2 focus-visible:outline-pc-accent"
          >
            +
          </button>
        </div>
      </header>

      {adding && <QuickAdd status={status} onClose={() => setAdding(false)} />}

      {tasks.length === 0 ? (
        <p className="px-3 py-6 text-[13px] text-pc-muted">{EMPTY_COLUMN_TEXT[status]}</p>
      ) : (
        <ul className="flex flex-col gap-2 p-2">
          {tasks.map((task) => (
            <TaskCard key={task.id} task={task} onOpen={onOpenTask} />
          ))}
        </ul>
      )}
    </section>
  )
}
