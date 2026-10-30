import { describe, expect, it } from 'vitest'
import { awayTonight, planCircles } from './circles'
import { followable } from './smallGroups'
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

const crew = (prefix: string, n: number, language: Language, groupId: string): Person[] =>
  Array.from({ length: n }, (_, i) => person(`${prefix}${i}`, language, groupId))

describe('when every leader is here', () => {
  it('seats everybody in their own group', () => {
    const people = [...crew('a', 3, 'english', 'g1'), ...crew('b', 3, 'english', 'g2')]
    const plan = planCircles(people, groups(2))
    expect(plan.circles).toHaveLength(2)
    expect(plan.circles.flatMap((c) => c.visitors)).toEqual([])
  })

  it('does not list a group with nobody here as a problem', () => {
    const plan = planCircles([person('a', 'english', 'g1')], groups(3))
    expect(plan.notes.join(' ')).toContain('nobody here tonight')
    expect(plan.problems).toEqual([])
  })
})

describe('when a leader is away', () => {
  /**
   * March: "When one leader is missing, I want to combine it equally according
   * to the languages." The away group's people are spread across the others;
   * nobody else moves.
   */
  it('does not run the group whose leader is away', () => {
    const people = [...crew('a', 4, 'english', 'g1'), ...crew('c', 4, 'english', 'g3')]
    const plan = planCircles(people, groups(3), new Set(['g3']))
    expect(plan.circles.map((c) => c.id).sort()).toEqual(['g1', 'g2'])
  })

  it('spreads that group evenly across the ones still meeting', () => {
    const people = [
      ...crew('a', 5, 'english', 'g1'),
      ...crew('b', 5, 'english', 'g2'),
      ...crew('c', 6, 'english', 'g3'),
    ]
    const plan = planCircles(people, groups(3), new Set(['g3']))
    const sizes = plan.circles.map((c) => c.members.length)
    expect(sizes).toEqual([8, 8])
    // Everybody is still here.
    expect(sizes.reduce((x, y) => x + y, 0)).toBe(16)
  })

  it('keeps everyone else exactly where they were', () => {
    const people = [
      ...crew('a', 5, 'english', 'g1'),
      ...crew('b', 5, 'english', 'g2'),
      ...crew('c', 4, 'english', 'g3'),
    ]
    const plan = planCircles(people, groups(3), new Set(['g3']))
    const visitors = plan.circles.flatMap((c) => c.visitors)
    expect(visitors.every((p) => p.groupId === 'g3')).toBe(true)
  })

  it('never leaves a Creole-only speaker from the away group without a translator', () => {
    // g3's leader is away. Its Creole-only speakers must land where somebody
    // can translate — g1 — not simply wherever is smallest.
    const people = [
      person('c1', 'creole', 'g1'),
      ...crew('b', 3, 'both', 'g1'),
      ...crew('e', 2, 'english', 'g2'),
      ...crew('x', 2, 'creole', 'g3'),
      person('xe', 'english', 'g3'),
    ]
    const plan = planCircles(people, groups(3), new Set(['g3']))
    for (const c of plan.circles) expect(followable(c.members)).toBe(true)
    expect(plan.problems).toEqual([])
  })

  it('sends the away group\'s translator where a Creole-only speaker needs one', () => {
    // g2 has a Creole-only speaker and nobody to translate. g3 is not meeting,
    // and its bilingual member is exactly who g2 needs.
    const people = [
      ...crew('a', 3, 'english', 'g1'),
      person('c', 'creole', 'g2'),
      person('b', 'both', 'g3'),
    ]
    const plan = planCircles(people, groups(3), new Set(['g3']))
    const g2 = plan.circles.find((c) => c.id === 'g2')
    expect(g2?.members.map((p) => p.id)).toContain('b')
    expect(followable(g2?.members ?? [])).toBe(true)
  })

  it('says which group is not meeting and how many people moved', () => {
    const people = [...crew('a', 2, 'english', 'g1'), ...crew('c', 3, 'english', 'g2')]
    const plan = planCircles(people, groups(2), new Set(['g2']))
    expect(plan.notes.join(' ')).toContain('Group 2 is not meeting')
    expect(plan.notes.join(' ')).toContain('3 people')
  })

  it('still seats everybody when every leader is marked away', () => {
    // Refusing to seat anyone would be worse than useless on the night.
    const people = [...crew('a', 2, 'english', 'g1'), ...crew('b', 2, 'english', 'g2')]
    const plan = planCircles(people, groups(2), new Set(['g1', 'g2']))
    expect(plan.circles.flatMap((c) => c.members)).toHaveLength(4)
    expect(plan.notes.join(' ')).toContain('Every leader is marked away')
  })

  it('never changes anybody\'s standing group', () => {
    const people = [...crew('a', 2, 'english', 'g1'), ...crew('b', 2, 'english', 'g2')]
    planCircles(people, groups(2), new Set(['g2']))
    expect(people.filter((p) => p.groupId === 'g2')).toHaveLength(2)
  })
})

describe('leaders', () => {
  it('keeps a leader with their own group', () => {
    const people = [
      person('lead1', 'english', 'g1'),
      ...crew('a', 8, 'english', 'g1'),
      person('b', 'english', 'g2'),
    ]
    const plan = planCircles(people, groups(2, { g1: 'lead1' }))
    const g1 = plan.circles.find((c) => c.id === 'g1')
    expect(g1?.members.some((p) => p.id === 'lead1')).toBe(true)
  })

  it('names a leader who is not in the room, from the wider roster', () => {
    const away = person('lead1', 'both', 'g1')
    const here = [person('a', 'english', 'g1')]
    const plan = planCircles(here, groups(1, { g1: 'lead1' }), new Set(), [...here, away])
    expect(plan.circles[0]?.leaders.map((p) => p.id)).toEqual(['lead1'])
  })
})

describe('the away list clears itself', () => {
  /**
   * A leader away this Wednesday is not away next Wednesday. Tying the list to
   * a date means nobody has to remember to undo it.
   */
  it('applies on the night it was set', () => {
    const settings = { awayTonight: { date: '2026-09-16', groupIds: ['g2'] } }
    expect([...awayTonight(settings, '2026-09-16')]).toEqual(['g2'])
  })

  it('is ignored on any other day', () => {
    const settings = { awayTonight: { date: '2026-09-16', groupIds: ['g2'] } }
    expect(awayTonight(settings, '2026-09-23').size).toBe(0)
  })

  it('copes with nothing having been set', () => {
    expect(awayTonight({ awayTonight: { date: '', groupIds: [] } }, '2026-09-16').size).toBe(0)
  })
})

describe('nothing to plan', () => {
  it('says there are no groups rather than silently doing nothing', () => {
    const plan = planCircles([person('a', 'both')], [])
    expect(plan.problems.join(' ')).toContain('no small groups')
    expect(plan.unplaced).toHaveLength(1)
  })

  it('returns empty circles for an empty room', () => {
    const plan = planCircles([], groups(3))
    expect(plan.circles.every((c) => c.members.length === 0)).toBe(true)
    expect(plan.problems).toEqual([])
  })
})
