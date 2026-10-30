import { describe, expect, it } from 'vitest'
import { missedAtLeast } from './derive'
import type { Person, Session } from './types'

function person(id: string, over: Partial<Person> = {}): Person {
  return {
    id,
    name: id,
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
    firstSeen: '2026-01-01',
    archived: false,
    followups: [],
    snoozedUntil: '',
    ...over,
  }
}

/** Gatherings in order, each listing who was there. */
function sessions(spec: Array<[string, string[]]>): Session[] {
  return spec.map(([date, present], i) => ({
    id: 's' + i,
    date,
    label: '',
    note: '',
    present: present.map((p) => ({ p, t: 0, op: `${date}:${p}`, by: '', src: 'imported' as const })),
  }))
}

const WEDNESDAYS = ['2026-09-02', '2026-09-09', '2026-09-16', '2026-09-23']

describe('choosing how many gatherings someone has missed', () => {
  const regular = person('regular') // at every one
  const missedOne = person('missedOne') // missed only the last
  const missedTwo = person('missedTwo') // missed the last two
  const longGone = person('longGone') // came once, months ago
  const people = [regular, missedOne, missedTwo, longGone]

  const all = sessions([
    [WEDNESDAYS[0]!, ['regular', 'missedOne', 'missedTwo', 'longGone']],
    [WEDNESDAYS[1]!, ['regular', 'missedOne', 'missedTwo']],
    [WEDNESDAYS[2]!, ['regular', 'missedOne']],
    [WEDNESDAYS[3]!, ['regular']],
  ])

  it('finds everyone who missed the last one', () => {
    expect(missedAtLeast(people, all, 1).map((e) => e.person.id)).toEqual([
      'longGone',
      'missedTwo',
      'missedOne',
    ])
  })

  it('narrows to the people who missed the last two', () => {
    expect(missedAtLeast(people, all, 2).map((e) => e.person.id)).toEqual(['longGone', 'missedTwo'])
  })

  it('narrows again to three', () => {
    expect(missedAtLeast(people, all, 3).map((e) => e.person.id)).toEqual(['longGone'])
  })

  it('never lists somebody who was at the most recent gathering', () => {
    for (const n of [1, 2, 3, 4]) {
      expect(missedAtLeast(people, all, n).some((e) => e.person.id === 'regular')).toBe(false)
    }
  })

  it('puts the longest absence first, so the most urgent leads', () => {
    const order = missedAtLeast(people, all, 1)
    expect(order[0]?.missed).toBeGreaterThanOrEqual(order[1]?.missed ?? 0)
  })

  it('hands back the details needed to actually contact them', () => {
    const withDetails = [person('p', { name: 'Ada', phone: '813-555-0142', email: 'a@b.c' })]
    const twoNights = sessions([
      [WEDNESDAYS[0]!, ['p']],
      [WEDNESDAYS[1]!, []],
    ])
    const entry = missedAtLeast(withDetails, twoNights, 1)[0]
    expect(entry?.person.phone).toBe('813-555-0142')
    expect(entry?.person.email).toBe('a@b.c')
    expect(entry?.last).toBe(WEDNESDAYS[0])
    expect(entry?.rate.of).toBeGreaterThan(0)
  })
})

describe('who is deliberately left out', () => {
  const never = person('never', { name: 'Directory Contact' })
  const leader = person('leader', { name: 'A Leader', ministryLeader: true })
  const normal = person('normal')
  const people = [never, leader, normal]
  const all = sessions([
    [WEDNESDAYS[0]!, ['leader', 'normal']],
    [WEDNESDAYS[1]!, []],
  ])

  it('leaves out people who have never come at all', () => {
    // An imported directory otherwise fills the list with strangers and buries
    // the few who actually stopped coming.
    expect(missedAtLeast(people, all, 1).map((e) => e.person.id)).toEqual(['normal'])
  })

  it('includes them when asked', () => {
    const ids = missedAtLeast(people, all, 1, { includeNeverCame: true }).map((e) => e.person.id)
    expect(ids).toContain('never')
    expect(ids).toContain('normal')
  })

  it('marks which ones have never come, so the screen can say so', () => {
    const entry = missedAtLeast(people, all, 1, { includeNeverCame: true }).find(
      (e) => e.person.id === 'never',
    )
    expect(entry?.neverCame).toBe(true)
    expect(entry?.last).toBeNull()
  })

  it('leaves out ministry leaders, who are not chased', () => {
    expect(missedAtLeast(people, all, 1).some((e) => e.person.id === 'leader')).toBe(false)
    expect(
      missedAtLeast(people, all, 1, { includeLeaders: true }).some((e) => e.person.id === 'leader'),
    ).toBe(true)
  })

  it('never lists somebody archived', () => {
    const gone = person('gone', { archived: true })
    expect(missedAtLeast([gone], all, 1)).toEqual([])
  })
})

describe('awkward inputs', () => {
  it('treats zero or a negative as one', () => {
    const p = [person('p')]
    const two = sessions([
      [WEDNESDAYS[0]!, ['p']],
      [WEDNESDAYS[1]!, []],
    ])
    expect(missedAtLeast(p, two, 0)).toHaveLength(1)
    expect(missedAtLeast(p, two, -3)).toHaveLength(1)
  })

  it('returns nothing when the group has never met', () => {
    expect(missedAtLeast([person('p')], [], 1)).toEqual([])
  })

  it('counts only from the point somebody joined', () => {
    // Somebody whose first visit was the most recent gathering has not missed
    // the ones held before they ever came.
    const newcomer = person('newcomer')
    const all = sessions([
      [WEDNESDAYS[0]!, []],
      [WEDNESDAYS[1]!, []],
      [WEDNESDAYS[2]!, ['newcomer']],
    ])
    expect(missedAtLeast([newcomer], all, 1)).toEqual([])
  })
})
