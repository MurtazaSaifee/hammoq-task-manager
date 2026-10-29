import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toCalendarDate } from '@task-manager/shared'
import { Board } from './board/Board'
import { TaskDrawer } from './drawer/TaskDrawer'
import { useTaskParam } from './drawer/useTaskParam'
import { FilterChips } from './filters/FilterChips'
import { SearchField } from './filters/SearchField'
import { useBoardFilters } from './filters/useBoardFilters'
import { ToastProvider } from './ui/ToastProvider'

interface AppProps {
  /** Today's calendar date (`YYYY-MM-DD`). Tests pass a fixed one; by default it is the browser's local date. */
  today?: string
}

/** The whole client. Owns the query client, so tests can render <App/> on its own. */
export function App({ today }: AppProps = {}) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }),
  )

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BoardPage today={today} />
      </ToastProvider>
    </QueryClientProvider>
  )
}

function BoardPage({ today: todayOverride }: AppProps) {
  const { target, openTask, openNew, close } = useTaskParam()
  const { filters, setFilters, clearFilters } = useBoardFilters()
  const today = todayOverride ?? toCalendarDate(new Date())

  return (
    <main className="mx-auto min-h-dvh max-w-6xl px-4 py-6 md:px-6">
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-lg font-semibold text-pc-ink">Board</h1>
        <SearchField value={filters.query} onChange={(query) => setFilters({ ...filters, query })} />
        <button
          type="button"
          onClick={openNew}
          className="ml-auto rounded-md bg-pc-ink px-3 py-1.5 text-[13px] font-medium text-pc-surface hover:opacity-90 focus-visible:outline-2 focus-visible:outline-pc-accent"
        >
          New task
        </button>
      </div>
      <div className="mb-4">
        <FilterChips filters={filters} onChange={setFilters} />
      </div>
      <Board onOpenTask={openTask} filters={filters} today={today} onClearFilters={clearFilters} />
      {target !== null && <TaskDrawer key={target} target={target} onClose={close} />}
    </main>
  )
}
