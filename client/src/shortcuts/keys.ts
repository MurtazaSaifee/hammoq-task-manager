/**
 * Key checks for the board's keyboard shortcuts (ticket 09). They are plain functions so the rules live in
 * one place; the components own their listeners.
 */

/**
 * A key typed into one of these is text, not a shortcut: `/`, `C` and Cmd/Ctrl+K must not fire there.
 * Covers inputs, textareas, selects and anything contenteditable.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.closest('[contenteditable]:not([contenteditable="false"])')) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/** `/`, or ⌘K on a Mac and Ctrl+K on other keyboards: focus search. */
export function isSearchShortcut(event: KeyboardEvent): boolean {
  if (event.altKey) return false
  if (event.key === '/') return !event.metaKey && !event.ctrlKey
  return event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)
}

/** `C` with no Cmd, Ctrl or Alt held, so ⌘C and Ctrl+C still copy. */
export function isNewTaskShortcut(event: KeyboardEvent): boolean {
  return event.key.toLowerCase() === 'c' && !event.metaKey && !event.ctrlKey && !event.altKey
}
