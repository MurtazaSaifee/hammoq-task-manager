import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import {
  DESCRIPTION_MAX_LENGTH,
  PRIORITIES,
  STATUSES,
  TITLE_MAX_LENGTH,
  taskToDraft,
  type ParsedTaskDraft,
  type Priority,
  type Status,
  type Task,
} from '@task-manager/shared'
import { errorMessage, isConflict } from '../api/client'
import { PRIORITY_LABEL, STATUS_LABEL } from '../board/labels'
import { useCreateTask, useSaveTask } from '../board/useBoard'
import { PriorityBars } from '../ui/PriorityBars'
import { StatusGlyph } from '../ui/StatusGlyph'
import { Checklist } from './Checklist'
import { TagField } from './TagField'

const EMPTY_DRAFT: ParsedTaskDraft = {
  title: '',
  description: '',
  status: 'todo',
  priority: 'medium',
  dueDate: null,
  tags: [],
  subtasks: [],
  recurrence: null,
}

const CHOICE =
  'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] focus-visible:outline-2 focus-visible:outline-pc-accent'
const CHOICE_ON = 'border-pc-accent bg-pc-accent-soft text-pc-ink'
const CHOICE_OFF = 'border-pc-line bg-pc-surface text-pc-muted hover:text-pc-ink'

interface TaskEditorProps {
  /** The task being edited. Undefined when creating. */
  task?: Task
  knownTags: string[]
  onDone: () => void
  /** A save was refused as stale (ADR-0005). The parent reloads the task and shows the notice. */
  onConflict: () => void
  onCancel: () => void
}

/**
 * The drawer's form. Local draft state; nothing is sent until Save changes (or Cmd/Ctrl+Enter).
 * Cancel and Escape drop the draft. Recurrence is carried through unchanged (ticket 04 adds its UI).
 */
export function TaskEditor({ task, knownTags, onDone, onConflict, onCancel }: TaskEditorProps) {
  const isNew = task === undefined
  const [draft, setDraft] = useState<ParsedTaskDraft>(() => (task ? taskToDraft(task) : EMPTY_DRAFT))
  const createTask = useCreateTask()
  const saveTask = useSaveTask()
  const pending = createTask.isPending || saveTask.isPending
  const canSave = draft.title.trim().length > 0 && !pending

  const failure = isNew ? createTask.error : saveTask.error
  const failureMessage = failure && !isConflict(failure) ? errorMessage(failure) : null

  function set<K extends keyof ParsedTaskDraft>(key: K, value: ParsedTaskDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function save() {
    if (!canSave) return
    const payload: ParsedTaskDraft = { ...draft, title: draft.title.trim() }
    if (task === undefined) {
      createTask.mutate(payload, { onSuccess: onDone })
      return
    }
    saveTask.mutate(
      { id: task.id, patch: { version: task.version, ...payload } },
      {
        onSuccess: onDone,
        onError: (error) => {
          if (isConflict(error)) onConflict()
        },
      },
    )
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    save()
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== 'Enter') return
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault()
      save()
      return
    }
    // A plain Enter in a field adds a tag or checklist item; it must not submit the whole form.
    if (event.target instanceof HTMLInputElement) event.preventDefault()
  }

  return (
    <form onSubmit={onSubmit} onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
        <input
          aria-label="Title"
          autoFocus
          maxLength={TITLE_MAX_LENGTH}
          value={draft.title}
          onChange={(event) => set('title', event.target.value)}
          placeholder="Task title"
          className="w-full rounded-sm bg-transparent text-[18px] font-semibold text-pc-ink placeholder:text-pc-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pc-accent"
        />

        <textarea
          aria-label="Notes"
          maxLength={DESCRIPTION_MAX_LENGTH}
          rows={3}
          value={draft.description}
          onChange={(event) => set('description', event.target.value)}
          placeholder="Notes"
          className="w-full resize-y rounded-md border border-pc-line-strong bg-pc-surface px-2.5 py-2 text-[13px] text-pc-ink placeholder:text-pc-muted focus:border-pc-accent focus:outline-2 focus:outline-offset-0 focus:outline-pc-accent"
        />

        <dl className="grid grid-cols-[72px_1fr] items-start gap-x-3 gap-y-3 text-[13px]">
          <Row label="Status">
            <div role="group" aria-label="Status" className="flex flex-wrap gap-1.5">
              {STATUSES.map((status: Status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={draft.status === status}
                  onClick={() => set('status', status)}
                  className={`${CHOICE} ${draft.status === status ? CHOICE_ON : CHOICE_OFF}`}
                >
                  <span aria-hidden="true">
                    <StatusGlyph status={status} size={12} />
                  </span>
                  {STATUS_LABEL[status]}
                </button>
              ))}
            </div>
          </Row>

          <Row label="Priority">
            <div role="group" aria-label="Priority" className="flex flex-wrap gap-1.5">
              {PRIORITIES.map((priority: Priority) => (
                <button
                  key={priority}
                  type="button"
                  aria-pressed={draft.priority === priority}
                  onClick={() => set('priority', priority)}
                  className={`${CHOICE} ${draft.priority === priority ? CHOICE_ON : CHOICE_OFF}`}
                >
                  <span aria-hidden="true">
                    <PriorityBars priority={priority} />
                  </span>
                  {PRIORITY_LABEL[priority]}
                </button>
              ))}
            </div>
          </Row>

          <Row label="Due">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Due date"
                value={draft.dueDate ?? ''}
                onChange={(event) => set('dueDate', event.target.value === '' ? null : event.target.value)}
                className="rounded-md border border-pc-line-strong bg-pc-surface px-2 py-1 text-[13px] text-pc-ink focus:border-pc-accent focus:outline-2 focus:outline-offset-0 focus:outline-pc-accent"
              />
              <button
                type="button"
                disabled={draft.dueDate === null}
                onClick={() => setDraft((current) => ({ ...current, dueDate: null, recurrence: null }))}
                className="rounded-md px-2 py-1 text-[12px] text-pc-muted hover:text-pc-ink disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-pc-accent"
              >
                Clear
              </button>
            </div>
          </Row>

          <Row label="Tags">
            <TagField tags={draft.tags} knownTags={knownTags} onChange={(tags) => set('tags', tags)} />
          </Row>
        </dl>

        <Checklist items={draft.subtasks} onChange={(items) => set('subtasks', items)} />
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-pc-line px-5 py-3">
        {failureMessage && (
          <p role="alert" className="mr-auto text-[12px] text-pc-danger">
            {failureMessage}
          </p>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="ml-auto rounded-md px-3 py-1.5 text-[13px] text-pc-muted hover:text-pc-ink focus-visible:outline-2 focus-visible:outline-pc-accent"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!canSave}
          className="rounded-md bg-pc-accent px-3 py-1.5 text-[13px] font-medium text-pc-surface hover:opacity-90 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-pc-accent"
        >
          {isNew ? 'Create task' : 'Save changes'}
        </button>
      </footer>
    </form>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-1 text-pc-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  )
}
