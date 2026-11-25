import { useRef, useState } from 'react'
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
  type KeyboardCoordinateGetter,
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
import { STATUS_LABEL } from './labels'
import { CardBody } from './TaskCard'
import { columnOfInLayout, layoutOf, moveInLayout, planDrop, statusInLayout, type Layout } from './moves'
import { isProvisional, useBoard, useMoveTask } from './useBoard'

const MOVE_FAILED_MESSAGE = "Couldn't move the task. Your change was undone."

/** A drag in progress. `layout` is where the card and every other card sit as the user drags. */
interface DragState {
  activeId: string
  layout: Layout
  /** The column under the pointer, or null when the drag is over no column. */
  overStatus: Status | null
}

interface BoardProps {
  onOpenTask: (id: string) => void
  filters: TaskFilters
  /** The calendar date that due labels and the due filters are computed against (`YYYY-MM-DD`). */
  today: string
  onClearFilters: () => void
}

/** The column whose left edge is nearest the left edge of the phone scroller: the one in view. */
function columnInView(scroller: HTMLElement): Status {
  const left = scroller.getBoundingClientRect().left
  let best: Status = STATUSES[0]
  let bestDistance = Number.POSITIVE_INFINITY
  for (const status of STATUSES) {
    const column = scroller.querySelector<HTMLElement>(`[data-column="${status}"]`)
    if (!column) continue
    const distance = Math.abs(column.getBoundingClientRect().left - left)
    if (distance < bestDistance) {
      best = status
      bestDistance = distance
    }
  }
  return best
}

