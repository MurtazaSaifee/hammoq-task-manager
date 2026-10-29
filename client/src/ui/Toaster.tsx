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

/** Shows one message at a time, at the bottom of the screen. A new message replaces the old one. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null)
  const lastId = useRef(0)

  const show = useCallback((input: ToastInput) => {
    lastId.current += 1
    setToast({ ...input, id: lastId.current })
  }, [])
  const dismiss = useCallback(() => setToast(null), [])
  const api = useMemo(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toast && <ToastView key={toast.id} toast={toast} onDismiss={dismiss} />}
    </ToastContext.Provider>
  )
}

/** Shows a toast from anywhere in the app. Failures use the error tone, which is announced as an alert. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used inside ToastProvider')
  return api
}

function ToastView({ toast, onDismiss }: { toast: ToastState; onDismiss: () => void }) {
  const tone = toast.tone ?? 'info'

  useEffect(() => {
    const timer = window.setTimeout(onDismiss, DISMISS_AFTER_MS[tone])
    return () => window.clearTimeout(timer)
  }, [tone, onDismiss])

  const { action } = toast
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`fixed inset-x-4 bottom-20 z-50 mx-auto flex max-w-md items-center gap-3 rounded-lg border px-4 py-2.5 text-[13px] shadow-lg md:inset-x-auto md:bottom-6 md:left-20 md:right-6 ${
        tone === 'error' ? 'border-pc-danger/40 bg-pc-surface text-pc-danger' : 'border-pc-line bg-pc-ink text-pc-surface'
      }`}
    >
      <p className="min-w-0 flex-1 break-words">{toast.text}</p>
      {action && (
        <button
          type="button"
          onClick={() => {
            onDismiss()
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
        onClick={onDismiss}
        className="shrink-0 rounded-md px-1.5 py-0.5 leading-none opacity-70 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-pc-accent"
      >
        ×
      </button>
    </div>
  )
}
