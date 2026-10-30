import { useCallback, useEffect, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toCalendarDate, type TaskFilters, type TaskView } from '@task-manager/shared'
import { Board } from './board/Board'
import { TaskDrawer } from './drawer/TaskDrawer'
import { useTaskParam } from './drawer/useTaskParam'
import { FilterChips } from './filters/FilterChips'
import { SearchField } from './filters/SearchField'
import { useBoardFilters } from './filters/useBoardFilters'
import { isNewTaskShortcut, isTypingTarget } from './shortcuts/keys'
import { useSearchShortcut } from './filters/useSearchShortcut'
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
function AppShell({ today: todayOverride }: AppProps) {
  const { view, setView } = useTaskView()
  // The open drawer belongs to the board, so the shell owns it: `C` and the phone's New tab use it from any view.
  const { target, openTask, openNew, close } = useTaskParam()

  // The counts come from the same queries the views use, so they cost no extra requests.
  const board = useTasksView('board')
  const archive = useTasksView('archive')
  const trash = useTasksView('trash')
  const counts: Partial<Record<TaskView, number>> = {
    board: board.data?.length,
    archive: archive.data?.length,
    trash: trash.data?.length,
  }

  // The calendar date the due labels are computed against: the prop in tests, otherwise the browser's date.
  const today = todayOverride ?? toCalendarDate(new Date())

  // New task from any view: switch to the board, then open the drawer on a new task.
  const startNewTask = useCallback(() => {
    if (view !== 'board') setView('board')
    openNew()
  }, [view, setView, openNew])

  // `C` starts a task. It is off while the drawer is open, since the drawer is modal.
  const drawerOpen = view === 'board' && target !== null
  useEffect(() => {
    if (drawerOpen) return
    function onKeyDown(event: KeyboardEvent) {
      if (isTypingTarget(event.target) || !isNewTaskShortcut(event)) return
      event.preventDefault()
      startNewTask()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen, startNewTask])

  return (
    <div className="min-h-dvh md:pl-16">
      <ViewNav view={view} counts={counts} onChange={setView} onNew={startNewTask} />
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:px-6 md:pb-6">
        {view === 'board' && (
          <BoardPage today={todayOverride} target={target} openTask={openTask} openNew={openNew} close={close} />
        )}
        {view === 'archive' && <ArchiveView today={today} />}
        {view === 'trash' && <TrashView today={today} />}
      </main>
    </div>
  )
}

/** The board with its search, filters and drawer. Only mounted while the board is the view on screen. */
interface BoardPageProps extends AppProps {
  /** The open drawer's target: a task id, `new`, or null when no drawer is open. */
  target: string | null
  openTask: (id: string) => void
  openNew: () => void
  close: () => void
}

/** How many chip filters are on: each selected priority, each selected tag, and the due bucket. Search is not a chip. */
function activeFilterCount(filters: TaskFilters): number {
  return filters.priorities.length + filters.tags.length + (filters.due === null ? 0 : 1)
}

function BoardPage({ today: todayOverride, target, openTask, openNew, close }: BoardPageProps) {
  const { filters, setFilters, clearFilters } = useBoardFilters()
  const today = todayOverride ?? toCalendarDate(new Date())
  const searchRef = useRef<HTMLInputElement>(null)
  // Phones start with the chips folded away. Desktop ignores this and always shows them.
  const [filtersOpen, setFiltersOpen] = useState(false)

  // `/` and Cmd/Ctrl+K focus search. Off while the drawer is open, so search behind the overlay is never focused.
  useSearchShortcut(searchRef, target === null)

  const activeCount = activeFilterCount(filters)

  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-sm font-semibold text-pc-ink">Board</h1>
        <SearchField
          value={filters.query}
          onChange={(query) => setFilters({ ...filters, query })}
          inputRef={searchRef}
        />
        {/* Phones only: the chips fold away behind this button. Desktop always shows them. */}
        <button
          type="button"
          aria-expanded={filtersOpen}
          aria-controls="board-filters"
          aria-label={activeCount > 0 ? `Filters, ${activeCount} active` : 'Filters'}
          onClick={() => setFiltersOpen((open) => !open)}
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-pc-line-strong bg-pc-surface px-2.5 py-1.5 text-[13px] text-pc-ink hover:bg-pc-canvas focus-visible:outline-2 focus-visible:outline-pc-accent md:hidden"
        >
          Filters
          {activeCount > 0 && (
            <span aria-hidden="true" className="rounded-full bg-pc-accent px-1.5 text-[11px] tabular-nums text-pc-surface">
              {activeCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={openNew}
          className="ml-auto hidden rounded-md bg-pc-accent px-3 py-1.5 text-[13px] font-medium text-pc-surface hover:opacity-90 focus-visible:outline-2 focus-visible:outline-pc-accent md:block"
        >
          New task
          <kbd aria-hidden="true" className="ml-2 rounded bg-white/20 px-1 text-[12px] font-normal">
            C
          </kbd>
        </button>
      </div>
      <div id="board-filters" className={filtersOpen ? 'mb-4' : 'mb-4 hidden md:block'}>
        <FilterChips filters={filters} onChange={setFilters} />
      </div>
      <Board onOpenTask={openTask} filters={filters} today={today} onClearFilters={clearFilters} />
      {target !== null && <TaskDrawer key={target} target={target} onClose={close} />}
    </>
  )
}
