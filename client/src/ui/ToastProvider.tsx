import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { Toast } from './Toast'

interface ToastApi {
  /** Shows a message. A newer message replaces the one on screen and restarts its timer. */
  show: (message: string) => void
}

const ToastContext = createContext<ToastApi | null>(null)

/** One toast slot for the whole app, so any feature can announce something without its own state. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{ id: number; message: string } | null>(null)
  const counter = useRef(0)

  const show = useCallback((message: string) => {
    counter.current += 1
    setCurrent({ id: counter.current, message })
  }, [])
  const dismiss = useCallback(() => setCurrent(null), [])
  const api = useMemo<ToastApi>(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={api}>
      {children}
      {current && <Toast key={current.id} message={current.message} onDismiss={dismiss} />}
    </ToastContext.Provider>
  )
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used inside a ToastProvider')
  return api
}
