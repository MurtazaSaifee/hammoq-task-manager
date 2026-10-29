import type { Status } from '@task-manager/shared'
import { STATUS_LABEL } from '../board/labels'

// ADR-0007: the status glyph is the one bold element. Empty circle, half-filled, filled check.
// Colours come from the Precision @theme tokens (index.css).
const STATUS_COLOR: Record<Status, string> = {
  todo: 'var(--color-pc-todo)',
  in_progress: 'var(--color-pc-doing)',
  done: 'var(--color-pc-done)',
}

export function StatusGlyph({ status, size = 14 }: { status: Status; size?: number }) {
  const color = STATUS_COLOR[status]
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" role="img" aria-label={STATUS_LABEL[status]} className="shrink-0">
      {status === 'done' ? (
        <>
          <circle cx="7" cy="7" r="6.25" fill={color} />
          <path d="M4.2 7.2l1.9 1.9 3.8-4" fill="none" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="7" cy="7" r="5.75" fill="none" stroke={color} strokeWidth="1.5" />
          {status === 'in_progress' && <path d="M7 3.25a3.75 3.75 0 0 1 0 7.5z" fill={color} />}
        </>
      )}
    </svg>
  )
}
