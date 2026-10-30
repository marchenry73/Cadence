import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { useAuth } from '../../store/AuthProvider'
import {
  attendedCount,
  currentStreak,
  lastSeen,
  missedRun,
  sessionsAsc,
  statusOf,
  longestStreak,
  attendanceRate,
} from '../../store/derive'
import { canEditAttendance, isMeetingDay } from '../../lib/meeting'
import { LANGUAGE_CHOICES, LANGUAGE_LABELS } from '../../lib/smallGroups'
import { presentIds } from '../CheckIn/matching'
import { nameKey } from '../../store/reducer'
import { Secret } from '../../components/Secret'
import { useKeys } from '../../store/KeyProvider'
import { isEncrypted } from '../../lib/crypto/secretbox'
import { todayISO } from '../../lib/dates'
import { titleCaseName } from '../../lib/names'
import type { Person } from '../../store/types'

/**
 * Everything about one person in one place: how to reach them, whether they are
 * here tonight, the attendance facts, their editable details, their tags, notes,
 * prayer requests and follow-up log.
 *
 * Fields save on blur. A leader editing a phone number on a tablet should not
 * have to find a Save button, and losing an edit because they tapped away is
 * worse than saving one character too eagerly.
 */
export function ProfilePanel({
  person,
  onClose,
  onMerged,
}: {
  person: Person
  onClose: () => void
  onMerged: (message: string, undo: () => void) => void
}) {
  const { state, dispatch, commitNow } = useStore()
  const { leaderId } = useAuth()
  const { encrypt, decrypt, unlocked, enabled: encryptionOn } = useKeys()
  const today = todayISO()
  const closeRef = useRef<HTMLButtonElement>(null)

  const [nameDraft, setNameDraft] = useState(person.name)
  const [nameError, setNameError] = useState('')
  const [mergeId, setMergeId] = useState('')
  const [showAllGatherings, setShowAllGatherings] = useState(false)

  /**
   * Leader notes are held as a decrypted draft while the panel is open.
   *
   * Setup has always told leaders that "prayer requests and leader notes" are
   * sealed, but nothing ever passed a note through encrypt(): they sat in
   * IndexedDB as plain readable text, and the app said otherwise. They are
   * encrypted here on the way out and decrypted on the way in, so the promise
   * on the Setup screen is now true.
   */
  const [notesDraft, setNotesDraft] = useState('')
  const [notesLocked, setNotesLocked] = useState(false)

  useEffect(() => {
    setNameDraft(person.name)
    setNameError('')
  }, [person.id, person.name])

  /**
   * Reload the note whenever the person changes OR their stored note changes —
   * the second half is what a merge triggers, and skipping it is what let the
   * box keep showing text that had already been replaced.
   */
  useEffect(() => {
    let cancelled = false
    if (!isEncrypted(person.notes)) {
      setNotesDraft(person.notes)
      setNotesLocked(false)
      return
    }
    void decrypt(person.notes).then((text) => {
      if (cancelled) return
      // An empty result from a sealed note means the key is not unlocked. Leave
      // the box empty AND disabled: an editable empty box invites a leader to
      // type, and saving that would overwrite a note they cannot even see.
      setNotesDraft(text)
      setNotesLocked(text === '')
    })
    return () => {
      cancelled = true
    }
  }, [person.id, person.notes, decrypt, unlocked])

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const sessions = state.sessions
  const asc = sessionsAsc(sessions)
  const here = presentIds(sessions, today)
  const isHere = here.has(person.id)

  const attended = attendedCount(sessions, person.id)
  const seen = lastSeen(sessions, person.id)
  const streak = currentStreak(sessions, person.id)
  const missed = missedRun(sessions, person)
  const status = statusOf(sessions, person, today)
  const isFirstTimer = person.firstSeen === today
  const lastFourteen = asc.slice(-14)
  const best = longestStreak(sessions, person.id)
  const rate = attendanceRate(sessions, person, 6)
  const openForCorrections = state.settings.correctionDates
  const meetingToday = isMeetingDay(today, state.settings)

  const prayers = state.prayers.filter((p) => p.pid === person.id)
  const group = state.settings.groups.find((g) => g.id === person.groupId)

  function patch(field: keyof Person, value: string): void {
    dispatch({ type: 'updatePerson', id: person.id, patch: { [field]: value } })
  }

  async function commitNotes(): Promise<void> {
    if (notesLocked) return
    // Unchanged text must not be rewritten: encrypting again would produce a
    // different ciphertext every blur and churn the database for nothing.
    const current = isEncrypted(person.notes) ? notesDraft : person.notes
    if (notesDraft === current) return
    const next = encryptionOn ? await encrypt(notesDraft) : notesDraft
    dispatch({ type: 'updatePerson', id: person.id, patch: { notes: next } })
  }

  function commitName(): void {
    const next = titleCaseName(nameDraft)
    if (!next) {
      setNameDraft(person.name)
      setNameError('A name cannot be empty.')
      return
    }
    if (nameKey(next) === nameKey(person.name)) {
      setNameError('')
      return
    }
    const clash = state.people.find((p) => p.id !== person.id && nameKey(p.name) === nameKey(next))
    if (clash) {
      setNameDraft(person.name)
      setNameError(`${clash.name} is already on the roster. Two people cannot share a name.`)
      return
    }
    setNameError('')
    patch('name', next)
  }

  // Likely duplicates first: anyone sharing a first name or a last name with
  // this person, since that is what a double entry actually looks like.
  const mergeCandidates = useMemo(() => {
    const words = (n: string) => new Set(n.toLowerCase().split(/\s+/))
    const mine = words(person.name)
    return state.people
      .filter((p) => p.id !== person.id)
      .map((p) => ({
        ...p,
        shared: [...words(p.name)].some((w) => mine.has(w)),
      }))
      .sort((a, b) => Number(b.shared) - Number(a.shared) || a.name.localeCompare(b.name))
  }, [state.people, person.id, person.name])

  function doMerge(): void {
    const other = state.people.find((p) => p.id === mergeId)
    if (!other) return
    if (
      !window.confirm(
        `Merge ${other.name} into ${person.name}?\n\n${other.name} will no longer exist. Their attendance, prayer requests and follow-ups move to ${person.name}, and any details ${person.name} is missing are filled in from them.\n\nYou can undo this straight away from the toast.`,
      )
    ) {
      return
    }
    // The whole store is captured first, so undo is exact rather than an attempt
    // to reverse a merge — which is not reversible field by field.
    const before = state
    commitNow()
    dispatch({ type: 'mergePeople', keepId: person.id, mergeId: other.id })
    setMergeId('')
    onMerged(`${other.name} merged into ${person.name}`, () => {
      commitNow()
      dispatch({ type: 'replaceAll', state: before })
    })
  }

  function toggleTag(tag: string): void {
    const tags = person.tags.includes(tag)
      ? person.tags.filter((t) => t !== tag)
      : [...person.tags, tag]
    dispatch({ type: 'updatePerson', id: person.id, patch: { tags } })
  }

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} role="presentation" />
      <aside className="sheet" role="dialog" aria-modal="true" aria-label={`${person.name} profile`}>
        <div className="sheet-head">
          <h2>{person.name}</h2>
          <button type="button" className="btn btn-quiet" ref={closeRef} onClick={onClose}>
            Close
          </button>
        </div>

        <div className="card-actions" style={{ marginBottom: 'var(--space-4)' }}>
          {person.phone ? (
            <>
              <a className="btn" href={`tel:${person.phone}`}>
                Call
              </a>
              <a className="btn" href={`sms:${person.phone}`}>
                Text
              </a>
            </>
          ) : null}
          {person.email ? (
            <a className="btn" href={`mailto:${person.email}`}>
              Email
            </a>
          ) : null}
          {/*
            Same rule as the roster and the door screen: nobody can be checked in
            on a day the group does not meet, because that creates a gathering
            that never happened and breaks every streak spanning it. Marking
            someone away stays available, since that only removes a record.
          */}
          <button
            type="button"
            className="btn btn-brand"
            disabled={!isHere && !meetingToday}
            title={
              !isHere && !meetingToday
                ? 'No gathering today. Open today in Setup first if you are meeting.'
                : undefined
            }
            onClick={() => {
              commitNow()
              dispatch({
                type: 'togglePresent',
                personId: person.id,
                date: today,
                at: Date.now(),
                by: leaderId ?? '',
              })
            }}
          >
            {isHere ? 'Mark away' : meetingToday ? 'Check in tonight' : 'No gathering today'}
          </button>
        </div>

        <dl className="facts">
          <div className="fact">
            <dt>Attended</dt>
            <dd>
              {attended} of {asc.length}
            </dd>
          </div>
          <div className="fact">
            <dt>Status</dt>
            <dd>{status}</dd>
          </div>
          <div className="fact">
            <dt>First seen</dt>
            <dd>{person.firstSeen}</dd>
          </div>
          <div className="fact">
            <dt>Last here</dt>
            <dd>{seen ?? 'never'}</dd>
          </div>
          <div className="fact">
            <dt>Recently</dt>
            {/*
              The denominator stays. "83%" hides whether that was five of six or
              ten of twelve, and at this group's size that is the difference
              between a fact and a rounding artefact.
            */}
            <dd>
              {rate.of === 0 ? 'no gatherings yet' : `${rate.attended} of the last ${rate.of}`}
            </dd>
          </div>
          <div className="fact">
            <dt>Current streak</dt>
            <dd>{streak}</dd>
          </div>
          <div className="fact">
            {/*
              Shown next to the current streak because the pair is what carries
              the meaning: a current streak of 0 beside a best of 14 says someone
              faithful has just stopped, which is the most useful thing a leader
              can be told. The current figure alone makes them look identical to
              someone who never came.
            */}
            <dt>Longest streak</dt>
            <dd>{best}</dd>
          </div>
          <div className="fact">
            <dt>Missed in a row</dt>
            <dd>{missed}</dd>
          </div>
        </dl>

        {/*
          Correcting the past has to be possible — attendance taken on paper, or
          a leader plainly there every week who never signed themselves in, has
          to be fixable or the follow-up queue chases people who never went
          anywhere.

          But it must not be possible by accident. Every square used to be a
          live button for any signed-in leader, so a mis-tap anywhere in six
          months of history silently rewrote it, and attendance history is the
          one thing here that cannot be reconstructed from anywhere else. A date
          is read-only until someone opens it by name in Setup.
        */}
        <p className="section-label">
          Past gatherings
          {openForCorrections.length > 0 ? ' — open squares can be changed' : ' — read-only'}
        </p>
        <div
          className="strip"
          aria-label={`Attended ${attended} of ${asc.length} gatherings.${
            openForCorrections.length > 0
              ? ' Squares for dates open for corrections can be tapped to change them.'
              : ' No dates are open for corrections, so this is read-only.'
          }`}
        >
          {(showAllGatherings ? asc : lastFourteen).map((s) => {
            const was = s.present.some((a) => a.p === person.id)
            const editable = canEditAttendance(s.date, state.settings)
            const label = `${s.date} — ${was ? 'was here' : 'not recorded'}${
              editable ? ', open for corrections' : ', locked'
            }`

            if (!editable) {
              return (
                <span
                  key={s.id}
                  className={'strip-cell' + (was ? ' on' : '') + ' is-locked'}
                  title={label}
                >
                  <span className="visually-hidden">{label}</span>
                </span>
              )
            }

            return (
              <button
                key={s.id}
                type="button"
                className={'strip-cell is-open' + (was ? ' on' : '')}
                aria-pressed={was}
                title={label}
                onClick={() => {
                  commitNow()
                  dispatch({
                    type: 'togglePresent',
                    personId: person.id,
                    date: s.date,
                    // Nobody read a clock for this. The time is a placeholder so
                    // the record sorts sensibly; src is what stops any screen
                    // presenting it as the minute they walked in.
                    at: new Date(`${s.date}T19:05:00`).getTime(),
                    by: leaderId ?? '',
                    src: 'corrected',
                  })
                }}
              >
                <span className="visually-hidden">{label}</span>
              </button>
            )
          })}
        </div>
        {openForCorrections.length === 0 ? (
          <p className="tile-sub" style={{ marginBottom: 'var(--space-3)' }}>
            History is locked. To fix a mistake, open that date for corrections in Setup.
          </p>
        ) : null}
        {asc.length > 14 ? (
          <button
            type="button"
            className="btn btn-quiet"
            style={{ marginBottom: 'var(--space-4)' }}
            onClick={() => setShowAllGatherings((v) => !v)}
          >
            {showAllGatherings
              ? 'Show only the last 14'
              : `Show all ${asc.length} gatherings`}
          </button>
        ) : null}

        <div className="field">
          <label htmlFor="p-name">Full name</label>
          <input
            id="p-name"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitName}
          />
          {nameError ? <p className="field-error">{nameError}</p> : null}
        </div>

        <div className="field">
          <label htmlFor="p-preferred">Goes by</label>
          <input
            id="p-preferred"
            defaultValue={person.preferred}
            onBlur={(e) => patch('preferred', titleCaseName(e.target.value))}
          />
        </div>

        <div className="field">
          <label htmlFor="p-phone">Phone</label>
          <input
            id="p-phone"
            type="tel"
            defaultValue={person.phone}
            onBlur={(e) => patch('phone', e.target.value.trim())}
          />
        </div>

        <div className="field">
          <label htmlFor="p-email">Email</label>
          <input
            id="p-email"
            type="email"
            defaultValue={person.email}
            onBlur={(e) => patch('email', e.target.value.trim())}
          />
        </div>

        {/*
          First seen is what decides whether someone counts as a first-timer, so
          it is editable rather than something only the app gets to set. Somebody
          who has come for two years but was added to the roster today would
          otherwise show an orange "new" pill and sit at the top of the
          follow-up queue as a stranger to welcome.
        */}
        <div className="field">
          <label htmlFor="p-first-seen">First seen</label>
          <input
            id="p-first-seen"
            type="date"
            value={person.firstSeen}
            onChange={(e) => {
              if (!e.target.value) return
              dispatch({ type: 'setFirstSeen', id: person.id, firstSeen: e.target.value })
            }}
          />
          <div className="card-actions" style={{ marginTop: 'var(--space-2)' }}>
            <button
              type="button"
              className={'btn' + (isFirstTimer ? ' btn-brand' : '')}
              aria-pressed={isFirstTimer}
              onClick={() =>
                dispatch({ type: 'setFirstSeen', id: person.id, firstSeen: today })
              }
            >
              First time tonight
            </button>
            <button
              type="button"
              className={'btn' + (!isFirstTimer ? ' btn-brand' : '')}
              aria-pressed={!isFirstTimer}
              onClick={() => {
                const earliest = [...sessions].sort((a, b) => a.date.localeCompare(b.date))[0]
                dispatch({
                  type: 'setFirstSeen',
                  id: person.id,
                  firstSeen: earliest?.date ?? '2020-01-01',
                })
              }}
            >
              Been here before
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="p-birthday">Birthday</label>
          <input
            id="p-birthday"
            placeholder="MM-DD or YYYY-MM-DD"
            defaultValue={person.birthday}
            onBlur={(e) => patch('birthday', e.target.value.trim())}
          />
        </div>

        <div className="field">
          <label htmlFor="p-school">School or work</label>
          <input
            id="p-school"
            defaultValue={person.school}
            onBlur={(e) => patch('school', e.target.value.trim())}
          />
        </div>

        <label className="check-row" style={{ marginBottom: 'var(--space-3)' }}>
          <input
            type="checkbox"
            checked={person.ministryLeader}
            onChange={(e) =>
              dispatch({
                type: 'updatePerson',
                id: person.id,
                patch: { ministryLeader: e.target.checked },
              })
            }
          />
          <span>
            Leads the ministry
            <span className="tile-sub" style={{ display: 'block' }}>
              Marked on the roster, and never chased on the follow-up list. Birthdays still show.
            </span>
          </span>
        </label>

        <div className="field">
          <label htmlFor="p-language">Language</label>
          <select
            id="p-language"
            value={person.language}
            onChange={(e) => patch('language', e.target.value)}
          >
            {LANGUAGE_CHOICES.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_LABELS[l]}
              </option>
            ))}
          </select>
          {/*
            This is not decoration. Groups are held in English, and somebody who
            speaks only Creole is always seated beside a person who speaks both,
            so they have a translator. An unrecorded language is "we do not
            know", which is exactly who could end up without one.
          */}
          <p className="tile-sub">
            {person.language === ''
              ? 'Not recorded. If they speak only Creole, nobody will know to seat a translator beside them.'
              : person.language === 'creole'
                ? 'They will always be placed beside somebody who speaks both languages to translate.'
                : person.language === 'both'
                  ? 'They can join any group, and can translate for anyone who speaks only Creole.'
                  : 'They can join any small group.'}
          </p>
        </div>

        <div className="field">
          <label htmlFor="p-group">Small group</label>
          <select
            id="p-group"
            value={person.groupId}
            onChange={(e) => patch('groupId', e.target.value)}
          >
            <option value="">No small group</option>
            {state.settings.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <p className="tile-sub">
            Their usual group, every week. Shown to them when they check in.
          </p>
        </div>

        {state.settings.tags.length > 0 ? (
          <>
            <p className="section-label">Tags</p>
            <div className="tag-toggles">
              {state.settings.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={'tag-toggle' + (person.tags.includes(tag) ? ' on' : '')}
                  aria-pressed={person.tags.includes(tag)}
                  onClick={() => toggleTag(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </>
        ) : null}

        <div className="field">
          <label htmlFor="p-notes">Leader notes</label>
          {/*
            Controlled, with a draft that reloads whenever the person or their
            stored notes change. As an uncontrolled textarea with defaultValue,
            React read the text once on mount and never again — so after a merge
            the box still showed the pre-merge notes, and the next blur wrote
            those stale words over the ones merged in from the other record.
            Switching between two people did the same thing.
          */}
          <textarea
            id="p-notes"
            value={notesDraft}
            disabled={notesLocked}
            placeholder={
              notesLocked
                ? 'Locked. Unlock with the group passphrase in Setup to read or edit these.'
                : ''
            }
            onChange={(e) => setNotesDraft(e.target.value)}
            onBlur={() => void commitNotes()}
          />
          <p className="tile-sub">
            {encryptionOn
              ? 'Sealed on this device. Only someone with the group passphrase can read them.'
              : 'Stored as plain text. Turn on encryption in Setup to seal them.'}
          </p>
        </div>

        <p className="section-label">Prayer requests</p>
        {prayers.length === 0 ? (
          <p className="card">Nothing recorded for {person.name} yet.</p>
        ) : (
          <ul className="log-list">
            {prayers.map((p) => (
              <li key={p.id}>
                <span className="log-when">
                  {new Date(p.at).toLocaleDateString()} · {p.status === 'open' ? 'Open' : 'Prayed for'}
                </span>
                <div>
                  <Secret value={p.text} />
                </div>
              </li>
            ))}
          </ul>
        )}

        <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
          Follow-up log
        </p>
        {person.followups.length === 0 ? (
          <p className="card">No follow-ups logged yet.</p>
        ) : (
          <ul className="log-list">
            {[...person.followups]
              .sort((a, b) => b.at - a.at)
              .map((f, i) => {
                const by = state.leaders.find((l) => l.id === f.by)
                return (
                  <li key={`${f.at}-${i}`}>
                    <span className="log-when">
                      {new Date(f.at).toLocaleDateString()}
                      {by ? ` · ${by.name}` : ''}
                    </span>
                    <div>{f.note}</div>
                  </li>
                )
              })}
          </ul>
        )}

        {/*
          Merging is for the same person entered twice — "Mike Jones" and
          "Michael Jones". Everything from the other record moves across, and a
          night both attended counts once.
        */}
        <p className="section-label" style={{ marginTop: 'var(--space-5)' }}>
          Same person as someone else?
        </p>
        <div className="field">
          <label htmlFor="p-merge" className="visually-hidden">
            Merge another record into this one
          </label>
          <select
            id="p-merge"
            value={mergeId}
            onChange={(e) => setMergeId(e.target.value)}
          >
            <option value="">Choose a duplicate to merge in…</option>
            {mergeCandidates.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
                {candidate.preferred ? ` (${candidate.preferred})` : ''}
              </option>
            ))}
          </select>
          <div className="card-actions" style={{ marginTop: 'var(--space-2)' }}>
            <button type="button" className="btn" disabled={!mergeId} onClick={doMerge}>
              Merge into {person.name}
            </button>
          </div>
          <p className="tile-sub">
            The other record disappears. Its attendance, prayer requests, follow-ups and any
            details this one is missing all move here.
          </p>
        </div>

        <div className="card-actions" style={{ marginTop: 'var(--space-5)' }}>
          <button
            type="button"
            className="btn"
            onClick={() =>
              dispatch({ type: 'setArchived', id: person.id, archived: !person.archived })
            }
          >
            {person.archived ? 'Restore to roster' : 'Archive'}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              const ok = window.confirm(
                `Delete ${person.name}? This also deletes their ${prayers.length} prayer request(s) and ${person.followups.length} follow-up(s), and removes them from every past gathering. This cannot be undone.`,
              )
              if (!ok) return
              commitNow()
              dispatch({ type: 'deletePerson', id: person.id })
              onClose()
            }}
          >
            Delete
          </button>
        </div>

        {group ? <p className="tile-sub">Small group: {group.name}</p> : null}
      </aside>
    </>
  )
}
