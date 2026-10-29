/**
 * Canonical form of a tag: trimmed, lower case, leading hashes removed, internal whitespace
 * collapsed. Length limits are checked by the task schema, not here.
 */
export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}
