import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createTask, fetchBoard } from '../api/client'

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
