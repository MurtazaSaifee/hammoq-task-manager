import { endOfWeek } from './dates'
import type { Priority, Task } from './task'

/**
 * Due-date filter buckets (user stories 51 and 53). Only one bucket applies at a time.
 * - overdue: due before today, and not done (a finished task is never overdue)
 * - today: due today
 * - this_week: due from today up to and including the Sunday that ends the ISO week (Monday start)
 * - no_date: no due date
 */
export const DUE_FILTERS = ['overdue', 'today', 'this_week', 'no_date'] as const
export type DueFilter = (typeof DUE_FILTERS)[number]

export interface TaskFilters {
  /** Free-text search over title and notes. Blank means no search. */
  query: string
  /** Matches a task whose priority is any of these. Empty means any priority. */
  priorities: Priority[]
  /** Matches a task that has any of these tags. Empty means any tag. Tags are already normalised. */
  tags: string[]
  due: DueFilter | null
}

export const EMPTY_FILTERS: TaskFilters = { query: '', priorities: [], tags: [], due: null }

/** The part of a task the filters look at. */
export type FilterableTask = Pick<Task, 'title' | 'description' | 'priority' | 'tags' | 'dueDate' | 'status'>

/** True when any filter narrows the board. A blank search does not narrow it. */
export function hasActiveFilters(filters: TaskFilters): boolean {
  return (
    filters.query.trim() !== '' || filters.priorities.length > 0 || filters.tags.length > 0 || filters.due !== null
  )
}

/**
 * Whether a task passes every active filter. Groups combine with AND; within a group, any
 * selected value matches (priorities and tags are "any of"). `today` is a `YYYY-MM-DD` calendar
 * date, so the rule is the same on every machine and in tests.
 */
export function matchesFilters(task: FilterableTask, filters: TaskFilters, today: string): boolean {
  return (
    matchesQuery(task, filters.query) &&
    (filters.priorities.length === 0 || filters.priorities.includes(task.priority)) &&
    (filters.tags.length === 0 || filters.tags.some((tag) => task.tags.includes(tag))) &&
    (filters.due === null || matchesDue(task, filters.due, today))
  )
}

function matchesQuery(task: FilterableTask, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (needle === '') return true
  return task.title.toLowerCase().includes(needle) || task.description.toLowerCase().includes(needle)
}

function matchesDue(task: Pick<FilterableTask, 'status' | 'dueDate'>, due: DueFilter, today: string): boolean {
  const { dueDate, status } = task
  if (due === 'no_date') return dueDate === null
  if (dueDate === null) return false
  // Calendar dates are YYYY-MM-DD, so string order is date order.
  switch (due) {
    case 'overdue':
      return status !== 'done' && dueDate < today
    case 'today':
      return dueDate === today
    case 'this_week':
      return dueDate >= today && dueDate <= endOfWeek(today)
  }
}
