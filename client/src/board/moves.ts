import { STATUSES, compareBoardOrder, rankBetween, type Status, type Task, type TaskMove } from '@task-manager/shared'

export interface MovePlan {
  /** What the server receives. It never includes a rank: the server computes that. */
  move: TaskMove
  /** Where the card sits until the server answers. Strictly between its neighbours. */
  provisionalRank: string
}

/**
 * The column layout the board shows during a drag: the task ids in each column, in order. It holds
 * only the visible tasks (after filters), so it is the rendering, not the source of neighbours.
 */
export type Layout = Record<Status, string[]>

function isStatus(id: string): id is Status {
  return (STATUSES as readonly string[]).includes(id)
}

/** The layout of the given tasks, each column in board order. */
export function layoutOf(tasks: Task[]): Layout {
  const layout: Layout = { todo: [], in_progress: [], done: [] }
  for (const task of [...tasks].sort(compareBoardOrder)) layout[task.status].push(task.id)
  return layout
}

/** The column a task id sits in within a layout, or null when no column holds it. */
export function statusInLayout(layout: Layout, id: string): Status | null {
  return STATUSES.find((status) => layout[status].includes(id)) ?? null
}

/** The column a drag target sits in: a column id is its own status, a card id maps to its column. */
export function columnOfInLayout(layout: Layout, id: string): Status | null {
  return isStatus(id) ? id : statusInLayout(layout, id)
}

/**
 * The column layout after a card is dragged over `overId` (a card or a column id).
 *
 * Across columns or within the same column, `activeId` is placed before `overId`, or after it when
 * `placeAfter` is true (the pointer is past that card's midpoint). Over a column id it lands at the
 * end. Keeping `layout` updated during drag ensures the preview, drop target, and post-drop
 * settling layout always match what the user sees on screen. Returns the same layout object when
 * nothing changes.
 */
export function moveInLayout(layout: Layout, activeId: string, overId: string, placeAfter: boolean): Layout {
  if (overId === activeId) return layout
  const from = statusInLayout(layout, activeId)
  const to = isStatus(overId) ? overId : statusInLayout(layout, overId)
  if (!from || !to) return layout

  const remaining = layout[from].filter((id) => id !== activeId)
  if (from === to) {
    const overIndex = isStatus(overId) ? -1 : remaining.indexOf(overId)
    const index = overIndex === -1 ? remaining.length : overIndex + (placeAfter ? 1 : 0)
    if (layout[from].indexOf(activeId) === index) return layout
    const nextColumn = [...remaining]
    nextColumn.splice(index, 0, activeId)
    return { ...layout, [from]: nextColumn }
  }

  const target = [...layout[to]]
  const overIndex = isStatus(overId) ? -1 : target.indexOf(overId)
  const index = overIndex === -1 ? target.length : overIndex + (placeAfter ? 1 : 0)
  target.splice(index, 0, activeId)
  return { ...layout, [from]: remaining, [to]: target }
}

/**
 * Turns a drop into a move. `overId` is the card or column the card was dropped on (a column drop
 * is the column's status). Returns null when nothing changes, so no request is sent.
 *
 * Within a column this follows arrayMove: dragging down lands after the card it was dropped on,
 * dragging up lands before it. Across columns the card lands before the card it was dropped on.
 */
export function planMove(
  tasks: Task[],
  activeId: string,
  targetStatus: Status,
  overId: string,
): MovePlan | null {
  if (overId === activeId) return null
  const active = tasks.find((t) => t.id === activeId)
  if (!active) return null

  const column = tasks.filter((t) => t.status === targetStatus).sort(compareBoardOrder)
  const others = column.filter((t) => t.id !== activeId)
  const sameColumn = active.status === targetStatus
  const fromIndex = sameColumn ? column.findIndex((t) => t.id === activeId) : -1
  const overIndex = others.findIndex((t) => t.id === overId)

  let index: number
  if (overIndex === -1) {
    // Dropped on the column itself (or on empty space in it): the bottom.
    index = others.length
  } else if (sameColumn && fromIndex < column.findIndex((t) => t.id === overId)) {
    index = overIndex + 1
  } else {
    index = overIndex
  }
  if (sameColumn && index === fromIndex) return null

  const prev = others[index - 1] ?? null
  const next = others[index] ?? null
  return {
    move: {
      version: active.version,
      status: targetStatus,
      prevId: prev?.id ?? null,
      nextId: next?.id ?? null,
    },
    provisionalRank: rankBetween(prev?.rank ?? null, next?.rank ?? null),
  }
}

/**
 * The move for a drop, given the layout the user saw while dragging (`layout`) and the card or
 * column it was released over (`overId`, null when released outside the board).
 *
 * Both the target column and the card's slot come directly from `layout`, because the drag preview
 * keeps both same-column and cross-column order up to date. The neighbours are resolved against the
 * full board (`tasks`), so cards hidden by active filters still count.
 */
export function planDrop(tasks: Task[], layout: Layout, activeId: string, overId: string | null): MovePlan | null {
  if (overId === null) return null
  const active = tasks.find((t) => t.id === activeId)
  const target = statusInLayout(layout, activeId)
  if (!active || !target) return null

  const visibleColumn = layout[target]
  const visibleIndex = visibleColumn.indexOf(activeId)
  const nextVisibleId = visibleColumn[visibleIndex + 1] ?? null

  const column = tasks.filter((t) => t.status === target).sort(compareBoardOrder)
  const sameColumn = active.status === target
  const fromIndex = sameColumn ? column.findIndex((t) => t.id === activeId) : -1
  const others = column.filter((t) => t.id !== activeId)

  const insertIndex = nextVisibleId === null ? others.length : others.findIndex((t) => t.id === nextVisibleId)
  const index = insertIndex === -1 ? others.length : insertIndex
  if (sameColumn && index === fromIndex) return null

  const prev = others[index - 1] ?? null
  const next = others[index] ?? null
  return {
    move: {
      version: active.version,
      status: target,
      prevId: prev?.id ?? null,
      nextId: next?.id ?? null,
    },
    provisionalRank: rankBetween(prev?.rank ?? null, next?.rank ?? null),
  }
}
