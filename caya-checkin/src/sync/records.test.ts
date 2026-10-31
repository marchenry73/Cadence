import { describe, expect, it } from 'vitest'
import { canonical, countOf, decompose, keyOf, splitKey } from './records'
import { DEFAULT_SETTINGS } from '../store/types'
import type { Person, Session, StoreState } from '../store/types'

/**
 * Breaking the app's state into the pieces that get shared.
 *
 * Rewritten after the 2026-10-21 disk restore. This is the layer where a
 * mistake does not stay on one device: a key that is not stable makes the same
 * record look new every time and the two tablets overwrite each other for
 * ever, and a canonical form that is not canonical makes an unchanged record
 * look edited, so an old copy can win and take tonight's check-ins with it.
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

function session(date: string, present: string[]): Session {
  return {
    id: 's-' + date,
    date,
    label: '',
    note: '',
    present: present.map((p) => ({ p, t: 1, op: `${date}:${p}`, by: '', src: 'recorded' as const })),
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

describe('record keys', () => {
  it('round trips', () => {
    expect(splitKey(keyOf('person', 'p1'))).toEqual({ kind: 'person', id: 'p1' })
  })

  it('keeps an id containing the separator intact', () => {
    // Attendance ids are "date|person", and a session id is a date; neither may
    // be truncated by the split.
    expect(splitKey(keyOf('att', '2026-10-28|p1'))).toEqual({
      kind: 'att',
      id: '2026-10-28|p1',
    })
  })
})

describe('the canonical form', () => {
  /**
   * The point of this function. Two devices that hold the same record must
   * produce identical text for it, or every sync sees an edit that never
   * happened — and the loser of that fight is whoever synced second.
   */
  it('does not care what order the fields were written in', () => {
    expect(canonical({ a: 1, b: 2 })).toBe(canonical({ b: 2, a: 1 }))
  })

  it('sorts nested objects too', () => {
    expect(canonical({ x: { a: 1, b: 2 } })).toBe(canonical({ x: { b: 2, a: 1 } }))
  })

  it('keeps array order, which is meaningful', () => {
    // The order of small groups is the user's own, and reordering it is an edit.
    expect(canonical([1, 2])).not.toBe(canonical([2, 1]))
  })

  it('treats a missing field and an undefined one as the same', () => {
    expect(canonical({ a: 1, b: undefined })).toBe(canonical({ a: 1 }))
  })

  it('does not confuse a number with the same digits as text', () => {
    expect(canonical({ a: 1 })).not.toBe(canonical({ a: '1' }))
  })
})

describe('breaking the state into shareable pieces', () => {
  it('gives every person their own record', () => {
    const pieces = decompose(state({ people: [person('p1'), person('p2')] }), null)
    expect(pieces.has('person/p1')).toBe(true)
    expect(pieces.has('person/p2')).toBe(true)
  })

  /**
   * Attendance is keyed by date and person, not by any id the device made up.
   * That is what lets two tablets record the same person on the same night and
   * agree it is one check-in rather than two.
   */
  it('keys a check-in by the night and the person', () => {
    const pieces = decompose(state({ sessions: [session('2026-10-28', ['p1'])] }), null)
    expect(pieces.has('att/2026-10-28|p1')).toBe(true)
  })

  it('gives the same key for the same check-in recorded on two devices', () => {
    const here = session('2026-10-28', ['p1'])
    const there: Session = {
      ...here,
      id: 'a-different-local-id',
      present: [{ p: 'p1', t: 999, op: 'other', by: 'leader2', src: 'recorded' }],
    }
    const a = [...decompose(state({ sessions: [here] }), null).keys()].filter((k) =>
      k.startsWith('att/'),
    )
    const b = [...decompose(state({ sessions: [there] }), null).keys()].filter((k) =>
      k.startsWith('att/'),
    )
    expect(a).toEqual(b)
  })

  it('keys a gathering by its date, so two devices do not create two nights', () => {
    const pieces = decompose(state({ sessions: [session('2026-10-28', [])] }), null)
    expect(pieces.has('session/2026-10-28')).toBe(true)
  })

  it('shares each setting separately, so two leaders can change different ones', () => {
    const pieces = decompose(state(), null)
    expect(pieces.has('setting/group')).toBe(true)
    expect(pieces.has('setting/meetingDays')).toBe(true)
  })

  /**
   * schemaVersion describes the SHAPE of the data on this device, not anything
   * about the ministry. Sharing it would let an older tablet tell a newer one
   * it is older than it is.
   */
  it('keeps the schema version to itself', () => {
    expect(decompose(state(), null).has('setting/schemaVersion')).toBe(false)
  })

  it('includes the key bundle only when there is one', () => {
    expect(decompose(state(), null).has('keys/bundle')).toBe(false)
    expect(decompose(state(), { publicKey: 'x' }).has('keys/bundle')).toBe(true)
  })

  it('produces identical output for the same state twice', () => {
    const s = state({ people: [person('p1')], sessions: [session('2026-10-28', ['p1'])] })
    expect([...decompose(s, null)]).toEqual([...decompose(s, null)])
  })

  it('leaves the local-only attendance id out of what is shared', () => {
    // `op` is this device's idempotency key; shipping it would make the same
    // check-in look different on the other tablet.
    const pieces = decompose(state({ sessions: [session('2026-10-28', ['p1'])] }), null)
    expect(pieces.get('att/2026-10-28|p1')).not.toContain('op')
  })
})

describe('counting what is on this device', () => {
  it('counts people and check-ins, not gatherings', () => {
    const s = state({
      people: [person('p1'), person('p2')],
      sessions: [session('2026-10-21', ['p1']), session('2026-10-28', ['p1', 'p2'])],
    })
    expect(countOf(s)).toEqual({ people: 2, checkins: 3 })
  })

  /**
   * This is what decides the first-connection question, and what tells a
   * stranded device it is empty. Zero has to mean zero.
   */
  it('is zero for an empty device', () => {
    expect(countOf(state())).toEqual({ people: 0, checkins: 0 })
  })

  it('counts a gathering nobody attended as no check-ins', () => {
    expect(countOf(state({ sessions: [session('2026-10-28', [])] }))).toEqual({
      people: 0,
      checkins: 0,
    })
  })
})
