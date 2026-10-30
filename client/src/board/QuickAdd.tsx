import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { TITLE_MAX_LENGTH, type Status } from '@task-manager/shared'
import { errorMessage } from '../api/client'
import { useToast } from '../ui/Toaster'
import { useCreateTask } from './useBoard'

interface QuickAddProps {
  status: Status
  onClose: () => void
}

/**
 * Inline title input at the top of a column. Enter creates the task: the field clears at once and the
 * card shows before the server answers. A failure puts the typed title back and shows an error toast.
 */
export function QuickAdd({ status, onClose }: QuickAddProps) {
  const [title, setTitle] = useState('')
  const create = useCreateTask()
  const toast = useToast()
  // Titles sent and not yet answered. Enter on the same title again is ignored until the first one settles.
  const inFlight = useRef(new Set<string>())

  function submit(event: FormEvent) {
    event.preventDefault()
    const typed = title
    const trimmed = typed.trim()
    if (!trimmed || inFlight.current.has(trimmed)) return

    inFlight.current.add(trimmed)
    setTitle('')
    // A promise rather than mutate's callbacks, so a failure still reaches the user if the field has closed.
    void create
      .mutateAsync({ title: trimmed, status })
      .catch((error: unknown) => {
        // Put the text back, unless the user has already started typing the next task.
        setTitle((current) => (current === '' ? typed : current))
        toast.show({ text: errorMessage(error), tone: 'error' })
      })
      .finally(() => inFlight.current.delete(trimmed))
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') onClose()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1 px-2 pt-2">
      <input
        aria-label="Task title"
        autoFocus
        maxLength={TITLE_MAX_LENGTH}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Task title, then Enter"
        className="rounded-md border border-pc-line-strong bg-pc-surface px-2.5 py-2 text-[13px] text-pc-ink placeholder:text-pc-muted focus:border-pc-accent focus:outline-2 focus:outline-offset-0 focus:outline-pc-accent"
      />
    </form>
  )
}
