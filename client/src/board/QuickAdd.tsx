import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { TITLE_MAX_LENGTH, type Status } from '@task-manager/shared'
import { errorMessage } from '../api/client'
import { useCreateTask } from './useBoard'

interface QuickAddProps {
  status: Status
  onClose: () => void
}

/** Inline title input at the top of a column. Enter creates the task; Escape closes the input. */
export function QuickAdd({ status, onClose }: QuickAddProps) {
  const [title, setTitle] = useState('')
  const create = useCreateTask()

  function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) return
    create.mutate({ title: trimmed, status }, { onSuccess: () => setTitle('') })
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
      {create.isError && (
        <p role="alert" className="text-[12px] text-pc-danger">
          {errorMessage(create.error)}
        </p>
      )}
    </form>
  )
}
