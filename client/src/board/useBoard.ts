import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { compareBoardOrder, type Task, type TaskMove, type TaskPatch } from '@task-manager/shared'
import { createTask, fetchBoard, moveTask, updateTask } from '../api/client'

export const BOARD_QUERY_KEY = ['tasks', 'board'] as const

export function useBoard() {
  return useQuery({ queryKey: BOARD_QUERY_KEY, queryFn: fetchBoard })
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
 * server's answer replaces it, and a failure restores the board from before the move.
 */
export function useMoveTask() {
  const queryClient = useQueryClient()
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
    onSuccess: ({ task }) => {
      queryClient.setQueryData<Task[]>(BOARD_QUERY_KEY, (tasks) =>
        tasks?.map((t) => (t.id === task.id ? task : t)).sort(compareBoardOrder),
      )
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY }),
  })
}

/** Saves a task edit, then refetches the board so cards show the saved values. */
export function useSaveTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TaskPatch }) => updateTask(id, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: BOARD_QUERY_KEY }),
  })
}
