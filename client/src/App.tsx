import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Board } from './board/Board'

/** The whole client. Owns the query client, so tests can render <App/> on its own. */
export function App() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }),
  )

  return (
    <QueryClientProvider client={queryClient}>
      <main className="mx-auto min-h-dvh max-w-6xl px-4 py-6 md:px-6">
        <h1 className="mb-4 text-lg font-semibold text-pc-ink">Board</h1>
        <Board />
      </main>
    </QueryClientProvider>
  )
}
