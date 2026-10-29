import { useCallback, useEffect, useState } from 'react'
import { taskViewSchema, type TaskView } from '@task-manager/shared'

/** The URL parameter that names the view: board (the default), archive or trash. */
const PARAM = 'view'
const DEFAULT_VIEW: TaskView = 'board'

function readView(): TaskView {
  const parsed = taskViewSchema.safeParse(new URLSearchParams(window.location.search).get(PARAM))
  return parsed.success ? parsed.data : DEFAULT_VIEW
}

/**
 * The current view lives in the URL (?view=), so a reload keeps it and Back and Forward move between views.
 * Switching view closes the open task drawer, which only the board shows.
 */
export function useTaskView() {
  const [view, setViewState] = useState<TaskView>(readView)

  useEffect(() => {
    const onPopState = () => setViewState(readView())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const setView = useCallback(
    (next: TaskView) => {
      if (next === view) return
      const url = new URL(window.location.href)
      url.searchParams.set(PARAM, next)
      url.searchParams.delete('task')
      window.history.pushState(null, '', url)
      setViewState(next)
      // pushState fires no event, so tell the drawer's listener that the task param has gone.
      window.dispatchEvent(new PopStateEvent('popstate'))
    },
    [view],
  )

  return { view, setView }
}
