import { useMemo, useState } from 'react'
import { Collapsible } from '../../components/Collapsible'
import { useStore } from '../../store/StoreProvider'
import { useAuth } from '../../store/AuthProvider'
import { isMeetingDay, meetingDaysLabel } from '../../lib/meeting'
import { longDate, todayISO } from '../../lib/dates'
import { matchName } from '../CheckIn/matching'
import type { ISODate, Person } from '../../store/types'

/**
 * Typing in a night that was taken on paper.
 *
 * Until now this was impossible, which made the paper sheet a dead end: the
 * tablet is flat, or left at home, or two doors are open at once, so somebody
 * writes the names down — and then there was nowhere for them to go. Check-in
 * only ever wrote today, and the correction screen only unlocks dates a leader
 * had already opened. A whole Wednesday could be collected and never recorded.
 *
 * The records themselves always allowed it: a check-in carries its own date and
 * creates the gathering if there is not one. Only the way in was missing.
 *
 * The one real trap is a date the group does not meet on. Statistics count a
 * gathering only when it falls on a meeting day or a date opened as a special
 * event, so a Saturday retreat typed in here would be stored, shown in the
 * roster, and silently left out of every total and every streak. So the card
 * refuses to pretend: it says so, and offers to mark the date a special event.
 */
export function PaperNightCard({ onToast }: { onToast: (message: string) => void }) {
  const { state, dispatch, commitNow } = useStore()
  const { leaderId } = useAuth()

  const [date, setDate] = useState<ISODate>('')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const today = todayISO()
  const roster = useMemo(() => state.people.filter((p) => !p.archived), [state.people])

  const alreadyOn = useMemo(() => {
    const session = state.sessions.find((s) => s.date === date)
    return new Set(session?.present.map((a) => a.p) ?? [])
  }, [state.sessions, date])

  const results: Person[] = useMemo(() => {
    if (!query.trim()) {
      // No search: the people most likely to have been there, most recent first.
      return [...roster].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 40)
    }
    return matchName(roster, query, 20)
  }, [roster, query])

  const future = date > today
  const counts = date ? isMeetingDay(date, state.settings) : true
  const already = alreadyOn.size

  function toggle(id: string): void {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function markSpecial(): void {
    commitNow()
    dispatch({
      type: 'setSettings',
      settings: { specialDates: [...state.settings.specialDates, date] },
    })
    onToast(`${longDate(date)} now counts as a gathering`)
  }

  function save(): void {
    if (!date || picked.size === 0) return
    commitNow()
    for (const personId of picked) {
      dispatch({
        type: 'checkIn',
        personId,
        date,
        at: Date.now(),
        by: leaderId ?? '',
        /**
         * Typed in afterwards from a paper sheet, not tapped at the door. The
         * distinction is kept because the arrival TIME on these is the moment
         * somebody did the typing, which is not when anybody arrived — and a
         * report that treats it as an arrival time invents a fact.
         */
        src: 'imported',
      })
    }
    onToast(`${picked.size} recorded for ${longDate(date)}`)
    setPicked(new Set())
    setQuery('')
  }

  return (
    <Collapsible
      title="Enter a night from paper"
      summary="for a gathering the tablet missed"
    >
      <p className="tile-sub">
        If a gathering was taken on paper — the tablet was flat, or at home, or a
        second door was open — tick who was there and it joins the records as if it had
        been tapped in on the night. Print a blank sheet from “Print a report” above.
      </p>

      <div className="field">
        <label htmlFor="paper-date">Which night</label>
        <input
          id="paper-date"
          type="date"
          max={today}
          value={date}
          onChange={(e) => {
            setDate(e.target.value)
            setPicked(new Set())
          }}
        />
      </div>

      {date && future ? (
        <p className="tile-sub" role="alert">
          That date has not happened yet.
        </p>
      ) : null}

      {date && !future && !counts ? (
        <div className="sync-banner is-warn" role="alert">
          <p>
            {meetingDaysLabel(state.settings)} is when this group meets, so a gathering on{' '}
            {longDate(date)} would be stored but left out of every total, streak and report. Mark it
            a special event and it counts properly.
          </p>
          <button type="button" className="btn" onClick={markSpecial}>
            Count it as a special event
          </button>
        </div>
      ) : null}

      {date && !future ? (
        <>
          {already > 0 ? (
            <p className="tile-sub">
              {already} {already === 1 ? 'person is' : 'people are'} already recorded for that night.
              They are ticked and cannot be added twice.
            </p>
          ) : null}

          <div className="field">
            <label htmlFor="paper-search">Find a name</label>
            <input
              id="paper-search"
              type="search"
              autoCapitalize="words"
              placeholder="Start typing a name"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <ul className="paper-list">
            {results.map((person) => {
              const on = alreadyOn.has(person.id)
              return (
                <li key={person.id}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={on || picked.has(person.id)}
                      disabled={on}
                      onChange={() => toggle(person.id)}
                    />{' '}
                    {person.name}
                    {on ? <span className="tile-sub"> · already recorded</span> : null}
                  </label>
                </li>
              )
            })}
            {results.length === 0 ? (
              <li className="tile-sub">Nobody matches that. They may need adding to the roster first.</li>
            ) : null}
          </ul>

          <div className="card-actions">
            <button
              type="button"
              className="btn btn-brand"
              disabled={picked.size === 0}
              onClick={save}
            >
              {picked.size === 0
                ? 'Tick who was there'
                : `Record ${picked.size} for ${longDate(date)}`}
            </button>
            {picked.size > 0 ? (
              <button type="button" className="btn btn-quiet" onClick={() => setPicked(new Set())}>
                Clear
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </Collapsible>
  )
}
