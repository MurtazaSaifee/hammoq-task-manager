import { tagColor } from '../board/tagColor'

/** Longest tag text shown in full. Longer tags are cut to this many characters, the last one an ellipsis. */
export const TAG_LABEL_MAX = 16

/** The visible text of a tag. The full tag stays available through the caller's title or accessible name. */
export function shortTag(tag: string): string {
  return tag.length > TAG_LABEL_MAX ? `${tag.slice(0, TAG_LABEL_MAX - 1)}…` : tag
}

/** A tag as a coloured dot and its text (ADR-0007). The text never wraps. */
export function TagLabel({ tag }: { tag: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: tagColor(tag) }} />
      {shortTag(tag)}
    </span>
  )
}
