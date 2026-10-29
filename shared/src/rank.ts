import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing'

/**
 * Rank for a task placed at the top of a column.
 *
 * `currentTop` is the lowest rank currently in that column (null when the column is empty).
 * Ranks are fractional-index strings, so they compare correctly as plain strings and new
 * tasks never renumber existing ones. Callers never import fractional-indexing directly.
 */
export function rankAtTop(currentTop: string | null): string {
  return generateKeyBetween(null, currentTop)
}

/**
 * Rank for a task placed between two neighbours. Either end may be null (top or bottom of a column).
 *
 * Requires prev < next. Racing creates can leave two tasks with the same rank, and no key sorts
 * strictly between equal keys, so a tie (or an inverted pair) returns a key just after prev. The
 * server renumbers a column before it asks for a rank between tied neighbours, so this fallback
 * only shapes the client's provisional rank.
 */
export function rankBetween(prev: string | null, next: string | null): string {
  if (prev !== null && next !== null && prev >= next) return generateKeyBetween(prev, null)
  return generateKeyBetween(prev, next)
}

/** `count` distinct, ascending ranks. Used to renumber a column whose ranks have collided. */
export function rankSequence(count: number): string[] {
  return generateNKeysBetween(null, null, count)
}
