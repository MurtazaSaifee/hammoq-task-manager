/** Marks a card whose task repeats. Named, so it is announced as "Repeats" rather than skipped. */
export function RepeatIcon() {
  return (
    <svg
      role="img"
      aria-label="Repeats"
      viewBox="0 0 16 16"
      width={12}
      height={12}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d="M2.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h8.5" />
      <path d="M10.5 1.5 12 3.5l-1.5 2" />
      <path d="M13.5 9.5V11a1.5 1.5 0 0 1-1.5 1.5H3.5" />
      <path d="M5.5 14.5 4 12.5l1.5-2" />
    </svg>
  )
}
