import { useState } from 'react'
import { Link, useRouter } from '../../router'
import { useSync } from '../../sync/SyncProvider'
import { useStore } from '../../store/StoreProvider'
import '../LeaderSignIn/signin.css'

/**
 * Signing a device in to the ministry's shared records, on its own page.
 *
 * This used to live only inside Setup, behind the leader passcode, inside a
 * collapsed card called "Share with another device" — four steps from the front
 * door, on a screen a leader only opens when they already know what they want.
 * On a new phone or a fresh browser that is exactly backwards: signing in is
 * the FIRST thing that device needs, because until it happens the app holds no
 * records at all and shows an empty ministry.
 *
 * So it is a page of its own, linked from the front door. Nothing here sits
 * behind the leader passcode: an email and a password of one's own is the
 * stronger proof of the two, and asking for the shared passcode first would
 * only obstruct a device that has no data on it yet to protect.
 */
export function SyncSignInScreen() {
  const { status, signIn } = useSync()
  const { state } = useStore()
  const { navigate } = useRouter()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const signedIn = status.phase !== 'signed-out'

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      await signIn(email.trim(), password)
      setPassword('')
      navigate('/')
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }

  if (signedIn) {
    return (
      <main className="signin">
        <h1>Sharing</h1>
        <div className="signin-card">
          <p className="signin-lead">
            This device is signed in as <strong>{status.email}</strong>, and its records are kept up
            to date automatically.
          </p>
          <button type="button" className="primary" onClick={() => navigate('/')}>
            Back to check-in
          </button>
        </div>
        <p className="signin-back">
          <Link to="/app/setup">Setup</Link>
        </p>
      </main>
    )
  }

  return (
    <main className="signin">
      <h1>Sign in</h1>

      <form className="signin-card" onSubmit={(e) => void submit(e)} noValidate>
        <p className="signin-lead">
          Loads {state.settings.group || 'the ministry'}&rsquo;s records onto this device and keeps
          them up to date. Use your own email and password — the same ones on every device.
        </p>

        <div className="field">
          <label htmlFor="share-email">Email</label>
          <input
            id="share-email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="share-password">Password</label>
          <input
            id="share-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <p className="signin-error" role="alert" aria-live="assertive">
          {problem}
        </p>

        <button
          type="submit"
          className="primary"
          disabled={busy || !email.trim() || !password}
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>

        <button type="button" className="signin-secondary" onClick={() => navigate('/')}>
          Back to check-in
        </button>
      </form>

      <p className="signin-back">
        Setting this ministry up for the first time, or adding somebody? An admin does that once, in{' '}
        <Link to="/app/setup">Setup</Link>.
      </p>
    </main>
  )
}
