import { useState, type KeyboardEvent } from 'react'
import { TAG_MAX_LENGTH, TAGS_MAX_COUNT, normalizeTag } from '@task-manager/shared'
import { tagColor } from '../board/tagColor'

const SUGGESTION_LIMIT = 6

interface TagFieldProps {
  tags: string[]
  /** Every tag already used on the board, so a tag typed once is easy to reuse. */
  knownTags: string[]
  onChange: (tags: string[]) => void
}

/** Tags as chips with a text input. Enter or comma adds; input is normalised like the server does. */
export function TagField({ tags, knownTags, onChange }: TagFieldProps) {
  const [text, setText] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const query = normalizeTag(text)
  const suggestions = knownTags
    .filter((tag) => !tags.includes(tag) && (query === '' || tag.includes(query)))
    .slice(0, SUGGESTION_LIMIT)

  function addTag(raw: string) {
    const tag = normalizeTag(raw)
    if (!tag) return
    if (tags.includes(tag)) {
      setText('')
      return
    }
    if (tag.length > TAG_MAX_LENGTH) {
      setHint(`Tags can be up to ${TAG_MAX_LENGTH} characters.`)
      return
    }
    if (tags.length >= TAGS_MAX_COUNT) {
      setHint(`A task can have up to ${TAGS_MAX_COUNT} tags.`)
      return
    }
    onChange([...tags, tag])
    setText('')
    setHint(null)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' && event.key !== ',') return
    event.preventDefault()
    addTag(text)
  }

  return (
    <div className="flex flex-col gap-2">
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1.5 rounded-full border border-pc-line bg-pc-canvas py-0.5 pr-1 pl-2 text-[12px] text-pc-ink"
            >
              <span aria-hidden="true" className="size-2 rounded-full" style={{ background: tagColor(tag) }} />
              {tag}
              <button
                type="button"
                aria-label={`Remove ${tag}`}
                onClick={() => onChange(tags.filter((other) => other !== tag))}
                className="flex size-4 items-center justify-center rounded-full text-pc-muted hover:text-pc-ink focus-visible:outline-2 focus-visible:outline-pc-accent"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <input
        aria-label="Add tag"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Add a tag, then Enter"
        className="rounded-md border border-pc-line-strong bg-pc-surface px-2.5 py-1.5 text-[13px] text-pc-ink placeholder:text-pc-faint focus:border-pc-accent focus:outline-2 focus:outline-offset-0 focus:outline-pc-accent"
      />

      {suggestions.length > 0 && (
        <div role="group" aria-label="Suggested tags" className="flex flex-wrap gap-1.5">
          {suggestions.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => addTag(tag)}
              className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-pc-line-strong px-2 py-0.5 text-[12px] text-pc-muted hover:border-pc-accent hover:text-pc-ink focus-visible:outline-2 focus-visible:outline-pc-accent"
            >
              <span aria-hidden="true" className="size-2 rounded-full" style={{ background: tagColor(tag) }} />
              {tag}
            </button>
          ))}
        </div>
      )}

      {hint && <p className="text-[12px] text-pc-danger">{hint}</p>}
    </div>
  )
}
