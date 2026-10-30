import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { RouterProvider } from './router'
import { StoreProvider } from './store/StoreProvider'
import { AuthProvider } from './store/AuthProvider'
import { KeyProvider } from './store/KeyProvider'
import { SyncProvider } from './sync/SyncProvider'
import { ErrorBoundary } from './components/ErrorBoundary'
import { clearStaleShell, isNativeApp } from './lib/serviceWorker'
import './styles/tokens.css'
import './styles/base.css'

/**
 * Inside the Android app, throw away any cached shell before rendering.
 *
 * The APK carries every asset, so a service worker here caches a local copy of
 * a local file. The one thing that copy can do is outlive the build it came
 * from, and then a freshly installed update quietly serves the previous
 * version's code — which looks exactly like every fix in the update having been
 * reverted at once.
 *
 * Not awaited: the app must start whether or not this succeeds, and the next
 * load gets the clean slate either way.
 */
if (isNativeApp()) {
  void clearStaleShell()
}

const host = document.getElementById('root')
if (!host) throw new Error('Missing #root element')

createRoot(host).render(
  <StrictMode>
    <ErrorBoundary>
      {/* Keys load before the store so the check-in screen can seal a prayer
          request the moment the app is usable. */}
      <KeyProvider>
        <StoreProvider>
          {/* Sharing runs beside the store, never in front of it: the door
              saves locally first and sends afterwards. */}
          <SyncProvider>
            <AuthProvider>
              <RouterProvider>
                <App />
              </RouterProvider>
            </AuthProvider>
          </SyncProvider>
        </StoreProvider>
      </KeyProvider>
    </ErrorBoundary>
  </StrictMode>,
)
