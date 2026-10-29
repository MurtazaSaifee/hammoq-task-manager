import { useState, type KeyboardEvent } from 'react'
import { CHECKLIST_MAX_ITEMS, CHECKLIST_TITLE_MAX_LENGTH, type ChecklistItem } from '@task-manager/shared'

interface ChecklistProps {
  items: ChecklistItem[]
  onChange: (items: ChecklistItem[]) => void
}

/** Subtasks (ADR-0003). Ids are made here, so an item keeps its identity across saves. */
export function Checklist({ items, onChange }: ChecklistProps) {
  const [text, setText] = useState('')
  const done = items.filter((item) => item.done).length
  const full = items.length >= CHECKLIST_MAX_ITEMS

  function add() {
    const title = text.trim()
    if (!title || full) return
    onChange([...items, { id: crypto.randomUUID(), title, done: false }])
    setText('')
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    add()
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[13px] font-semibold text-pc-ink">Checklist</h3>
        {items.length > 0 && <span className="text-[12px] tabular-nums text-pc-muted">{`${done} of ${items.length}`}</span>}
      </div>

      {items.length > 0 && (
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={item.done}
                  onChange={() =>
                    onChange(items.map((other) => (other.id === item.id ? { ...other, done: !other.done } : other)))
                  }
                  className="size-4 accent-pc-done focus-visible:outline-2 focus-visible:outline-pc-accent"
                />
                <span className={item.done ? 'text-pc-muted line-through' : 'text-pc-ink'}>{item.title}</span>
              </label>
              <button
                type="button"
                aria-label={`Remove ${item.title}`}
                onClick={() => onChange(items.filter((other) => other.id !== item.id))}
                className="flex size-6 items-center justify-center rounded-md text-base leading-none text-pc-muted hover:bg-pc-canvas hover:text-pc-ink focus-visible:outline-2 focus-visible:outline-pc-accent"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <input
        aria-label="Add checklist item"
        value={text}
        maxLength={CHECKLIST_TITLE_MAX_LENGTH}
        disabled={full}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={full ? `A task can have up to ${CHECKLIST_MAX_ITEMS} items` : 'Add an item, then Enter'}
        className="rounded-md border border-pc-line-strong bg-pc-surface px-2.5 py-1.5 text-[13px] text-pc-ink placeholder:text-pc-muted focus:border-pc-accent focus:outline-2 focus:outline-offset-0 focus:outline-pc-accent"
      />
    </section>
  )
}
