import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { TaskView } from '@task-manager/shared'
import { Board } from './board/Board'
import { TaskDrawer } from './drawer/TaskDrawer'
import { useTaskParam } from './drawer/useTaskParam'
import { ToastProvider } from './ui/Toaster'
import { ArchiveView } from './views/ArchiveView'
import { TrashView } from './views/TrashView'
import { ViewNav } from './views/ViewNav'
import { useTaskView } from './views/useTaskView'
import { useTasksView } from './views/useTasksView'

/** The whole client. Owns the query client, so tests can render <App/> on its own. */
export function App() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }),
  )

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </QueryClientProvider>
  )
}

/** The view switch, and the one view on screen: the board, the Archive or the Trash. */
function AppShell() {
  const { view, setView } = useTaskView()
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

  return (
    <div className="min-h-dvh md:pl-16">
      <ViewNav view={view} counts={counts} onChange={setView} />
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:px-6 md:pb-6">
        {view === 'board' && (
          <>
            <div className="mb-4 flex items-center gap-3">
              <h1 className="text-lg font-semibold text-pc-ink">Board</h1>
              <button
                type="button"
                onClick={openNew}
                className="ml-auto rounded-md bg-pc-ink px-3 py-1.5 text-[13px] font-medium text-pc-surface hover:opacity-90 focus-visible:outline-2 focus-visible:outline-pc-accent"
              >
                New task
              </button>
            </div>
            <Board onOpenTask={openTask} />
            {target !== null && <TaskDrawer key={target} target={target} onClose={close} />}
          </>
        )}
        {view === 'archive' && <ArchiveView />}
        {view === 'trash' && <TrashView />}
      </main>
    </div>
  )
}
