import { useCallback, useEffect, useState } from 'react'

/** The URL parameter for search, the same `q` the board uses (ADR-0004), so a search survives a reload. */
const PARAM = 'q'

function readQuery(): string {
  return new URLSearchParams(window.location.search).get(PARAM) ?? ''
}

/**
 * Search over a list view (Archive, Trash). The query lives in the URL as `q`, like the board's search.
 * Typing replaces the history entry rather than adding one per key, and Back and Forward move it.
 */
export function useListSearch() {
  const [query, setState] = useState(readQuery)

  useEffect(() => {
    const onPopState = () => setState(readQuery())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const setQuery = useCallback((next: string) => {
    setState(next)
    const url = new URL(window.location.href)
    if (next === '') url.searchParams.delete(PARAM)
    else url.searchParams.set(PARAM, next)
    window.history.replaceState(window.history.state, '', url)
  }, [])

  return [query, setQuery] as const
}
