import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { useAuth } from '../../store/AuthProvider'
import { attendedCount, lastSeen, sessionsAsc, statusOf } from '../../store/derive'
import type { Status } from '../../store/derive'
import { presentIds } from '../CheckIn/matching'
import { firstAttendanceByPerson } from './reportData'
import { todayISO } from '../../lib/dates'

import { isMeetingDay } from '../../lib/meeting'
import { newId } from '../../lib/id'
import { titleCaseName } from '../../lib/names'
import { findByName } from '../../store/reducer'
import { Toast, useToast } from '../../components/Toast'
import type { Person } from '../../store/types'

/** A date a volunteer reads at a glance: 2026-09-09 becomes Sep 9. */
function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}


/**
 * The one roster screen. "Here tonight" is the working view during a gathering;
 * "Everyone" is the same list unfiltered, which is what a leader wants the rest
 * of the week. Keeping them as one screen means never wondering which list you
 * are looking at.
 */

type Sort = 'here' | 'name' | 'recent' | 'most' | 'least' | 'newest' | 'attention'

const SORTS: Array<{ key: Sort; label: string }> = [
  { key: 'here', label: 'Here first' },
  { key: 'name', label: 'Name' },
  { key: 'recent', label: 'Recently seen' },
  { key: 'most', label: 'Most attended' },
  { key: 'least', label: 'Least attended' },
  { key: 'newest', label: 'Newest' },
  { key: 'attention', label: 'Needs attention' },
]

// "contact" sorts last: someone who has never come is not who you call first.
const ATTENTION_ORDER = {
  gone: 0,
  drifting: 1,
  new: 2,
  occasional: 3,
  regular: 4,
  contact: 5,
} as const
const STATUSES: Status[] = ['new', 'regular', 'occasional', 'drifting', 'gone', 'contact']
const STATUS_LABELS: Record<Status, string> = {
  new: 'new',
  regular: 'regular',
  occasional: 'occasional',
  drifting: 'drifting',
  gone: 'missing',
  contact: 'never came',
}

