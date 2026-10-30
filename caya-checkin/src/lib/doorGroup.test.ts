import { describe, expect, it } from 'vitest'
import { announceFor, pickStandingGroup } from './doorGroup'
import type { Language, Person, SmallGroup } from '../store/types'

function person(id: string, language: Language, groupId = ''): Person {
  return {
    id, name: id, preferred: '', phone: '', email: '', birthday: '', school: '',
    groupId, language, ministryLeader: false, tags: [], notes: '',
    firstSeen: '2026-01-01', archived: false, followups: [], snoozedUntil: '',
  }
}

const groups: SmallGroup[] = [
  { id: 'g1', name: 'Group A', leaderId: '' },
  { id: 'g2', name: 'Group B', leaderId: '' },
  { id: 'g3', name: 'Group C', leaderId: '' },
]

const roster = [
  person('a1', 'both', 'g1'), person('a2', 'creole', 'g1'), person('a3', 'english', 'g1'),
  person('b1', 'english', 'g2'),
  person('c1', 'english', 'g3'), person('c2', 'english', 'g3'),
]

describe('giving a guest a group', () => {
  it('puts a guest in the smallest group', () => {
    expect(pickStandingGroup(person('guest', ''), roster, groups, new Set())?.id).toBe('g2')
  })

  it('never puts a guest in a group that is not meeting tonight', () => {
    expect(pickStandingGroup(person('guest', ''), roster, groups, new Set(['g2']))?.id).toBe('g3')
  })

  it('puts a Creole-only guest where somebody can translate', () => {
    // g2 is smallest but has nobody who speaks both.
    expect(pickStandingGroup(person('guest', 'creole'), roster, groups, new Set())?.id).toBe('g1')
  })

  it('ignores archived people when counting group sizes', () => {
    const withArchived = [
      ...roster,
      { ...person('gone1', 'english', 'g2'), archived: true },
      { ...person('gone2', 'english', 'g2'), archived: true },
    ]
    expect(pickStandingGroup(person('guest', ''), withArchived, groups, new Set())?.id).toBe('g2')
  })

  it('returns nothing when there are no groups', () => {
    expect(pickStandingGroup(person('guest', ''), roster, [], new Set())).toBeNull()
  })

  it('still gives a group when every group is marked away', () => {
    expect(pickStandingGroup(person('guest', ''), roster, groups, new Set(['g1', 'g2', 'g3']))).not.toBeNull()
  })
})

describe('what the door says', () => {
  const on = { enabled: true, justAssigned: false }

  it('reminds a regular of their own group', () => {
    const me = roster[3]!
    expect(announceFor(me, [me], roster, groups, new Set(), on)).toEqual({
      kind: 'standing',
      name: 'Group B',
    })
  })

  it('tells a guest which group they have just been given', () => {
    const guest = person('guest', '', 'g2')
    const result = announceFor(guest, [guest], [...roster, guest], groups, new Set(), {
      enabled: true,
      justAssigned: true,
    })
    expect(result).toEqual({ kind: 'new', name: 'Group B' })
  })

  it('says where to sit tonight when their own group is not meeting', () => {
    const me = roster[3]!
    const present = [roster[0]!, roster[4]!, me]
    const result = announceFor(me, present, roster, groups, new Set(['g2']), on)
    expect(result?.kind).toBe('tonight')
    if (result?.kind !== 'tonight') return
    expect(result.usual).toBe('Group B')
    expect(['Group A', 'Group C']).toContain(result.name)
  })

  it('says nothing on a night with no small groups', () => {
    const me = roster[3]!
    expect(announceFor(me, [me], roster, groups, new Set(), { enabled: false, justAssigned: false })).toBeNull()
  })

  it('says nothing for somebody with no group', () => {
    const me = person('x', 'english')
    expect(announceFor(me, [me], roster, groups, new Set(), on)).toBeNull()
  })
})
