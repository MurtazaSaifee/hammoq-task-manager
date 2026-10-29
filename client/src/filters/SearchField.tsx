import { useEffect, useRef } from 'react'

/** Typing targets: a `/` or ⌘K typed into these is text, not a shortcut (ticket 09 rule). */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

interface SearchFieldProps {
  value: string
  onChange: (value: string) => void
}

/** Search over titles and notes (ADR-0004). `/` or ⌘K focuses it from anywhere outside a text field. */
export function SearchField({ value, onChange }: SearchFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const slash = event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey
      const commandK = event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)
      if (!slash && !commandK) return
      if (isTypingTarget(event.target)) return
      event.preventDefault()
      inputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="relative min-w-0 flex-1 md:max-w-xs">
      <input
        ref={inputRef}
        type="search"
        aria-label="Search tasks"
        placeholder="Search titles and notes"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-md border border-pc-line-strong bg-pc-surface py-1.5 pl-3 pr-8 text-[13px] text-pc-ink placeholder:text-pc-faint focus:border-pc-accent focus:outline-2 focus:outline-offset-0 focus:outline-pc-accent"
      />
      <kbd
        aria-hidden="true"
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-pc-line px-1 text-[11px] text-pc-faint"
      >
        /
      </kbd>
    </div>
  )
}
