import { useEffect, type RefObject } from 'react'
import { isCommandKShortcut, isSlashShortcut, isTypingTarget } from '../shortcuts/keys'

/**
 * `/` and Cmd/Ctrl+K focus a view's search field (ADR-0007). `enabled` turns the listener off, for
 * example while the board's drawer is open, so search behind the overlay is never focused.
 */
export function useSearchShortcut(inputRef: RefObject<HTMLInputElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    function onKeyDown(event: KeyboardEvent) {
      const wantsSearch = isCommandKShortcut(event) || (!isTypingTarget(event.target) && isSlashShortcut(event))
      if (!wantsSearch) return
      event.preventDefault()
      inputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, inputRef])
}
