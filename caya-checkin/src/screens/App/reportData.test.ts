import { describe, expect, it } from 'vitest'
import {
  buildTiles,
  byDayOfWeek,
  byGroup,
  byMonth,
  firstAttendanceByPerson,
  notSeenLately,
  onARoll,
  sessionsInRange,
  topAttenders,
} from './reportData'
import type { Person, Session } from '../../store/types'

/**
 * The figures on the Reports screen.
 *
 * Rewritten after the 2026-10-21 disk restore. These are the numbers a leader
 * repeats out loud to other people, so being quietly wrong is worse here than
 * almost anywhere else in the app — nobody checks a percentage against
 * anything, they just pass it on.
 *
 * One of them has already been wrong in exactly that way: "the change between
 * the last two" used to average the second half of the range against the
 * first, so over eight gatherings it compared weeks 5-8 with weeks 1-4 and
 * called that "the change". It is pinned down below as the last two
 * gatherings and nothing else.
 */

function person(id: string, over: Partial<Person> = {}): Person {
  return {
    id,
    name: 'Person ' + id,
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
    ...over,
  }
}

function session(date: string, present: string[]): Session {
  return {
    id: 's-' + date,
    date,
    label: '',
    note: '',
    present: present.map((p) => ({ p, t: 1, op: `${date}:${p}`, by: '', src: 'recorded' as const })),
  }
}

const WED = ['2026-10-07', '2026-10-14', '2026-10-21', '2026-10-28']
const PEOPLE = [person('p1'), person('p2'), person('p3'), person('p4')]

describe('narrowing to a date range', () => {
  const all = WED.map((d) => session(d, ['p1']))

  it('keeps what falls inside', () => {
    const got = sessionsInRange(all, { kind: 'custom', from: WED[1]!, to: WED[2]! })
    expect(got.map((s) => s.date)).toEqual([WED[1], WED[2]])
  })

  it('includes both ends', () => {
    expect(sessionsInRange(all, { kind: 'custom', from: WED[0]!, to: WED[3]! })).toHaveLength(4)
  })
})

describe('the headline figures', () => {
  it('reports nothing rather than zero-dividing on an empty range', () => {
    const tiles = buildTiles([], PEOPLE, [], 0)
    expect(tiles.average).toBe(0)
    expect(tiles.trendPct).toBeNull()
    expect(tiles.gatherings).toBe(0)
  })

  it('averages attendance across the gatherings in range', () => {
    const range = [session(WED[0]!, ['p1', 'p2']), session(WED[1]!, ['p1', 'p2', 'p3', 'p4'])]
    expect(buildTiles(range, PEOPLE, range, 0).average).toBe(3)
  })

  /**
   * The one that was wrong. Two gatherings, 25 then 32, is +28% — not the
   * drift of two multi-week averages.
   */
  it('measures the change across the last two gatherings only', () => {
    const range = [
      session(WED[0]!, ['p1']),
      session(WED[1]!, ['p1']),
      session(WED[2]!, Array.from({ length: 25 }, (_, i) => 'x' + i)),
      session(WED[3]!, Array.from({ length: 32 }, (_, i) => 'y' + i)),
    ]
    const tiles = buildTiles(range, PEOPLE, range, 0)
    expect(tiles.trendFrom).toBe(WED[2])
    expect(tiles.trendTo).toBe(WED[3])
    expect(Math.round(tiles.trendPct ?? 0)).toBe(28)
  })

  it('cannot report a change from a single gathering', () => {
    const range = [session(WED[0]!, ['p1'])]
    expect(buildTiles(range, PEOPLE, range, 0).trendPct).toBeNull()
  })

  it('counts distinct people, not check-ins', () => {
    const range = [session(WED[0]!, ['p1', 'p2']), session(WED[1]!, ['p1'])]
    expect(buildTiles(range, PEOPLE, range, 0).distinct).toBe(2)
  })

  it('names the best and quietest nights', () => {
    const range = [session(WED[0]!, ['p1']), session(WED[1]!, ['p1', 'p2', 'p3'])]
    const tiles = buildTiles(range, PEOPLE, range, 0)
    expect(tiles.best?.date).toBe(WED[1])
    expect(tiles.quietest?.date).toBe(WED[0])
  })

  /**
   * At this group's size a bare percentage is untrustworthy — 50% could be one
   * guest out of two — so both halves of the fraction are carried.
   */
  it('shows the guests behind the returned percentage', () => {
    const range = [session(WED[0]!, ['p1', 'p2']), session(WED[1]!, ['p1'])]
    const tiles = buildTiles(range, PEOPLE, range, 0)
    expect(tiles.returnedOf.guests).toBe(2)
    expect(tiles.returnedOf.returned).toBe(1)
    expect(tiles.returnedPct).toBe(50)
  })
})

