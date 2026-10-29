import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { dueLabel, type DueTone, type Task } from '@task-manager/shared'
import { PriorityBars } from '../ui/PriorityBars'
import { RepeatIcon } from '../ui/RepeatIcon'
import { tagColor } from './tagColor'

const FRAME = 'rounded-md border border-pc-line bg-pc-surface text-[13px] text-pc-ink'
const FACE = 'flex w-full flex-col gap-1.5 rounded-md px-3 py-2 text-left'

// ADR-0007: colour only where it means something. Overdue is danger red, due today is amber.
const DUE_TONE_CLASS: Record<DueTone, string> = {
  overdue: 'font-medium text-pc-danger',
  today: 'font-medium text-pc-doing',
  soon: '',
  later: '',
}

/** The visible parts of a card: title, priority, and meta rows that only appear when they have content. */
function CardFace({ task, today }: { task: Task; today: string }) {
  const total = task.subtasks.length
  const done = task.subtasks.filter((item) => item.done).length
  const due = task.dueDate ? dueLabel(task.dueDate, today) : null
  return (
    <>
      <span className="flex items-start gap-2">
        {/* The title comes first in the DOM so it leads the card's accessible name; CSS puts the bars first. */}
        <span className="min-w-0 break-words">{task.title}</span>{' '}
        <span className="order-first">
          <PriorityBars priority={task.priority} />
        </span>
      </span>

      {(task.dueDate || total > 0 || task.tags.length > 0) && (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-[12px] text-pc-muted">
          {due && task.dueDate && (
            <time dateTime={task.dueDate} data-tone={due.tone} className={`tabular-nums ${DUE_TONE_CLASS[due.tone]}`}>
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

/**
 * One task in a column. The li stays the list item. The button is the drag handle and the open
 * control: dnd-kit's listeners and attributes go on it, so it takes focus and the keyboard, mouse
 * and touch drags. A click without a drag opens the drawer.
 */
export function TaskCard({ task, today, onOpen }: TaskCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  })

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${FRAME} hover:border-pc-line-strong${isDragging ? ' opacity-40' : ''}`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        onClick={() => onOpen(task.id)}
        className={`${FACE} cursor-grab touch-none focus-visible:outline-2 focus-visible:outline-pc-accent`}
      >
        <CardFace task={task} today={today} />
      </button>
    </li>
  )
}
