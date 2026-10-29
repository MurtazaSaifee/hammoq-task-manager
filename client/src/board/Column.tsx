import { useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { Status, Task } from '@task-manager/shared'
import { PlusIcon } from '../ui/icons'
import { StatusGlyph } from '../ui/StatusGlyph'
import { useTaskActions } from '../views/useTaskActions'
import { EMPTY_COLUMN_TEXT, STATUS_LABEL } from './labels'
import { QuickAdd } from './QuickAdd'
import { TaskCard } from './TaskCard'

interface ColumnProps {
  status: Status
  /** The tasks visible in this column, after filters. */
  tasks: Task[]
  /** True when filters are active, so an empty column says why it is empty. */
  filtering: boolean
  /** True while a dragged card is over this column. */
  highlighted: boolean
  today: string
  onOpenTask: (id: string) => void
}

export function Column({ status, tasks, filtering, highlighted, today, onOpenTask }: ColumnProps) {
  const label = STATUS_LABEL[status]
  const headingId = `column-${status}`
  const [adding, setAdding] = useState(false)
  const actions = useTaskActions()
  // The column itself is a drop target, so a card can be dropped on an empty column or below the last card.
  const { setNodeRef } = useDroppable({ id: status })

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      data-drop-target={highlighted ? 'true' : undefined}
      className={`group/col flex min-h-48 w-full shrink-0 snap-start flex-col rounded-lg border bg-pc-surface md:w-auto ${highlighted ? 'border-pc-accent' : 'border-pc-line'}`}
    >
      <header className="flex items-center gap-2 border-b border-pc-line px-3 py-2.5">
        <span aria-hidden="true">
          <StatusGlyph status={status} />
        </span>
        <h2 id={headingId} className="text-sm font-semibold text-pc-ink">
          {label}
        </h2>
        <span className="text-[12px] tabular-nums text-pc-muted">{tasks.length}</span>
        {/* Always visible on phones. On desktop they show on hover or focus within a column that has cards;
            an empty column keeps its + visible, since it has nothing else to point at (ADR-0007). */}
        <div
          className={`ml-auto flex items-center gap-1 opacity-100 transition-opacity ${
            tasks.length > 0 ? 'md:opacity-0 md:group-focus-within/col:opacity-100 md:group-hover/col:opacity-100' : ''
          }`}
        >
          {/* Archive all covers every done task, so it is hidden while filters could hide some of them. */}
          {status === 'done' && !filtering && tasks.length > 0 && (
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
            className="flex size-6 items-center justify-center rounded-md text-pc-muted hover:bg-pc-canvas hover:text-pc-ink focus-visible:outline-2 focus-visible:outline-pc-accent"
          >
            <PlusIcon />
          </button>
        </div>
      </header>

      {adding && <QuickAdd status={status} onClose={() => setAdding(false)} />}

      <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
        {tasks.length === 0 ? (
          <p className="px-3 py-6 text-[13px] text-pc-muted">
            {filtering ? 'No tasks match these filters' : EMPTY_COLUMN_TEXT[status]}
          </p>
        ) : (
          <ul className="flex flex-col gap-2 p-2">
            {tasks.map((task) => (
              <TaskCard key={task.id} task={task} today={today} onOpen={onOpenTask} />
            ))}
          </ul>
        )}
      </SortableContext>
    </section>
  )
}