export function TonightTab({ onOpenProfile }: { onOpenProfile: (id: string) => void }) {
  const { state, dispatch, commitNow } = useStore()
  const { leaderId } = useAuth()
  const { toast, show, dismiss } = useToast()
  const today = todayISO()

  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('here')
  const [scope, setScope] = useState('everyone')

  const here = useMemo(() => presentIds(state.sessions, today), [state.sessions, today])
  const asc = useMemo(() => sessionsAsc(state.sessions), [state.sessions])
  const previous = asc.filter((s) => s.date !== today).slice(-1)[0]

  /**
   * On a day the group does not meet, comparing tonight's empty room with last
   * Wednesday reports things like "-25", which is arithmetically right and
   * completely useless. When there is no gathering today the tiles describe the
   * most recent one instead, and say so.
   */
  const meetingToday = isMeetingDay(today, state.settings)
  const todaysSession = asc.find((s) => s.date === today)
  const showingToday = meetingToday || !!todaysSession
  const focus = showingToday ? todaysSession : asc[asc.length - 1]
  const focusCount = showingToday ? here.size : (focus?.present.length ?? 0)
  const compareTo = showingToday ? previous : asc[asc.length - 2]
  /**
   * The night the first three tiles describe. On a meeting day that is today,
   * even before anybody has arrived and therefore before a session exists.
   */
  const focusDate = showingToday ? today : focus?.date

  /**
   * A first-timer is someone whose earliest recorded check-in is this gathering.
   * Reading person.firstSeen instead counted an imported roster as first-timers
   * on the day of the import and missed real ones whose record was created
   * earlier.
   */
  const firstAttendance = useMemo(() => firstAttendanceByPerson(state.sessions), [state.sessions])

  const roster = useMemo(() => {
    const q = query.trim().toLowerCase()

    const inScope = (person: Person): boolean => {
      if (scope === 'here') return !person.archived && here.has(person.id)
      // The people counted by the First-time guests tile, exactly.
      if (scope === 'firsttimers') {
        return !person.archived && firstAttendance.get(person.id) === focusDate
      }
      if (scope === 'archived') return person.archived
      if (scope.startsWith('status:')) {
        return !person.archived && statusOf(state.sessions, person, today) === scope.slice(7)
      }
      if (scope.startsWith('group:')) return !person.archived && person.groupId === scope.slice(6)
      if (scope.startsWith('tag:')) return !person.archived && person.tags.includes(scope.slice(4))
      return !person.archived
    }

    const matches = (person: Person): boolean => {
      if (!q) return true
      const groupName =
        state.settings.groups.find((g) => g.id === person.groupId)?.name.toLowerCase() ?? ''
      return (
        person.name.toLowerCase().includes(q) ||
        person.preferred.toLowerCase().includes(q) ||
        person.phone.toLowerCase().includes(q) ||
        person.email.toLowerCase().includes(q) ||
        groupName.includes(q) ||
        person.tags.some((t) => t.toLowerCase().includes(q))
      )
    }

    const list = state.people.filter((p) => inScope(p) && matches(p))
    list.sort((a, b) => {
      switch (sort) {
        case 'here': {
          const diff = Number(here.has(b.id)) - Number(here.has(a.id))
          return diff || a.name.localeCompare(b.name)
        }
        case 'name':
          return a.name.localeCompare(b.name)
        case 'recent':
          return (lastSeen(state.sessions, b.id) ?? '').localeCompare(
            lastSeen(state.sessions, a.id) ?? '',
          )
        case 'most':
          return attendedCount(state.sessions, b.id) - attendedCount(state.sessions, a.id)
        case 'least':
          return attendedCount(state.sessions, a.id) - attendedCount(state.sessions, b.id)
        case 'newest':
          return b.firstSeen.localeCompare(a.firstSeen)
        case 'attention': {
          const rank = (p: Person) => ATTENTION_ORDER[statusOf(state.sessions, p, today)]
          return rank(a) - rank(b) || a.name.localeCompare(b.name)
        }
      }
    })
    return list
  }, [
    state.people,
    state.sessions,
    state.settings.groups,
    query,
    sort,
    scope,
    here,
    today,
    firstAttendance,
    focusDate,
  ])

  const firstTimers = (focus?.present ?? []).filter(
    (a) => firstAttendance.get(a.p) === focus?.date,
  ).length
  /**
   * Three different populations, kept apart because conflating them is what
   * made the roster look like people had gone missing: everyone on file, the
   * active roster, and the people actually here.
   */
  const rosterSize = state.people.filter((p) => !p.archived).length
  const totalKnown = state.people.length
  const archivedCount = totalKnown - rosterSize
  const change = focusCount - (compareTo?.present.length ?? 0)

  function toggle(person: Person): void {
    /**
     * The door screen refuses a sign-in on a day the group does not meet, but
     * this button did not — so a leader tapping a roster row on a Friday created
     * a Friday gathering, which is precisely the stray session that breaks every
     * streak and every "missed in a row" figure in the app.
     *
     * Marking someone away is still allowed: that only ever removes a record,
     * and removing the last one deletes the session entirely.
     */
    const wasHere = here.has(person.id)
    if (!wasHere && !meetingToday) {
      show(`No gathering today. Open today in Setup first if you are meeting.`)
      return
    }

    const flip = () => {
      commitNow()
      dispatch({
        type: 'togglePresent',
        personId: person.id,
        date: today,
        at: Date.now(),
        by: leaderId ?? '',
      })
    }
    flip()
    show(wasHere ? `${person.name} marked away` : `${person.name} checked in`, flip)
  }

  function addPerson(): void {
    const typed = window.prompt('Full name')?.trim()
    if (!typed) return

    // Capitalised here as well as on the check-in screen, so the roster does not
    // end up with "sarah okafor" beside "Sarah Okafor" depending on which door
    // they came in through.
    const name = titleCaseName(typed)

    /**
     * The reducer refuses a duplicate name by returning the state unchanged, so
     * dispatching and then announcing success reported "added" for a person who
     * was not added — and the leader walked away believing the roster had them.
     * Check first and say what actually happened.
     */
    const clash = findByName(state.people, name)
    if (clash) {
      show(`${clash.name} is already on the roster`)
      return
    }

    dispatch({ type: 'addPerson', id: newId(), name, phone: '', email: '', firstSeen: today })
    show(`${name} added`)
  }

  return (
    <>
      {/*
        On a day the group does not meet, these describe the last gathering. It
        says so in words rather than silently changing what the same four tiles
        mean, which is how "-25 vs last gathering" came to be displayed on a
        Friday — arithmetically correct and completely meaningless.
      */}
      {!showingToday && focus ? (
        <p className="tile-sub" style={{ marginBottom: 'var(--space-2)' }}>
          No gathering today. Showing the most recent one, on {focus.date}.
        </p>
      ) : null}

      {/*
        Every tile that names a group of people is a button that shows exactly
        those people. A number a leader cannot open is a number they have to take
        on trust, and the first thing anyone does on seeing "7 first-time guests"
        is ask which seven.
      */}
      <div className="tiles">
        <button
          type="button"
          className={'tile tile-button' + (scope === 'here' ? ' is-on' : '')}
          aria-pressed={scope === 'here'}
          onClick={() => setScope(scope === 'here' ? 'everyone' : 'here')}
        >
          <span className="tile-value">{focusCount}</span>
          <span className="tile-label">
            {showingToday ? 'Here tonight' : 'At the last gathering'}
          </span>
          <span className="tile-sub">
            {/*
              Of the ACTIVE roster, and it says so. "% of roster" left a reader
              to guess whether the denominator was everyone on file, everyone
              who has ever attended, or everyone currently active — three
              different numbers.
            */}
            {rosterSize > 0
              ? `${Math.round((focusCount / rosterSize) * 100)}% of the active roster · tap to list`
              : 'nobody on the roster yet'}
          </span>
        </button>

        <button
          type="button"
          className={'tile tile-button tile-accent' + (scope === 'firsttimers' ? ' is-on' : '')}
          aria-pressed={scope === 'firsttimers'}
          onClick={() => setScope(scope === 'firsttimers' ? 'everyone' : 'firsttimers')}
        >
          <span className="tile-value">{firstTimers}</span>
          <span className="tile-label">First-time guests</span>
          <span className="tile-sub">
            {focusDate ? `first ever visit on ${shortDate(focusDate)} · tap to list` : 'no gatherings yet'}
          </span>
        </button>

        <button
          type="button"
          className={'tile tile-button' + (scope === 'everyone' ? ' is-on' : '')}
          aria-pressed={scope === 'everyone'}
          onClick={() => setScope('everyone')}
        >
          <span className="tile-value">{rosterSize}</span>
          <span className="tile-label">Active roster</span>
          <span className="tile-sub">
            {archivedCount > 0
              ? `${totalKnown} on file, ${archivedCount} archived`
              : 'nobody archived'}
          </span>
        </button>

        {/*
          The comparison names both nights and both numbers.

          "Change vs the one before: -25" was arithmetic with no subject — a
          reader could not tell which two gatherings were being compared, and on
          a day with no gathering the first of them was tonight's empty room.
        */}
        <div className="tile">
          <div className="tile-value">
            {compareTo && focusDate ? `${change > 0 ? '+' : ''}${change}` : '—'}
          </div>
          <div className="tile-label">Change between the last two</div>
          <div className="tile-sub">
            {compareTo && focusDate
              ? `${compareTo.present.length} on ${shortDate(compareTo.date)} → ${focusCount} on ${shortDate(focusDate)}`
              : 'only one gathering so far'}
          </div>
        </div>
      </div>

      <div className="controls">
        <input
          type="search"
          aria-label="Search the roster"
          placeholder="Name, phone, email, group or tag"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Show" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="everyone">Everyone</option>
          <option value="here">Here tonight</option>
          <option value="archived">Archived</option>
          {STATUSES.map((s) => (
            <option key={s} value={'status:' + s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
          {state.settings.groups.map((g) => (
            <option key={g.id} value={'group:' + g.id}>
              {g.name}
            </option>
          ))}
          {state.settings.tags.map((t) => (
            <option key={t} value={'tag:' + t}>
              {t}
            </option>
          ))}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          {SORTS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-brand" onClick={addPerson}>
          Add someone
        </button>
      </div>

      {roster.length === 0 ? (
        <div className="empty">
          <h3>{state.people.length === 0 ? 'Nobody on the roster yet' : 'No one matches that'}</h3>
          <p>
            {state.people.length === 0
              ? 'People are added the first time they check in. You can also add someone here, or import a list in Setup.'
              : 'Try a shorter search, or change what you are showing.'}
          </p>
        </div>
      ) : (
        <ul className="roster">
          {roster.map((person) => {
            const isHere = here.has(person.id)
            const status = statusOf(state.sessions, person, today)
            const count = attendedCount(state.sessions, person.id)
            const seen = lastSeen(state.sessions, person.id)
            const group = state.settings.groups.find((g) => g.id === person.groupId)
            return (
              <li key={person.id} className={'roster-card' + (isHere ? ' is-here' : '')}>
                <button
                  type="button"
                  className="roster-toggle"
                  aria-pressed={isHere}
                  onClick={() => toggle(person)}
                >
                  <span>
                    <span className="roster-name">
                      {person.name}
                      {person.preferred ? ` (${person.preferred})` : ''}
                      {/* Who to ask, visible without opening anything. */}
                      {person.ministryLeader ? (
                        <span className="leads-mark" title="Leads the ministry">
                          {' '}★
                        </span>
                      ) : null}
                    </span>
                    <span className="roster-meta">
                      {seen ? `last here ${seen}` : 'has not been yet'}
                      {group ? ` · ${group.name}` : ''}
                    </span>
                  </span>
                </button>
                {status === 'new' || status === 'drifting' || status === 'gone' || status === 'contact' ? (
                  <span className={'status-pill status-' + status}>{STATUS_LABELS[status]}</span>
                ) : (
                  <span className="status-pill status-plain">{count}</span>
                )}
                <button
                  type="button"
                  className="info-btn"
                  aria-label={`Open ${person.name}'s profile`}
                  onClick={() => onOpenProfile(person.id)}
                >
                  i
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <Toast toast={toast} onDismiss={dismiss} />
    </>
  )
}
