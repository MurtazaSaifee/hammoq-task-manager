import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  compareBoardOrder,
  occurrenceDueLabel,
  toCalendarDate,
  type Task,
  type TaskMove,
  type TaskMoveResponse,
  type TaskPatch,
} from '@task-manager/shared'
import { createTask, fetchBoard, moveTask, updateTask } from '../api/client'
import { useToast } from '../ui/Toaster'

export const BOARD_QUERY_KEY = ['tasks', 'board'] as const

export function useBoard() {
  return useQuery({ queryKey: BOARD_QUERY_KEY, queryFn: fetchBoard })
}

/** The board in order, with the occurrence a completion spawned added (ticket 04). */
function sortedWith(tasks: Task[], spawned: Task | undefined): Task[] {
  return (spawned ? [...tasks, spawned] : tasks).sort(compareBoardOrder)
}

function occurrenceMessage(spawned: Task): string {
  if (!spawned.dueDate) return 'Next occurrence created'
  return `Next occurrence created, due ${occurrenceDueLabel(spawned.dueDate, toCalendarDate(new Date()))}`
}

type Toast = ReturnType<typeof useToast>

/**
 * Puts a server answer into the cached board, in board order, and toasts the occurrence the save
 * or move created. Shared by a move and a drawer save, so both behave the same.
 */
function applyServerTask(queryClient: QueryClient, toast: Toast, { task, spawned }: TaskMoveResponse) {
  queryClient.setQueryData<Task[]>(BOARD_QUERY_KEY, (tasks) =>
    tasks && sortedWith(tasks.map((t) => (t.id === task.id ? task : t)), spawned),
  )
  if (spawned) toast.show({ text: occurrenceMessage(spawned) })
}

/** Creates a task, then refetches the board so the server's ranks and order are shown. */
export function useCreateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: createTask,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY }),
  })
}

export interface MoveInput {
  taskId: string
  move: TaskMove
  provisionalRank: string
}

/**
 * Moves a card. The card jumps to its new place at once (provisional rank, version bumped), the
 * server's answer replaces it, and a failure restores the board from before the move. A move into
 * Done of a repeating task also brings the next occurrence onto the board, with a toast.
 */
export function useMoveTask() {
  const queryClient = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: ({ taskId, move }: MoveInput) => moveTask(taskId, move),
    onMutate: async ({ taskId, move, provisionalRank }) => {
      await queryClient.cancelQueries({ queryKey: BOARD_QUERY_KEY })
      const previous = queryClient.getQueryData<Task[]>(BOARD_QUERY_KEY)
      if (previous) {
        queryClient.setQueryData<Task[]>(
          BOARD_QUERY_KEY,
          previous
            .map((t) =>
              t.id === taskId ? { ...t, status: move.status, rank: provisionalRank, version: t.version + 1 } : t,
            )
            .sort(compareBoardOrder),
        )
      }
      return { previous }
    },
    onError: (_error, _input, context) => {
      if (context?.previous) queryClient.setQueryData(BOARD_QUERY_KEY, context.previous)
    },
    onSuccess: (response) => applyServerTask(queryClient, toast, response),
    onSettled: () => queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY }),
  })
}

/** Saves a task edit, then refetches the board so cards show the saved values. */
export function useSaveTask() {
  const queryClient = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TaskPatch }) => updateTask(id, patch),
    onSuccess: (response) => {
      applyServerTask(queryClient, toast, response)
      return queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY })
    },
  })
}
