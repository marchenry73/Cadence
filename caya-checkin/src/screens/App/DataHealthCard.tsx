import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { buildHealthReport, tracePerson } from './dataHealth'
import { attendedCount, lastSeen } from '../../store/derive'
import type { Person } from '../../store/types'

/**
 * What the database holds, beside what the screens say about it.
 *
 * Built after a roster that read 110 against a directory of about 153 could
 * only be explained by reading raw IndexedDB over a debug bridge. A leader
 * should be able to answer "where did those people go" from the app, and see
 * the arithmetic behind any number they doubt.
 *
 * Nothing here changes anything. It is a window, not a tool.
 */
export function DataHealthCard({ onToast }: { onToast: (m: string, undo?: () => void) => void }) {
  const { state } = useStore()
  const report = useMemo(() => buildHealthReport(state), [state])
  const [traceId, setTraceId] = useState('')

  const traced = state.people.find((p) => p.id === traceId)
  const trace = traced ? tracePerson(state, traced) : null

  return (
    <section className="section">
      <h2>Data health</h2>
      <div className="card">
        <p className="tile-sub">
          What is actually stored on this tablet. Use it when a number on another screen looks
          wrong. Nothing here changes any data.
        </p>

        {report.warnings.length === 0 ? (
          <p className="card" style={{ marginTop: 'var(--space-3)' }}>
            Nothing needs attention.
          </p>
        ) : (
          <ul className="log-list" style={{ marginTop: 'var(--space-3)' }}>
            {report.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}

        <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
          People
        </p>
        <Rows
          rows={[
            ['Everyone on file', report.people.total],
            ['On the roster now', report.people.active],
            ['Archived', report.people.archived],
            ['Have attended at least once', report.people.attendedAtLeastOnce],
            ['Have never attended', report.people.neverAttended],
            ['Archived but have attended', report.people.archivedWithAttendance.length],
            ['Possible duplicate names', report.people.possibleDuplicates.length],
            ['Sharing a phone or email', report.people.sharedContacts.length],
            ['Sharing an internal id', report.people.duplicateIds.length],
            ['With no name', report.people.blankNames],
          ]}
        />

        <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
          Attendance
        </p>
        <Rows
          rows={[
            ['Check-in records', report.attendance.totalRecords],
            ['Pointing at nobody', report.attendance.invalidPersonRefs.length],
            ['Same person twice in a night', report.attendance.duplicateKeys.length],
            ['Imported with no clock time', report.attendance.importedWithoutTime],
          ]}
        />

        <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
          Gatherings
        </p>
        <Rows
          rows={[
            ['Recorded', report.sessions.total],
            ['On a day the group meets', report.sessions.eligible],
            ['On a day it does not', report.sessions.unexpectedDates.length],
            ['With nobody at them', report.sessions.empty.length],
            ['Dates recorded twice', report.sessions.duplicateDates.length],
          ]}
        />
        {report.sessions.earliest ? (
          <p className="tile-sub">
            From {report.sessions.earliest} to {report.sessions.latest}.
          </p>
        ) : null}

        {report.people.possibleDuplicates.length > 0 ? (
          <>
            <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
              These might be the same person
            </p>
            <p className="tile-sub">
              Suggestions only. Two people really can share a name, so nothing merges on its own —
              but where they are the same, one tap joins them and keeps every check-in from both.
            </p>
            {report.people.possibleDuplicates.map((d) => (
              <DuplicatePair key={d.key} people={d.people} onToast={onToast} />
            ))}
          </>
        ) : null}

        {report.people.sharedContacts.length > 0 ? (
          <>
            <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
              Same phone or email on two records
            </p>
            <p className="tile-sub">
              Sometimes one person entered twice; sometimes family sharing a number. Open each
              profile before deciding — merging two relatives cannot be undone later.
            </p>
            <ul className="log-list">
              {report.people.sharedContacts.map((d) => (
                <li key={d.key}>{d.people.map((p) => p.name).join('  ·  ')}</li>
              ))}
            </ul>
          </>
        ) : null}

        <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
          Check one person’s numbers
        </p>
        <p className="tile-sub">
          Computed here from the raw records. Hold it beside their profile: the two should agree.
        </p>
        <div className="field">
          <label className="visually-hidden" htmlFor="trace-person">
            Person to check
          </label>
          <select id="trace-person" value={traceId} onChange={(e) => setTraceId(e.target.value)}>
            <option value="">Pick someone…</option>
            {[...state.people]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.archived ? ' (archived)' : ''}
                </option>
              ))}
          </select>
        </div>

        {trace ? (
          <Rows
            rows={[
              ['Raw check-in records', trace.rawRecords],
              ['Gatherings since they joined', trace.eligibleGatherings],
              ['Present at', trace.present],
              ['Missed', trace.missed],
              ['Counted as joining on', trace.joined],
              ['First actually attended', trace.firstAttended ?? 'never'],
              ['Current streak', trace.currentStreak],
              ['Longest streak', trace.longestStreak],
              ['Missed in a row', trace.missedInARow],
              ['Status', trace.status],
            ]}
          />
        ) : null}
      </div>
    </section>
  )
}

