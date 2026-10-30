import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { dueLabel, type DueTone, type Task } from '@task-manager/shared'
import { PriorityBars } from '../ui/PriorityBars'
import { StatusGlyph } from '../ui/StatusGlyph'
import { RepeatIcon } from '../ui/RepeatIcon'
import { ArchiveIcon, TrashIcon } from '../ui/icons'
import { useTaskActions } from '../views/useTaskActions'
import { tagColor } from './tagColor'
import { isProvisional } from './useBoard'

const FRAME = 'rounded-md border border-pc-line bg-pc-surface text-[13px] text-pc-ink'
const FACE = 'flex min-w-0 flex-1 flex-col gap-1.5 rounded-md px-3 py-2 text-left'

// ADR-0007: colour only where it means something. Overdue is danger red, due today is amber.
const DUE_TONE_CLASS: Record<DueTone, string> = {
  overdue: 'font-medium text-pc-danger',
  today: 'font-medium text-pc-doing-ink',
  soon: '',
  later: '',
}

/** The visible parts of a card: title, priority, and meta rows that only appear when they have content. */
function CardFace({ task, today }: { task: Task; today: string }) {
  const total = task.subtasks.length
  const done = task.subtasks.filter((item) => item.done).length
  const due = task.dueDate ? dueLabel(task.dueDate, today) : null
  // A finished task is not overdue or due today, so its date is neutral whatever the calendar says.
  const finished = task.status === 'done'
  return (
    <>
      <span className="flex items-start gap-2">
        {task.status === 'done' && (
          <span aria-hidden="true" className="mt-0.5">
            <StatusGlyph status="done" size={12} />
          </span>
        )}
        {/* The title comes first in the DOM so it leads the card's accessible name; CSS puts the bars first. */}
        <span className="min-w-0 break-words">{task.title}</span>{' '}
        <span className="order-first">
          <PriorityBars priority={task.priority} />
        </span>
      </span>

      {(task.dueDate || total > 0 || task.tags.length > 0) && (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-[12px] text-pc-muted">
          {due && task.dueDate && (
            <time
              dateTime={task.dueDate}
              data-tone={finished ? 'neutral' : due.tone}
              className={`tabular-nums ${finished ? '' : DUE_TONE_CLASS[due.tone]}`}
            >
              {due.text}
            </time>
          )}
          {task.recurrence && <RepeatIcon />}
          {total > 0 && <span className="tabular-nums">{`${done}/${total}`}</span>}
          {task.tags.map((tag) => (
            <span key={tag} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-full" style={{ background: tagColor(tag) }} />
              {tag}
            </span>
          ))}
        </span>
      )}
    </>
  )
}

/** How a card looks. The drag overlay renders it too, so the lifted card matches the one left behind. */
export function CardBody({ task, today, lifted = false }: { task: Task; today: string; lifted?: boolean }) {
  return (
    <div className={`${FRAME}${lifted ? ' shadow-lg' : ''}`}>
      <div className={FACE}>
        <CardFace task={task} today={today} />
      </div>
    </div>
  )
}

interface TaskCardProps {
  task: Task
  today: string
  onOpen: (id: string) => void
}

const ICON_BUTTON =
  'flex size-6 items-center justify-center rounded-md bg-pc-surface text-pc-muted hover:bg-pc-canvas hover:text-pc-ink focus-visible:outline-2 focus-visible:outline-pc-accent'

/**
 * The icon group is in flow on touch devices, beside the title. On a device that can hover it floats
 * over the card's top-right corner, on a small surface backdrop, and shows on hover or focus, so the
 * title keeps the full width of the card (ADR-0007).
 */
const ICON_GROUP =
  'mt-1.5 mr-1.5 flex shrink-0 gap-1 transition-opacity can-hover:absolute can-hover:right-1.5 can-hover:top-1.5 can-hover:m-0 can-hover:rounded-md can-hover:bg-pc-surface can-hover:p-0.5 can-hover:opacity-0 can-hover:group-hover:opacity-100 can-hover:group-focus-within:opacity-100'

/**
 * One task in a column. The li stays the list item. The button is the drag handle and the open
 * control: dnd-kit's listeners and attributes go on it, so it takes focus and the keyboard, mouse
 * and touch drags. A click without a drag opens the drawer. Archive and Delete sit in the corner.
 *
 * A card still being saved has no server id yet. It cannot be dragged, archived or deleted, so it is
 * dimmed and marked busy, with no Archive or Delete buttons. Opening it still works.
 */
export function TaskCard({ task, today, onOpen }: TaskCardProps) {
  const actions = useTaskActions()
  const saving = isProvisional(task.id)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: saving,
  })

  return (
    <li
      ref={setNodeRef}
      aria-busy={saving || undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${FRAME} group relative flex hover:border-pc-line-strong${isDragging ? ' opacity-40' : ''}${saving ? ' opacity-60' : ''}`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        onClick={() => onOpen(task.id)}
        className={`${FACE} ${saving ? 'cursor-pointer' : 'cursor-grab'} touch-manipulation focus-visible:outline-2 focus-visible:outline-pc-accent`}
      >
        <CardFace task={task} today={today} />
      </button>

      {!saving && (
        <div className={ICON_GROUP}>
          <button
            type="button"
            aria-label={`Archive ${task.title}`}
            title="Archive"
            onClick={() => void actions.archive(task)}
            className={ICON_BUTTON}
          >
            <ArchiveIcon />
          </button>
          <button
            type="button"
            aria-label={`Delete ${task.title}`}
            title="Delete"
            onClick={() => void actions.trash(task)}
            className={ICON_BUTTON}
          >
            <TrashIcon />
          </button>
        </div>
      )}
    </li>
  )
}
