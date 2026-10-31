import { useState } from 'react'
import { Collapsible } from '../../components/Collapsible'
import { PaperNightCard } from './PaperNightCard'
import { useSync } from '../../sync/SyncProvider'
import { TonightSetupCard } from './TonightSetupCard'
import { SyncCard } from './SyncCard'
import { useStore } from '../../store/StoreProvider'
import { useAuth } from '../../store/AuthProvider'
import { useKeys } from '../../store/KeyProvider'
import { makePin } from '../../lib/crypto/pin'
import { newId } from '../../lib/id'
import { todayISO } from '../../lib/dates'
import { WEEKDAYS, isMeetingDay } from '../../lib/meeting'
import { Toast, useToast } from '../../components/Toast'
import {
  attendanceCsv,
  download,
  filename,
  followupsCsv,
  peopleCsv,
  prayerCsvDecrypted,
} from '../../export/csvOut'
import { BulkAddCard } from './BulkAddCard'
import { ImportCard } from './ImportCard'
import { SecurityCard, SnapshotsCard } from './SecurityCard'
import { InstallCard } from './InstallCard'
import { DataHealthCard } from './DataHealthCard'
import { SmallGroupsCard } from './SmallGroupsCard'
import { LanguageCard } from './LanguageCard'
import { TryItCard } from './TryItCard'
import { PrintReports } from './PrintReports'
import { BackupCard } from './BackupCard'
import { VersionCard } from './VersionCard'
import { TemplatesCard } from './TemplatesCard'
import { checkBackup, describeBackup } from '../../db/restore'
import { saveKeyBundle } from '../../db/keyStore'
import type { ContactMode, StoreState } from '../../store/types'

const MEETING_LABEL: Record<ContactMode, string> = {
  new: 'asks new people for contact details',
  always: 'asks everyone for contact details',
  never: 'never asks for contact details',
}

