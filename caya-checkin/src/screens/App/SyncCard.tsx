import { useCallback, useEffect, useState } from 'react'
import { Collapsible } from '../../components/Collapsible'
import { useSync } from '../../sync/SyncProvider'
import { useStore } from '../../store/StoreProvider'
import type { FirstChoice } from '../../sync/engine'
import { APP_URL } from '../../sync/config'
import {
  addMember,
  listMembers,
  ministryExists,
  removeMember,
  setMemberPassword,
} from '../../sync/api'
import type { Member } from '../../sync/api'

/**
 * Share this ministry's data between devices — Android, iPhone, iPad.
 *
 * Every person signs in with their own email and password, and everyone in the
 * ministry sees the same data. An admin adds people right here; no emails are
 * sent and nobody ever has to open Supabase.
 */

function AppLink({ onToast }: { onToast: (m: string) => void }) {
  if (!APP_URL) return null
  return (
    <div className="card" style={{ marginBottom: 'var(--space-3)' }}>
      <p className="section-label">Open the app on another phone or iPad</p>
      <p className="app-link">{APP_URL}</p>
      <p className="tile-sub">
        Send this to whoever needs it. On an iPhone or iPad, open it in Safari, tap Share, then Add
        to Home Screen. On Android it works in Chrome, or install the app file. Then they sign in
        below with the email and password you gave them.
      </p>
      <div className="card-actions">
        <button
          type="button"
          className="btn"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(APP_URL)
              .then(() => onToast('Link copied'))
              .catch(() => onToast('Could not copy — write the link down instead'))
          }}
        >
          Copy link
        </button>
      </div>
    </div>
  )
}

