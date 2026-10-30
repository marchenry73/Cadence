import { describe, expect, it } from 'vitest'
import {
  assignGroups,
  balanceTonight,
  canJoin,
  canLeave,
  followable,
  laneOf,
  languageProblems,
} from './smallGroups'
import type { Language, Person, SmallGroup } from '../store/types'

function person(id: string, language: Language, groupId = ''): Person {
  return {
    id,
    name: id,
    preferred: '',
    phone: '',
    email: '',
    birthday: '',
    school: '',
    groupId,
    language,
    ministryLeader: false,
    tags: [],
    notes: '',
    firstSeen: '2026-01-01',
    archived: false,
    followups: [],
    snoozedUntil: '',
  }
}

const groups = (n: number, leaders: Record<string, string> = {}): SmallGroup[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `g${i + 1}`,
    name: `Group ${i + 1}`,
    leaderId: leaders[`g${i + 1}`] ?? '',
  }))

/** Every Creole-only speaker in every group has a translator. */
function nobodyStranded(people: readonly Person[], list: readonly SmallGroup[]): boolean {
  return list.every((g) =>
    followable(
      people.filter((p) => p.groupId === g.id),
      people.find((p) => p.id === g.leaderId) ?? null,
    ),
  )
}

describe('the rule: a Creole-only speaker needs a translator beside them', () => {
  /**
   * March, correcting the first version: the groups are held in English, and
   * bilingual people are put with the Creole-only speakers so they can
   * translate. An English-only speaker in that group breaks nothing.
   */
  it('lets an English-only speaker sit with a Creole-only speaker and a translator', () => {
    const members = [person('c', 'creole'), person('b', 'both'), person('e', 'english')]
    expect(followable(members)).toBe(true)
  })

  it('strands a Creole-only speaker with nobody who speaks both', () => {
    expect(followable([person('c', 'creole'), person('e', 'english')])).toBe(false)
  })

  it('counts a bilingual leader as the translator', () => {
    const leader = person('lead', 'both')
    expect(followable([person('c', 'creole'), person('e', 'english')], leader)).toBe(true)
  })

  it('does not count an English-only leader', () => {
    const leader = person('lead', 'english')
    expect(followable([person('c', 'creole')], leader)).toBe(false)
  })

  it('needs nothing when nobody speaks only Creole', () => {
    expect(followable([person('e', 'english'), person('u', '')])).toBe(true)
    expect(followable([])).toBe(true)
  })

  it('names the lane after what the group relies on', () => {
    expect(laneOf([person('c', 'creole'), person('b', 'both')])).toBe('translated')
    expect(laneOf([person('e', 'english'), person('b', 'both')])).toBe('english')
  })
})

describe('joining and leaving', () => {
  it('lets anyone join a group that already has a translator', () => {
    const members = [person('c', 'creole'), person('b', 'both')]
    expect(canJoin(person('new', 'creole'), members)).toBe(true)
    expect(canJoin(person('new', 'english'), members)).toBe(true)
  })

  it('refuses a Creole-only speaker where nobody can translate', () => {
    expect(canJoin(person('new', 'creole'), [person('e', 'english')])).toBe(false)
  })

  it('refuses to let the last translator walk away', () => {
    /**
     * The half the old rule never needed. When every member spoke Creole,
     * nobody leaving could strand the rest. Now the bilingual member IS the
     * translator.
     */
    const members = [person('c', 'creole'), person('b', 'both'), person('e', 'english')]
    expect(canLeave(members[1]!, members)).toBe(false)
    expect(canLeave(members[2]!, members)).toBe(true)
  })

  it('lets a translator leave when another stays', () => {
    const members = [person('c', 'creole'), person('b1', 'both'), person('b2', 'both')]
    expect(canLeave(members[1]!, members)).toBe(true)
  })
})

describe('reporting problems', () => {
  it('flags a Creole-only speaker with nobody to translate', () => {
    const people = [person('c', 'creole', 'g1'), person('e', 'english', 'g1')]
    const problems = languageProblems(people, groups(1))
    expect(problems).toHaveLength(1)
    expect(problems[0]?.message).toContain('nobody in the group')
    expect(problems[0]?.move.map((p) => p.id)).toEqual(['c'])
  })

  it('no longer flags an English-only speaker in the translated group', () => {
    // This was a problem under the old rule. It is not one any more.
    const people = [
      person('c', 'creole', 'g1'),
      person('b', 'both', 'g1'),
      person('e', 'english', 'g1'),
    ]
    expect(languageProblems(people, groups(1))).toEqual([])
  })

  it('is satisfied by a bilingual leader', () => {
    const people = [person('c', 'creole', 'g1'), person('lead', 'both', '')]
    expect(languageProblems(people, groups(1, { g1: 'lead' }))).toEqual([])
  })
})

