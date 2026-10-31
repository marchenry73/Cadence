import { describe, expect, it } from 'vitest'
import {
  NO_MATCH,
  editDistance,
  fold,
  initials,
  matchName,
  matchNameParts,
  matchNamePartsScored,
  presentIds,
  quickGrid,
  sortByRecency,
  sortByRecencyWithinTier,
  tierFor,
} from './matching'
import type { Person, Session } from '../../store/types'

/**
 * Finding a person by name at the door.
 *
 * Rewritten after the original tests were lost in the 2026-10-21 disk restore.
 * They are written against the names actually on this roster, because that is
 * where the hard cases are: Haitian and French names with accents and hyphens,
 * typed on a tablet keyboard by somebody who is next in a queue.
 *
 * The rule being pinned down is RANKING, not filtering. An earlier version
 * matched only the start of a word, so "herne" found nobody while Harold
 * Vital-Herne stood in front of the screen. Nothing is excluded for being an
 * imperfect match any more; it is ordered.
 */

function person(id: string, name: string, over: Partial<Person> = {}): Person {
  return {
    id,
    name,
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

function sessions(spec: Array<[string, string[]]>): Session[] {
  return spec.map(([date, present], i) => ({
    id: 's' + i,
    date,
    label: '',
    note: '',
    present: present.map((p) => ({ p, t: 0, op: `${date}:${p}`, by: '', src: 'imported' as const })),
  }))
}

const ROSTER = [
  person('a', 'Harold Vital-Herne'),
  person('b', 'Marc Henry Beaunissant'),
  person('c', 'Mikenly Abel'),
  person('d', 'Jennifer Joseph'),
  person('e', 'Marie Désir'),
  person('f', 'Jean-Francois Pierre'),
]

describe('folding a name down to what can be compared', () => {
  it('drops accents, because the door keyboard does not produce them', () => {
    expect(fold('Désir')).toBe('desir')
    expect(fold('Joël')).toBe('joel')
  })

  it('treats a hyphen as a space, so both halves are their own word', () => {
    expect(fold('Jean-Francois')).toBe('jean francois')
    expect(fold('Vital-Herne')).toBe('vital herne')
  })

  it('collapses stray punctuation and spacing rather than failing on it', () => {
    expect(fold("  O'Brien   Jr.  ")).toBe('o brien jr')
  })
})

describe('how far apart two spellings are', () => {
  it('counts single-letter changes', () => {
    expect(editDistance('beaunissant', 'beaunisant', 2)).toBe(1)
    expect(editDistance('joseph', 'josef', 2)).toBe(2)
  })

  it('gives up once it is past the budget, rather than scoring the whole roster', () => {
    // The exact number past the limit is not meaningful; being over it is.
    expect(editDistance('maureen', 'xyz', 2)).toBeGreaterThan(2)
  })

  it('is zero for the same word', () => {
    expect(editDistance('abel', 'abel', 2)).toBe(0)
  })
})

describe('ranking one typed word against a person', () => {
  const harold = ROSTER[0]!

  it('ranks the start of any word best', () => {
    expect(tierFor(harold, 'harold')).toBe(0)
    expect(tierFor(harold, 'vital')).toBe(0)
    // Hyphenated second half counts as its own word.
    expect(tierFor(harold, 'herne')).toBe(0)
  })

  it('still finds text in the middle of a name', () => {
    // The bug this whole file exists for: "ern" is inside Herne.
    expect(tierFor(harold, 'ern')).toBe(1)
  })

  it('forgives a slip in a long word, and ranks it below a real match', () => {
    const marc = ROSTER[1]!
    expect(tierFor(marc, 'beaunisant')).toBe(2)
    expect(tierFor(marc, 'beaunissant')).toBe(0)
  })

  it('forgives nothing in a very short word', () => {
    // At three letters a single slip is a different real name, so "abe" must
    // not reach "Abel" by correction — though it does by prefix.
    expect(tierFor(ROSTER[2]!, 'abe')).toBe(0)
    expect(tierFor(ROSTER[2]!, 'obe')).toBe(NO_MATCH)
  })

  it('matches a preferred name as readily as the one on the record', () => {
    const rod = person('r', 'Rodney Arnold', { preferred: 'Rod' })
    expect(tierFor(rod, 'rod')).toBe(0)
  })

  it('says no when nothing matches at all', () => {
    expect(tierFor(harold, 'zzzz')).toBe(NO_MATCH)
  })

  it('treats an empty query as matching, so one empty box does not rule anybody out', () => {
    expect(tierFor(harold, '')).toBe(0)
  })
})

describe('searching the roster from one box', () => {
  it('finds a surname typed on its own', () => {
    expect(matchName(ROSTER, 'herne').map((p) => p.name)).toEqual(['Harold Vital-Herne'])
  })

  it('finds an accented name typed without the accent', () => {
    expect(matchName(ROSTER, 'desir').map((p) => p.name)).toEqual(['Marie Désir'])
  })

  it('finds a hyphenated name typed with a space', () => {
    expect(matchName(ROSTER, 'francois').map((p) => p.name)).toEqual(['Jean-Francois Pierre'])
  })

  it('puts the exact start of a name above a mere correction', () => {
    // "jennifer" names one person exactly and is a single letter from the
    // other. The real one must lead; the near miss must still be offered.
    const people = [person('x', 'Jenifer Louis'), person('y', 'Jennifer Joseph')]
    expect(matchName(people, 'jennifer').map((p) => p.name)).toEqual([
      'Jennifer Joseph',
      'Jenifer Louis',
    ])
  })

  it('returns nothing for an empty query rather than the whole roster', () => {
    // The grid below the box is what shows people before anybody types.
    expect(matchName(ROSTER, '')).toEqual([])
    expect(matchName(ROSTER, '   ')).toEqual([])
  })

  it('never offers somebody who has been archived', () => {
    const gone = person('g', 'Herneline Gone', { archived: true })
    expect(matchName([...ROSTER, gone], 'herne').map((p) => p.name)).toEqual([
      'Harold Vital-Herne',
    ])
  })

  it('honours the limit, so the door never shows a wall of names', () => {
    const many = Array.from({ length: 30 }, (_, i) => person('m' + i, `Marie Number${i}`))
    expect(matchName(many, 'marie', 6)).toHaveLength(6)
  })
})

describe('searching with first and last name in separate boxes', () => {
  it('needs both boxes to match the same person', () => {
    expect(matchNameParts(ROSTER, 'marc', 'beaunissant').map((p) => p.name)).toEqual([
      'Marc Henry Beaunissant',
    ])
    expect(matchNameParts(ROSTER, 'marc', 'abel')).toEqual([])
  })

  it('works with only one box filled', () => {
    expect(matchNameParts(ROSTER, '', 'abel').map((p) => p.name)).toEqual(['Mikenly Abel'])
    expect(matchNameParts(ROSTER, 'mikenly', '').map((p) => p.name)).toEqual(['Mikenly Abel'])
  })

  it('returns nothing when both boxes are empty', () => {
    expect(matchNameParts(ROSTER, '', '')).toEqual([])
  })

  it('scores an exact pair above one that needed correcting', () => {
    const exact = matchNamePartsScored(ROSTER, 'marc', 'beaunissant')[0]
    const fuzzy = matchNamePartsScored(ROSTER, 'marc', 'beaunisant')[0]
    expect(exact?.tier).toBeLessThan(fuzzy?.tier ?? 99)
  })
})

describe('ordering what was found', () => {
  const recent = sessions([
    ['2026-10-07', ['b']],
    ['2026-10-14', ['a']],
  ])

  it('puts the most recently seen first', () => {
    const order = sortByRecency([ROSTER[1]!, ROSTER[0]!], recent).map((p) => p.id)
    expect(order).toEqual(['a', 'b'])
  })

  /**
   * Recency must never cross a rank. Somebody whose name actually starts with
   * what was typed has to stay above a corrected guess, however recently the
   * guess came — otherwise the person at the door watches the wrong name climb
   * to the top of their own search.
   */
  it('never lets recency promote a weaker match above a stronger one', () => {
    const scored = [
      { person: ROSTER[0]!, tier: 2 },
      { person: ROSTER[1]!, tier: 0 },
    ]
    const seenYesterday = sessions([['2026-10-29', ['a']]])
    expect(sortByRecencyWithinTier(scored, seenYesterday).map((p) => p.id)).toEqual(['b', 'a'])
  })
})

describe('the grid of likely faces shown before anybody types', () => {
  const recent = sessions([
    ['2026-10-07', ['a', 'b', 'c']],
    ['2026-10-14', ['a', 'b']],
    ['2026-10-21', ['a']],
  ])

  it('leads with whoever has come most often', () => {
    expect(quickGrid(ROSTER, recent, '2026-10-28', null).map((p) => p.id).slice(0, 2)).toEqual([
      'a',
      'b',
    ])
  })

  it('leaves out anybody already checked in tonight', () => {
    const tonight = [...recent, ...sessions([['2026-10-28', ['a']]])]
    expect(quickGrid(ROSTER, tonight, '2026-10-28', null).map((p) => p.id)).not.toContain('a')
  })

  it('leaves out the person the tablet is already showing', () => {
    expect(quickGrid(ROSTER, recent, '2026-10-28', 'a').map((p) => p.id)).not.toContain('a')
  })

  it('leaves out people who have not come at all recently', () => {
    // Otherwise the grid fills with an imported directory of strangers.
    expect(quickGrid(ROSTER, recent, '2026-10-28', null).map((p) => p.id)).not.toContain('e')
  })

  it('stays thumb-sized', () => {
    const many = Array.from({ length: 40 }, (_, i) => person('q' + i, `Person ${i}`))
    const everyone = sessions([['2026-10-21', many.map((p) => p.id)]])
    expect(quickGrid(many, everyone, '2026-10-28', null)).toHaveLength(12)
  })
})

describe('who is already here', () => {
  it('lists the people checked in for that date only', () => {
    const two = sessions([
      ['2026-10-21', ['a', 'b']],
      ['2026-10-28', ['c']],
    ])
    expect([...presentIds(two, '2026-10-28')]).toEqual(['c'])
  })

  it('is empty for a date with no gathering, rather than throwing', () => {
    expect([...presentIds([], '2026-10-28')]).toEqual([])
  })
})

describe('initials for the avatar', () => {
  it('takes the first and last name', () => {
    expect(initials(person('x', 'Marc Henry Beaunissant'))).toBe('MB')
  })

  it('copes with a single name', () => {
    expect(initials(person('x', 'Mikenly'))).toBe('M')
  })
})
