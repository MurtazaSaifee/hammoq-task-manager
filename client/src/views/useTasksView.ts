import { useQuery } from '@tanstack/react-query'
import type { TaskView } from '@task-manager/shared'
import { fetchTasks } from '../api/client'
import { taskKeys } from '../api/queryKeys'

/**
 * One task view as a query. Every view lives under the ['tasks', ...] prefix, so a change to any task
 * can refetch them all with one invalidation. The board key matches useBoard's, so they share a cache entry.
 */
export function useTasksView(view: TaskView) {
  return useQuery({ queryKey: taskKeys.view(view), queryFn: () => fetchTasks(view) })
}
