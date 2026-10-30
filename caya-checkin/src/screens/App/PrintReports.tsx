import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { presentIds } from '../CheckIn/matching'
import { todayISO, dayName, shortDate } from '../../lib/dates'
import { eligibleSessions } from '../../lib/meeting'
import { attendanceRate, lastSeen, missedRun, sessionsAsc } from '../../store/derive'
import { LANGUAGE_LABELS, laneLabel } from '../../lib/smallGroups'
import { awayTonight, planCircles } from '../../lib/circles'
import { buildTiles, sessionsInRange } from './reportData'
import type { Person } from '../../store/types'

/**
 * Reports that leave the tablet on paper.
 *
 * Printed rather than rendered to a PDF by a bundled library. The page is
 * already laid out and already knows the data; a PDF library would be a second
 * layout engine to keep in step with the first, and 250KB in an APK that has no
 * business growing. Android's own print service renders exactly what is on
 * screen and offers "Save as PDF" in its dialog, so the leader gets a file or a
 * printout from the same button.
 *
 * Everything outside the sheet is hidden at print time by the rules in
 * print.css, which is why this screen deliberately looks like a document rather
 * than like the rest of the app.
 */

type Report = 'reach' | 'groups' | 'summary'

export function PrintReports({ onToast }: { onToast: (m: string) => void }) {
  const { state } = useStore()
  const today = todayISO()

  const [report, setReport] = useState<Report>('reach')
  // The threshold is typed in each time, as asked: a number of gatherings
  // missed in a row rather than weeks, because a fortnightly attender and a
  // weekly one are not the same four weeks.
  const [missedAtLeast, setMissedAtLeast] = useState(3)
  const [lastN, setLastN] = useState(8)

  const active = useMemo(() => state.people.filter((p) => !p.archived), [state.people])
  const legitimate = useMemo(
    () => eligibleSessions(state.sessions, state.settings),
    [state.sessions, state.settings],
  )

  const reach = useMemo(() => {
    return active
      .filter((p) => !p.ministryLeader)
      .map((person) => ({
        person,
        missed: missedRun(legitimate, person),
        last: lastSeen(legitimate, person.id),
        rate: attendanceRate(legitimate, person, 6),
      }))
      // Somebody who has never come is a directory contact, not a person who
      // stopped. Chasing them is what made the old follow-up list unreadable.
      .filter((r) => r.last !== null && r.missed >= missedAtLeast)
      .sort((a, b) => b.missed - a.missed || a.person.name.localeCompare(b.person.name))
  }, [active, legitimate, missedAtLeast])

  const here = useMemo(() => presentIds(state.sessions, today), [state.sessions, today])
  const present = useMemo(() => active.filter((p) => here.has(p.id)), [active, here])
  /**
   * The SAME plan the Small groups screen shows, circle count included.
   *
   * Printing a different arrangement from the one on screen is worse than
   * printing nothing: the sheet is what gets carried into the room and read
   * out, so it is the one that has to be right.
   */
  const tonight = useMemo(
    () =>
      planCircles(present, state.settings.groups, awayTonight(state.settings, today), active),
    [present, state.settings, today, active],
  )

  const inRange = useMemo(
    () => sessionsInRange(legitimate, { kind: 'last', n: lastN }),
    [legitimate, lastN],
  )
  const tiles = useMemo(
    () => buildTiles(inRange, active, legitimate, 0),
    [inRange, active, legitimate],
  )


  function doPrint(): void {
    const bridge = (globalThis as { CayaExport?: { print?: (n: string) => void } }).CayaExport
    const jobName = `CAYA ${report === 'reach' ? 'reach-out list' : report === 'groups' ? 'small groups' : 'attendance summary'} ${today}`
    if (bridge?.print) {
      bridge.print(jobName)
      return
    }
    if (typeof window.print === 'function') {
      window.print()
      return
    }
    onToast('Printing is not available here.')
  }

  const asc = sessionsAsc(legitimate)
  const latest = asc[asc.length - 1]

  return (
    <section className="section">
      <h2>Print a report</h2>

      {/* Controls. Hidden when printing. */}
      <div className="card no-print">
        <div className="field">
          <label htmlFor="which-report">Which report</label>
          <select
            id="which-report"
            value={report}
            onChange={(e) => setReport(e.target.value as Report)}
          >
            <option value="reach">Who to reach out to</option>
            <option value="groups">Tonight&rsquo;s small groups</option>
            <option value="summary">Attendance summary</option>
          </select>
        </div>

        {report === 'reach' ? (
          <div className="field">
            <label htmlFor="missed-at-least">Missed at least this many gatherings in a row</label>
            <input
              id="missed-at-least"
              type="number"
              min={1}
              max={52}
              value={missedAtLeast}
              onChange={(e) => setMissedAtLeast(Math.max(1, Number(e.target.value) || 1))}
            />
            <p className="tile-sub">
              Counted in gatherings rather than weeks, so somebody who comes fortnightly is not
              listed for missing the week they always miss. People who have never attended are
              never listed, and neither are ministry leaders.
            </p>
          </div>
        ) : null}

        {report === 'summary' ? (
          <div className="field">
            <label htmlFor="last-n">Cover the last this many gatherings</label>
            <input
              id="last-n"
              type="number"
              min={2}
              max={104}
              value={lastN}
              onChange={(e) => setLastN(Math.max(2, Number(e.target.value) || 2))}
            />
          </div>
        ) : null}

        <div className="card-actions">
          <button type="button" className="btn btn-brand" onClick={doPrint}>
            Print or save as PDF
          </button>
        </div>
        <p className="tile-sub">
          Choose &ldquo;Save as PDF&rdquo; in the dialog to get a file instead of paper.
        </p>
      </div>

      {/* The sheet. This is what gets printed. */}
      <div className="print-sheet">
        <header className="print-head">
          <h1>{state.settings.group}</h1>
          <p>
            {report === 'reach'
              ? `People to reach out to — missed ${missedAtLeast} or more gatherings in a row`
              : report === 'groups'
                ? `Small groups — ${dayName(today)} ${today}`
                : `Attendance summary — last ${inRange.length} gatherings`}
          </p>
          <p className="print-meta">Printed {today}</p>
        </header>

        {report === 'reach' ? (
          reach.length === 0 ? (
            <p>Nobody has missed {missedAtLeast} or more gatherings in a row.</p>
          ) : (
            <>
              <p className="print-meta">
                {reach.length} {reach.length === 1 ? 'person' : 'people'}. Most missed first.
              </p>
              <table className="print-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Missed</th>
                    <th>Last here</th>
                    <th>Recently</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th>Small group</th>
                  </tr>
                </thead>
                <tbody>
                  {reach.map(({ person, missed, last, rate }) => (
                    <tr key={person.id}>
                      <td>{person.name}</td>
                      <td className="num">{missed}</td>
                      <td>{last}</td>
                      <td className="num">
                        {rate.of === 0 ? '—' : `${rate.attended} of ${rate.of}`}
                      </td>
                      <td>{person.phone || '—'}</td>
                      <td>{person.email || '—'}</td>
                      <td>
                        {state.settings.groups.find((g) => g.id === person.groupId)?.name ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )
        ) : null}

        {report === 'groups' ? (
          present.length === 0 ? (
            <p>Nobody has checked in yet, so there is nothing to split.</p>
          ) : (
            <>
              <p className="print-meta">
                {present.length} here. Anyone marked visiting is outside their usual group just for
                tonight.
              </p>
              {tonight.circles.map((c) => (
                <div className="print-group" key={c.id}>
                  <h3>
                    {c.name} — {c.members.length}{' '}
                    {c.members.length === 1 ? 'person' : 'people'}
                  </h3>
                  <p className="print-meta">
                    {c.leaders.length > 0
                      ? `Led by ${c.leaders.map((l) => l.name).join(' and ')}`
                      : 'No leader set'}{' '}
                    · {laneLabel(c.lane)}
                  </p>
                  <ol className="print-people">
                    {c.members.map((p: Person) => (
                      <li key={p.id}>
                        {p.name}
                        {c.leaders.some((l) => l.id === p.id) ? ' — leading' : ''}
                        {c.visitors.includes(p) ? ' — visiting' : ''}
                        <span className="print-meta"> {LANGUAGE_LABELS[p.language]}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </>
          )
        ) : null}

        {report === 'summary' ? (
          inRange.length === 0 ? (
            <p>No gatherings recorded yet.</p>
          ) : (
            <>
              <table className="print-table">
                <tbody>
                  <tr>
                    <td>Gatherings covered</td>
                    <td className="num">{tiles.gatherings}</td>
                  </tr>
                  <tr>
                    <td>Average attendance</td>
                    <td className="num">{tiles.average.toFixed(1)}</td>
                  </tr>
                  <tr>
                    <td>
                      Change since last time
                      {tiles.trendFrom && tiles.trendTo
                        ? ` (${shortDate(tiles.trendTo)} against ${shortDate(tiles.trendFrom)})`
                        : ''}
                    </td>
                    <td className="num">
                      {tiles.trendPct === null
                        ? '—'
                        : `${tiles.trendPct > 0 ? '+' : ''}${tiles.trendPct}%`}
                    </td>
                  </tr>
                  <tr>
                    <td>Distinct people</td>
                    <td className="num">{tiles.distinct}</td>
                  </tr>
                  <tr>
                    <td>First-time guests</td>
                    <td className="num">{tiles.newGuests}</td>
                  </tr>
                  <tr>
                    <td>Guests who came back</td>
                    <td className="num">
                      {tiles.returnedPct === null
                        ? '—'
                        : `${tiles.returnedPct}% (${tiles.returnedOf.returned} of ${tiles.returnedOf.guests})`}
                    </td>
                  </tr>
                  <tr>
                    <td>Best night</td>
                    <td className="num">
                      {tiles.best ? `${tiles.best.present.length} on ${tiles.best.date}` : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td>Quietest night</td>
                    <td className="num">
                      {tiles.quietest
                        ? `${tiles.quietest.present.length} on ${tiles.quietest.date}`
                        : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td>Most recent gathering</td>
                    <td className="num">
                      {latest ? `${latest.present.length} on ${latest.date}` : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>

              <h3>Every gathering</h3>
              <table className="print-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Day</th>
                    <th>Present</th>
                  </tr>
                </thead>
                <tbody>
                  {[...inRange].reverse().map((s) => (
                    <tr key={s.id}>
                      <td>{s.date}</td>
                      <td>{dayName(s.date)}</td>
                      <td className="num">{s.present.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )
        ) : null}
      </div>
    </section>
  )
}
