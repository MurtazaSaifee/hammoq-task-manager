import type { RefObject } from 'react'

interface SearchFieldProps {
  value: string
  onChange: (value: string) => void
  /** Owned by the board, which focuses it for `/` and Cmd/Ctrl+K (ticket 09). */
  inputRef: RefObject<HTMLInputElement | null>
}

/** Search over titles and notes (ADR-0004). The `/` hint is decorative; the shortcut lives in BoardPage. */
export function SearchField({ value, onChange, inputRef }: SearchFieldProps) {
  return (
    <div className="relative min-w-0 flex-1 md:max-w-xs">
      <input
        ref={inputRef}
        type="search"
        aria-label="Search tasks"
        placeholder="Search titles and notes"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-md border border-pc-line-strong bg-pc-surface py-1.5 pl-3 pr-8 text-[13px] text-pc-ink placeholder:text-pc-muted focus:border-pc-accent focus:outline-2 focus:outline-offset-0 focus:outline-pc-accent"
      />
      <kbd
        aria-hidden="true"
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-pc-line px-1 text-[12px] text-pc-muted"
      >
        /
      </kbd>
    </div>
  )
}
