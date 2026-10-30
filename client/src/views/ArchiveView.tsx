import { useRef } from 'react'
import { EMPTY_FILTERS, hasActiveFilters, matchesFilters } from '@task-manager/shared'
import { SearchField } from '../filters/SearchField'
import { useSearchShortcut } from '../filters/useSearchShortcut'
import { EmptyState, ROW_BUTTON, ViewHeading, ViewStatus } from './shared'
import { TaskRow } from './TaskRow'
import { useListSearch } from './useListSearch'
import { useTaskActions } from './useTaskActions'
import { useTasksView } from './useTasksView'

/**
 * Archived tasks. Unarchive puts a task back at the top of its column. Search filters them by title and
 * notes, using the same `q` as the board.
 */
export function ArchiveView({ today }: { today: string }) {
  const archive = useTasksView('archive')
  const actions = useTaskActions()
  const [query, setQuery] = useListSearch()
  const searchRef = useRef<HTMLInputElement>(null)
  useSearchShortcut(searchRef, true)

  const all = archive.data ?? []
  const filter = { ...EMPTY_FILTERS, query }
  const tasks = all.filter((task) => matchesFilters(task, filter, today))
  const searching = hasActiveFilters(filter)

  return (
    <section>
      <ViewHeading
        title="Archive"
        count={archive.data && (searching ? tasks.length : all.length)}
        description="Finished work, out of the way. Unarchive a task to put it back at the top of its column."
      />
      <div className="mb-4">
        <SearchField value={query} onChange={setQuery} inputRef={searchRef} />
      </div>
      <ViewStatus
        isPending={archive.isPending}
        isError={archive.isError}
        loading="Loading the archive…"
        failed="Couldn't load the archive. Refresh the page to try again."
      />
      {archive.data && all.length === 0 && (
        <EmptyState>Nothing archived yet. Archive a finished task from the board and it waits here.</EmptyState>
      )}
      {all.length > 0 && tasks.length === 0 && <EmptyState>No tasks match your search.</EmptyState>}
      {tasks.length > 0 && (
        <ul aria-label="Archived tasks" className="flex flex-col gap-2">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} today={today}>
              <button
                type="button"
                aria-label={`Unarchive ${task.title}`}
                onClick={() => void actions.unarchive(task)}
                className={ROW_BUTTON}
              >
                Unarchive
              </button>
            </TaskRow>
          ))}
        </ul>
      )}
    </section>
  )
}
