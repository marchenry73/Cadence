import { Link } from '../../router'
import { useStore } from '../../store/StoreProvider'
import { useSync } from '../../sync/SyncProvider'
import { sharingWasOn } from '../../sync/api'

/**
 * The front door's own answer to "why is there nobody in this app?"
 *
 * A device that has not signed in holds no records, and the check-in screen it
 * draws is indistinguishable from the one a brand new tablet draws on a quiet
 * night. The way out was buried four steps deep in Setup, behind the leader
 * passcode, inside a collapsed card — so the person most in need of it was the
 * person least able to find it.
 *
 * Two different situations, and the wording has to tell them apart:
 *
 *   - sharing was on here and is not now: something went wrong, say so plainly.
 *   - this device has simply never been signed in, and has nothing on it: offer.
 *
 * A tablet that is working normally — signed in, or deliberately standalone
 * with people on it — sees nothing at all.
 */
export function SignInPrompt() {
  const { state } = useStore()
  const { status } = useSync()

  if (status.phase !== 'signed-out') return null

  const holdsNothing = state.people.length === 0 && state.sessions.length === 0
  const lapsed = sharingWasOn()
  if (!holdsNothing && !lapsed) return null

  return (
    <div className={'checkin-signin' + (lapsed ? ' is-alert' : '')} role="status">
      <p>
        {lapsed
          ? 'This device is signed out, so it is not sharing with the others.'
          : 'This device has no records on it yet. If your ministry is already sharing, sign in to load everyone.'}
      </p>
      <Link to="/signin" className="btn btn-brand">
        Sign in
      </Link>
    </div>
  )
}
