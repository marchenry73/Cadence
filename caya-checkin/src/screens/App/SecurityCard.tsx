import { useEffect, useState } from 'react'
import { useKeys } from '../../store/KeyProvider'
import { saveKeyBundle } from '../../db/keyStore'
import { listSnapshots, readSnapshot } from '../../db/snapshots'
import type { SnapshotSummary } from '../../db/snapshots'
import { migrate } from '../../db/migrations'
import { useStore } from '../../store/StoreProvider'
import type { StoreState } from '../../store/types'

export function SecurityCard({ onToast }: { onToast: (message: string) => void }) {
  const { enabled, unlocked, setUp, unlock, lock } = useKeys()
  const [passphrase, setPassphrase] = useState('')
  const [busy, setBusy] = useState(false)

  async function turnOn(): Promise<void> {
    if (passphrase.length < 8) {
      onToast('Use at least 8 characters. A short passphrase protects nothing.')
      return
    }
    if (
      !window.confirm(
        'Set this as the group passphrase?\n\nIf it is forgotten, every prayer request and leader note written from now on becomes permanently unreadable. There is no reset, because there is no server to reset it from.',
      )
    ) {
      return
    }
    setBusy(true)
    const bundle = await setUp(passphrase)
    await saveKeyBundle(bundle)
    setBusy(false)
    setPassphrase('')
    onToast('Encryption is on. New prayer requests are sealed on this device.')
  }

  async function doUnlock(): Promise<void> {
    setBusy(true)
    const ok = await unlock(passphrase)
    setBusy(false)
    setPassphrase('')
    onToast(ok ? 'Unlocked for this session.' : 'That passphrase doesn’t match.')
  }

  return (
    <section className="section">
      <h2>Prayer requests and notes</h2>
      <div className="card">
        {!enabled ? (
          <>
            <div className="warn-banner">
              Prayer requests and leader notes are currently stored as plain readable text. Anyone
              who picks up this tablet and opens the browser tools can read every one of them.
              Setting a group passphrase encrypts everything written from that point on.
            </div>
            <div className="field">
              <label htmlFor="passphrase">Group passphrase</label>
              <input
                id="passphrase"
                type="password"
                autoComplete="new-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
              />
            </div>
            <p className="tile-sub">
              Write it down somewhere safe. It cannot be recovered or reset.
            </p>
            <div className="card-actions">
              <button
                type="button"
                className="btn btn-brand"
                disabled={busy || passphrase.length < 8}
                onClick={() => void turnOn()}
              >
                {busy ? 'Setting up…' : 'Turn on encryption'}
              </button>
            </div>
          </>
        ) : unlocked ? (
          <>
            <p>
              Encryption is on and unlocked for this session. Requests written at the door are
              sealed with the group key and can only be read here.
            </p>
            <div className="card-actions">
              <button type="button" className="btn" onClick={lock}>
                Lock again
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              Encryption is on. Enter the group passphrase to read prayer requests and leader notes
              on this device. It is held in memory only, and forgotten when the tab closes.
            </p>
            <div className="field">
              <label htmlFor="unlock-passphrase">Group passphrase</label>
              <input
                id="unlock-passphrase"
                type="password"
                autoComplete="off"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
              />
            </div>
            <div className="card-actions">
              <button
                type="button"
                className="btn btn-brand"
                disabled={busy || !passphrase}
                onClick={() => void doUnlock()}
              >
                {busy ? 'Checking…' : 'Unlock'}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

export function SnapshotsCard({ onToast }: { onToast: (message: string) => void }) {
  const { dispatch, commitNow } = useStore()
  const [rows, setRows] = useState<SnapshotSummary[]>([])

  useEffect(() => {
    void listSnapshots().then(setRows)
  }, [])

  async function restore(date: string): Promise<void> {
    const payload = await readSnapshot(date)
    if (!payload) {
      onToast('That snapshot could not be read.')
      return
    }
    let next: StoreState
    try {
      next = migrate(JSON.parse(payload) as Record<string, unknown>).state
    } catch {
      onToast('That snapshot could not be read.')
      return
    }
    if (
      !window.confirm(
        `Roll back to the snapshot from ${date}? It has ${next.people.length} people and ${next.sessions.length} gatherings. Anything recorded since then will be lost.`,
      )
    ) {
      return
    }
    commitNow()
    dispatch({ type: 'replaceAll', state: next })
    onToast(`Rolled back to ${date}`)
  }

  return (
    <section className="section">
      <h2>Automatic daily backups</h2>
      <div className="card">
        <p>
          The app keeps the last seven days automatically. This is what to use if someone was
          deleted by accident. It lives in the same storage as everything else, so it is not
          protection against losing the device — the downloadable backup is.
        </p>
        {rows.length === 0 ? (
          <p className="tile-sub">No automatic backups yet. The first one is taken today.</p>
        ) : (
          <ul className="log-list">
            {rows.map((row) => (
              <li key={row.date} className="row-between">
                <span>
                  <span className="log-when">{row.date}</span>
                  <span className="tile-sub">
                    {' '}
                    · {row.people} people · {row.sessions} gatherings
                  </span>
                </span>
                <button type="button" className="btn btn-quiet" onClick={() => void restore(row.date)}>
                  Roll back
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
