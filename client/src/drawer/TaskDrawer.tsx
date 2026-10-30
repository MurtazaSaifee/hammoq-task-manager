import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Task } from '@task-manager/shared'
import { taskKeys } from '../api/queryKeys'
import { isProvisional, useBoard } from '../board/useBoard'
import { useTaskActions } from '../views/useTaskActions'
import { TaskEditor } from './TaskEditor'
import { NEW_TASK } from './useTaskParam'

interface TaskDrawerProps {
  /** `new` for the create form, otherwise the id of the task being edited. */
  target: string
  onClose: () => void
}

/**
 * The side drawer (Precision style). Opens for a new task or an existing one, reads the task from
 * the board query, and closes on Cancel, Escape, the backdrop or a successful save. A form with
 * unsaved changes asks before it closes ("Discard changes?").
 */
export function TaskDrawer({ target, onClose }: TaskDrawerProps) {
  const queryClient = useQueryClient()
  const board = useBoard()
  const [reloads, setReloads] = useState(0)
  const [conflict, setConflict] = useState(false)
  // Whether the open form differs from what was loaded. TaskEditor reports it.
  const [dirty, setDirtyState] = useState(false)
  // True once a close was asked for on a changed form. Esc (or Discard) then closes without saving.
  const [askingDiscard, setAskingDiscard] = useState(false)
  const actions = useTaskActions()
  const isNew = target === NEW_TASK

  // Closing returns focus to whatever opened the drawer (a card, New task or C), so keyboard users keep their
  // place. It is read on the first render, before the drawer's own autofocus moves focus into it.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))
  useEffect(
    () => () => {
      if (opener?.isConnected) opener.focus()
    },
    [opener],
  )

  // Every tag on a task the app has loaded (board, archive or trash), so a tag used only on a filed or
  // trashed task still comes up as a suggestion.
  const knownTags = [
    ...new Set(
      queryClient
        .getQueriesData<Task[]>({ queryKey: ['tasks'] })
        .flatMap(([, tasks]) => tasks ?? [])
        .flatMap((task) => task.tags),
    ),
  ].sort()

  const reportDirty = useCallback((value: boolean) => {
    setDirtyState(value)
    if (!value) setAskingDiscard(false)
  }, [])

  /**
   * Esc, Cancel and the backdrop. A form with no changes closes at once. A form with changes asks first,
   * and asking again (a second Esc) discards.
   */
  const requestClose = useCallback(() => {
    if (dirty && !askingDiscard) setAskingDiscard(true)
    else onClose()
  }, [dirty, askingDiscard, onClose])

  // Escape closes the drawer wherever focus is, including the fields inside it (ticket 09).
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [requestClose])

  // Another tab saved first: refetch so the drawer shows the latest version, and remount the form on it.
  async function reloadAfterConflict() {
    await queryClient.invalidateQueries({ queryKey: taskKeys.board })
    setConflict(true)
    setReloads((count) => count + 1)
  }

  const editor = (task: Task | undefined) => (
    <TaskEditor
      key={reloads}
      task={task}
      knownTags={knownTags}
      onDone={onClose}
      onConflict={reloadAfterConflict}
      onRequestClose={requestClose}
      onDiscard={onClose}
      onDirtyChange={reportDirty}
      askingDiscard={askingDiscard && dirty}
      onKeepEditing={() => setAskingDiscard(false)}
    />
  )

  if (isNew) {
    return (
      <Panel label="New task" onBackdropClick={requestClose}>
        {editor(undefined)}
      </Panel>
    )
  }

  if (board.isPending) return null

  if (board.isError) {
    return (
      <Panel label="Edit task" onBackdropClick={requestClose}>
        <Notice role="alert">Couldn&apos;t load this task. Close and try again.</Notice>
        <CloseButton onClose={onClose} />
      </Panel>
    )
  }

  if (isProvisional(target)) {
    return (
      <Panel label="Edit task" onBackdropClick={requestClose}>
        <Notice role="status">This task is still being saved. Close and open it again in a moment.</Notice>
        <CloseButton onClose={onClose} />
      </Panel>
    )
  }

  const task = board.data.find((candidate) => candidate.id === target)
  if (!task) {
    return (
      <Panel label="Edit task" onBackdropClick={requestClose}>
        <Notice role="status">This task no longer exists. It may have been deleted.</Notice>
        <CloseButton onClose={onClose} />
      </Panel>
    )
  }

  // Archive and Delete close the drawer first, then run; the Undo toast brings the task back.
  const headerActions = (
    <>
      <HeaderButton
        onClick={() => {
          onClose()
          void actions.archive(task)
        }}
      >
        Archive
      </HeaderButton>
      <HeaderButton
        tone="danger"
        onClick={() => {
          onClose()
          void actions.trash(task)
        }}
      >
        Delete
      </HeaderButton>
    </>
  )

  return (
    <Panel label="Edit task" actions={headerActions} onBackdropClick={requestClose}>
      {conflict && (
        <Notice role="status" tone="amber">
          This task was changed in another tab, so this drawer now shows the latest version. Your edits were not
          saved; make them again if you still need them.
        </Notice>
      )}
      {editor(task)}
    </Panel>
  )
}

function Panel({
  label,
  actions,
  onBackdropClick,
  children,
}: {
  label: string
  actions?: ReactNode
  onBackdropClick: () => void
  children: ReactNode
}) {
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div aria-hidden="true" onClick={onBackdropClick} className="absolute inset-0 bg-pc-ink/20" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative flex h-full w-full max-w-lg flex-col bg-pc-surface shadow-xl"
      >
        <header className="flex items-center gap-2 border-b border-pc-line px-5 py-3">
          <h2 className="text-sm font-semibold text-pc-ink">{label}</h2>
          {actions && <div className="ml-auto flex gap-2">{actions}</div>}
        </header>
        {children}
      </div>
    </div>
  )
}

function Notice({ role, tone, children }: { role: 'status' | 'alert'; tone?: 'amber'; children: ReactNode }) {
  const style =
    tone === 'amber'
      ? 'border-pc-doing/60 bg-pc-doing/10 text-pc-doing-ink'
      : role === 'alert'
        ? 'border-pc-danger/40 bg-pc-surface text-pc-danger'
        : 'border-pc-line bg-pc-canvas text-pc-ink'
  return (
    <p role={role} className={`mx-5 mt-4 rounded-md border px-3 py-2 text-[13px] ${style}`}>
      {children}
    </p>
  )
}

function HeaderButton({
  tone,
  onClick,
  children,
}: {
  tone?: 'danger'
  onClick: () => void
  children: ReactNode
}) {
  const color = tone === 'danger' ? 'text-pc-danger' : 'text-pc-ink'
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md border border-pc-line-strong px-2.5 py-1 text-[12px] ${color} hover:bg-pc-canvas focus-visible:outline-2 focus-visible:outline-pc-accent`}
    >
      {children}
    </button>
  )
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <div className="px-5 py-3">
      <button
        type="button"
        onClick={onClose}
        className="rounded-md border border-pc-line-strong px-3 py-1.5 text-[13px] text-pc-ink hover:bg-pc-canvas focus-visible:outline-2 focus-visible:outline-pc-accent"
      >
        Close
      </button>
    </div>
  )
}