export function SyncCard({ onToast }: { onToast: (m: string) => void }) {
  const { status, signIn, setUp, choose, syncNow, stop } = useSync()
  const { state } = useStore()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [exists, setExists] = useState<boolean | null>(null)

  const signedOut = status.phase === 'signed-out'

  // Whether the ministry has been set up decides which form to show.
  useEffect(() => {
    if (!signedOut) return
    let live = true
    ministryExists()
      .then((v) => live && setExists(v))
      .catch(() => live && setExists(null))
    return () => {
      live = false
    }
  }, [signedOut])

  const summary =
    status.phase === 'signed-out'
      ? 'off'
      : status.phase === 'offline'
        ? 'no internet — will catch up'
        : status.phase === 'needs-choice'
          ? 'needs a decision'
          : status.phase === 'error'
            ? 'problem'
            : status.lastSyncedAt
              ? `on · ${ago(status.lastSyncedAt)}`
              : 'on'

  async function run(action: () => Promise<unknown>): Promise<void> {
    setBusy(true)
    setProblem('')
    try {
      await action()
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  function pick(choice: FirstChoice, question: string): void {
    if (!window.confirm(question)) return
    void run(async () => {
      await choose(choice)
      onToast('Sharing is on')
    })
  }

  return (
    <Collapsible
      title="Share with another device"
      summary={summary}
      defaultOpen={status.phase === 'needs-choice'}
    >
      <AppLink onToast={onToast} />
      <div className="card">
        {signedOut ? (
          <>
            <p className="tile-sub">
              Share everything between devices — Android phones, iPhones, iPads. Check someone in on
              one and it appears on the others within about fifteen seconds. Each person signs in
              with their own email and password; everyone in the ministry sees the same data.
            </p>
            {status.message ? <p className="warn-banner">{status.message}</p> : null}

            {exists === false ? (
              <p className="tile-sub" style={{ marginTop: 'var(--space-3)' }}>
                <strong>First time:</strong> sharing has not been set up yet. Enter the email and
                password <strong>you</strong> will use, then tap “Set up sharing”. You become the
                admin and can add everyone else afterwards.
              </p>
            ) : (
              <p className="tile-sub" style={{ marginTop: 'var(--space-3)' }}>
                Sign in with the email and password your ministry admin gave you.
              </p>
            )}

            <div className="field" style={{ marginTop: 'var(--space-3)' }}>
              <label htmlFor="sync-email">Email</label>
              <input
                id="sync-email"
                type="email"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="sync-password">Password</label>
              <input
                id="sync-password"
                type="password"
                autoComplete={exists === false ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {problem ? <p className="warn-banner">{problem}</p> : null}
            <div className="card-actions">
              {exists === false ? (
                <button
                  type="button"
                  className="btn btn-brand"
                  disabled={busy || !email.trim() || password.length < 8}
                  onClick={() =>
                    void run(async () => {
                      try {
                        await setUp(state.settings.group || 'CAYA', email, password)
                      } catch (err) {
                        /**
                         * Another device set it up while this screen was open.
                         * Switch to signing in rather than leaving a button that
                         * can only ever fail — which is exactly what happened.
                         */
                        if (err instanceof Error && /already set up/i.test(err.message)) {
                          setExists(true)
                          throw new Error('Sharing is already set up on another device. Tap Sign in with the same email and password.')
                        }
                        throw err
                      }
                      setPassword('')
                      onToast('Sharing is set up — this device is uploading now')
                    })
                  }
                >
                  Set up sharing
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-brand"
                  disabled={busy || !email.trim() || !password}
                  onClick={() =>
                    void run(async () => {
                      await signIn(email, password)
                      setPassword('')
                    })
                  }
                >
                  Sign in
                </button>
              )}
            </div>
            {exists === false ? (
              <p className="tile-sub">Passwords need at least 8 characters. No email is sent.</p>
            ) : null}
          </>
        ) : status.phase === 'needs-choice' && status.choice ? (
          <>
            <p>
              <strong>This device and the online copy both already hold data.</strong> Choose
              which to keep before anything is shared.
            </p>
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr>
                    <td>This device</td>
                    <td>
                      {status.choice.local.people} people · {status.choice.local.checkins} check-ins
                    </td>
                  </tr>
                  <tr>
                    <td>Online copy</td>
                    <td>
                      {status.choice.online.people} people · {status.choice.online.checkins} check-ins
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="card-actions" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-brand"
                disabled={busy}
                onClick={() =>
                  pick(
                    'download',
                    'Replace everything on THIS device with the online copy?\n\nAnything only on this device will be removed from it.',
                  )
                }
              >
                Use the online copy here
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() =>
                  pick(
                    'combine',
                    'Combine both?\n\nEverything from both is kept. Where the same person differs, the online copy wins.',
                  )
                }
              >
                Combine both
              </button>
              <button
                type="button"
                className="btn btn-quiet"
                disabled={busy}
                onClick={() =>
                  pick(
                    'upload',
                    'Make THIS device the online copy?\n\nEvery other device will be changed to match this one, and anything not on this device will be removed from them. Only do this after restoring a backup you trust.',
                  )
                }
              >
                Make this device the online copy
              </button>
            </div>
            <p className="tile-sub">
              A new phone or iPad should use the online copy. The tablet the ministry has always
              used should normally never need to choose.
            </p>
          </>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr>
                    <td>Signed in as</td>
                    <td>{status.email}</td>
                  </tr>
                  <tr>
                    <td>Last shared</td>
                    <td>
                      {status.phase === 'connecting' || status.phase === 'syncing'
                        ? 'sharing now…'
                        : status.lastSyncedAt
                          ? ago(status.lastSyncedAt)
                          : 'not yet'}
                    </td>
                  </tr>
                  <tr>
                    <td>Waiting to send</td>
                    <td>{status.waiting === 0 ? 'nothing' : `${status.waiting} changes`}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {status.phase === 'offline' ? (
              <p className="tile-sub">
                No internet right now. Everything is saved on this device and will be sent as soon
                as it is back.
              </p>
            ) : null}
            {status.phase === 'error' ? <p className="warn-banner">{status.message}</p> : null}
            {status.needsUpdate ? (
              <p className="warn-banner">
                Another device is running a newer version of this app. Update this one so nothing
                is skipped.
              </p>
            ) : null}
            <div className="card-actions">
              <button type="button" className="btn" onClick={syncNow}>
                Share now
              </button>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  if (
                    window.confirm(
                      'Stop sharing on this device?\n\nNothing is deleted. This device keeps all its data; it just stops sending and receiving.',
                    )
                  ) {
                    stop()
                    onToast('Sharing stopped on this device')
                  }
                }}
              >
                Stop sharing on this device
              </button>
            </div>
          </>
        )}
      </div>

      {!signedOut && status.phase !== 'needs-choice' ? (
        <People onToast={onToast} me={status.email} />
      ) : null}
    </Collapsible>
  )
}

