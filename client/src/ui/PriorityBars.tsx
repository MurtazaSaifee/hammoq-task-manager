import type { Priority } from '@task-manager/shared'
import { PRIORITY_LABEL } from '../board/labels'

// ADR-0007: priority is shown as bars, one to three filled. The label is the accessible name.
const FILLED_BARS: Record<Priority, number> = { low: 1, medium: 2, high: 3 }

export function PriorityBars({ priority }: { priority: Priority }) {
  const filled = FILLED_BARS[priority]
  return (
    <svg width="14" height="12" viewBox="0 0 14 12" role="img" aria-label={`${PRIORITY_LABEL[priority]} priority`} className="shrink-0">
      {[0, 1, 2].map((index) => (
        <rect
          key={index}
          x={index * 5}
          y={8 - index * 4}
          width="3"
          height={4 + index * 4}
          rx="1"
          fill={index < filled ? 'var(--color-pc-ink)' : 'var(--color-pc-line-strong)'}
        />
      ))}
    </svg>
  )
}