export function SetupTab() {
  const { state, dispatch, commitNow } = useStore()
  const { leaderId } = useAuth()
  const { toast, show, dismiss } = useToast()

  const [groupName, setGroupName] = useState(state.settings.group)
  const [correctionDate, setCorrectionDate] = useState('')
  const [advanced, setAdvanced] = useState(false)

  const me = state.leaders.find((l) => l.id === leaderId)
  const isAdmin = state.leaders.length === 0 || me?.role === 'admin'

  async function addLeader(): Promise<void> {
    const name = window.prompt('Leader name')?.trim()
    if (!name) return
    const pin = window.prompt('Choose a numeric passcode (at least 4 digits)')?.trim()
    if (!pin || pin.length < 4) {
      show('That passcode is too short. Use at least 4 digits.')
      return
    }
    const { pinHash, pinSalt } = await makePin(pin)
    const first = state.leaders.length === 0
    dispatch({
      type: 'addLeader',
      leader: { id: newId(), name, pinHash, pinSalt, role: 'leader', active: true },
    })
    show(first ? `${name} added as the admin` : `${name} added as a leader`)
  }

  async function changePin(id: string, name: string): Promise<void> {
    const pin = window.prompt(`New passcode for ${name} (at least 4 digits)`)?.trim()
    if (!pin || pin.length < 4) {
      show('That passcode is too short. Use at least 4 digits.')
      return
    }
    const { pinHash, pinSalt } = await makePin(pin)
    dispatch({ type: 'updateLeader', id, patch: { pinHash, pinSalt } })
    show(`Passcode changed for ${name}`)
  }

  return (
    <>
      {/* 1. Group name */}
      <TonightSetupCard onToast={show} />

      {/* Near the top: people could not find it at the bottom of Setup. */}
      <SyncCard onToast={show} />

      <Collapsible title="Group name" summary={state.settings.group}>
        <div className="card">
          <div className="field">
            <label htmlFor="group-name">What this gathering is called</label>
            <input
              id="group-name"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              onBlur={() => {
                const next = groupName.trim()
                if (!next) {
                  setGroupName(state.settings.group)
                  return
                }
                dispatch({ type: 'setSettings', settings: { group: next } })
              }}
            />
          </div>
          <p className="tile-sub">This is the heading everyone sees on the check-in screen.</p>
        </div>
      </Collapsible>

      {/* 2. Check-in screen */}
      <Collapsible title="Check-in screen" summary={`${MEETING_LABEL[state.settings.contactMode]}`}>
        <div className="card">
          <div className="field">
            <label htmlFor="contact-mode">Ask for a phone or email</label>
            <select
              id="contact-mode"
              value={state.settings.contactMode}
              onChange={(e) =>
                dispatch({
                  type: 'setSettings',
                  settings: { contactMode: e.target.value as ContactMode },
                })
              }
            >
              <option value="new">Only from people we don’t know yet</option>
              <option value="always">Always</option>
              <option value="never">Never</option>
            </select>
          </div>

          <label className="check-row">
            <input
              type="checkbox"
              checked={state.settings.askPrayer}
              onChange={(e) =>
                dispatch({ type: 'setSettings', settings: { askPrayer: e.target.checked } })
              }
            />
            <span>Show the prayer request box</span>
          </label>

          <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
            Which days do you meet?
          </p>
          <div className="tag-toggles">
            {WEEKDAYS.map((d) => {
              const on = state.settings.meetingDays.includes(d.value)
              return (
                <button
                  key={d.value}
                  type="button"
                  className={'tag-toggle' + (on ? ' on' : '')}
                  aria-pressed={on}
                  onClick={() => {
                    /**
                     * The last day cannot be turned off. isMeetingDay falls back
                     * to Wednesday when the list is empty — locking the door on
                     * every day of the week would be worse — but the toggles
                     * then showed nothing selected while check-in quietly still
                     * opened on Wednesdays. Saying no is honest; silently
                     * disagreeing with the screen is not.
                     */
                    if (on && state.settings.meetingDays.length === 1) {
                      show('Pick another day first. The group has to meet on some day.')
                      return
                    }
                    const next = on
                      ? state.settings.meetingDays.filter((x) => x !== d.value)
                      : [...state.settings.meetingDays, d.value]
                    dispatch({ type: 'setSettings', settings: { meetingDays: next } })
                  }}
                >
                  {d.label}
                </button>
              )
            })}
          </div>
          <p className="tile-sub">
            Check-in is closed on other days. This stops a stray sign-in creating a gathering
            that never happened, which would break everyone's streak.
          </p>

          <div className="card-actions" style={{ marginTop: 'var(--space-3)' }}>
            {isMeetingDay(todayISO(), state.settings) ? (
              state.settings.specialDates.includes(todayISO()) ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    dispatch({
                      type: 'setSettings',
                      settings: {
                        specialDates: state.settings.specialDates.filter((d: string) => d !== todayISO()),
                      },
                    })
                    show('Today is closed again')
                  }}
                >
                  Close today again
                </button>
              ) : (
                <span className="tile-sub">Check-in is open today.</span>
              )
            ) : (
              <button
                type="button"
                className="btn btn-brand"
                onClick={() => {
                  dispatch({
                    type: 'setSettings',
                    settings: { specialDates: [...state.settings.specialDates, todayISO()] },
                  })
                  show('Check-in opened for today')
                }}
              >
                Open check-in for today only
              </button>
            )}
          </div>

          {/*
            Deliberately a separate control from the one above, and a separate
            field behind it. "The group met that day" and "a leader may rewrite
            that day" are different permissions; letting one imply the other is
            how opening a retreat for check-in would quietly unlock six months
            of history for editing.
          */}
          <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
            Attendance corrections
          </p>
          <p className="tile-sub">
            Past gatherings are read-only. Open a date here to fix a mistake, then close it
            again. Nothing else can change what was recorded.
          </p>

          <div className="card-actions" style={{ marginTop: 'var(--space-2)' }}>
            <label className="visually-hidden" htmlFor="correct-date">
              Date to open for corrections
            </label>
            <input
              id="correct-date"
              type="date"
              value={correctionDate}
              onChange={(e) => setCorrectionDate(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={!correctionDate || state.settings.correctionDates.includes(correctionDate)}
              onClick={() => {
                const when = new Date(`${correctionDate}T00:00:00`).toLocaleDateString(undefined, {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })
                if (!window.confirm(`Open attendance corrections for ${when}?`)) return
                dispatch({
                  type: 'setSettings',
                  settings: {
                    correctionDates: [...state.settings.correctionDates, correctionDate],
                  },
                })
                show(`${correctionDate} is open for corrections`)
              }}
            >
              Open for corrections
            </button>
          </div>

          {state.settings.correctionDates.length > 0 ? (
            <div className="tag-row" style={{ marginTop: 'var(--space-2)' }}>
              {[...state.settings.correctionDates].sort().map((d) => (
                <button
                  key={d}
                  type="button"
                  className="tag-toggle on"
                  title={`${d} is open for corrections. Tap to close it again.`}
                  onClick={() => {
                    dispatch({
                      type: 'setSettings',
                      settings: {
                        correctionDates: state.settings.correctionDates.filter((x) => x !== d),
                      },
                    })
                    show(`${d} is locked again`)
                  }}
                >
                  {d} — close
                </button>
              ))}
            </div>
          ) : (
            <p className="tile-sub">No dates are open. All history is locked.</p>
          )}

          <label className="check-row" style={{ marginTop: 'var(--space-4)' }}>
            <input
              type="checkbox"
              checked={state.settings.kiosk}
              onChange={(e) =>
                dispatch({ type: 'setSettings', settings: { kiosk: e.target.checked } })
              }
            />
            <span>Kiosk mode — for the tablet at the door, so it resets itself</span>
          </label>
        </div>
      </Collapsible>

      {/* 3. Leader accounts */}
      <Collapsible title="Leader accounts" summary={`${state.leaders.filter((l) => l.active).length} active`}>
        {state.leaders.length === 0 ? (
          <div className="card">
            <h3>Add your first leader account</h3>
            <p>
              Until a leader exists, anyone who opens this app can reach everything in it. The
              first account you add becomes the admin.
            </p>
            <div className="card-actions">
              <button type="button" className="btn btn-brand" onClick={() => void addLeader()}>
                Add your first leader account
              </button>
            </div>
          </div>
        ) : !isAdmin ? (
          <p className="card">Only an admin can manage leader accounts.</p>
        ) : (
          <>
            {state.leaders.map((leader) => (
              <div className="card" key={leader.id}>
                <h3>
                  {leader.name} · {leader.role}
                  {!leader.active ? ' · disabled' : ''}
                </h3>
                <div className="card-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void changePin(leader.id, leader.name)}
                  >
                    Change passcode
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      dispatch({
                        type: 'updateLeader',
                        id: leader.id,
                        patch: { active: !leader.active },
                      })
                    }
                  >
                    {leader.active ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Remove ${leader.name}? Anything they recorded stays, but they can no longer sign in.`,
                        )
                      ) {
                        return
                      }
                      dispatch({ type: 'deleteLeader', id: leader.id })
                      show(`${leader.name} removed`)
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
            <button type="button" className="btn btn-brand" onClick={() => void addLeader()}>
              Add a leader
            </button>
          </>
        )}
      </Collapsible>

      {/* 4. Backup */}
      <LanguageCard onToast={show} />

      <SmallGroupsCard onToast={show} />

      <TryItCard />

      <PrintReports onToast={show} />

      <PaperNightCard onToast={show} />

      <BackupCard onToast={show} />


      <VersionCard />


      <button
        type="button"
        className="advanced-toggle"
        aria-expanded={advanced}
        onClick={() => setAdvanced((v) => !v)}
      >
        {advanced ? 'Hide advanced settings' : 'Advanced settings'}
      </button>

      {advanced ? (
        <AdvancedSettings
          onToast={show}
          onCommit={commitNow}
          state={state}
          dispatch={dispatch}
        />
      ) : null}

      <Toast toast={toast} onDismiss={dismiss} />
    </>
  )
}

function AdvancedSettings({
  state,
  dispatch,
  onToast,
  onCommit,
}: {
  state: StoreState
  dispatch: ReturnType<typeof useStore>['dispatch']
  onToast: (message: string, undo?: () => void) => void
  onCommit: () => void
}) {
  const { decrypt, unlocked, enabled: encryptionOn, adopt } = useKeys()
  const { forget: forgetSync } = useSync()
  const [newTag, setNewTag] = useState('')
  const [restoreText, setRestoreText] = useState('')

  /**
   * The whole file is read and judged before a single record is written.
   *
   * This used to parse the JSON, run the migration and check that two fields
   * were arrays — so ids that collided, attendance pointing at people the file
   * did not contain, and dates like 2026-02-31 all went straight into the
   * database, over the top of the only copy of six months of real attendance.
   */
  function restore(): void {
    const check = checkBackup(restoreText)

    if (!check.ok) {
      window.alert(`This backup cannot be restored.\n\n${check.problems.join('\n\n')}`)
      onToast('Backup refused. Nothing was changed.')
      return
    }

    const warning =
      check.warnings.length > 0
        ? `\n\nThings to know:\n${check.warnings.map((w) => `• ${w}`).join('\n')}`
        : ''
    const migrations =
      check.summary.migrations.length > 0
        ? `\n\nIt will be brought up to date:\n${check.summary.migrations.map((m) => `• ${m}`).join('\n')}`
        : ''

    if (
      !window.confirm(
        `Replace everything on this tablet with this backup?\n\n${describeBackup(check.summary)}` +
          `${migrations}${warning}\n\nEverything currently on this tablet will be gone. This cannot be undone.`,
      )
    ) {
      onToast('Restore cancelled. Nothing was changed.')
      return
    }

    onCommit()
    dispatch({ type: 'replaceAll', state: check.state })
    // If this device shares with another, ask before sending the restored data.
    forgetSync()
    /**
     * The key goes in with the data. Without it every sealed prayer request and
     * leader note in the file restores as text nobody can ever read.
     */
    if (check.keys) {
      void saveKeyBundle(check.keys).then(() => adopt(check.keys))
    }
    onToast(
      `Restored ${check.summary.people} people and ${check.summary.sessions} gatherings` +
        (check.summary.sealedRecords > 0 && check.keys
          ? `. Enter the group passphrase to read the ${check.summary.sealedRecords} sealed records.`
          : ''),
    )
  }

  return (
    <div className="advanced">
      <section className="section">
        <h2>Storage</h2>
        <p className="card">
          {state.people.length} people · {state.sessions.length} gatherings ·{' '}
          {state.prayers.length} prayer requests. There is no server and no sync — this app never
          sends your data anywhere.
        </p>
      </section>

      <section className="section">
        <h2>Tags</h2>
        <div className="card">
          <div className="controls">
            <input
              type="text"
              aria-label="New tag"
              placeholder="New tag"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-brand"
              onClick={() => {
                if (!newTag.trim()) return
                dispatch({ type: 'addTag', name: newTag })
                setNewTag('')
              }}
            >
              Add
            </button>
          </div>
          {state.settings.tags.length === 0 ? (
            <p className="tile-sub">No tags yet.</p>
          ) : (
            <div className="tag-toggles">
              {state.settings.tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="tag-toggle"
                  onClick={() => {
                    /**
                     * One tap used to strip this tag from every person carrying
                     * it, with no confirmation and no undo. Say how many people
                     * it touches before doing it, and offer the way back.
                     */
                    const tagged = state.people.filter((p) => p.tags.includes(t))
                    if (
                      tagged.length > 0 &&
                      !window.confirm(
                        `Remove the tag “${t}”?

It will be taken off ${tagged.length} ${tagged.length === 1 ? 'person' : 'people'}.`,
                      )
                    ) {
                      return
                    }
                    const before = state.people.map((p) => ({ id: p.id, tags: [...p.tags] }))
                    onCommit()
                    dispatch({ type: 'removeTag', name: t })
                    onToast(`Tag “${t}” removed from ${tagged.length} ${tagged.length === 1 ? 'person' : 'people'}`, () => {
                      onCommit()
                      dispatch({ type: 'addTag', name: t })
                      for (const p of before) {
                        if (p.tags.includes(t)) {
                          dispatch({ type: 'updatePerson', id: p.id, patch: { tags: p.tags } })
                        }
                      }
                    })
                  }}
                >
                  {t} ✕
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <TemplatesCard onToast={onToast} />

      <InstallCard onToast={onToast} />

      <SecurityCard onToast={onToast} />

      <SnapshotsCard onToast={onToast} />

      <DataHealthCard onToast={onToast} />

      <BulkAddCard onToast={onToast} onCommit={onCommit} />

      <ImportCard onToast={onToast} onCommit={onCommit} />

      <section className="section">
        <h2>Export</h2>
        <div className="card">
          <p>Everything is generated here on the device and saved straight to your downloads.</p>
          <div className="card-actions">
            <button
              type="button"
              className="btn"
              onClick={() =>
                download(filename(state.settings.group, 'attendance'), attendanceCsv(state))
              }
            >
              Attendance CSV
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => download(filename(state.settings.group, 'people'), peopleCsv(state))}
            >
              People CSV
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                download(filename(state.settings.group, 'followups'), followupsCsv(state))
              }
            >
              Follow-ups CSV
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (encryptionOn && !unlocked) {
                  window.alert(
                    'Prayer requests are sealed and the group passphrase has not been entered on this device. Unlock them in Setup first, or the file would contain unreadable text.',
                  )
                  return
                }
                if (
                  !window.confirm(
                    'This file will contain the full text of every prayer request in plain, readable form. Only export it if you are certain where the file is going.',
                  )
                ) {
                  return
                }
                void prayerCsvDecrypted(state, decrypt).then((csv) => {
                  download(filename(state.settings.group, 'prayer'), csv)
                })
              }}
            >
              Prayer CSV
            </button>
          </div>
        </div>
      </section>

      <section className="section">
        <h2>Restore from a backup</h2>
        <div className="card">
          <p>
            This is the only supported way to move data to another device. Restoring replaces
            everything currently on this one.
          </p>
          <div className="field">
            <label htmlFor="restore">Paste a backup file, or choose one</label>
            <textarea
              id="restore"
              value={restoreText}
              onChange={(e) => setRestoreText(e.target.value)}
              placeholder="Paste the contents of a backup JSON file here"
            />
          </div>
          <div className="card-actions">
            <input
              type="file"
              accept="application/json,.json"
              aria-label="Choose a backup file"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                void file.text().then(setRestoreText)
              }}
            />
            <button
              type="button"
              className="btn btn-danger"
              disabled={!restoreText.trim()}
              onClick={restore}
            >
              Replace everything with this backup
            </button>
          </div>
        </div>
      </section>

      <section className="section">
        <h2>Today</h2>
        <p className="card tile-sub">{todayISO()}</p>
      </section>
    </div>
  )
}