describe('assigning the standing groups', () => {
  it('leaves a working assignment completely alone', () => {
    // Being moved is what makes a small group stop feeling like yours.
    const people = [
      person('c', 'creole', 'g1'),
      person('b', 'both', 'g1'),
      person('e', 'english', 'g1'),
      person('b2', 'both', 'g2'),
      person('e2', 'english', 'g2'),
    ]
    expect(assignGroups(people, groups(2)).changes.size).toBe(0)
  })

  it('places somebody who has no group yet', () => {
    const people = [person('a', 'both', 'g1'), person('b', 'english', '')]
    expect(assignGroups(people, groups(2)).changes.get('b')).toBeTruthy()
  })

  it('puts a new Creole-only speaker where the translators already are', () => {
    // The translators were gathered in g1 on purpose. Joining them is right,
    // even though g2 is smaller.
    const people = [
      person('c1', 'creole', 'g1'),
      person('b1', 'both', 'g1'),
      person('b2', 'both', 'g1'),
      person('e1', 'english', 'g1'),
      person('b3', 'both', 'g2'),
      person('new', 'creole', ''),
    ]
    expect(assignGroups(people, groups(2)).changes.get('new')).toBe('g1')
  })

  it('moves a stranded Creole-only speaker to a group that can translate', () => {
    const people = [
      person('c', 'creole', 'g1'),
      person('e', 'english', 'g1'),
      person('b', 'both', 'g2'),
    ]
    const { changes } = assignGroups(people, groups(2))
    expect(changes.get('c')).toBe('g2')
    // The English-only speaker was never the problem and stays put.
    expect(changes.has('e')).toBe(false)
  })

  it('never leaves anyone stranded when there are translators to go round', () => {
    const people = [
      person('e1', 'english', 'g1'),
      person('e2', 'english', 'g2'),
      person('c1', 'creole', ''),
      person('c2', 'creole', ''),
      person('b1', 'both', ''),
    ]
    const list = groups(2)
    const { changes } = assignGroups(people, list)
    const placed = people.map((p) => ({ ...p, groupId: changes.get(p.id) ?? p.groupId }))
    expect(nobodyStranded(placed, list)).toBe(true)
  })

  it('says so when there is nobody at all who can translate', () => {
    const people = [person('e', 'english', 'g1'), person('c', 'creole', '')]
    const { problems } = assignGroups(people, groups(1))
    expect(problems.join(' ')).toContain('nobody can translate')
  })

  it('warns about unrecorded languages, and why it matters', () => {
    const { problems } = assignGroups([person('a', '', 'g1')], groups(1))
    expect(problems.join(' ')).toContain('no language recorded')
    expect(problems.join(' ')).toContain('translator')
  })

  it('says there are no groups rather than silently doing nothing', () => {
    expect(assignGroups([person('a', 'both')], []).problems.join(' ')).toContain('no small groups')
  })

  it('keeps a leader in the group they lead, whatever their record says', () => {
    const people = [person('lead', 'english', 'g2')]
    expect(assignGroups(people, groups(2, { g1: 'lead' })).changes.get('lead')).toBe('g1')
  })
})

describe('bilingual people are not all hoarded in one group', () => {
  it('releases the surplus from the translated group, and only the surplus', () => {
    const people = [
      ...Array.from({ length: 4 }, (_, i) => person(`c${i}`, 'creole', 'g1')),
      ...Array.from({ length: 12 }, (_, i) => person(`b${i}`, 'both', 'g1')),
      ...Array.from({ length: 10 }, (_, i) => person(`e${i}`, 'english', 'g2')),
      ...Array.from({ length: 10 }, (_, i) => person(`f${i}`, 'english', 'g3')),
    ]
    const list = groups(3)
    const { changes } = assignGroups(people, list)
    const placed = people.map((p) => ({ ...p, groupId: changes.get(p.id) ?? p.groupId }))

    // Every group now has a translator, so any of them could take a
    // Creole-only newcomer.
    for (const g of list) {
      expect(placed.filter((p) => p.groupId === g.id).some((p) => p.language === 'both')).toBe(
        true,
      )
    }
    // Only bilingual people moved, and only out of g1.
    expect(people.filter((p) => changes.has(p.id)).every((p) => p.language === 'both')).toBe(true)
    expect(people.filter((p) => changes.has(p.id)).every((p) => p.groupId === 'g1')).toBe(true)
    // g1 keeps half, which is the point of it.
    expect(placed.filter((p) => p.groupId === 'g1' && p.language === 'both')).toHaveLength(6)
    expect(nobodyStranded(placed, list)).toBe(true)
  })

  it('leaves a translated group alone when it is not hoarding', () => {
    const people = [
      person('c0', 'creole', 'g1'),
      person('b0', 'both', 'g1'),
      person('b1', 'both', 'g2'),
      person('e0', 'english', 'g2'),
    ]
    expect(assignGroups(people, groups(2)).changes.size).toBe(0)
  })

  it('does nothing when there is only one group to move them to', () => {
    const people = [
      person('c0', 'creole', 'g1'),
      ...Array.from({ length: 5 }, (_, i) => person(`b${i}`, 'both', 'g1')),
    ]
    expect(assignGroups(people, groups(1)).changes.size).toBe(0)
  })
})

