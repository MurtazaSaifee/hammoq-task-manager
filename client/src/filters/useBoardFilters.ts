import { useCallback, useEffect, useState } from 'react'
import {
  DUE_FILTERS,
  EMPTY_FILTERS,
  PRIORITIES,
  normalizeTag,
  type DueFilter,
  type Priority,
  type TaskFilters,
} from '@task-manager/shared'

/**
 * Board filters live in the URL (ADR-0004): `q` for search, `priority` and `tags` (repeatable),
 * and `due`. Unknown or malformed values are ignored. Other parameters, such as `task` for the
 * open drawer, are left alone.
 */
const FILTER_KEYS = ['q', 'priority', 'tags', 'due'] as const

const isPriority = (value: string): value is Priority => (PRIORITIES as readonly string[]).includes(value)
const isDueFilter = (value: string): value is DueFilter => (DUE_FILTERS as readonly string[]).includes(value)
const unique = <T,>(values: T[]): T[] => [...new Set(values)]

export function readFilters(search: string): TaskFilters {
  const params = new URLSearchParams(search)
  const dueParam = params.get('due') ?? ''
  return {
    query: params.get('q') ?? '',
    priorities: unique(params.getAll('priority').filter(isPriority)),
    tags: unique(params.getAll('tags').map(normalizeTag).filter((tag) => tag !== '')),
    due: isDueFilter(dueParam) ? dueParam : null,
  }
}

/** Writes the filters into the current address, replacing the previous filter parameters. */
function writeFilters(filters: TaskFilters): void {
  const url = new URL(window.location.href)
  for (const key of FILTER_KEYS) url.searchParams.delete(key)
  if (filters.query !== '') url.searchParams.set('q', filters.query)
  for (const priority of filters.priorities) url.searchParams.append('priority', priority)
  for (const tag of filters.tags) url.searchParams.append('tags', tag)
  if (filters.due !== null) url.searchParams.set('due', filters.due)
  // replaceState, not pushState: typing in search must not fill the history with one entry per key.
  window.history.replaceState(window.history.state, '', url)
}

/** Board filter state, synced both ways with the URL. Back and Forward move the filters with it. */
export function useBoardFilters() {
  const [filters, setState] = useState<TaskFilters>(() => readFilters(window.location.search))

  useEffect(() => {
    const onPopState = () => setState(readFilters(window.location.search))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const setFilters = useCallback((next: TaskFilters) => {
    setState(next)
    writeFilters(next)
  }, [])

  const clearFilters = useCallback(() => setFilters(EMPTY_FILTERS), [setFilters])

  return { filters, setFilters, clearFilters }
}
