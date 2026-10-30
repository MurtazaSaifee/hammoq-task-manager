import type { ReactNode } from 'react'
import { PRIORITIES, type DueFilter, type Priority, type TaskFilters } from '@task-manager/shared'
import { PRIORITY_LABEL } from '../board/labels'
import { useBoard } from '../board/useBoard'
import { PriorityBars } from '../ui/PriorityBars'
import { TagLabel } from './TagLabel'

const DUE_OPTIONS: { value: DueFilter; label: string }[] = [
  { value: 'overdue', label: 'Overdue' },
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This week' },
  { value: 'no_date', label: 'No date' },
]

const toggle = <T,>(values: T[], value: T): T[] =>
  values.includes(value) ? values.filter((item) => item !== value) : [...values, value]

interface FilterChipsProps {
  filters: TaskFilters
  onChange: (next: TaskFilters) => void
}

/**
 * One row of grouped chips (ADR-0007): priority, due and tags. Priority and tags are "any of"
 * within their group; the groups combine. Tag choices are the tags already on the board.
 */
export function FilterChips({ filters, onChange }: FilterChipsProps) {
  const board = useBoard()
  const tags = [...new Set((board.data ?? []).flatMap((task) => task.tags))].sort()

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <ChipGroup label="Priority">
        {PRIORITIES.map((priority: Priority) => (
          <Chip
            key={priority}
            pressed={filters.priorities.includes(priority)}
            onClick={() => onChange({ ...filters, priorities: toggle(filters.priorities, priority) })}
          >
            <span aria-hidden="true" className="inline-flex">
              <PriorityBars priority={priority} />
            </span>
            {PRIORITY_LABEL[priority]}
          </Chip>
        ))}
      </ChipGroup>

      <ChipGroup label="Due">
        {DUE_OPTIONS.map((option) => (
          <Chip
            key={option.value}
            pressed={filters.due === option.value}
            onClick={() => onChange({ ...filters, due: filters.due === option.value ? null : option.value })}
          >
            {option.label}
          </Chip>
        ))}
      </ChipGroup>

      {tags.length > 0 && (
        <ChipGroup label="Tags">
          {tags.map((tag) => (
            <Chip
              key={tag}
              pressed={filters.tags.includes(tag)}
              onClick={() => onChange({ ...filters, tags: toggle(filters.tags, tag) })}
              // Long tags are cut short on the chip, so the full tag is the name and the tooltip.
              name={tag}
            >
              <TagLabel tag={tag} />
            </Chip>
          ))}
        </ChipGroup>
      )}
    </div>
  )
}

function ChipGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span aria-hidden="true" className="text-[12px] text-pc-muted">
        {label}
      </span>
      {children}
    </div>
  )
}

interface ChipProps {
  pressed: boolean
  onClick: () => void
  children: ReactNode
  /** Set for a tag: the full tag becomes the accessible name and the tooltip, since the label may be cut short. */
  name?: string
}

/** A filter chip. Its label never wraps; a tag chip shows the full tag as its tooltip. */
function Chip({ pressed, onClick, children, name }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={name}
      title={name}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] focus-visible:outline-2 focus-visible:outline-pc-accent ${
        pressed
          ? 'border-pc-accent bg-pc-accent-soft text-pc-accent'
          : 'border-pc-line bg-pc-surface text-pc-ink hover:border-pc-line-strong'
      }`}
    >
      {children}
    </button>
  )
}