describe('evening out whoever actually turned up', () => {
  it('splits an uneven turnout into groups within one of each other', () => {
    const people = [
      ...Array.from({ length: 7 }, (_, i) => person(`a${i}`, 'english', 'g1')),
      ...Array.from({ length: 2 }, (_, i) => person(`b${i}`, 'english', 'g2')),
    ]
    const plan = balanceTonight(people, groups(2))
    const sizes = plan.groups.map((g) => g.members.length)
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1)
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(9)
  })

  it('keeps people in their own group when the sizes already work', () => {
    const people = [
      person('a', 'english', 'g1'),
      person('b', 'english', 'g1'),
      person('c', 'english', 'g2'),
      person('d', 'english', 'g2'),
    ]
    expect(balanceTonight(people, groups(2)).groups.flatMap((g) => g.visitors)).toEqual([])
  })

  it('moves an English-only person before a translator', () => {
    const people = [
      person('c', 'creole', 'g1'),
      person('b', 'both', 'g1'),
      person('e', 'english', 'g1'),
      person('x', 'english', 'g2'),
    ]
    const plan = balanceTonight(people, groups(2))
    const g2 = plan.groups.find((g) => g.group.id === 'g2')
    expect(g2?.members.map((p) => p.id).sort()).toEqual(['e', 'x'])
  })

  it('will not take the last translator away to even the sizes', () => {
    // g1 is big, but its only bilingual member is the one person who can
    // translate for the three Creole-only speakers.
    const people = [
      ...Array.from({ length: 3 }, (_, i) => person(`c${i}`, 'creole', 'g1')),
      person('b', 'both', 'g1'),
      person('e', 'english', 'g2'),
    ]
    const plan = balanceTonight(people, groups(2))
    const g1 = plan.groups.find((g) => g.group.id === 'g1')
    expect(g1?.members.some((p) => p.id === 'b')).toBe(true)
    expect(followable(g1?.members ?? [])).toBe(true)
  })

  it('will not move a Creole-only speaker away from their translator', () => {
    const people = [
      ...Array.from({ length: 4 }, (_, i) => person(`c${i}`, 'creole', 'g1')),
      person('b', 'both', 'g1'),
      person('e', 'english', 'g2'),
    ]
    const plan = balanceTonight(people, groups(2))
    for (const g of plan.groups) expect(followable(g.members)).toBe(true)
  })

  it('never moves a leader away to even out the sizes', () => {
    const people = [
      person('lead', 'english', 'g1'),
      ...Array.from({ length: 5 }, (_, i) => person(`a${i}`, 'english', 'g1')),
    ]
    const plan = balanceTonight(people, groups(2, { g1: 'lead' }))
    const g1 = plan.groups.find((g) => g.group.id === 'g1')
    expect(g1?.members.some((p) => p.id === 'lead')).toBe(true)
  })

  it('places people present who have no standing group', () => {
    const people = [person('a', 'english', 'g1'), person('walkin', 'english', '')]
    const plan = balanceTonight(people, groups(2))
    expect(plan.groups.flatMap((g) => g.members).map((p) => p.id)).toContain('walkin')
  })

  it('handles nobody turning up', () => {
    const plan = balanceTonight([], groups(3))
    expect(plan.groups.every((g) => g.members.length === 0)).toBe(true)
    expect(plan.problems).toEqual([])
  })

  it('says so when there are no groups at all', () => {
    const plan = balanceTonight([person('a', 'both')], [])
    expect(plan.problems.join(' ')).toContain('no small groups')
    expect(plan.unplaced).toHaveLength(1)
  })
})
