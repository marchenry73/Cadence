import { useRouter } from '../../router'
import { useStore } from '../../store/StoreProvider'
import { useSync } from '../../sync/SyncProvider'
import { sharingWasOn } from '../../sync/api'

/**
 * Says out loud when the app is not showing the ministry's records.
 *
 * An empty screen is the most dangerous thing this app can display, because it
 * is indistinguishable from the truth. A leader opened the website, found no
 * people on it, and reasonably concluded the data was gone — when in fact the
 * sign-in on that browser had lapsed and the records were sitting safely in the
 * online copy, a tap away. Nothing on screen said so: the roster simply read
 * "Nobody on the roster yet", which is what a brand new tablet says.
 *
 * So: whenever this device holds nothing, or is not sharing when it is meant
 * to be, it says which of those it is, on every screen, with the way out.
 *
 * It stays silent for a genuinely new single-tablet ministry — the case the
 * empty roster really does describe — which is what `sharingWasOn` is for.
 */
export function SyncBanner() {
  const { state } = useStore()
  const { status } = useSync()
  const { path, navigate } = useRouter()

  const holdsNothing = state.people.length === 0 && state.sessions.length === 0
  const meantToShare = sharingWasOn()
  const onSetup = path.startsWith('/app/setup')

  const toSharing = (): void => navigate('/app/setup')

  // Still fetching the first copy. Say so, rather than showing an empty roster
  // that looks settled.
  if (holdsNothing && (status.phase === 'connecting' || status.phase === 'syncing')) {
    return (
      <div className="sync-banner is-info" role="status">
        <p>Loading the ministry&rsquo;s records from the online copy&hellip;</p>
      </div>
    )
  }

  if (status.phase === 'signed-out' && meantToShare) {
    return (
      <div className="sync-banner is-alert" role="alert">
        <p>
          {holdsNothing
            ? 'This device is signed out, so it is showing nothing. The ministry’s records are in the online copy — sign in to load them.'
            : 'This device is signed out, so nothing is reaching the other devices. Sign in to start sharing again.'}
        </p>
        {onSetup ? null : (
          <button type="button" className="btn btn-brand" onClick={toSharing}>
            Sign in
          </button>
        )}
      </div>
    )
  }

  if (holdsNothing && status.phase === 'offline') {
    return (
      <div className="sync-banner is-warn" role="status">
        <p>
          No connection, and this device holds no records yet. It will load them as soon as it is
          back online.
        </p>
      </div>
    )
  }

  if (status.phase === 'error') {
    return (
      <div className="sync-banner is-warn" role="alert">
        <p>{status.message || 'Sharing hit a problem. It will try again.'}</p>
        {onSetup ? null : (
          <button type="button" className="btn" onClick={toSharing}>
            Open sharing
          </button>
        )}
      </div>
    )
  }

  return null
}
