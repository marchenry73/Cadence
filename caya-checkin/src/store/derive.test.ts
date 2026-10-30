import { describe, expect, it } from 'vitest'
import {
  attendedCount,
  currentStreak,
  followupQueue,
  lastSeen,
  missedRun,
  recentRate,
  sessionsAsc,
  statusOf,
  typicalGap,
  longestStreak,
  attendanceRate,
} from './derive'
import type { Person, Session } from './types'

const TODAY = '2026-08-31'
const NOW = new Date('2026-08-31T19:00:00').getTime()
const DAY = 86_400_000

function person(over: Partial<Person> = {}): Person {
  return {
    id: 'p1',
    name: 'Ada Lovelace',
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

/** Builds sessions from dates, with the given person ids present at each. */
function sessions(spec: Array<[string, string[]]>): Session[] {
  return spec.map(([date, present], i) => ({
    id: 's' + i,
    date,
    label: '',
    note: '',
    present: present.map((p) => ({ p, t: 0, op: date + ':' + p, by: '', src: 'imported' })),
  }))
}

describe('sessionsAsc', () => {
  it('orders by date ascending regardless of insertion order', () => {
    const out = sessionsAsc(
      sessions([
        ['2026-03-01', []],
        ['2026-01-01', []],
        ['2026-02-01', []],
      ]),
    )
    expect(out.map((s) => s.date)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
  })

  it('does not mutate the input', () => {
    const input = sessions([
      ['2026-03-01', []],
      ['2026-01-01', []],
    ])
    sessionsAsc(input)
    expect(input[0]?.date).toBe('2026-03-01')
  })
})

describe('attendedCount', () => {
  it('counts only sessions where the person is present', () => {
    const s = sessions([
      ['2026-01-07', ['p1', 'p2']],
      ['2026-01-14', ['p2']],
      ['2026-01-21', ['p1']],
    ])
    expect(attendedCount(s, 'p1')).toBe(2)
    expect(attendedCount(s, 'p2')).toBe(2)
    expect(attendedCount(s, 'nobody')).toBe(0)
  })

  it('is zero with no sessions at all', () => {
    expect(attendedCount([], 'p1')).toBe(0)
  })
})

describe('lastSeen', () => {
  it('returns the most recent attended date', () => {
    const s = sessions([
      ['2026-01-21', ['p1']],
      ['2026-01-07', ['p1']],
      ['2026-01-14', []],
    ])
    expect(lastSeen(s, 'p1')).toBe('2026-01-21')
  })

  it('returns null for someone who has never attended', () => {
    expect(lastSeen(sessions([['2026-01-07', ['p2']]]), 'p1')).toBeNull()
  })
})

describe('missedRun', () => {
  it('is zero when the person was at the most recent gathering', () => {
    const s = sessions([
      ['2026-01-07', []],
      ['2026-01-14', ['p1']],
    ])
    expect(missedRun(s, person())).toBe(0)
  })

  it('counts consecutive misses back to the last time they were present', () => {
    const s = sessions([
      ['2026-01-07', ['p1']],
      ['2026-01-14', []],
      ['2026-01-21', []],
      ['2026-01-28', []],
    ])
    expect(missedRun(s, person())).toBe(3)
  })

  it('counts every eligible session when the person has never attended', () => {
    const s = sessions([
      ['2026-01-07', []],
      ['2026-01-14', []],
    ])
    expect(missedRun(s, person())).toBe(2)
  })

  it('ignores gatherings held before the person first appeared', () => {
    const s = sessions([
      ['2026-01-07', []],
      ['2026-01-14', []],
      ['2026-08-26', ['p1']],
    ])
    expect(missedRun(s, person({ firstSeen: '2026-08-20' }))).toBe(0)
  })

  it('counts the session on the firstSeen date itself', () => {
    const s = sessions([['2026-08-20', []]])
    expect(missedRun(s, person({ firstSeen: '2026-08-20' }))).toBe(1)
  })
})

describe('currentStreak', () => {
  it('counts back from the newest gathering', () => {
    const s = sessions([
      ['2026-01-07', []],
      ['2026-01-14', ['p1']],
      ['2026-01-21', ['p1']],
    ])
    expect(currentStreak(s, 'p1')).toBe(2)
  })

  it('is zero when the person missed the most recent gathering', () => {
    const s = sessions([
      ['2026-01-07', ['p1']],
      ['2026-01-14', []],
    ])
    expect(currentStreak(s, 'p1')).toBe(0)
  })

  it('is zero with no sessions', () => {
    expect(currentStreak([], 'p1')).toBe(0)
  })
})

describe('recentRate', () => {
  it('measures the last six gatherings by default', () => {
    const s = sessions([
      ['2026-01-01', ['p1']],
      ['2026-01-08', ['p1']],
      ['2026-01-15', ['p1']],
      ['2026-01-22', []],
      ['2026-01-29', []],
      ['2026-02-05', []],
      ['2026-02-12', []],
    ])
    // The last six start at 01-08, and the person was at two of them.
    expect(recentRate(s, 'p1')).toBeCloseTo(2 / 6)
  })

  it('divides by however many gatherings have actually happened', () => {
    const s = sessions([
      ['2026-01-01', ['p1']],
      ['2026-01-08', []],
    ])
    expect(recentRate(s, 'p1')).toBe(0.5)
  })

  it('is zero when there are no sessions', () => {
    expect(recentRate([], 'p1')).toBe(0)
  })

  it('honours a custom window', () => {
    const s = sessions([
      ['2026-01-01', ['p1']],
      ['2026-01-08', []],
      ['2026-01-15', []],
    ])
    expect(recentRate(s, 'p1', 2)).toBe(0)
  })
})

describe('statusOf, first match wins', () => {
  it('is new at exactly 21 days and exactly 2 attendances', () => {
    const s = sessions([
      ['2026-08-12', ['p1']],
      ['2026-08-19', ['p1']],
    ])
    expect(statusOf(s, person({ firstSeen: '2026-08-10' }), TODAY)).toBe('new')
  })

  it('is not new at 22 days', () => {
    const s = sessions([['2026-08-12', ['p1']]])
    expect(statusOf(s, person({ firstSeen: '2026-08-09' }), TODAY)).not.toBe('new')
  })

  it('is not new at 3 attendances', () => {
    const s = sessions([
      ['2026-08-12', ['p1']],
      ['2026-08-19', ['p1']],
      ['2026-08-26', ['p1']],
    ])
    expect(statusOf(s, person({ firstSeen: '2026-08-10' }), TODAY)).toBe('regular')
  })

  it('calls someone who has never come a contact, not a new guest', () => {
    // This test used to expect 'new'. Adding a person to the roster is not the
    // same as them walking through the door, and an imported church directory
    // is full of people who have never been — labelling all of them "new guest"
    // buried the handful who actually turned up last week.
    const s = sessions([
      ['2026-08-05', []],
      ['2026-08-12', []],
      ['2026-08-19', []],
      ['2026-08-26', []],
    ])
    expect(statusOf(s, person({ firstSeen: '2026-08-20' }), TODAY)).toBe('contact')
  })

  it('is new for someone whose first actual visit was recent', () => {
    const s = sessions([
      ['2026-08-05', []],
      ['2026-08-12', []],
      ['2026-08-19', ['p1']],
      ['2026-08-26', ['p1']],
    ])
    expect(statusOf(s, person({ id: 'p1', firstSeen: '2026-08-19' }), TODAY)).toBe('new')
  })

  it('is not new for an imported regular whose firstSeen says today', () => {
    // The import stamped firstSeen with the day of the import. Attendance says
    // otherwise, and attendance is the one that is not a guess.
    const s = sessions([
      ['2026-03-04', ['p1']],
      ['2026-08-05', ['p1']],
      ['2026-08-12', ['p1']],
      ['2026-08-19', ['p1']],
      ['2026-08-26', ['p1']],
    ])
    expect(statusOf(s, person({ id: 'p1', firstSeen: TODAY }), TODAY)).not.toBe('new')
  })

  it('is gone at exactly 4 missed', () => {
    const s = sessions([
      ['2026-01-07', ['p1']],
      ['2026-08-05', []],
      ['2026-08-12', []],
      ['2026-08-19', []],
      ['2026-08-26', []],
    ])
    expect(statusOf(s, person(), TODAY)).toBe('gone')
  })

  it('is drifting at exactly 2 missed and not at 1', () => {
    const two = sessions([
      ['2026-01-07', ['p1']],
      ['2026-08-19', []],
      ['2026-08-26', []],
    ])
    expect(statusOf(two, person(), TODAY)).toBe('drifting')

    const one = sessions([
      ['2026-01-07', ['p1']],
      ['2026-08-26', []],
    ])
    expect(statusOf(one, person(), TODAY)).not.toBe('drifting')
  })

  it('is regular at exactly 0.6 recent rate', () => {
    const s = sessions([
      ['2026-08-01', ['p1']],
      ['2026-08-08', ['p1']],
      ['2026-08-15', []],
      ['2026-08-22', []],
      ['2026-08-29', ['p1']],
    ])
    expect(recentRate(s, 'p1', 6)).toBeCloseTo(0.6)
    expect(statusOf(s, person(), TODAY)).toBe('regular')
  })

  it('is occasional just below the regular threshold', () => {
    const s = sessions([
      ['2026-07-01', ['p1']],
      ['2026-07-08', ['p1']],
      ['2026-07-15', []],
      ['2026-07-22', []],
      ['2026-07-29', []],
      ['2026-08-29', ['p1']],
    ])
    expect(recentRate(s, 'p1', 6)).toBeCloseTo(0.5)
    expect(statusOf(s, person(), TODAY)).toBe('occasional')
  })
})

describe('followupQueue', () => {
  const fourMissed = sessions([
    ['2026-01-07', ['gone1']],
    ['2026-08-05', []],
    ['2026-08-12', []],
    ['2026-08-19', []],
    ['2026-08-26', []],
  ])

  it('lists a new person with no follow-up under Reach out first at priority 0', () => {
    // They came once and were NOT at the most recent gathering. Someone who was
    // there last Wednesday is deliberately left off the list entirely.
    const p = person({ id: 'p1', name: 'Ada', firstSeen: '2026-08-19' })
    const queue = followupQueue(
      [p],
      sessions([
        ['2026-08-19', ['p1']],
        ['2026-08-26', []],
      ]),
      TODAY,
      NOW,
    )
    expect(queue).toHaveLength(1)
    expect(queue[0]?.priority).toBe(0)
    expect(queue[0]?.section).toBe('Reach out first')
  })

  it('drops a new person once any follow-up has been logged', () => {
    const p = person({
      id: 'p1',
      firstSeen: '2026-08-25',
      followups: [{ at: NOW - DAY, note: 'texted', by: 'l1', outcome: '' }],
    })
    expect(followupQueue([p], sessions([['2026-08-26', ['p1']]]), TODAY, NOW)).toHaveLength(0)
  })

  it('lists a gone person at priority 1 when the last follow-up was 45 days ago', () => {
    const p = person({
      id: 'gone1',
      firstSeen: '2026-01-01',
      followups: [{ at: NOW - 45 * DAY, note: 'called', by: 'l1', outcome: '' }],
    })
    const queue = followupQueue([p], fourMissed, TODAY, NOW)
    expect(queue.map((e) => e.priority)).toEqual([1])
  })

  it('holds a gone person back at 44 days', () => {
    const p = person({
      id: 'gone1',
      firstSeen: '2026-01-01',
      followups: [{ at: NOW - 44 * DAY, note: 'called', by: 'l1', outcome: '' }],
    })
    expect(followupQueue([p], fourMissed, TODAY, NOW)).toHaveLength(0)
  })

  it('lists a drifting person at priority 2 at exactly 21 days, not at 20', () => {
    const drifting = sessions([
      ['2026-01-07', ['d1']],
      ['2026-08-19', []],
      ['2026-08-26', []],
    ])
    const at21 = person({
      id: 'd1',
      followups: [{ at: NOW - 21 * DAY, note: 'x', by: 'l1', outcome: '' }],
    })
    expect(followupQueue([at21], drifting, TODAY, NOW).map((e) => e.section)).toEqual([
      'Checking in',
    ])

    const at20 = person({
      id: 'd1',
      followups: [{ at: NOW - 20 * DAY, note: 'x', by: 'l1', outcome: '' }],
    })
    expect(followupQueue([at20], drifting, TODAY, NOW)).toHaveLength(0)
  })

  it('lists a birthday today and one six days out, but not seven', () => {
    const today = person({ id: 'b1', name: 'Birthday Today', birthday: '08-31' })
    const soon = person({ id: 'b2', name: 'Birthday Soon', birthday: '09-06' })
    const late = person({ id: 'b3', name: 'Birthday Later', birthday: '09-07' })
    const queue = followupQueue([today, soon, late], [], TODAY, NOW)
    expect(queue.map((e) => e.person.id).sort()).toEqual(['b1', 'b2'])
    expect(queue.every((e) => e.section === 'Birthdays this week')).toBe(true)
  })

  it('wraps a birthday across the end of the year', () => {
    const p = person({ id: 'b1', birthday: '01-02', firstSeen: '2020-01-01' })
    const queue = followupQueue([p], [], '2026-12-30', NOW)
    expect(queue.map((e) => e.section)).toEqual(['Birthdays this week'])
  })

  it('gives one entry per matching rule, so a drifting birthday appears twice', () => {
    const drifting = sessions([
      ['2026-01-07', ['d1']],
      ['2026-08-19', []],
      ['2026-08-26', []],
    ])
    const p = person({ id: 'd1', name: 'Both', birthday: '08-31' })
    const queue = followupQueue([p], drifting, TODAY, NOW)
    expect(queue.map((e) => e.priority)).toEqual([2, 3])
  })

  it('never includes archived people', () => {
    const p = person({ id: 'p1', firstSeen: '2026-08-25', birthday: '08-31', archived: true })
    expect(followupQueue([p], [], TODAY, NOW)).toHaveLength(0)
  })

  it('sorts by priority, then by name', () => {
    const zoe = person({ id: 'z', name: 'Zoe', firstSeen: '2026-08-19' })
    const abe = person({ id: 'a', name: 'Abe', firstSeen: '2026-08-19' })
    const bea = person({ id: 'b', name: 'Bea', birthday: '08-31', firstSeen: '2020-01-01' })
    // Present two weeks ago, absent from the most recent gathering.
    const visited = sessions([
      ['2026-08-19', ['z', 'a']],
      ['2026-08-26', []],
    ])
    const queue = followupQueue([zoe, bea, abe], visited, TODAY, NOW)
    expect(queue.map((e) => e.person.name)).toEqual(['Abe', 'Zoe', 'Bea'])
  })

  it('is empty for a roster with nothing to do', () => {
    const p = person({ id: 'p1', firstSeen: '2020-01-01' })
    const s = sessions([['2026-08-26', ['p1']]])
    expect(followupQueue([p], s, TODAY, NOW)).toHaveLength(0)
  })
})

describe('people who have never attended anything', () => {
  it('keeps a directory import out of the follow-up queue', () => {
    // 100 contacts imported from a church directory, none of whom has ever come.
    const contacts = Array.from({ length: 100 }, (_, i) =>
      person({ id: 'c' + i, name: 'Contact ' + i, firstSeen: TODAY }),
    )
    const s = sessions([['2026-08-26', []]])
    expect(followupQueue(contacts, s, TODAY, NOW)).toHaveLength(0)
  })

  it('still queues a genuine first-timer who actually turned up', () => {
    const newcomer = person({ id: 'n1', name: 'New Person', firstSeen: '2026-08-19' })
    const s = sessions([
      ['2026-08-19', ['n1']],
      ['2026-08-26', []],
    ])
    const queue = followupQueue([newcomer], s, TODAY, NOW)
    expect(queue.map((e) => e.priority)).toEqual([0])
  })

  it('still lists a birthday for someone who has never attended', () => {
    // A birthday is a fact about a person, not about their attendance.
    const contact = person({ id: 'c1', name: 'Contact', birthday: '08-31', firstSeen: TODAY })
    const queue = followupQueue([contact], [], TODAY, NOW)
    expect(queue.map((e) => e.section)).toEqual(['Birthdays this week'])
  })
})

describe('cadence: a fortnightly attender is not a drifting one', () => {
  /**
   * The brief's rule: someone who normally comes every other week has not
   * drifted just because they missed the week they were always going to miss.
   * But that patience must not extend to someone who simply stopped.
   */
  const fortnightly = sessions([
    ['2026-06-03', ['f1']],
    ['2026-06-10', []],
    ['2026-06-17', ['f1']],
    ['2026-06-24', []],
    ['2026-07-01', ['f1']],
    ['2026-07-08', []],
    ['2026-07-15', ['f1']],
    ['2026-07-22', []],
    ['2026-08-05', ['f1']],
    ['2026-08-12', []],
    ['2026-08-19', ['f1']],
    ['2026-08-26', []],
  ])

  it('reads their cadence as about every other gathering', () => {
    expect(typicalGap(fortnightly, person({ id: 'f1' }))).toBe(2)
  })

  it('does not call them drifting for the one week they always miss', () => {
    expect(missedRun(fortnightly, person({ id: 'f1' }))).toBe(1)
    expect(statusOf(fortnightly, person({ id: 'f1' }), TODAY)).not.toBe('drifting')
  })

  it('keeps them out of the follow-up queue entirely', () => {
    const queue = followupQueue([person({ id: 'f1' })], fortnightly, TODAY, NOW)
    expect(queue.map((e) => e.section)).toEqual([])
  })

  it('still flags them once they miss four, which is two of their own cycles', () => {
    // The weeks they skipped have to be in the list, or the data says they
    // attended every gathering and the cadence reads as weekly.
    const lapsed = sessions([
      ['2026-06-03', ['f1']],
      ['2026-06-10', []],
      ['2026-06-17', ['f1']],
      ['2026-06-24', []],
      ['2026-07-01', ['f1']],
      ['2026-07-08', []],
      ['2026-07-15', ['f1']],
      ['2026-07-22', []],
      ['2026-07-29', []],
      ['2026-08-05', []],
      ['2026-08-12', []],
    ])
    expect(typicalGap(lapsed, person({ id: 'f1' }))).toBe(2)
    expect(missedRun(lapsed, person({ id: 'f1' }))).toBe(4)
    expect(statusOf(lapsed, person({ id: 'f1' }), TODAY)).toBe('drifting')
  })

  it('gives no such patience to someone who came once and stopped', () => {
    // One visit in three gatherings scores the same raw ratio as fortnightly
    // attendance. It is not the same thing, and must not be treated as such.
    const cameOnce = sessions([
      ['2026-01-07', ['p1']],
      ['2026-08-19', []],
      ['2026-08-26', []],
    ])
    expect(typicalGap(cameOnce, person())).toBe(1)
    expect(statusOf(cameOnce, person(), TODAY)).toBe('drifting')
  })
})

describe('longestStreak', () => {
  it('finds the best run even when the current one is zero', () => {
    const s = sessions([
      ['2026-01-07', ['p1']],
      ['2026-01-14', ['p1']],
      ['2026-01-21', ['p1']],
      ['2026-01-28', []],
      ['2026-02-04', ['p1']],
      ['2026-02-11', []],
    ])
    expect(longestStreak(s, 'p1')).toBe(3)
    expect(currentStreak(s, 'p1')).toBe(0)
  })

  it('is zero for someone who never came', () => {
    expect(longestStreak(sessions([['2026-01-07', []]]), 'p1')).toBe(0)
  })
})

describe('attendanceRate keeps its denominator', () => {
  it('reports attended and of, not just a percentage', () => {
    const s = sessions([
      ['2026-08-01', ['p1']],
      ['2026-08-08', ['p1']],
      ['2026-08-15', []],
    ])
    const rate = attendanceRate(s, person(), 6)
    expect(rate).toEqual({ attended: 2, of: 3, fraction: 2 / 3 })
  })

  it('does not punish a newcomer for gatherings held before they arrived', () => {
    const s = sessions([
      ['2026-06-03', []],
      ['2026-06-10', []],
      ['2026-06-17', []],
      ['2026-08-19', ['p1']],
      ['2026-08-26', ['p1']],
    ])
    const rate = attendanceRate(s, person({ firstSeen: '2026-08-19' }), 6)
    expect(rate.attended).toBe(2)
    expect(rate.of).toBe(2)
  })

  it('is 0 of 0 rather than NaN with no gatherings', () => {
    expect(attendanceRate([], person(), 6)).toEqual({ attended: 0, of: 0, fraction: 0 })
  })
})

describe('anyone at the most recent gathering is off the follow-up list', () => {
  /**
   * March's rule, and he is right: a list that tells a leader to chase somebody
   * they spoke to on Wednesday is a list they stop reading. It was also burying
   * the people who genuinely had not been seen — a brand-new guest who came back
   * the following week has already done the thing the follow-up was asking for.
   */
  const lastWednesday = sessions([
    ['2026-08-19', []],
    ['2026-08-26', ['p1']],
  ])

  it('leaves out a new guest who was there last time', () => {
    const p = person({ id: 'p1', name: 'Ada', firstSeen: '2026-08-26' })
    expect(followupQueue([p], lastWednesday, TODAY, NOW)).toEqual([])
  })

  it('leaves out someone who had drifted but has just come back', () => {
    const returned = sessions([
      ['2026-01-07', ['p1']],
      ['2026-08-05', []],
      ['2026-08-12', []],
      ['2026-08-19', []],
      ['2026-08-26', ['p1']],
    ])
    expect(followupQueue([person({ id: 'p1' })], returned, TODAY, NOW)).toEqual([])
  })

  it('still lists someone who missed that gathering', () => {
    const missed = sessions([
      ['2026-01-07', ['p1']],
      ['2026-08-05', []],
      ['2026-08-12', []],
      ['2026-08-19', []],
      ['2026-08-26', []],
    ])
    const queue = followupQueue([person({ id: 'p1' })], missed, TODAY, NOW)
    expect(queue.map((e) => e.section)).toEqual(['Reach out first'])
  })

  it('still wishes them a happy birthday', () => {
    // Being at a gathering is not a reason to skip someone's birthday.
    const p = person({ id: 'p1', birthday: '08-31', firstSeen: '2020-01-01' })
    const queue = followupQueue([p], lastWednesday, TODAY, NOW)
    expect(queue.map((e) => e.section)).toEqual(['Birthdays this week'])
  })
})
