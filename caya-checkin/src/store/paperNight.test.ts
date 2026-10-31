import { describe, expect, it } from 'vitest'
import { reducer } from './reducer'
import { DEFAULT_SETTINGS } from './types'
import { eligibleSessions } from '../lib/meeting'
import type { Person, Session, StoreState } from './types'

/**
 * Typing in a gathering that was taken on paper.
 *
 * The records always allowed a back-dated check-in — it carries its own date
 * and creates the gathering if there is not one — but nothing in the app ever
 * sent one, so the path had never been exercised. These pin down what the new
 * card depends on, including the two ways a night typed in afterwards could be
 * silently wrong: counted twice, or not counted at all.
 */

function person(id: string, name: string): Person {
  return {
    id,
    name,
    preferred: '',
    phone: '',
    email: '',
    birthday: '',
    school: '',
    groupId: '',
    language: '',
    ministryLeader: false,
    tags: [],
    notes: '',
    firstSeen: '2026-09-02',
    archived: false,
    followups: [],
    snoozedUntil: '',
  }
}

function state(sessions: Session[] = []): StoreState {
  return {
    people: [person('p1', 'Maureen Pierre'), person('p2', 'Rod Arnold')],
    sessions,
    prayers: [],
    leaders: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}

/** What the card sends for one ticked name. */
function paperCheckIn(personId: string, date: string) {
  return { type: 'checkIn' as const, personId, date, at: 1_700_000_000_000, by: 'leader1', src: 'imported' as const }
}

const WEDNESDAY = '2026-10-28'
const SATURDAY = '2026-10-24'

describe('recording a night after it happened', () => {
  it('creates the gathering that was never opened on the night', () => {
    const next = reducer(state(), paperCheckIn('p1', WEDNESDAY))
    expect(next.sessions).toHaveLength(1)
    expect(next.sessions[0]?.date).toBe(WEDNESDAY)
    expect(next.sessions[0]?.present.map((a) => a.p)).toEqual(['p1'])
  })

  it('adds the second and third person to the same gathering, not new ones', () => {
    let s = state()
    s = reducer(s, paperCheckIn('p1', WEDNESDAY))
    s = reducer(s, paperCheckIn('p2', WEDNESDAY))
    expect(s.sessions).toHaveLength(1)
    expect(s.sessions[0]?.present.map((a) => a.p)).toEqual(['p1', 'p2'])
  })

  /**
   * The card disables anybody already recorded, but a leader who types the same
   * sheet in twice — easily done when it is not obvious the first attempt
   * worked — must not double somebody's attendance. The idempotency key is what
   * makes that safe, and it is derived from the person and the DATE, so it
   * holds across a reload.
   */
  it('cannot record the same person twice for the same night', () => {
    let s = state()
    s = reducer(s, paperCheckIn('p1', WEDNESDAY))
    s = reducer(s, paperCheckIn('p1', WEDNESDAY))
    expect(s.sessions[0]?.present).toHaveLength(1)
  })

  it('keeps a night already half-recorded on the tablet', () => {
    const existing: Session = {
      id: 's0',
      date: WEDNESDAY,
      label: '',
      note: '',
      present: [{ p: 'p1', t: 5, op: `${WEDNESDAY}:p1`, by: '', src: 'recorded' }],
    }
    const s = reducer(state([existing]), paperCheckIn('p2', WEDNESDAY))
    expect(s.sessions[0]?.present.map((a) => a.p)).toEqual(['p1', 'p2'])
    // The one tapped at the door keeps its own provenance and its real time.
    expect(s.sessions[0]?.present[0]?.src).toBe('recorded')
    expect(s.sessions[0]?.present[0]?.t).toBe(5)
  })

  /**
   * Marked imported, never recorded. The time on these rows is the moment
   * somebody did the typing, not when anyone arrived, and a report that reads
   * it as an arrival time invents a fact about the evening.
   */
  it('marks a typed-in attendance as imported', () => {
    const s = reducer(state(), paperCheckIn('p1', WEDNESDAY))
    expect(s.sessions[0]?.present[0]?.src).toBe('imported')
  })

  it('records who typed it in', () => {
    const s = reducer(state(), paperCheckIn('p1', WEDNESDAY))
    expect(s.sessions[0]?.present[0]?.by).toBe('leader1')
  })
})

describe('whether a typed-in night actually counts', () => {
  it('counts when it falls on a day the group meets', () => {
    const s = reducer(state(), paperCheckIn('p1', WEDNESDAY))
    expect(eligibleSessions(s.sessions, s.settings)).toHaveLength(1)
  })

  /**
   * The failure the card exists to prevent. A Saturday retreat typed in here is
   * stored, appears in the roster, and is then left out of every total, streak
   * and report — so the evening looks recorded and silently is not. The card
   * warns and offers to mark the date a special event; this is what that fixes.
   */
  it('does NOT count on a day the group does not meet', () => {
    const s = reducer(state(), paperCheckIn('p1', SATURDAY))
    expect(s.sessions).toHaveLength(1)
    expect(eligibleSessions(s.sessions, s.settings)).toHaveLength(0)
  })

  it('counts once that date is marked a special event', () => {
    let s = reducer(state(), paperCheckIn('p1', SATURDAY))
    s = reducer(s, { type: 'setSettings', settings: { specialDates: [SATURDAY] } })
    expect(eligibleSessions(s.sessions, s.settings)).toHaveLength(1)
  })
})
