import { STATUS_LABEL } from '../board/labels'
import { EmptyState, ROW_BUTTON, ViewHeading, ViewStatus } from './shared'
import { useTaskActions } from './useTaskActions'
import { useTasksView } from './useTasksView'

/** Archived tasks. Unarchive puts a task back at the top of its column. */
export function ArchiveView() {
  const archive = useTasksView('archive')
  const actions = useTaskActions()
  const tasks = archive.data ?? []

  return (
    <section>
      <ViewHeading
        title="Archive"
        count={archive.data?.length}
        description="Finished work, out of the way. Unarchive a task to put it back at the top of its column."
      />
      <ViewStatus
        isPending={archive.isPending}
        isError={archive.isError}
        loading="Loading the archive…"
        failed="Couldn't load the archive. Refresh the page to try again."
      />
      {archive.data && tasks.length === 0 && (
        <EmptyState>Nothing archived yet. Archive a finished task from the board and it waits here.</EmptyState>
      )}
      {tasks.length > 0 && (
        <ul aria-label="Archived tasks" className="flex flex-col gap-2">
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
                aria-label={`Unarchive ${task.title}`}
                onClick={() => void actions.unarchive(task)}
                className={ROW_BUTTON}
              >
                Unarchive
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
