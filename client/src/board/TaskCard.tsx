import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Task } from '@task-manager/shared'

/** How a card looks. The drag overlay renders it too, so the lifted card matches the one left behind. */
export function CardBody({ task, lifted = false }: { task: Task; lifted?: boolean }) {
  return (
    <div
      className={`rounded-md border border-pc-line bg-pc-surface px-3 py-2 text-[13px] text-pc-ink${lifted ? ' shadow-lg' : ''}`}
    >
      {task.title}
    </div>
  )
}

/**
 * One task in a column. The li stays the list item. dnd-kit's drag handle is the inner div, so
 * it is the element that takes focus and receives the keyboard, mouse and touch listeners.
 */
export function TaskCard({ task }: { task: Task }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  })

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={isDragging ? 'opacity-40' : undefined}
    >
      <div
        {...attributes}
        {...listeners}
        className="cursor-grab touch-none focus-visible:outline-2 focus-visible:outline-pc-accent"
      >
        <CardBody task={task} />
      </div>
    </li>
  )
}