function Rows({ rows }: { rows: Array<[string, string | number]> }) {
  return (
    <div className="table-wrap">
      <table>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}>
              <td>{label}</td>
              <td className="num">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * One proposed pair, with the evidence and a way to act on it.
 *
 * Every fact a leader needs to decide is on screen before they tap: how many
 * times each record was used, when each was last here, and the contact details
 * that often settle it. Merging from here keeps the fuller name and every
 * check-in from both sides, and the toast offers an exact undo.
 */
function DuplicatePair({
  people,
  onToast,
}: {
  people: Person[]
  onToast: (message: string, undo?: () => void) => void
}) {
  const { state, dispatch, commitNow } = useStore()

  // The record with more of a name is the one worth keeping: "Dapheline Louis
  // Desir" over "Dapheline Louis". Attendance is combined either way.
  const ordered = [...people].sort((a, b) => b.name.length - a.name.length)
  const keep = ordered[0]
  const rest = ordered.slice(1)
  if (!keep) return null

  const visits = (p: Person) => attendedCount(state.sessions, p.id)
  const combined = new Set(
    state.sessions
      .filter((s) => s.present.some((a) => people.some((p) => p.id === a.p)))
      .map((s) => s.date),
  ).size

  function mergeAll(): void {
    if (!keep) return
    const names = rest.map((p) => p.name).join(', ')
    if (
      !window.confirm(
        `Join these into one person?\n\nKeeping: ${keep.name}\nMerging in: ${names}\n\n` +
          `Afterwards ${keep.name} will show ${combined} gatherings attended, and ${names} will no longer exist separately.\n\n` +
          `Nothing is lost — every check-in, prayer request and follow-up moves across. You can undo it straight away.`,
      )
    ) {
      return
    }
    const before = state
    commitNow()
    for (const other of rest) {
      dispatch({ type: 'mergePeople', keepId: keep.id, mergeId: other.id })
    }
    onToast(`Joined into ${keep.name} — now ${combined} gatherings`, () => {
      commitNow()
      dispatch({ type: 'replaceAll', state: before })
    })
  }

  return (
    <div className="card" style={{ marginTop: 'var(--space-2)' }}>
      <div className="table-wrap">
        <table>
          <tbody>
            {ordered.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.name}
                  {p.id === keep.id ? ' — kept' : ''}
                </td>
                <td className="num">{visits(p)} visits</td>
                <td>{lastSeen(state.sessions, p.id) ?? 'never here'}</td>
                <td>{p.phone || p.email || 'no contact details'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-actions">
        <button type="button" className="btn btn-brand" onClick={mergeAll}>
          Yes, same person — join them
        </button>
      </div>
      <p className="tile-sub">
        Together they would be {combined} gatherings attended.
      </p>
    </div>
  )
}
