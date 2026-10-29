import { useCallback, useEffect, useState } from 'react'

/** The URL parameter that names the open task: a task id, or `new` for the create form. */
const PARAM = 'task'
export const NEW_TASK = 'new'

function readParam(): string | null {
  return new URLSearchParams(window.location.search).get(PARAM)
}

/**
 * The open drawer lives in the URL, so a reload reopens the same task.
 * Opening or closing pushes a history entry; Back and Forward move the drawer with it.
 */
export function useTaskParam() {
  const [target, setTarget] = useState<string | null>(readParam)

  useEffect(() => {
    const onPopState = () => setTarget(readParam())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const setParam = useCallback((next: string | null) => {
    const url = new URL(window.location.href)
    if (next === null) url.searchParams.delete(PARAM)
    else url.searchParams.set(PARAM, next)
    window.history.pushState(null, '', url)
    setTarget(next)
  }, [])

  return {
    target,
    openTask: (id: string) => setParam(id),
    openNew: () => setParam(NEW_TASK),
    close: () => setParam(null),
  }
}
