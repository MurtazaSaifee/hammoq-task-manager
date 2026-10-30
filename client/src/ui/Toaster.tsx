import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export interface ToastAction {
  label: string
  run: () => Promise<void>
}

export interface ToastInput {
  text: string
  tone?: 'info' | 'error'
  action?: ToastAction
}

interface ToastState extends ToastInput {
  id: number
}

interface ToastApi {
  show: (input: ToastInput) => void
}

const ToastContext = createContext<ToastApi | null>(null)

/** How long each tone stays up. Errors stay longer so they can be read. */
const DISMISS_AFTER_MS = { info: 6000, error: 9000 } as const

/** The most toasts on screen at once. A fourth one pushes out the oldest. */
const MAX_TOASTS = 3

/**
 * Shows up to three messages at the bottom of the screen, newest at the bottom. Each one has its own
 * timer, Undo and close button, so a second action does not replace the first one's Undo.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastState[]>([])
  const lastId = useRef(0)

  const show = useCallback((input: ToastInput) => {
    lastId.current += 1
    const toast: ToastState = { ...input, id: lastId.current }
    setToasts((current) => [...current, toast].slice(-MAX_TOASTS))
  }, [])
  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((t) => t.id !== id)), [])
  const api = useMemo(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toasts.length > 0 && (
        <div className="fixed inset-x-4 bottom-20 z-50 mx-auto flex max-w-md flex-col gap-2 md:inset-x-auto md:bottom-6 md:left-20 md:right-6">
          {toasts.map((toast) => (
            <ToastView key={toast.id} toast={toast} onDismiss={dismiss} />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  )
}

/** Shows a toast from anywhere in the app. Failures use the error tone, which is announced as an alert. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used inside ToastProvider')
  return api
}

function ToastView({ toast, onDismiss }: { toast: ToastState; onDismiss: (id: number) => void }) {
  const { id } = toast
  const tone = toast.tone ?? 'info'

  // The timer starts when this toast appears and belongs to it alone.
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(id), DISMISS_AFTER_MS[tone])
    return () => window.clearTimeout(timer)
  }, [id, tone, onDismiss])

  const { action } = toast
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-center gap-3 rounded-lg border px-4 py-2.5 text-[13px] shadow-lg ${
        tone === 'error' ? 'border-pc-danger/40 bg-pc-surface text-pc-danger' : 'border-pc-line bg-pc-ink text-pc-surface'
      }`}
    >
      <p className="min-w-0 flex-1 break-words">{toast.text}</p>
      {action && (
        <button
          type="button"
          onClick={() => {
            onDismiss(id)
            void action.run()
          }}
          className="shrink-0 rounded-md px-2 py-1 font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-pc-accent"
        >
          {action.label}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => onDismiss(id)}
        className="shrink-0 rounded-md px-1.5 py-0.5 leading-none opacity-70 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-pc-accent"
      >
        ×
      </button>
    </div>
  )
}
