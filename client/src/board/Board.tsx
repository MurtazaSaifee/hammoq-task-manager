import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import {
  STATUSES,
  hasActiveFilters,
  matchesFilters,
  type Status,
  type Task,
  type TaskFilters,
} from '@task-manager/shared'
import { usePrefersReducedMotion } from '../ui/usePrefersReducedMotion'
import { useToast } from '../ui/Toaster'
import { Column } from './Column'
import { CardBody } from './TaskCard'
import { planMove } from './moves'
import { useBoard, useMoveTask } from './useBoard'

const MOVE_FAILED_MESSAGE = "Couldn't move the task. Your change was undone."

function groupByStatus(tasks: Task[]): Record<Status, Task[]> {
  const groups: Record<Status, Task[]> = { todo: [], in_progress: [], done: [] }
  for (const task of tasks) groups[task.status].push(task)
  return groups
}

function isStatus(id: string): id is Status {
  return (STATUSES as readonly string[]).includes(id)
}

/** The column under a drag target. A column's id is its status; a card's id maps to its column. */
function columnOf(tasks: Task[], overId: string): Status | null {
  if (isStatus(overId)) return overId
  return tasks.find((t) => t.id === overId)?.status ?? null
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
  const moveTask = useMoveTask()
  const [activeId, setActiveId] = useState<string | null>(null)
  const [overStatus, setOverStatus] = useState<Status | null>(null)
  const toast = useToast()
  const reduceMotion = usePrefersReducedMotion()

  const sensors = useSensors(
    // Mouse: a 5px drag, so a plain click on a card still opens it.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Touch: a 200ms press, so scrolling the board still works. Small finger wobble is tolerated.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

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

  // The full board drives drag logic, so a move's neighbours come from the true column order even
  // when filters hide some cards. Only the rendering uses the visible subset.
  const tasks = board.data
  const visible = tasks.filter((task) => matchesFilters(task, filters, today))
  const groups = groupByStatus(visible)
  const filtering = hasActiveFilters(filters)
  const hidden = tasks.length - visible.length
  const activeTask = tasks.find((t) => t.id === activeId) ?? null

  function endDrag() {
    setActiveId(null)
    setOverStatus(null)
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id))
  }

  function handleDragOver(event: DragOverEvent) {
    setOverStatus(event.over ? columnOf(tasks, String(event.over.id)) : null)
  }

  function handleDragEnd(event: DragEndEvent) {
    endDrag()
    const { active, over } = event
    if (!over) return
    const targetStatus = columnOf(tasks, String(over.id))
    if (!targetStatus) return
    const plan = planMove(tasks, String(active.id), targetStatus, String(over.id))
    if (!plan) return
    moveTask.mutate(
      { taskId: String(active.id), move: plan.move, provisionalRank: plan.provisionalRank },
      { onError: () => toast.show({ text: MOVE_FAILED_MESSAGE, tone: 'error' }) },
    )
  }

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={endDrag}
      >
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
          {/* Phones swipe between full-width columns; desktop shows all three side by side. */}
          <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto md:grid md:snap-none md:grid-cols-3 md:overflow-visible">
            {STATUSES.map((status) => (
              <Column
                key={status}
                status={status}
                tasks={groups[status]}
                filtering={filtering}
                highlighted={overStatus === status}
                today={today}
                onOpenTask={onOpenTask}
              />
            ))}
          </div>
        </div>
        {/* No drop animation when the user asks for less motion: the card lands at once. */}
        <DragOverlay dropAnimation={reduceMotion ? null : undefined}>
          {activeTask ? <CardBody task={activeTask} today={today} lifted /> : null}
        </DragOverlay>
      </DndContext>
    </>
  )
}
