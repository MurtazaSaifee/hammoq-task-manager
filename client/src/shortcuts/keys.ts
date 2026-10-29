/**
 * Key checks for the board's keyboard shortcuts (ticket 09). They are plain functions so the rules live in
 * one place; the components own their listeners.
 */

/**
 * A key typed into one of these is text, not a shortcut: `/` and `C` must not fire there. Covers inputs,
 * textareas, selects and anything contenteditable. Cmd/Ctrl+K is a chord, so it still works there.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.closest('[contenteditable]:not([contenteditable="false"])')) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/** `/` on its own: focus search. Ignored while typing (see isTypingTarget). */
export function isSlashShortcut(event: KeyboardEvent): boolean {
  return event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey
}

/** ⌘K on a Mac and Ctrl+K on other keyboards: focus search, even while typing. */
export function isCommandKShortcut(event: KeyboardEvent): boolean {
  return event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey
}

/** `C` with no Cmd, Ctrl or Alt held, so ⌘C and Ctrl+C still copy. */
export function isNewTaskShortcut(event: KeyboardEvent): boolean {
  return event.key.toLowerCase() === 'c' && !event.metaKey && !event.ctrlKey && !event.altKey
}
