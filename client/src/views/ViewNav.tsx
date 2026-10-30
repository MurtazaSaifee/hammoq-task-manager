import type { TaskView } from '@task-manager/shared'
import { ArchiveIcon, BoardIcon, PlusIcon, TrashIcon } from '../ui/icons'

const VIEWS: { view: TaskView; label: string; Icon: typeof BoardIcon }[] = [
  { view: 'board', label: 'Board', Icon: BoardIcon },
  { view: 'archive', label: 'Archive', Icon: ArchiveIcon },
  { view: 'trash', label: 'Trash', Icon: TrashIcon },
]

interface ViewNavProps {
  view: TaskView
  /** Undefined until that view has loaded, so its count stays hidden rather than showing 0. */
  counts: Partial<Record<TaskView, number>>
  onChange: (view: TaskView) => void
  /** Phones only: the bottom bar's New action. The desktop rail has the header's New task button instead. */
  onNew?: () => void
}

/**
 * The view switch: a fixed tab bar on phones and an icon rail on desktop. One nav, so the views are
 * never listed twice for assistive tech.
 */
export function ViewNav({ view, counts, onChange, onNew }: ViewNavProps) {
  return (
    <nav
      aria-label="Views"
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-pc-line bg-pc-surface md:inset-y-0 md:left-0 md:right-auto md:w-16 md:flex-col md:border-r md:border-t-0 md:pb-4"
    >
      {/* Desktop only: the app mark (ADR-0007's status glyph) heads the rail. Screen readers get the name, not the SVG. */}
      <div className="hidden items-center justify-center pb-3 pt-4 md:flex">
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 32 32" className="shrink-0">
          <rect width="32" height="32" rx="7" fill="var(--color-pc-accent)" />
          <path
            d="M9 16.5l4.5 4.5L23 11.5"
            fill="none"
            stroke="#ffffff"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="sr-only">Task Manager</span>
      </div>
      {VIEWS.map(({ view: target, label, Icon }) => {
        const active = target === view
        const count = counts[target]
        // Desktop: Board sits at the top, and Archive and Trash are pushed to the bottom of the rail.
        const pinnedToBottom = target === 'archive' ? ' md:mt-auto' : ''
        return (
          <button
            key={target}
            type="button"
            aria-current={active ? 'page' : undefined}
            aria-label={count === undefined ? label : `${label}, ${count}`}
            onClick={() => onChange(target)}
            className={`relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[12px] focus-visible:outline-2 focus-visible:outline-pc-accent md:flex-none md:py-3${pinnedToBottom} ${
              active ? 'text-pc-ink' : 'text-pc-muted hover:text-pc-ink'
            }`}
          >
            <span className={`flex size-8 items-center justify-center rounded-md ${active ? 'bg-pc-accent-soft' : ''}`}>
              <Icon />
            </span>
            <span>
              {label}
              {count !== undefined && <span className="ml-1 tabular-nums text-pc-muted">{count}</span>}
            </span>
          </button>
        )
      })}
      {onNew && (
        <button
          type="button"
          onClick={onNew}
          className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[12px] text-pc-accent focus-visible:outline-2 focus-visible:outline-pc-accent md:hidden"
        >
          <span className="flex size-8 items-center justify-center rounded-md">
            <PlusIcon />
          </span>
          <span>New</span>
        </button>
      )}
    </nav>
  )
}
