import { describe, expect, it } from 'vitest'
import {
  attendanceRate,
  currentStreak,
  followupQueue,
  longestStreak,
  missedRun,
  statusOf,
} from './derive'
import { buildHealthReport } from '../screens/App/dataHealth'
import { buildTiles, notSeenLately, onARoll, topAttenders } from '../screens/App/reportData'
import { matchNameParts } from '../screens/CheckIn/matching'
import { DEFAULT_SETTINGS } from './types'
import type { Person, Session, StoreState } from './types'

/**
 * The brief asks for this to stay usable at 500 people. The real roster is 197,
 * so nothing here had ever been measured — and every derived value in this app
 * walks the whole session list per person, which is quadratic by construction.
 *
 * These are not micro-benchmarks. They are a tripwire: if a change makes the
 * roster or the check-in search an order of magnitude slower, the suite says so
 * instead of a leader discovering it with twenty people waiting at the door.
 * The budgets are loose enough that an ordinary slow machine does not produce a
 * red build nobody trusts, and tight enough to catch the regression that was
 * actually here: before the caches in derive.ts, the follow-up queue took 6.9
 * seconds and one roster render took 3.4.
 */

const FIRST = ['Ada', 'Grace', 'Katherine', 'Dorothy', 'Anya', 'Marc', 'Davens', 'Wilchenda']
const LAST = ['Lovelace', 'Hopper', 'Johnson', 'Vaughan', 'Okafor', 'Beaunissant', 'Cole']

function roster(n: number): Person[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    name: `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}${Math.floor(i / (FIRST.length * LAST.length))}`,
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
    firstSeen: '2024-01-03',
    archived: false,
    followups: [],
    snoozedUntil: '',
  }))
}

/** `weeks` Wednesdays, with a deterministic slice of the roster at each. */
function history(people: Person[], weeks: number): Session[] {
  const start = new Date('2024-01-03T00:00:00')
  return Array.from({ length: weeks }, (_, w) => {
    const day = new Date(start)
    day.setDate(day.getDate() + w * 7)
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    const present = people.filter((_, i) => (i + w) % 3 !== 0)
    return {
      id: `s${w}`,
      date,
      label: '',
      note: '',
      present: present.map((p) => ({
        p: p.id,
        t: 0,
        op: `${date}:${p.id}`,
        by: '',
        src: 'imported' as const,
      })),
    }
  })
}

function elapsed(fn: () => void): number {
  const started = performance.now()
  fn()
  return performance.now() - started
}

describe('500 people and 10,000 check-ins', () => {
  const people = roster(500)
  // 30 gatherings x ~333 present = ~10,000 attendance records.
  const sessions = history(people, 30)
  const state: StoreState = {
    people,
    sessions,
    prayers: [],
    leaders: [],
    settings: { ...DEFAULT_SETTINGS },
  }

  it('really does hold that much data', () => {
    const records = sessions.reduce((n, s) => n + s.present.length, 0)
    expect(people).toHaveLength(500)
    expect(records).toBeGreaterThan(9_000)
  })

  it('computes every roster figure for all 500 within budget', () => {
    // What the roster screen does on each render: a status per person.
    const ms = elapsed(() => {
      for (const person of people) statusOf(sessions, person, '2024-08-07')
    })
    expect(ms, `statusOf x500 took ${Math.round(ms)}ms`).toBeLessThan(1200)
  })

  it('builds the follow-up queue within budget', () => {
    const ms = elapsed(() => {
      followupQueue(people, sessions, '2024-08-07', Date.parse('2024-08-07T19:00:00'))
    })
    expect(ms, `followupQueue took ${Math.round(ms)}ms`).toBeLessThan(1500)
  })

  it('builds the report tiles within budget', () => {
    const ms = elapsed(() => {
      buildTiles(sessions, people, sessions, 0)
      topAttenders(sessions, people)
      onARoll(people, sessions)
      notSeenLately(people, sessions)
    })
    expect(ms, `reports took ${Math.round(ms)}ms`).toBeLessThan(2000)
  })

  it('builds the health report within budget', () => {
    const ms = elapsed(() => buildHealthReport(state))
    expect(ms, `data health took ${Math.round(ms)}ms`).toBeLessThan(1500)
  })

  /**
   * The one that matters most. Every keystroke at the door runs this, with a
   * queue of people waiting, so it has to stay comfortably inside a frame.
   */
  it('keeps check-in search fast enough to type against', () => {
    const ms = elapsed(() => {
      for (const q of ['a', 'an', 'any', 'anya']) matchNameParts(people, q, '')
    })
    expect(ms, `four keystrokes of search took ${Math.round(ms)}ms`).toBeLessThan(300)
  })

  it('computes one person’s full profile instantly', () => {
    const person = people[0]
    if (!person) throw new Error('fixture is wrong')
    const ms = elapsed(() => {
      currentStreak(sessions, person.id)
      longestStreak(sessions, person.id)
      missedRun(sessions, person)
      attendanceRate(sessions, person, 6)
    })
    expect(ms, `one profile took ${Math.round(ms)}ms`).toBeLessThan(200)
  })
})
