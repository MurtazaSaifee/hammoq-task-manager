import { useEffect, useRef, useState } from 'react'
import { EMPTY_FILTERS, hasActiveFilters, matchesFilters, type Task } from '@task-manager/shared'
import { SearchField } from '../filters/SearchField'
import { useSearchShortcut } from '../filters/useSearchShortcut'
import { EmptyState, ROW_BUTTON, ViewHeading, ViewStatus } from './shared'
import { TaskRow } from './TaskRow'
import { useListSearch } from './useListSearch'
import { useTaskActions } from './useTaskActions'
import { useTasksView } from './useTasksView'

/**
 * Deleted tasks. Restore brings a task back to the top of its column (or to the Archive, if it was archived).
 * Search filters them by title and notes, using the same `q` as the board.
 */
export function TrashView({ today }: { today: string }) {
  const trash = useTasksView('trash')
  const actions = useTaskActions()
  const [confirming, setConfirming] = useState<Task | null>(null)
  const [query, setQuery] = useListSearch()
  const searchRef = useRef<HTMLInputElement>(null)
  useSearchShortcut(searchRef, true)

  const all = trash.data ?? []
  const filter = { ...EMPTY_FILTERS, query }
  const tasks = all.filter((task) => matchesFilters(task, filter, today))
  const searching = hasActiveFilters(filter)

  return (
    <section>
      <ViewHeading
        title="Trash"
        count={trash.data && (searching ? tasks.length : all.length)}
        description="Deleted tasks wait here until you restore them or delete them forever."
      />
      <div className="mb-4">
        <SearchField value={query} onChange={setQuery} inputRef={searchRef} />
      </div>
      <ViewStatus
        isPending={trash.isPending}
        isError={trash.isError}
        loading="Loading the trash…"
        failed="Couldn't load the trash. Refresh the page to try again."
      />
      {trash.data && all.length === 0 && <EmptyState>Trash is empty. Nothing to restore or delete.</EmptyState>}
      {all.length > 0 && tasks.length === 0 && <EmptyState>No tasks match your search.</EmptyState>}
      {tasks.length > 0 && (
        <ul aria-label="Trashed tasks" className="flex flex-col gap-2">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} today={today}>
              <button
                type="button"
                aria-label={`Restore ${task.title}`}
                onClick={() => void actions.restore(task)}
                className={ROW_BUTTON}
              >
                Restore
              </button>
              <button
                type="button"
                aria-label={`Delete forever ${task.title}`}
                onClick={() => setConfirming(task)}
                className="shrink-0 rounded-md border border-pc-danger/40 px-2.5 py-1 text-[12px] text-pc-danger hover:bg-pc-canvas focus-visible:outline-2 focus-visible:outline-pc-accent"
              >
                Delete forever
              </button>
            </TaskRow>
          ))}
        </ul>
      )}

      {confirming && (
        <ConfirmDelete
          task={confirming}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const task = confirming
            setConfirming(null)
            void actions.deleteForever(task)
          }}
        />
      )}
    </section>
  )
}

/** Asks before a task is removed for good. Cancel has focus, so Enter or Escape is the safe choice. */
function ConfirmDelete({ task, onCancel, onConfirm }: { task: Task; onCancel: () => void; onConfirm: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => cancelRef.current?.focus(), [])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel()
      }}
    >
      <div aria-hidden="true" className="absolute inset-0 bg-pc-ink/20" />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-title"
        aria-describedby="confirm-delete-body"
        className="relative w-full max-w-sm rounded-lg border border-pc-line bg-pc-surface p-5 shadow-xl"
      >
        <h2 id="confirm-delete-title" className="text-sm font-semibold text-pc-ink">
          Delete forever?
        </h2>
        <p id="confirm-delete-body" className="mt-2 text-[13px] text-pc-muted">
          &ldquo;{task.title}&rdquo; is removed for good. This cannot be undone.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="rounded-md border border-pc-line-strong px-3 py-1.5 text-[13px] text-pc-ink hover:bg-pc-canvas focus-visible:outline-2 focus-visible:outline-pc-accent"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-md bg-pc-danger px-3 py-1.5 text-[13px] font-medium text-pc-surface hover:opacity-90 focus-visible:outline-2 focus-visible:outline-pc-accent"
          >
            Delete forever
          </button>
        </div>
      </div>
    </div>
  )
}