/**
 * Who can sign in. Admins add, remove and reset passwords here; everyone else
 * just sees the list.
 */
function People({ onToast, me }: { onToast: (m: string) => void; me: string | null }) {
  const [people, setPeople] = useState<Member[]>([])
  const [isAdmin, setIsAdmin] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [makeAdmin, setMakeAdmin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const load = useCallback(async () => {
    try {
      const result = await listMembers()
      setPeople(result.people)
      setIsAdmin(result.isAdmin)
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function run(action: () => Promise<unknown>, done: string): Promise<void> {
    setBusy(true)
    setProblem('')
    try {
      await action()
      onToast(done)
      await load()
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  if (!isAdmin) {
    return (
      <div className="card" style={{ marginTop: 'var(--space-3)' }}>
        <p className="section-label">People who can sign in</p>
        <p className="tile-sub">Only a ministry admin can add or remove people.</p>
        {problem ? <p className="warn-banner">{problem}</p> : null}
      </div>
    )
  }

  return (
    <div className="card" style={{ marginTop: 'var(--space-3)' }}>
      <p className="section-label">People who can sign in</p>
      <ul className="log-list">
        {people.map((p) => (
          <li key={p.user_id} className="row-between">
            <span>
              {p.email}
              <span className="log-when"> {p.role === 'admin' ? 'admin' : 'member'}</span>
            </span>
            <span style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <button
                type="button"
                className="btn btn-quiet"
                disabled={busy}
                onClick={() => {
                  const next = window.prompt(`New password for ${p.email} (at least 8 characters):`)
                  if (next === null) return
                  if (next.length < 8) {
                    setProblem('The password needs at least 8 characters.')
                    return
                  }
                  void run(() => setMemberPassword(p.user_id, next), `Password changed for ${p.email}`)
                }}
              >
                New password
              </button>
              {p.email !== me?.toLowerCase() ? (
                <button
                  type="button"
                  className="btn btn-quiet"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Remove ${p.email}?\n\nThey will no longer be able to sign in or see any of the ministry's data. Nothing on any device is deleted.`,
                      )
                    ) {
                      void run(() => removeMember(p.user_id), `${p.email} removed`)
                    }
                  }}
                >
                  Remove
                </button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>

      <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
        Add a person
      </p>
      <div className="field">
        <label htmlFor="add-email">Their email</label>
        <input
          id="add-email"
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="add-password">A password for them (at least 8 characters)</label>
        <input
          id="add-password"
          type="text"
          autoComplete="off"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <label className="check-row">
        <input type="checkbox" checked={makeAdmin} onChange={(e) => setMakeAdmin(e.target.checked)} />{' '}
        Also let them add and remove people
      </label>
      {problem ? <p className="warn-banner">{problem}</p> : null}
      <div className="card-actions">
        <button
          type="button"
          className="btn btn-brand"
          disabled={busy || !email.trim() || password.length < 8}
          onClick={() =>
            void run(async () => {
              await addMember(email, password, makeAdmin)
              setEmail('')
              setPassword('')
              setMakeAdmin(false)
            }, `${email.trim()} can now sign in`)
          }
        >
          Add person
        </button>
      </div>
      <p className="tile-sub">
        Tell them the email and password yourself — no email is sent. They open the link above and
        sign in with it.
      </p>
    </div>
  )
}

function ago(at: number): string {
  const s = Math.round((Date.now() - at) / 1000)
  if (s < 10) return 'just now'
  if (s < 60) return `${s} seconds ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`
  return new Date(at).toLocaleString()
}
