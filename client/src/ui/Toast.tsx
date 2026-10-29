import { useEffect } from 'react'

interface ToastProps {
  message: string
  onDismiss: () => void
  durationMs?: number
}

/** A short message that clears itself. role="alert" so screen readers announce it at once. */
export function Toast({ message, onDismiss, durationMs = 6000 }: ToastProps) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, durationMs)
    return () => clearTimeout(timer)
  }, [message, onDismiss, durationMs])

  return (
    <div
      role="alert"
      className="fixed bottom-4 left-1/2 z-50 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-md border border-pc-line bg-pc-surface px-4 py-2.5 text-[13px] text-pc-ink shadow-lg"
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="text-pc-muted hover:text-pc-ink focus-visible:outline-2 focus-visible:outline-pc-accent"
      >
        Dismiss
      </button>
    </div>
  )
}
