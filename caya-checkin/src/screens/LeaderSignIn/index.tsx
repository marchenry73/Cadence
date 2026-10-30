import { useEffect, useRef, useState } from 'react'
import { Link, useRouter } from '../../router'
import { useStore } from '../../store/StoreProvider'
import { useAuth } from '../../store/AuthProvider'
import { verifyPin } from '../../lib/crypto/pin'
import {
  MAX_ATTEMPTS,
  failureCount,
  lockedFor,
  recordFailure,
  recordSuccess,
} from '../../lib/crypto/lockout'
import type { Leader } from '../../store/types'
import './signin.css'



export function LeaderSignInScreen() {
  const { state } = useStore()
  const { signIn } = useAuth()
  const { navigate } = useRouter()

  const active = state.leaders.filter((l) => l.active)
  const [picked, setPicked] = useState<Leader | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  /**
   * Attempt counting lives in localStorage, not here. As component state it was
   * wiped by leaving the screen or reloading, so five tries per visit meant
   * unlimited tries. This counter only forces a re-render; the truth is read
   * from storage on every check.
   */
  const [, setAttemptTick] = useState(0)
  const [checking, setChecking] = useState(false)
  const [now, setNow] = useState(Date.now())
  const pinRef = useRef<HTMLInputElement>(null)

  // Focus follows the leader's own tap on their name, so it never steals focus
  // from someone who has not asked for it.
  useEffect(() => {
    if (picked) pinRef.current?.focus()
  }, [picked])

  const remainingMs = picked ? lockedFor(picked.id, now) : 0

  useEffect(() => {
    if (remainingMs <= 0) return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [remainingMs])

  const lockedSecondsLeft = Math.ceil(remainingMs / 1000)
  const isLocked = remainingMs > 0

  if (state.leaders.length === 0) {
    return (
      <main className="signin">
        <h1>Leader sign-in</h1>
        <div className="signin-card">
          <h2>No leader accounts yet</h2>
          <p>
            There are no leader accounts on this device, so there is nothing to sign in to. Add
            the first one in Setup — whoever is added first becomes the admin.
          </p>
          <button type="button" className="primary" onClick={() => navigate('/app/setup')}>
            Add your first leader account
          </button>
        </div>
        <p className="signin-back">
          <Link to="/">Back to check-in</Link>
        </p>
      </main>
    )
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    if (!picked || isLocked) return

    setChecking(true)
    const ok = await verifyPin(pin, picked.pinHash, picked.pinSalt)
    setChecking(false)

    if (ok) {
      recordSuccess(picked.id)
      signIn(picked.id)
      navigate('/app')
      return
    }

    const lockedMs = recordFailure(picked.id)
    setPin('')
    setNow(Date.now())
    setAttemptTick((n) => n + 1)

    if (lockedMs > 0) {
      setError(`Too many tries. This account is locked for ${Math.round(lockedMs / 1000)} seconds.`)
      return
    }
    const left = MAX_ATTEMPTS - failureCount(picked.id)
    setError(
      left === 1
        ? 'That passcode doesn’t match. One more try before this account locks.'
        : `That passcode doesn’t match. ${left} tries left.`,
    )
  }

  return (
    <main className="signin">
      <h1>Leader sign-in</h1>

      {!picked ? (
        <>
          <p className="signin-lead">Who are you?</p>
          <ul className="leader-list">
            {active.map((leader) => (
              <li key={leader.id}>
                <button
                  type="button"
                  className="leader-choice"
                  onClick={() => {
                    setPicked(leader)
                    setError('')
                    setPin('')
                  }}
                >
                  {leader.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <form className="signin-card" onSubmit={(e) => void submit(e)} noValidate>
          <h2>{picked.name}</h2>
          <div className="field">
            <label htmlFor="pin">Passcode</label>
            <input
              id="pin"
              name="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              ref={pinRef}
              value={pin}
              disabled={isLocked || checking}
              onChange={(e) => {
                setPin(e.target.value)
                setError('')
              }}
            />
          </div>

          <p className="signin-error" role="alert" aria-live="assertive">
            {isLocked ? `Locked. Try again in ${lockedSecondsLeft} seconds.` : error}
          </p>

          <button type="submit" className="primary" disabled={!pin || isLocked || checking}>
            {checking ? 'Checking…' : 'Sign in'}
          </button>
          <button
            type="button"
            className="signin-secondary"
            onClick={() => {
              setPicked(null)
              setPin('')
              setError('')
            }}
          >
            Someone else
          </button>
        </form>
      )}

      <p className="signin-back">
        <Link to="/">Back to check-in</Link>
      </p>
    </main>
  )
}
