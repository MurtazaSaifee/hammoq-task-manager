/**
 * The dot colour for a tag (ADR-0007: tag = dot + text). The same tag always gets the same hue,
 * so a tag reads the same on every card and in the drawer.
 */
export function tagColor(tag: string): string {
  let hash = 0
  for (const char of tag) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return `hsl(${hash % 360} 62% 46%)`
}
