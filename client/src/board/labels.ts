import type { Priority, Status } from '@task-manager/shared'

export const STATUS_LABEL: Record<Status, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
}

export const EMPTY_COLUMN_TEXT: Record<Status, string> = {
  todo: 'Nothing to do yet.',
  in_progress: 'Nothing in progress.',
  done: 'Nothing finished yet.',
}

export const PRIORITY_LABEL: Record<Priority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}
