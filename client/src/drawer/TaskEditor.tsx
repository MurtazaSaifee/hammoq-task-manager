import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import {
  DESCRIPTION_MAX_LENGTH,
  FREQUENCIES,
  PRIORITIES,
  RECURRENCE_MAX_INTERVAL,
  STATUSES,
  TITLE_MAX_LENGTH,
  taskToDraft,
  type ParsedTaskDraft,
  type Priority,
  type Recurrence,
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

const INPUT =
  'rounded-md border border-pc-line-strong bg-pc-surface px-2 py-1 text-[13px] text-pc-ink focus:border-pc-accent focus:outline-2 focus:outline-offset-0 focus:outline-pc-accent'

const FREQUENCY_LABEL: Record<Recurrence['frequency'], string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' }
const REPEAT_UNIT: Record<Recurrence['frequency'], string> = { daily: 'day(s)', weekly: 'week(s)', monthly: 'month(s)' }

const STATUS_OPTIONS: ChoiceOption<Status>[] = STATUSES.map((status) => ({
  value: status,
  label: STATUS_LABEL[status],
  icon: <StatusGlyph status={status} size={12} />,
}))

const PRIORITY_OPTIONS: ChoiceOption<Priority>[] = PRIORITIES.map((priority) => ({
  value: priority,
  label: PRIORITY_LABEL[priority],
  icon: <PriorityBars priority={priority} />,
}))

/** A repeat interval as typed: a whole number from 1 to the maximum, otherwise null (Save is then off). */
function parseInterval(text: string): number | null {
  if (!/^\d+$/.test(text)) return null
  const value = Number(text)
  return value >= 1 && value <= RECURRENCE_MAX_INTERVAL ? value : null
}

/**
 * False on a touch screen, where focusing a field opens the on-screen keyboard. Without matchMedia
 * (some test environments), assume a mouse.
 */
function hasFinePointer(): boolean {
  return typeof window.matchMedia !== 'function' || window.matchMedia('(pointer: fine)').matches
}

interface TaskEditorProps {
  /** The task being edited. Undefined when creating. */
  task?: Task
  knownTags: string[]
  onDone: () => void
  /** A save was refused as stale (ADR-0005). The parent reloads the task and shows the notice. */
  onConflict: () => void
  /** Cancel, Escape and the backdrop. The drawer asks first when the form has changes. */
  onRequestClose: () => void
  /** Closes without saving. The Discard button of the prompt uses it. */
  onDiscard: () => void
  /** Reports whether the form differs from the loaded task (or from an empty new task). */
  onDirtyChange: (dirty: boolean) => void
  /** True while the "Discard changes?" prompt replaces the footer's buttons. */
  askingDiscard: boolean
  /** The user chose to keep editing. The prompt goes and the title takes focus. */
  onKeepEditing: () => void
}

/**
 * The drawer's form. Local draft state; nothing is sent until Save changes (or Cmd/Ctrl+Enter).
 * A repeat needs a due date, and clearing the due date clears it. The title is one line: Enter saves.
 */
export function TaskEditor({
  task,
  knownTags,
  onDone,
  onConflict,
  onRequestClose,
  onDiscard,
  onDirtyChange,
  askingDiscard,
  onKeepEditing,
}: TaskEditorProps) {
  const isNew = task === undefined
  // The loaded state, kept so the form can tell whether the user has changed anything.
  const [initial] = useState<ParsedTaskDraft>(() => (task ? taskToDraft(task) : EMPTY_DRAFT))
  const [initialIntervalText] = useState(() => String(task?.recurrence?.interval ?? 1))
  const [draft, setDraft] = useState<ParsedTaskDraft>(initial)
  // The interval as typed. It can be briefly empty or out of range while the user types; Save is off then.
  const [intervalText, setIntervalText] = useState(initialIntervalText)
  const [focusTitle] = useState(() => isNew || hasFinePointer())
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const interval = parseInterval(intervalText)
  const repeatValid = draft.recurrence === null || interval !== null
  const changed =
    JSON.stringify(draft) !== JSON.stringify(initial) ||
    (draft.recurrence !== null && intervalText !== initialIntervalText)
  const createTask = useCreateTask()
  const saveTask = useSaveTask()
  const pending = createTask.isPending || saveTask.isPending
  const canSave = draft.title.trim().length > 0 && repeatValid && !pending

  const failure = isNew ? createTask.error : saveTask.error
  const failureMessage = failure && !isConflict(failure) ? errorMessage(failure) : null

  useEffect(() => {
    onDirtyChange(changed)
  }, [changed, onDirtyChange])

  // The title grows with its text: one line for a short title, more lines for a long one.
  useLayoutEffect(() => {
    const field = titleRef.current
    if (!field) return
    field.style.height = 'auto'
    field.style.height = `${field.scrollHeight}px`
  }, [draft.title])

  function set<K extends keyof ParsedTaskDraft>(key: K, value: ParsedTaskDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  /** Clearing the due date clears the repeat too, because a repeat needs a due date. */
  function setDueDate(value: string | null) {
    setDraft((current) => ({ ...current, dueDate: value, recurrence: value === null ? null : current.recurrence }))
  }

  function setRepeat(value: Recurrence['frequency'] | 'none') {
    set('recurrence', value === 'none' ? null : { frequency: value, interval: interval ?? 1 })
  }

  function changeInterval(text: string) {
    setIntervalText(text)
    const value = parseInterval(text)
    if (value !== null && draft.recurrence) set('recurrence', { ...draft.recurrence, interval: value })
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

  function onTitleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    // The title is one line, so Enter never adds a newline. Cmd/Ctrl+Enter is handled by the form below.
    event.preventDefault()
    if (!event.metaKey && !event.ctrlKey) save()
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

  function keepEditing() {
    onKeepEditing()
    titleRef.current?.focus()
  }

  return (
    <form onSubmit={onSubmit} onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
        <textarea
          ref={titleRef}
          aria-label="Title"
          autoFocus={focusTitle}
          rows={1}
          maxLength={TITLE_MAX_LENGTH}
          value={draft.title}
          onChange={(event) => set('title', event.target.value.replace(/\r?\n/g, ' '))}
          onKeyDown={onTitleKeyDown}
          placeholder="Task title"
          className="w-full resize-none overflow-hidden rounded-sm bg-transparent px-2.5 py-1 text-[18px] font-semibold leading-snug text-pc-ink placeholder:text-pc-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pc-accent"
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
            <SegmentedChoice
              label="Status"
              value={draft.status}
              options={STATUS_OPTIONS}
              onChange={(status) => set('status', status)}
            />
          </Row>

          <Row label="Priority">
            <SegmentedChoice
              label="Priority"
              value={draft.priority}
              options={PRIORITY_OPTIONS}
              onChange={(priority) => set('priority', priority)}
            />
          </Row>

          <Row label="Due">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Due date"
                value={draft.dueDate ?? ''}
                onChange={(event) => setDueDate(event.target.value === '' ? null : event.target.value)}
                className={INPUT}
              />
              <button
                type="button"
                disabled={draft.dueDate === null}
                onClick={() => setDueDate(null)}
                className="rounded-md px-2 py-1 text-[12px] text-pc-muted hover:text-pc-ink disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-pc-accent"
              >
                Clear
              </button>
            </div>
          </Row>

          <Row label="Repeat">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Repeat"
                value={draft.recurrence?.frequency ?? 'none'}
                disabled={draft.dueDate === null}
                onChange={(event) => setRepeat(event.target.value as Recurrence['frequency'] | 'none')}
                className={`${INPUT} disabled:opacity-40`}
              >
                <option value="none">Never</option>
                {FREQUENCIES.map((frequency) => (
                  <option key={frequency} value={frequency}>
                    {FREQUENCY_LABEL[frequency]}
                  </option>
                ))}
              </select>
              {draft.recurrence && (
                <>
                  <span className="text-[12px] text-pc-muted">every</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="Repeat every"
                    min={1}
                    max={RECURRENCE_MAX_INTERVAL}
                    value={intervalText}
                    onChange={(event) => changeInterval(event.target.value)}
                    className={`${INPUT} w-20 tabular-nums`}
                  />
                  <span className="text-[12px] text-pc-muted">{REPEAT_UNIT[draft.recurrence.frequency]}</span>
                </>
              )}
              {draft.dueDate === null && <p className="w-full text-[12px] text-pc-muted">Set a due date to repeat.</p>}
              {draft.recurrence && interval === null && (
                <p className="w-full text-[12px] text-pc-danger">
                  Enter a whole number from 1 to {RECURRENCE_MAX_INTERVAL}.
                </p>
              )}
            </div>
          </Row>

          <Row label="Tags">
            <TagField tags={draft.tags} knownTags={knownTags} onChange={(tags) => set('tags', tags)} />
          </Row>
        </dl>

        <Checklist items={draft.subtasks} onChange={(items) => set('subtasks', items)} />
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-pc-line px-5 py-3">
        {askingDiscard ? (
          <>
            <p role="alert" className="mr-auto text-[13px] text-pc-ink">
              Discard changes?
            </p>
            <button
              type="button"
              autoFocus
              onClick={keepEditing}
              className="rounded-md border border-pc-line-strong px-3 py-1.5 text-[13px] text-pc-ink hover:bg-pc-canvas focus-visible:outline-2 focus-visible:outline-pc-accent"
            >
              Keep editing
            </button>
            <button
              type="button"
              onClick={onDiscard}
              className="rounded-md px-3 py-1.5 text-[13px] font-medium text-pc-danger hover:bg-pc-canvas focus-visible:outline-2 focus-visible:outline-pc-accent"
            >
              Discard
            </button>
          </>
        ) : (
          <>
            {failureMessage && (
              <p role="alert" className="mr-auto text-[12px] text-pc-danger">
                {failureMessage}
              </p>
            )}
            <button
              type="button"
              onClick={onRequestClose}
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
          </>
        )}
      </footer>
    </form>
  )
}

interface ChoiceOption<T extends string> {
  value: T
  label: string
  icon: ReactNode
}

/** A row of toggle buttons where exactly one choice is pressed (Status, Priority). */
function SegmentedChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: ChoiceOption<T>[]
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const pressed = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={pressed}
            onClick={() => onChange(option.value)}
            className={`${CHOICE} ${pressed ? CHOICE_ON : CHOICE_OFF}`}
          >
            <span aria-hidden="true">{option.icon}</span>
            {option.label}
          </button>
        )
      })}
    </div>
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
