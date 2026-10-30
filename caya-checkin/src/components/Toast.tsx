import { useEffect, useState } from 'react'

export interface ToastState {
  message: string
  undo?: (() => void) | undefined
}

/** Undo lasts at least six seconds, which is long enough to notice and react. */
const TOAST_MS = 6500

export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])

  return {
    toast,
    show: (message: string, undo?: () => void) => setToast({ message, undo }),
    dismiss: () => setToast(null),
  }
}

export function Toast({ toast, onDismiss }: { toast: ToastState | null; onDismiss: () => void }) {
  return (
    <div aria-live="polite" aria-atomic="true">
      {toast ? (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.undo ? (
            <button
              type="button"
              onClick={() => {
                toast.undo?.()
                onDismiss()
              }}
            >
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