describe('when each person first actually came', () => {
  /**
   * Derived from attendance, never from the editable firstSeen field: an
   * import sets firstSeen to a date the person may never have attended, which
   * once made "new guests" count people who had never been in the room.
   */
  it('uses the earliest night they were present', () => {
    const first = firstAttendanceByPerson([
      session(WED[1]!, ['p1']),
      session(WED[0]!, ['p1', 'p2']),
    ])
    expect(first.get('p1')).toBe(WED[0])
    expect(first.get('p2')).toBe(WED[0])
  })

  it('knows nothing about somebody who has never come', () => {
    expect(firstAttendanceByPerson([session(WED[0]!, ['p1'])]).get('p2')).toBeUndefined()
  })
})

describe('grouping the gatherings', () => {
  it('buckets by month with an average each', () => {
    const range = [
      session('2026-09-02', ['p1']),
      session('2026-09-09', ['p1', 'p2', 'p3']),
      session('2026-10-07', ['p1', 'p2']),
    ]
    const months = byMonth(range, PEOPLE)
    expect(months.map((m) => m.month)).toEqual(['2026-09', '2026-10'])
    expect(months[0]?.average).toBe(2)
    expect(months[1]?.gatherings).toBe(1)
  })

  it('buckets by weekday, busiest first', () => {
    const range = [session(WED[0]!, ['p1']), session('2026-10-10', ['p1', 'p2', 'p3'])]
    const days = byDayOfWeek(range)
    expect(days[0]?.average).toBeGreaterThan(days[1]?.average ?? 99)
  })
})

describe('the people tables', () => {
  const range = [
    session(WED[0]!, ['p1', 'p2', 'p3']),
    session(WED[1]!, ['p1', 'p2']),
    session(WED[2]!, ['p1']),
  ]

  it('ranks the most faithful first', () => {
    const top = topAttenders(range, PEOPLE, 3)
    expect(top[0]?.person.id).toBe('p1')
    expect(top[0]?.count).toBe(3)
  })

  it('honours the limit, so one table does not become the whole roster', () => {
    expect(topAttenders(range, PEOPLE, 2)).toHaveLength(2)
  })

  it('lists whoever is on a run of gatherings', () => {
    const rows = onARoll(PEOPLE, range)
    expect(rows.some((r) => r.person.id === 'p1')).toBe(true)
  })

  /**
   * Two missed gatherings in a row is the threshold, and it is the function's
   * own, not a number the caller passes — so the Reports screen and the
   * follow-up queue cannot drift apart on what "lately" means.
   */
  it('lists who has not been seen lately', () => {
    const rows = notSeenLately(PEOPLE, range)
    expect(rows.some((r) => r.person.id === 'p3')).toBe(true)
    expect(rows.some((r) => r.person.id === 'p1')).toBe(false)
  })

  it('counts each small group, and says who has none', () => {
    const grouped = [
      person('g1', { groupId: 'A' }),
      person('g2', { groupId: 'A' }),
      person('g3'),
    ]
    const rows = byGroup([session(WED[0]!, ['g1', 'g3'])], grouped, [{ id: 'A', name: 'Group A' }])
    const a = rows.find((r) => r.name === 'Group A')
    expect(a?.people).toBe(2)
    expect(a?.checkIns).toBe(1)
    expect(rows.length).toBeGreaterThan(1)
  })

  it('leaves archived people out of the group counts', () => {
    const grouped = [person('g1', { groupId: 'A' }), person('g2', { groupId: 'A', archived: true })]
    const rows = byGroup([], grouped, [{ id: 'A', name: 'Group A' }])
    expect(rows.find((r) => r.name === 'Group A')?.people).toBe(1)
  })
})
