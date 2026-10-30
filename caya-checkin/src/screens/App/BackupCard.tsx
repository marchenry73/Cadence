import { useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { backupJson, download, filename } from '../../export/csvOut'
import { useKeys } from '../../store/KeyProvider'
import {
  REMINDER_CHOICES,
  daysSinceBackup,
  lastBackupAt,
  noteBackupTaken,
  reminderDays,
  setReminderDays,
} from '../../db/backupClock'

/**
 * Everything about backups in one place: when the last one happened, whether it
 * reached anywhere other than this tablet, and how often to be nagged.
 *
 * The Drive row is deliberately honest rather than aspirational. Uploading is
 * not built — it needs a Google client registered under the ministry's own
 * account — and a status line that said "not connected" without explaining why
 * would read as a fault to be fixed by tapping something.
 */
export function BackupCard({ onToast }: { onToast: (message: string) => void }) {
  const { state, lastSavedAt } = useStore()
  const { bundle } = useKeys()
  const [age, setAge] = useState(() => daysSinceBackup())
  const [taken, setTaken] = useState(() => lastBackupAt())
  const [remind, setRemind] = useState(() => reminderDays())

  const overdue = age === null || age >= remind

  function backupNow(): void {
    download(
      filename(state.settings.group, 'backup', 'json'),
      // The sealed key travels with the data, or a restored tablet can never
      // open its own prayer requests again.
      backupJson(state, bundle),
      'application/json',
    )
    noteBackupTaken()
    setAge(daysSinceBackup())
    setTaken(lastBackupAt())
    onToast('Backup saved to this tablet’s Downloads folder')
  }

  const records = state.sessions.reduce((n, s) => n + s.present.length, 0)

  return (
    <section className="section">
      <h2>Backup</h2>

      <div className="card">
        <p className="section-label">Where your data is right now</p>
        <div className="table-wrap">
          <table>
            <tbody>
              <tr>
                <td>On this tablet</td>
                <td>
                  {state.people.length} people · {state.sessions.length} gatherings · {records}{' '}
                  check-ins
                </td>
              </tr>
              <tr>
                <td>Last saved to the tablet</td>
                <td>{lastSavedAt ? new Date(lastSavedAt).toLocaleString() : 'nothing yet'}</td>
              </tr>
              <tr>
                <td>Last backup file</td>
                <td>
                  {taken === null
                    ? 'never taken'
                    : `${new Date(taken).toLocaleString()} (${age === 0 ? 'today' : age === 1 ? 'yesterday' : `${age} days ago`})`}
                </td>
              </tr>
              <tr>
                <td>Uploaded anywhere</td>
                <td>No — every copy is on this tablet</td>
              </tr>
            </tbody>
          </table>
        </div>

        {overdue ? (
          <div className="warn-banner" style={{ marginTop: 'var(--space-3)' }}>
            {age === null
              ? 'No backup has ever been taken from this tablet.'
              : `The last backup was ${age} days ago.`}{' '}
            If this tablet is lost, dropped or wiped, everything above goes with it.
          </div>
        ) : (
          <p className="tile-sub" style={{ marginTop: 'var(--space-3)' }}>
            A backup is a single file. Keep it somewhere that is not this tablet.
          </p>
        )}

        <div className="card-actions">
          <button type="button" className="btn btn-brand" onClick={backupNow}>
            Back up now
          </button>
        </div>

        <div className="field" style={{ marginTop: 'var(--space-4)' }}>
          <label htmlFor="remind-after">Remind me if there has been no backup for</label>
          <select
            id="remind-after"
            value={String(remind)}
            onChange={(e) => {
              const days = Number(e.target.value)
              setReminderDays(days)
              setRemind(days)
              onToast(`Reminder set to ${days} days`)
            }}
          >
            {REMINDER_CHOICES.map((c) => (
              <option key={c.days} value={String(c.days)}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="card" style={{ marginTop: 'var(--space-3)' }}>
        <p className="section-label">Google Drive</p>
        <div className="table-wrap">
          <table>
            <tbody>
              <tr>
                <td>Status</td>
                <td>Not set up</td>
              </tr>
              <tr>
                <td>Last upload</td>
                <td>Never</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="tile-sub" style={{ marginTop: 'var(--space-2)' }}>
          Automatic encrypted upload to your own Google Drive is not built yet. It needs a Google
          sign-in registered to this ministry, which only you can create — nobody else can accept
          Google’s terms on your behalf. Until then, "Back up now" above is the only copy, and the
          app keeps working exactly the same with no internet at all.
        </p>
        <p className="tile-sub">
          Nothing about anyone leaves this tablet today. The app has permission to use the network
          for that future backup and does not use it.
        </p>
      </div>
    </section>
  )
}
