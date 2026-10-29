import type { TaskView } from '@task-manager/shared'

/**
 * Query keys for task data. Every key starts with `tasks`, so one invalidation refreshes the board and
 * every view. The board key is the one the drawer and the move code read and write.
 */
export const taskKeys = {
  all: ['tasks'] as const,
  board: ['tasks', 'board'] as const,
  view: (view: TaskView) => ['tasks', view] as const,
}
