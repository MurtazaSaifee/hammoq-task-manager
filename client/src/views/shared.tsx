import type { ReactNode } from 'react'

/** Small pieces shared by the Archive and Trash list views. */

export const ROW_BUTTON =
  'shrink-0 rounded-md border border-pc-line-strong px-2.5 py-1 text-[12px] text-pc-ink hover:bg-pc-canvas focus-visible:outline-2 focus-visible:outline-pc-accent'

export function ViewHeading({ title, count, description }: { title: string; count?: number; description: string }) {
  return (
    <div className="mb-4">
      <div className="flex items-center gap-2">
        <h1 className="text-lg font-semibold text-pc-ink">{title}</h1>
        {count !== undefined && <span className="text-[12px] tabular-nums text-pc-muted">{count}</span>}
      </div>
      <p className="mt-1 text-[13px] text-pc-muted">{description}</p>
    </div>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-pc-line-strong px-4 py-8 text-center text-[13px] text-pc-muted">{children}</p>
}

export function ViewStatus({ isPending, isError, loading, failed }: { isPending: boolean; isError: boolean; loading: string; failed: string }) {
  if (isPending) return <p role="status" className="text-[13px] text-pc-muted">{loading}</p>
  if (isError) return <p role="alert" className="text-[13px] text-pc-danger">{failed}</p>
  return null
}
