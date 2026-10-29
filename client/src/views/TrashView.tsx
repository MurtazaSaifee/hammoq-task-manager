import { useEffect, useRef, useState } from 'react'
import type { Task } from '@task-manager/shared'
import { STATUS_LABEL } from '../board/labels'
import { EmptyState, ROW_BUTTON, ViewHeading, ViewStatus } from './shared'
import { useTaskActions } from './useTaskActions'
import { useTasksView } from './useTasksView'

/** Deleted tasks. Restore brings a task back to the top of its column (or to the Archive, if it was archived). */
export function TrashView() {
  const trash = useTasksView('trash')
  const actions = useTaskActions()
  const [confirming, setConfirming] = useState<Task | null>(null)
  const tasks = trash.data ?? []

  return (
    <section>
      <ViewHeading
        title="Trash"
        count={trash.data?.length}
        description="Deleted tasks wait here until you restore them or delete them forever."
      />
      <ViewStatus
        isPending={trash.isPending}
        isError={trash.isError}
        loading="Loading the trash…"
        failed="Couldn't load the trash. Refresh the page to try again."
      />
      {trash.data && tasks.length === 0 && <EmptyState>Trash is empty. Nothing to restore or delete.</EmptyState>}
      {tasks.length > 0 && (
        <ul aria-label="Trashed tasks" className="flex flex-col gap-2">
          {tasks.map((task) => (
            <li
              key={task.id}
              className="flex items-center gap-3 rounded-md border border-pc-line bg-pc-surface px-3 py-2.5 text-[13px] text-pc-ink"
            >
              <span data-task-title className="min-w-0 flex-1 break-words">
                {task.title}
              </span>
              <span className="shrink-0 text-[12px] text-pc-muted">{STATUS_LABEL[task.status]}</span>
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
            </li>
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
