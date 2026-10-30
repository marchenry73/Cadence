/**
 * The service worker earns its keep in a browser and is pure risk inside the
 * Android app.
 *
 * In a browser it is what makes the app work offline: it precaches the shell so
 * a tab opened with no connection still runs. Inside the APK every one of those
 * files is already on the device, shipped in the package — so the worker caches
 * a copy of something local, and the only thing that copy can do is be older
 * than the app around it.
 *
 * That is not hypothetical. Installing a new APK replaces the code on disk, but
 * a worker registered by the previous version keeps answering requests from its
 * own cache, so the new build starts and then serves the old bundle. Every fix
 * in the update appears to have been undone at once, which is precisely what it
 * looks like from the outside — and no amount of reinstalling helps, because
 * the stale layer is inside the app's data rather than its code.
 *
 * So: in the native app, tear the whole thing down on every start. Nothing is
 * lost, because there is nothing to fetch.
 */

/** True inside the Capacitor WebView; false in an ordinary browser tab. */
export function isNativeApp(): boolean {
  const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  if (!cap) return false
  try {
    return cap.isNativePlatform?.() === true
  } catch {
    return false
  }
}

/**
 * Remove every service worker and every cache this origin holds.
 *
 * Deliberately unconditional in the native app rather than "only when the
 * version changed": a worker that is serving a stale bundle is also the thing
 * that would have told us which version it is, so trusting it to report itself
 * is how the problem hides. Tearing it down costs one cheap call on startup.
 */
export async function clearStaleShell(): Promise<{ workers: number; caches: number }> {
  let workers = 0
  let cleared = 0

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      for (const registration of registrations) {
        if (await registration.unregister()) workers++
      }
    }
  } catch {
    // A WebView with service workers disabled outright. Nothing to undo.
  }

  try {
    if (typeof caches !== 'undefined') {
      const names = await caches.keys()
      for (const name of names) {
        if (await caches.delete(name)) cleared++
      }
    }
  } catch {
    // Same.
  }

  return { workers, caches: cleared }
}
