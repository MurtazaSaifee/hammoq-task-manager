import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Board } from './board/Board'
import { TaskDrawer } from './drawer/TaskDrawer'
import { useTaskParam } from './drawer/useTaskParam'

/** The whole client. Owns the query client, so tests can render <App/> on its own. */
export function App() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }),
  )

  return (
    <QueryClientProvider client={queryClient}>
      <BoardPage />
    </QueryClientProvider>
  )
}

function BoardPage() {
  const { target, openTask, openNew, close } = useTaskParam()

  return (
    <main className="mx-auto min-h-dvh max-w-6xl px-4 py-6 md:px-6">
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
    </main>
  )
}
