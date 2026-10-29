import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toCalendarDate, type TaskView } from '@task-manager/shared'
import { Board } from './board/Board'
import { TaskDrawer } from './drawer/TaskDrawer'
import { useTaskParam } from './drawer/useTaskParam'
import { FilterChips } from './filters/FilterChips'
import { SearchField } from './filters/SearchField'
import { useBoardFilters } from './filters/useBoardFilters'
import { ToastProvider } from './ui/Toaster'
import { ArchiveView } from './views/ArchiveView'
import { TrashView } from './views/TrashView'
import { ViewNav } from './views/ViewNav'
import { useTaskView } from './views/useTaskView'
import { useTasksView } from './views/useTasksView'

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
        <AppShell today={today} />
      </ToastProvider>
    </QueryClientProvider>
  )
}

/** The view switch, and the one view on screen: the board, the Archive or the Trash. */
function AppShell({ today }: AppProps) {
  const { view, setView } = useTaskView()

  // The counts come from the same queries the views use, so they cost no extra requests.
  const board = useTasksView('board')
  const archive = useTasksView('archive')
  const trash = useTasksView('trash')
  const counts: Partial<Record<TaskView, number>> = {
    board: board.data?.length,
    archive: archive.data?.length,
    trash: trash.data?.length,
  }

  return (
    <div className="min-h-dvh md:pl-16">
      <ViewNav view={view} counts={counts} onChange={setView} />
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:px-6 md:pb-6">
        {view === 'board' && <BoardPage today={today} />}
        {view === 'archive' && <ArchiveView />}
        {view === 'trash' && <TrashView />}
      </main>
    </div>
  )
}

/** The board with its search, filters and drawer. Only mounted while the board is the view on screen. */
function BoardPage({ today: todayOverride }: AppProps) {
  const { target, openTask, openNew, close } = useTaskParam()
  const { filters, setFilters, clearFilters } = useBoardFilters()
  const today = todayOverride ?? toCalendarDate(new Date())

  return (
    <>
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
    </>
  )
}
