import { describe, expect, it } from 'vitest'
import { reducer } from './reducer'
import { DEFAULT_SETTINGS } from './types'
import type { Person, Session, StoreState } from './types'

/**
 * Merging is the one destructive edit that cannot be undone by retyping, so the
 * rules are pinned down here: nothing typed is lost, a night attended by both
 * records counts once, and the merged person never comes out looking newer than
 * they were.
 */

function person(over: Partial<Person> & { id: string; name: string }): Person {
  return {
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
    firstSeen: '2026-05-06',
    archived: false,
    followups: [],
    snoozedUntil: '',
    ...over,
  }
}

function sessions(spec: Array<[string, string[]]>): Session[] {
  return spec.map(([date, present], i) => ({
    id: 's' + i,
    date,
    label: '',
    note: '',
    present: present.map((p) => ({ p, t: 0, op: date + ':' + p, by: '', src: 'imported' })),
  }))
}

function stateWith(people: Person[], sess: Session[] = []): StoreState {
  return {
    people,
    sessions: sess,
    prayers: [],
    leaders: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}

const mike = person({ id: 'mike', name: 'Mike Jones', phone: '555-0100', firstSeen: '2026-06-03' })
const michael = person({
  id: 'michael',
  name: 'Michael Jones',
  email: 'mj@example.com',
  firstSeen: '2026-05-06',
})

describe('mergePeople', () => {
  it('leaves one person on the roster', () => {
    const next = reducer(stateWith([mike, michael]), {
      type: 'mergePeople',
      keepId: 'mike',
      mergeId: 'michael',
    })
    expect(next.people.map((p) => p.id)).toEqual(['mike'])
    expect(next.people[0]?.name).toBe('Mike Jones')
  })

  it('fills the kept record’s blanks from the other one', () => {
    const next = reducer(stateWith([mike, michael]), {
      type: 'mergePeople',
      keepId: 'mike',
      mergeId: 'michael',
    })
    expect(next.people[0]?.phone).toBe('555-0100')
    expect(next.people[0]?.email).toBe('mj@example.com')
  })

  it('never overwrites a field the kept record already had', () => {
    const other = person({ id: 'other', name: 'Other', phone: '555-9999' })
    const next = reducer(stateWith([mike, other]), {
      type: 'mergePeople',
      keepId: 'mike',
      mergeId: 'other',
    })
    expect(next.people[0]?.phone).toBe('555-0100')
  })

  it('takes the earlier firstSeen, so nobody looks newer after a merge', () => {
    const next = reducer(stateWith([mike, michael]), {
      type: 'mergePeople',
      keepId: 'mike',
      mergeId: 'michael',
    })
    expect(next.people[0]?.firstSeen).toBe('2026-05-06')
  })

  it('moves attendance onto the kept person', () => {
    const s = sessions([
      ['2026-06-03', ['mike']],
      ['2026-06-10', ['michael']],
    ])
    const next = reducer(stateWith([mike, michael], s), {
      type: 'mergePeople',
      keepId: 'mike',
      mergeId: 'michael',
    })
    expect(next.sessions[1]?.present.map((a) => a.p)).toEqual(['mike'])
  })

  it('collapses a night both records attended into one check-in', () => {
    const s = sessions([['2026-06-10', ['mike', 'michael']]])
    const next = reducer(stateWith([mike, michael], s), {
      type: 'mergePeople',
      keepId: 'mike',
      mergeId: 'michael',
    })
    expect(next.sessions[0]?.present).toHaveLength(1)
    expect(next.sessions[0]?.present[0]?.p).toBe('mike')
  })

  it('rewrites the idempotency key, so a later check-in cannot duplicate', () => {
    const s = sessions([['2026-06-10', ['michael']]])
    const next = reducer(stateWith([mike, michael], s), {
      type: 'mergePeople',
      keepId: 'mike',
      mergeId: 'michael',
    })
    expect(next.sessions[0]?.present[0]?.op).toBe('2026-06-10:mike')

    // Checking the kept person in again for that night must be a no-op.
    const again = reducer(next, {
      type: 'checkIn',
      personId: 'mike',
      date: '2026-06-10',
      at: 1,
      by: '',
    })
    expect(again.sessions[0]?.present).toHaveLength(1)
  })

  it('moves prayer requests across', () => {
    const base = stateWith([mike, michael])
    base.prayers.push({
      id: 'pr1',
      pid: 'michael',
      name: 'Michael Jones',
      at: 1,
      text: 'x',
      status: 'open',
      by: '',
      notes: [],
    })
    const next = reducer(base, { type: 'mergePeople', keepId: 'mike', mergeId: 'michael' })
    expect(next.prayers[0]?.pid).toBe('mike')
  })

  it('keeps both follow-up logs, oldest first', () => {
    const a = person({ id: 'a', name: 'A', followups: [{ at: 200, note: 'second', by: 'l1', outcome: '' }] })
    const b = person({ id: 'b', name: 'B', followups: [{ at: 100, note: 'first', by: 'l1', outcome: '' }] })
    const next = reducer(stateWith([a, b]), { type: 'mergePeople', keepId: 'a', mergeId: 'b' })
    expect(next.people[0]?.followups.map((f) => f.note)).toEqual(['first', 'second'])
  })

  it('unions the tags without duplicating them', () => {
    const a = person({ id: 'a', name: 'A', tags: ['Serves', 'Student'] })
    const b = person({ id: 'b', name: 'B', tags: ['Student', 'Leader'] })
    const next = reducer(stateWith([a, b]), { type: 'mergePeople', keepId: 'a', mergeId: 'b' })
    expect(next.people[0]?.tags).toEqual(['Serves', 'Student', 'Leader'])
  })

  it('keeps both sets of notes rather than dropping one', () => {
    const a = person({ id: 'a', name: 'A', notes: 'plays guitar' })
    const b = person({ id: 'b', name: 'B', notes: 'new job' })
    const next = reducer(stateWith([a, b]), { type: 'mergePeople', keepId: 'a', mergeId: 'b' })
    expect(next.people[0]?.notes).toBe('plays guitar\n\nnew job')
  })

  it('does nothing when either person is missing, or when both are the same', () => {
    const base = stateWith([mike])
    expect(reducer(base, { type: 'mergePeople', keepId: 'mike', mergeId: 'ghost' })).toBe(base)
    expect(reducer(base, { type: 'mergePeople', keepId: 'ghost', mergeId: 'mike' })).toBe(base)
    expect(reducer(base, { type: 'mergePeople', keepId: 'mike', mergeId: 'mike' })).toBe(base)
  })

  it('leaves sessions neither person attended untouched', () => {
    const s = sessions([['2026-06-03', ['someone-else']]])
    const next = reducer(stateWith([mike, michael], s), {
      type: 'mergePeople',
      keepId: 'mike',
      mergeId: 'michael',
    })
    expect(next.sessions[0]).toBe(s[0])
  })
})

describe('setFirstSeen', () => {
  it('backdates someone so they are no longer a first-timer', () => {
    const next = reducer(stateWith([mike]), {
      type: 'setFirstSeen',
      id: 'mike',
      firstSeen: '2025-01-08',
    })
    expect(next.people[0]?.firstSeen).toBe('2025-01-08')
  })

  it('ignores an id that is not on the roster', () => {
    const next = reducer(stateWith([mike]), {
      type: 'setFirstSeen',
      id: 'ghost',
      firstSeen: '2025-01-08',
    })
    expect(next.people[0]?.firstSeen).toBe('2026-06-03')
  })
})
