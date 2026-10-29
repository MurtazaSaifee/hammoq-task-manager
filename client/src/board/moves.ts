import { compareBoardOrder, rankBetween, type Status, type Task, type TaskMove } from '@task-manager/shared'

export interface MovePlan {
  /** What the server receives. It never includes a rank: the server computes that. */
  move: TaskMove
  /** Where the card sits until the server answers. Strictly between its neighbours. */
  provisionalRank: string
}

/**
 * Turns a drop into a move. `overId` is the card or column the card was dropped on (a column
 * drop is the column's status). Returns null when nothing changes, so no request is sent.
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
