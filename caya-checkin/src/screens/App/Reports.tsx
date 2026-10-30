import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { dayName, shortDate } from '../../lib/dates'
import { canEditAttendance, eligibleSessions } from '../../lib/meeting'
import { useAuth } from '../../store/AuthProvider'
import { lastSeen } from '../../store/derive'
import { Secret } from '../../components/Secret'
import { LineArea } from '../../charts/LineArea'
import { Bars, HBars } from '../../charts/Bars'
import {
  buildTiles,
  firstAttendanceByPerson,
  byDayOfWeek,
  byGroup,
  byMonth,
  firstTimersAt,
  notSeenLately,
  onARoll,
  sessionsInRange,
  topAttenders,
} from './reportData'
import type { RangeSpec } from './reportData'
import type { Session, TimeSource } from '../../store/types'

const PRESETS: Array<{ label: string; spec: RangeSpec }> = [
  { label: 'Last 4', spec: { kind: 'last', n: 4 } },
  { label: 'Last 8', spec: { kind: 'last', n: 8 } },
  { label: 'Last 12', spec: { kind: 'last', n: 12 } },
  { label: 'Last 26', spec: { kind: 'last', n: 26 } },
  { label: 'All time', spec: { kind: 'all' } },
]

export function ReportsTab() {
  const { state } = useStore()
  const [range, setRange] = useState<RangeSpec>({ kind: 'last', n: 8 })
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [openSession, setOpenSession] = useState<Session | null>(null)

  /**
   * Every figure on this screen is computed from eligible gatherings only: a
   * session held on a day the group actually meets, or a date a leader opened
   * as a special event. A stray check-in on a Thursday is not a gathering, and
   * counting one drags down every average and breaks every streak that spans
   * it. Data health lists any that were excluded.
   */
  const legitimate = useMemo(
    () => eligibleSessions(state.sessions, state.settings),
    [state.sessions, state.settings],
  )
  const excluded = state.sessions.length - legitimate.length
  const inRange = useMemo(() => sessionsInRange(legitimate, range), [legitimate, range])
  const firstAttendance = useMemo(() => firstAttendanceByPerson(legitimate), [legitimate])

  /**
   * Prayer requests logged on a night the group met, inside this range.
   *
   * Matched on the local calendar date, which is what a leader means by "that
   * Wednesday". A request typed after midnight lands on the following day and
   * is not counted; that is a known limit rather than an oversight, and at one
   * or two requests a night it is not worth a fuzzier rule that could double
   * count.
   */
  const prayerCount = useMemo(() => {
    const dates = new Set(inRange.map((s) => s.date))
    return state.prayers.filter((p) => {
      const day = new Date(p.at)
      const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
      return dates.has(iso)
    }).length
  }, [state.prayers, inRange])

  const tiles = useMemo(
    () => buildTiles(inRange, state.people, legitimate, prayerCount),
    [inRange, state.people, legitimate, prayerCount],
  )

  if (state.sessions.length === 0) {
    return (
      <div className="empty">
        <h3>No gatherings recorded yet</h3>
        <p>
          Reports appear once people start checking in. After the first Wednesday you will see
          attendance over time, who comes most, who has drifted, and how the group is trending.
        </p>
      </div>
    )
  }

  const points = inRange.map((s) => ({
    label: s.date.slice(5),
    value: s.present.length,
    secondary: firstTimersAt(s, firstAttendance),
    full: `${dayName(s.date)} ${s.date}`,
  }))

  // Pass the all-time first-attendance map: someone whose first visit predates
  // the range is not a new guest just because the range starts later.
  const months = byMonth(inRange, state.people, firstAttendance)
  const top = topAttenders(inRange, state.people)
  const streaks = onARoll(state.people, legitimate)
  const missing = notSeenLately(state.people, legitimate)
  const groups = byGroup(inRange, state.people, state.settings.groups)
  const days = byDayOfWeek(inRange)

  return (
    <>
      <div className="controls">
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className={
              'btn' +
              (range.kind === preset.spec.kind && range.n === preset.spec.n ? ' btn-brand' : '')
            }
            onClick={() => setRange(preset.spec)}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <div className="controls">
        <label className="visually-hidden" htmlFor="from">
          From date
        </label>
        <input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <label className="visually-hidden" htmlFor="to">
          To date
        </label>
        <input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <button
          type="button"
          className={'btn' + (range.kind === 'custom' ? ' btn-brand' : '')}
          onClick={() => setRange({ kind: 'custom', from, to })}
          disabled={!from && !to}
        >
          Use these dates
        </button>
      </div>

      {inRange.length === 0 ? (
        <div className="empty">
          <h3>No gatherings in that range</h3>
          <p>Pick a wider range, or clear the dates and choose a preset.</p>
        </div>
      ) : (
        <>
          {excluded > 0 ? (
            <p className="tile-sub" style={{ marginBottom: 'var(--space-2)' }}>
              {excluded === 1 ? '1 recorded date is' : `${excluded} recorded dates are`} not on a
              day the group meets, so {excluded === 1 ? 'it is' : 'they are'} left out of every
              figure below. Data health in Setup lists {excluded === 1 ? 'it' : 'them'}.
            </p>
          ) : null}

          <div className="tiles">
            <Tile
              value={tiles.average.toFixed(1)}
              label="Average attendance"
              sub={`across ${tiles.gatherings} ${tiles.gatherings === 1 ? 'gathering' : 'gatherings'}`}
            />
            <Tile
              value={tiles.trendPct === null ? '—' : `${tiles.trendPct > 0 ? '+' : ''}${tiles.trendPct}%`}
              label="Change since last time"
              sub={
                tiles.trendFrom && tiles.trendTo
                  ? `${shortDate(tiles.trendTo)} against ${shortDate(tiles.trendFrom)}`
                  : 'needs two gatherings'
              }
            />
            <Tile value={String(tiles.newGuests)} label="New guests" accent />
            <Tile
              value={tiles.returnedPct === null ? '—' : `${tiles.returnedPct}%`}
              label="Guests who came back"
              /* The denominator matters: 50% of two guests is one person. */
              sub={
                tiles.returnedOf.guests === 0
                  ? 'no first visits in this range'
                  : `${tiles.returnedOf.returned} of ${tiles.returnedOf.guests} guests`
              }
            />
            <Tile value={String(tiles.distinct)} label="Distinct people" />
            <Tile
              value={String(tiles.best?.present.length ?? 0)}
              label="Best night"
              sub={tiles.best?.date ?? ''}
            />
            <Tile
              value={String(tiles.quietest?.present.length ?? 0)}
              label="Quietest night"
              sub={tiles.quietest?.date ?? ''}
            />
            <Tile value={String(tiles.prayerCount)} label="Prayer requests" />
          </div>

          <div className="chart-card">
            <h3>Attendance over time</h3>
            <LineArea points={points} />
          </div>

          <div className="chart-card">
            <h3>New guests by month</h3>
            <Bars
              label="New guests by month"
              data={months.map((m) => ({ label: m.month.slice(2), value: m.newGuests }))}
            />
          </div>

          <div className="chart-card">
            <h3>Who shows up most</h3>
            <HBars
              label="Who shows up most"
              data={top.map((t) => ({ label: t.person.name, value: t.count }))}
            />
          </div>

          <Table
            title="On a roll"
            empty="Nobody has a run of two or more right now."
            head={['Name', 'Streak']}
            rows={streaks.map((s) => [s.person.name, String(s.streak)])}
          />

          <Table
            title="Haven’t seen them lately"
            empty="Nobody has missed two in a row. That is a good sign."
            head={['Name', 'Missed in a row', 'Last here']}
            rows={missing.map((m) => [m.person.name, String(m.missed), m.last ?? 'never'])}
          />

          <Table
            title="By small group"
            empty="No small groups set up yet."
            head={['Group', 'People', 'Check-ins']}
            rows={groups.map((g) => [g.name, String(g.people), String(g.checkIns)])}
          />

          <Table
            title="Which night works"
            empty="Not enough gatherings yet."
            head={['Day', 'Average', 'Gatherings']}
            rows={days.map((d) => [d.day, d.average.toFixed(1), String(d.gatherings)])}
          />

          <Table
            title="Month by month"
            empty="Not enough gatherings yet."
            head={['Month', 'Gatherings', 'Average', 'New guests']}
            rows={months.map((m) => [
              m.month,
              String(m.gatherings),
              m.average.toFixed(1),
              String(m.newGuests),
            ])}
          />

          <section className="section">
            <h2>Every gathering</h2>
            <p className="tile-sub">Tap a row to see exactly who was there.</p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Day</th>
                    <th scope="col">Present</th>
                    <th scope="col">First-timers</th>
                  </tr>
                </thead>
                <tbody>
                  {[...inRange].reverse().map((s) => (
                    <tr key={s.id}>
                      <td>
                        <button
                          type="button"
                          className="row-button"
                          onClick={() => setOpenSession(s)}
                        >
                          {s.date}
                        </button>
                      </td>
                      <td>{dayName(s.date)}</td>
                      <td className="num">{s.present.length}</td>
                      <td className="num">{firstTimersAt(s, firstAttendance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {openSession ? (
        <SessionPanel session={openSession} onClose={() => setOpenSession(null)} />
      ) : null}
    </>
  )
}

/**
 * Historical rows imported from six months of Jotform exports carry a date but
 * no clock time, and were stored as 0. Formatting that rendered the epoch in
 * local time — "7:00:00 PM" against every single name, a time at which nobody
 * actually checked in.
 *
 * The record now says where its time came from, so this reads the label rather
 * than inferring it from a zero. The zero is kept as the fallback because a
 * backup restored from before schema 5 can still reach this code.
 */
function checkInTime(at: number, src: TimeSource): string {
  if (src === 'imported' || at <= 0) return 'not recorded'
  if (src === 'corrected') return 'added by a leader'
  return new Date(at).toLocaleTimeString()
}

function Tile({
  value,
  label,
  sub,
  accent,
}: {
  value: string
  label: string
  sub?: string
  accent?: boolean
}) {
  return (
    <div className={'tile' + (accent ? ' tile-accent' : '')}>
      <div className="tile-value">{value}</div>
      <div className="tile-label">{label}</div>
      {sub ? <div className="tile-sub">{sub}</div> : null}
    </div>
  )
}

function Table({
  title,
  head,
  rows,
  empty,
}: {
  title: string
  head: string[]
  rows: string[][]
  empty: string
}) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="card">{empty}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {head.map((h) => (
                  <th scope="col" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.join('|')}>
                  {row.map((cell, i) => (
                    <td key={i} className={i === 0 ? '' : 'num'}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/**
 * One gathering, opened from the report, with a way to put right what is wrong.
 *
 * Realising on Saturday that somebody was at Wednesday's gathering is ordinary,
 * and the only way to fix it used to be finding that person, opening their
 * profile and hunting for the right square in a strip of fourteen. Here the
 * night is the subject: who was there, who was not, and two taps to change it.
 *
 * The date still has to be unlocked first. That gate is the entire reason six
 * months of history cannot be rewritten by a mis-tap, so this offers the key
 * rather than quietly bypassing the lock.
 */
function SessionPanel({ session, onClose }: { session: Session; onClose: () => void }) {
  const { state, dispatch, commitNow } = useStore()
  const { leaderId } = useAuth()
  const [copied, setCopied] = useState(false)
  const [query, setQuery] = useState('')
  const [note, setNote] = useState(session.note)

  const unlocked = canEditAttendance(session.date, state.settings)

  /** Nobody is listed until a name is typed: 197 rows is not a picker. */
  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const here = new Set(session.present.map((a) => a.p))
    return state.people
      .filter((p) => !here.has(p.id) && p.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 12)
  }, [state.people, query, session.present])

  function unlock(): void {
    const when = new Date(`${session.date}T00:00:00`).toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    })
    if (!window.confirm(`Open ${when} so attendance can be corrected?`)) return
    dispatch({
      type: 'setSettings',
      settings: { correctionDates: [...state.settings.correctionDates, session.date] },
    })
  }

  function lock(): void {
    dispatch({
      type: 'setSettings',
      settings: {
        correctionDates: state.settings.correctionDates.filter((d) => d !== session.date),
      },
    })
  }

  function setPresent(personId: string, nowHere: boolean): void {
    commitNow()
    dispatch({
      type: 'togglePresent',
      personId,
      date: session.date,
      // Nobody read a clock for a correction; src is what stops this being
      // shown as the minute they walked in.
      at: new Date(`${session.date}T19:05:00`).getTime(),
      by: leaderId ?? '',
      src: 'corrected',
    })
    if (nowHere) setQuery('')
  }

  const rows = session.present
    .map((a) => ({
      person: state.people.find((p) => p.id === a.p),
      id: a.p,
      at: a.t,
      src: a.src,
      by: state.leaders.find((l) => l.id === a.by)?.name ?? 'themselves',
    }))
    .sort((a, b) => (a.person?.name ?? '').localeCompare(b.person?.name ?? ''))

  const prayersThatNight = state.prayers.filter((p) => {
    const d = new Date(p.at)
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return iso === session.date
  })

  function copy(): void {
    const text = rows
      .map((r) => `${r.person?.name ?? 'Unknown'} — ${checkInTime(r.at, r.src)}`)
      .join('\n')
    void navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    )
  }

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} role="presentation" />
      <aside className="sheet" role="dialog" aria-modal="true" aria-label={`Gathering on ${session.date}`}>
        <div className="sheet-head">
          <h2>
            {dayName(session.date)} {session.date}
          </h2>
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Close
          </button>
        </div>

        <p className="tile-sub">
          {session.present.length} {session.present.length === 1 ? 'person' : 'people'} recorded
        </p>

        {/* The gate, stated plainly, with the key beside it. */}
        <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
          {unlocked ? (
            <>
              <p>
                <strong>Open for corrections.</strong> Add or remove anyone below, then lock it
                again so it cannot be changed by accident.
              </p>
              <div className="card-actions">
                <button type="button" className="btn" onClick={lock}>
                  Lock this date again
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                This night is read-only. If somebody is missing from it, or listed who was not
                here, open it for corrections first.
              </p>
              <div className="card-actions">
                <button type="button" className="btn btn-brand" onClick={unlock}>
                  Open for corrections
                </button>
              </div>
            </>
          )}
        </div>

        {unlocked ? (
          <>
            <p className="section-label">Add somebody who was here</p>
            <div className="field">
              <label className="visually-hidden" htmlFor="add-to-session">
                Search for a name
              </label>
              <input
                id="add-to-session"
                type="search"
                placeholder="Start typing a name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {query.trim() === '' ? (
              <p className="tile-sub">Type a name to find them.</p>
            ) : candidates.length === 0 ? (
              <p className="tile-sub">
                Nobody matching that is missing from this night.
              </p>
            ) : (
              <ul className="roster" style={{ marginBottom: 'var(--space-4)' }}>
                {candidates.map((p) => (
                  <li key={p.id} className="roster-card">
                    <span className="roster-toggle">
                      <span>
                        <span className="roster-name">{p.name}</span>
                        <span className="roster-meta">
                          {lastSeen(state.sessions, p.id)
                            ? `last here ${lastSeen(state.sessions, p.id)}`
                            : 'has not been yet'}
                        </span>
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-brand"
                      onClick={() => setPresent(p.id, true)}
                    >
                      They were here
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}

        <p className="section-label">Who was recorded</p>
        {rows.length === 0 ? (
          <p className="card">Nobody was recorded that night.</p>
        ) : (
          <div className="table-wrap" style={{ marginBottom: 'var(--space-4)' }}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Time</th>
                  <th scope="col">Recorded by</th>
                  {unlocked ? <th scope="col">Remove</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.person?.name ?? 'Removed person'}</td>
                    <td className="num">{checkInTime(r.at, r.src)}</td>
                    <td>{r.by}</td>
                    {unlocked ? (
                      <td>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => setPresent(r.id, false)}
                        >
                          Not here
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="section-label">Note about this night</p>
        <div className="field">
          <label className="visually-hidden" htmlFor="session-note">
            Note
          </label>
          <textarea
            id="session-note"
            value={note}
            disabled={!unlocked}
            placeholder={
              unlocked
                ? 'What happened, who spoke, anything worth remembering'
                : 'Open this date for corrections to write a note'
            }
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => {
              if (!unlocked || note === session.note) return
              commitNow()
              dispatch({ type: 'setSessionNote', date: session.date, note })
            }}
          />
        </div>

        {prayersThatNight.length > 0 ? (
          <>
            <p className="section-label">Prayer requests from that night</p>
            <ul className="log-list">
              {prayersThatNight.map((p) => (
                <li key={p.id}>
                  <span className="log-when">
                    {state.people.find((x) => x.id === p.pid)?.name ?? p.name}
                  </span>
                  <div>
                    <Secret value={p.text} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        <div className="card-actions" style={{ marginTop: 'var(--space-4)' }}>
          <button type="button" className="btn" onClick={copy}>
            {copied ? 'Copied' : 'Copy this list'}
          </button>
        </div>
      </aside>
    </>
  )
}
