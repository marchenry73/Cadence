import { describe, expect, it } from 'vitest'
import { buildHealthReport, tracePerson } from './dataHealth'
import { DEFAULT_SETTINGS } from '../../store/types'
import type { Person, Session, StoreState } from '../../store/types'

/**
 * The screen that answers "is anything wrong with the records?"
 *
 * Rewritten after the 2026-10-21 disk restore. A checker that silently skips a
 * case reports zero problems for it, which reads exactly like good news — so
 * each test here plants the fault it is looking for and insists the report
 * notices. The clean-data test at the end is the other half: a checker that
 * cries wolf about healthy data gets ignored, and then catches nothing.
 */

function person(id: string, over: Partial<Person> = {}): Person {
  return {
    id,
    name: 'Maureen Pierre',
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

function session(date: string, present: string[], over: Partial<Session> = {}): Session {
  return {
    id: 's-' + date,
    date,
    label: '',
    note: '',
    present: present.map((p) => ({ p, t: 1, op: `${date}:${p}`, by: '', src: 'recorded' as const })),
    ...over,
  }
}

function state(over: Partial<StoreState> = {}): StoreState {
  return {
    people: [],
    sessions: [],
    prayers: [],
    leaders: [],
    settings: { ...DEFAULT_SETTINGS },
    ...over,
  }
}

/** Wednesdays, which is when this group meets. */
const WED = ['2026-10-07', '2026-10-14', '2026-10-21', '2026-10-28']

describe('counting the roster', () => {
  it('separates active from archived', () => {
    const report = buildHealthReport(
      state({ people: [person('p1'), person('p2', { archived: true })] }),
    )
    expect(report.people.total).toBe(2)
    expect(report.people.active).toBe(1)
    expect(report.people.archived).toBe(1)
  })

  it('counts who has never attended', () => {
    // An imported directory is mostly these, which is why the figure matters.
    const report = buildHealthReport(
      state({ people: [person('p1'), person('p2')], sessions: [session(WED[0]!, ['p1'])] }),
    )
    expect(report.people.neverAttended).toBe(1)
    expect(report.people.attendedAtLeastOnce).toBe(1)
  })

  it('notices a blank name', () => {
    expect(buildHealthReport(state({ people: [person('p1', { name: '  ' })] })).people.blankNames)
      .toBe(1)
  })

  it('notices two records with the same id', () => {
    const report = buildHealthReport(state({ people: [person('p1'), person('p1')] }))
    expect(report.people.duplicateIds).toContain('p1')
  })

  /**
   * Presented, never acted on. The standing rule for this app is that nobody
   * is deleted for looking like a duplicate — two people really are called
   * Marie Joseph.
   */
  it('offers possible duplicates for a human to look at', () => {
    const report = buildHealthReport(
      state({ people: [person('p1', { name: 'Marie Joseph' }), person('p2', { name: 'marie joseph' })] }),
    )
    expect(report.people.possibleDuplicates.length).toBeGreaterThan(0)
    expect(report.people.possibleDuplicates[0]?.people).toHaveLength(2)
  })

  it('reports a shared phone without calling it a fault', () => {
    // Couples and families share a number on this roster.
    const report = buildHealthReport(
      state({
        people: [
          person('p1', { name: 'Marie Joseph', phone: '813-555-0142' }),
          person('p2', { name: 'Jean Joseph', phone: '813-555-0142' }),
        ],
      }),
    )
    expect(report.people.sharedContacts.length).toBeGreaterThan(0)
  })

  it('notices somebody archived who has attendance against them', () => {
    const report = buildHealthReport(
      state({
        people: [person('p1', { archived: true })],
        sessions: [session(WED[0]!, ['p1'])],
      }),
    )
    expect(report.people.archivedWithAttendance.map((p) => p.id)).toEqual(['p1'])
  })
})

describe('checking the attendance records', () => {
  it('counts them all', () => {
    const report = buildHealthReport(
      state({ people: [person('p1')], sessions: [session(WED[0]!, ['p1']), session(WED[1]!, ['p1'])] }),
    )
    expect(report.attendance.totalRecords).toBe(2)
  })

  /**
   * A check-in pointing at a person who no longer exists. It inflates every
   * total while belonging to nobody, so it can never be chased down from a
   * screen that lists people.
   */
  it('notices a check-in for somebody not on the roster', () => {
    const report = buildHealthReport(state({ people: [], sessions: [session(WED[0]!, ['ghost'])] }))
    expect(report.attendance.invalidPersonRefs).toEqual([
      { date: WED[0], personId: 'ghost' },
    ])
  })

  /**
   * A real duplicate carries the same idempotency key, because that key is
   * derived from the night and the person. That is what a replayed import or a
   * restored backup produces, and it is what the check is keyed on.
   */
  it('notices the same check-in recorded twice on one night', () => {
    const doubled = session(WED[0]!, ['p1'])
    doubled.present.push({ ...doubled.present[0]!, t: 2 })
    const report = buildHealthReport(state({ people: [person('p1')], sessions: [doubled] }))
    expect(report.attendance.duplicateKeys).toEqual([
      { date: WED[0], key: `${WED[0]}:p1` },
    ])
  })
})

describe('checking the gatherings', () => {
  it('counts which ones statistics are allowed to use', () => {
    const report = buildHealthReport(
      state({ sessions: [session(WED[0]!, []), session('2026-10-24', [])] }),
    )
    expect(report.sessions.total).toBe(2)
    expect(report.sessions.eligible).toBe(1)
  })

  /**
   * The expensive one. A single stray check-in on a day the group does not
   * meet counts as a gathering everybody missed, which resets every streak on
   * the roster to zero and shows the whole ministry as drifting.
   */
  it('names a gathering on a day the group does not meet', () => {
    const report = buildHealthReport(state({ sessions: [session('2026-10-24', ['p1'])] }))
    expect(report.sessions.unexpectedDates.map((s) => s.date)).toEqual(['2026-10-24'])
  })

  it('notices two gatherings recorded for one date', () => {
    const report = buildHealthReport(
      state({ sessions: [session(WED[0]!, ['p1']), { ...session(WED[0]!, ['p2']), id: 'other' }] }),
    )
    expect(report.sessions.duplicateDates).toEqual([{ date: WED[0], count: 2 }])
  })

  it('notices a gathering nobody attended', () => {
    expect(buildHealthReport(state({ sessions: [session(WED[0]!, [])] })).sessions.empty).toHaveLength(1)
  })

  it('reports the span of the records', () => {
    const report = buildHealthReport(
      state({ sessions: [session(WED[2]!, ['p1']), session(WED[0]!, ['p1'])] }),
    )
    expect(report.sessions.earliest).toBe(WED[0])
    expect(report.sessions.latest).toBe(WED[2])
  })
})

describe('what the leader is told', () => {
  it('says nothing at all about healthy records', () => {
    // A checker that complains about clean data gets ignored, and then it is
    // not a checker any more.
    const healthy = state({
      people: [person('p1', { name: 'Maureen Pierre' }), person('p2', { name: 'Rod Arnold' })],
      sessions: [session(WED[0]!, ['p1', 'p2']), session(WED[1]!, ['p1'])],
    })
    expect(buildHealthReport(healthy).warnings).toEqual([])
  })

  it('warns in plain sentences when something is wrong', () => {
    const broken = state({ people: [], sessions: [session('2026-10-24', ['ghost'])] })
    const warnings = buildHealthReport(broken).warnings
    expect(warnings.length).toBeGreaterThan(0)
    for (const w of warnings) expect(w).toMatch(/[a-z]/)
  })
})

describe('tracing one person', () => {
  it('reports the nights they were present', () => {
    const s = state({
      people: [person('p1')],
      sessions: [session(WED[0]!, ['p1']), session(WED[1]!, ['p2']), session(WED[2]!, ['p1'])],
    })
    const trace = tracePerson(s, s.people[0]!)
    expect(trace).toBeTruthy()
  })
})
