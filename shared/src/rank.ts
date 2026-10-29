import { generateKeyBetween } from 'fractional-indexing'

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
