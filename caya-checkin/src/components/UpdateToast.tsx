import { useEffect, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'

/**
 * Two small pieces of housekeeping that only matter once the app is installed:
 * telling someone a new version is waiting, and offering the Android install
 * prompt when the browser hands us one.
 */
export function UpdateToast() {
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [update, setUpdate] = useState<(() => void) | null>(null)

  useEffect(() => {
    const updateSW = registerSW({
      onNeedRefresh() {
        setUpdate(() => () => void updateSW(true))
        setNeedsRefresh(true)
      },
    })
  }, [])

  if (!needsRefresh) return null

  return (
    <div className="toast" role="status" aria-live="polite">
      <span>Update available</span>
      <button type="button" onClick={() => update?.()}>
        Reload
      </button>
    </div>
  )
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** Returns the deferred Android install prompt, or null on iOS and desktop. */
export function useInstallPrompt() {
  const [deferred, setDeferred] = useState<InstallPromptEvent | null>(null)

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setDeferred(event as InstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  return {
    canInstall: deferred !== null,
    install: async () => {
      if (!deferred) return
      await deferred.prompt()
      await deferred.userChoice
      setDeferred(null)
    },
  }
}