export function Board({ onOpenTask, filters, today, onClearFilters }: BoardProps) {
  const board = useBoard()
  const moveTask = useMoveTask()
  const [drag, setDrag] = useState<DragState | null>(null)
  // Drag handlers read the latest drag from a ref, so a drop never acts on a render that is one event behind.
  const dragRef = useRef<DragState | null>(null)
  // A drop keeps its layout on screen until the server has answered (or refused) the move. The
  // optimistic board update lands in the same window, so the card never flies back to its old column.
  const [settling, setSettling] = useState<Layout | null>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [shownOnPhone, setShownOnPhone] = useState<Status>(STATUSES[0])
  const toast = useToast()
  const reduceMotion = usePrefersReducedMotion()

  // Left and Right step the card to the next column (landing at its end). Up and Down reorder within
  // the column, as dnd-kit's sortable rule does. dnd-kit's own rule would stall the second step: once
  // the card has changed column, its own new rect is the nearest target to the right.
  const coordinateGetter: KeyboardCoordinateGetter = (event, args) => {
    if (event.code !== 'ArrowLeft' && event.code !== 'ArrowRight') return sortableKeyboardCoordinates(event, args)
    event.preventDefault()
    const current = dragRef.current
    const from = current ? statusInLayout(current.layout, current.activeId) : null
    if (!from) return undefined
    const next = STATUSES[STATUSES.indexOf(from) + (event.code === 'ArrowRight' ? 1 : -1)]
    const rect = next ? args.context.droppableRects.get(next) : undefined
    return rect ? { x: rect.left, y: rect.top } : undefined
  }

  const sensors = useSensors(
    // Mouse: a 5px drag, so a plain click on a card still opens it.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Touch: a 200ms press, so scrolling the board still works. Small finger wobble is tolerated.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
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
  const filtering = hasActiveFilters(filters)
  const hidden = tasks.length - visible.length
  // What the columns show: the drag preview while dragging, the settling drop, or the board itself.
  const layout: Layout = drag?.layout ?? settling ?? layoutOf(visible)
  const byId = new Map(tasks.map((task) => [task.id, task]))

  /** A column's cards in the order the layout gives. A card shown in a column reads as that column's status. */
  function columnTasks(status: Status): Task[] {
    return layout[status].flatMap((id) => {
      const task = byId.get(id)
      if (!task) return []
      return [task.status === status ? task : { ...task, status }]
    })
  }

  const activeTask = drag ? byId.get(drag.activeId) : undefined
  const activeStatus = drag ? statusInLayout(drag.layout, drag.activeId) : null

  function updateDrag(next: DragState | null) {
    dragRef.current = next
    setDrag(next)
  }

  function placeAfterFor(
    event: Pick<DragOverEvent, 'activatorEvent' | 'active' | 'over'>,
    currentLayout: Layout,
    activeId: string,
    overId: string,
  ): boolean {
    // Keyboard steps move one card per keypress; direction determines before vs after even when
    // cards have unequal heights. Pointer drags use the over card's midpoint to avoid flicker.
    if (event.activatorEvent instanceof KeyboardEvent) {
      const from = statusInLayout(currentLayout, activeId)
      const to = columnOfInLayout(currentLayout, overId)
      if (from && from === to) {
        return currentLayout[from].indexOf(activeId) < currentLayout[from].indexOf(overId)
      }
      return false
    }
    const translated = event.active.rect.current.translated
    const over = event.over
    return (
      translated !== null && over !== null && translated.top + translated.height / 2 > over.rect.top + over.rect.height / 2
    )
  }

  function handleDragStart(event: DragStartEvent) {
    updateDrag({ activeId: String(event.active.id), layout, overStatus: null })
  }

  function handleDragOver(event: DragOverEvent) {
    const current = dragRef.current
    if (!current) return
    const overId = event.over ? String(event.over.id) : null
    const nextLayout =
      overId === null
        ? current.layout
        : moveInLayout(
            current.layout,
            current.activeId,
            overId,
            placeAfterFor(event, current.layout, current.activeId, overId),
          )
    const overStatus = overId === null ? null : columnOfInLayout(nextLayout, overId)
    if (nextLayout === current.layout && overStatus === current.overStatus) return
    updateDrag({ ...current, layout: nextLayout, overStatus })
  }

  function handleDragEnd(event: DragEndEvent) {
    const current = dragRef.current
    updateDrag(null)
    if (!current) return
    const overId = event.over ? String(event.over.id) : null
    const finalLayout =
      overId === null
        ? current.layout
        : moveInLayout(
            current.layout,
            current.activeId,
            overId,
            placeAfterFor(event, current.layout, current.activeId, overId),
          )
    // A card still being saved is not on the server, so it can never be a move's neighbour.
    const plan = planDrop(
      tasks.filter((task) => !isProvisional(task.id)),
      finalLayout,
      current.activeId,
      overId,
    )
    if (!plan) return
    setSettling(finalLayout)
    moveTask.mutate(
      { taskId: current.activeId, move: plan.move, provisionalRank: plan.provisionalRank },
      {
        onError: () => toast.show({ text: MOVE_FAILED_MESSAGE, tone: 'error' }),
        onSettled: () => setSettling((shown) => (shown === finalLayout ? null : shown)),
      },
    )
  }

  function showOnPhone(status: Status) {
    setShownOnPhone(status)
    const scroller = scrollerRef.current
    const column = scroller?.querySelector<HTMLElement>(`[data-column="${status}"]`)
    if (!scroller || !column) return
    const left = column.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft
    scroller.scrollTo({ left, behavior: reduceMotion ? 'auto' : 'smooth' })
  }

  function handleScroll() {
    const scroller = scrollerRef.current
    if (scroller) setShownOnPhone(columnInView(scroller))
  }

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={() => updateDrag(null)}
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
          {/* Phones show one column at a time, so a segmented switcher says where the other two are. Desktop shows all three. */}
          <div
            role="group"
            aria-label="Show column"
            className="grid grid-cols-3 gap-1 rounded-lg border border-pc-line bg-pc-surface p-1 md:hidden"
          >
            {STATUSES.map((status) => (
              <button
                key={status}
                type="button"
                aria-current={shownOnPhone === status ? 'true' : undefined}
                onClick={() => showOnPhone(status)}
                className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] focus-visible:outline-2 focus-visible:outline-pc-accent ${
                  shownOnPhone === status ? 'bg-pc-accent-soft font-medium text-pc-accent' : 'text-pc-muted'
                }`}
              >
                <span>{STATUS_LABEL[status]}</span>
                <span className="tabular-nums text-[12px]">{layout[status].length}</span>
              </button>
            ))}
          </div>
          {/* Phones swipe between full-width columns; desktop shows all three side by side. The scrollbar is hidden, the switcher above replaces it. */}
          <div
            ref={scrollerRef}
            onScroll={handleScroll}
            className="flex snap-x snap-mandatory gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:grid md:snap-none md:grid-cols-3 md:overflow-visible"
          >
            {STATUSES.map((status) => (
              <Column
                key={status}
                status={status}
                tasks={columnTasks(status)}
                filtering={filtering}
                boardEmpty={tasks.length === 0}
                highlighted={drag?.overStatus === status}
                today={today}
                onOpenTask={onOpenTask}
              />
            ))}
          </div>
        </div>
        {/* No drop animation when the user asks for less motion: the card lands at once. */}
        <DragOverlay dropAnimation={reduceMotion ? null : undefined}>
          {activeTask && activeStatus ? (
            <CardBody task={{ ...activeTask, status: activeStatus }} today={today} lifted />
          ) : null}
        </DragOverlay>
      </DndContext>
    </>
  )
}
