import { describe, expect, it } from 'vitest'
import { buildImport } from './importPeople'
import { guessMapping, looksLikeHeader, parseCsv } from './csv'
import type { Person, SmallGroup } from '../store/types'

const TODAY = '2026-08-31'

function existing(names: string[]): Person[] {
  return names.map((name, i) => ({
    id: 'e' + i,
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
  }))
}

/** The exact shape the brief names as the acceptance case. */
const ELVANTO = [
  'First Name,Last Name,Email,Mobile,Date of Birth,Demographic',
  'Ada,Lovelace,ada@example.com,555-0100,7/4/1998,Tuesday Guys',
  'Grace,Hopper,grace@example.com,555-0101,1906-12-09,Thursday Girls',
  '"Byron, Augusta",King,augusta@example.com,,3/14,Tuesday Guys',
  '',
].join('\n')

describe('an Elvanto style export', () => {
  const rows = parseCsv(ELVANTO)
  const mapping = guessMapping(rows[0] ?? [])

  it('is detected as having a header', () => {
    expect(looksLikeHeader(rows)).toBe(true)
  })

  it('maps every column without help', () => {
    expect(mapping).toEqual(['first', 'last', 'email', 'phone', 'birthday', 'group'])
  })

  it('imports cleanly and joins the name parts', () => {
    const plan = buildImport(rows.slice(1), mapping, [], [], [], TODAY)
    expect(plan.added).toBe(3)
    expect(plan.people.map((p) => p.name)).toEqual([
      'Ada Lovelace',
      'Grace Hopper',
      'Byron, Augusta King',
    ])
  })

  it('creates the small groups named in the file, once each', () => {
    const plan = buildImport(rows.slice(1), mapping, [], [], [], TODAY)
    expect(plan.newGroups.map((g) => g.name).sort()).toEqual(['Thursday Girls', 'Tuesday Guys'])
    const tuesday = plan.newGroups.find((g) => g.name === 'Tuesday Guys')
    expect(plan.people.filter((p) => p.groupId === tuesday?.id)).toHaveLength(2)
  })

  it('normalises all three birthday shapes', () => {
    const plan = buildImport(rows.slice(1), mapping, [], [], [], TODAY)
    expect(plan.people.map((p) => p.birthday)).toEqual(['1998-07-04', '1906-12-09', '03-14'])
  })

  it('skips people already on the roster, case-insensitively', () => {
    const plan = buildImport(rows.slice(1), mapping, existing(['ADA LOVELACE']), [], [], TODAY)
    expect(plan.added).toBe(2)
    expect(plan.skipped).toBe(1)
  })

  it('reuses a small group that already exists rather than duplicating it', () => {
    const groups: SmallGroup[] = [{ id: 'g-existing', name: 'tuesday guys', leaderId: '' }]
    const plan = buildImport(rows.slice(1), mapping, [], groups, [], TODAY)
    expect(plan.newGroups.map((g) => g.name)).toEqual(['Thursday Girls'])
    expect(plan.people[0]?.groupId).toBe('g-existing')
  })

  it('stamps firstSeen as today', () => {
    const plan = buildImport(rows.slice(1), mapping, [], [], [], TODAY)
    expect(plan.people.every((p) => p.firstSeen === TODAY)).toBe(true)
  })
})

describe('buildImport', () => {
  it('skips a row with no name at all', () => {
    const plan = buildImport([['', 'x@y.com']], ['name', 'email'], [], [], [], TODAY)
    expect(plan.added).toBe(0)
    expect(plan.skipped).toBe(1)
  })

  it('skips a duplicate inside the same file', () => {
    const plan = buildImport(
      [['Ada Lovelace'], ['ada  lovelace']],
      ['name'],
      [],
      [],
      [],
      TODAY,
    )
    expect(plan.added).toBe(1)
    expect(plan.skipped).toBe(1)
  })

  it('splits tags on commas, semicolons and pipes', () => {
    const plan = buildImport([['Ada', 'Serves; Student|Leader']], ['name', 'tags'], [], [], [], TODAY)
    expect(plan.people[0]?.tags).toEqual(['Serves', 'Student', 'Leader'])
    expect(plan.newTags).toEqual(['Serves', 'Student', 'Leader'])
  })

  it('does not re-add a tag that already exists', () => {
    const plan = buildImport([['Ada', 'Serves']], ['name', 'tags'], [], [], ['serves'], TODAY)
    expect(plan.newTags).toEqual([])
    expect(plan.people[0]?.tags).toEqual(['Serves'])
  })

  it('leaves an unreadable birthday empty rather than guessing', () => {
    const plan = buildImport([['Ada', 'sometime in July']], ['name', 'birthday'], [], [], [], TODAY)
    expect(plan.people[0]?.birthday).toBe('')
  })

  it('ignores columns mapped to skip', () => {
    const plan = buildImport([['Ada', 'secret']], ['name', 'skip'], [], [], [], TODAY)
    expect(plan.people[0]?.notes).toBe('')
    expect(plan.people[0]?.name).toBe('Ada')
  })

  it('collapses runs of whitespace in a name', () => {
    const plan = buildImport([['  Ada   Lovelace  ']], ['name'], [], [], [], TODAY)
    expect(plan.people[0]?.name).toBe('Ada Lovelace')
  })

  it('handles a tab separated file end to end', () => {
    const tsv = 'Name\tMobile\nAda Lovelace\t555-0100'
    const rows = parseCsv(tsv)
    const plan = buildImport(rows.slice(1), guessMapping(rows[0] ?? []), [], [], [], TODAY)
    expect(plan.people[0]?.name).toBe('Ada Lovelace')
    expect(plan.people[0]?.phone).toBe('555-0100')
  })
})

/**
 * A Jotform export: one row per submission, so regulars repeat. This is the case
 * that matters for bringing years of history into a fresh device.
 */
const JOTFORM = [
  'Submission Date,First Name,Last Name,Email',
  '2026-08-05 19:04:11,Ada,Lovelace,ada@example.com',
  '2026-08-05 19:06:02,Alan,Turing,alan@example.com',
  '2026-08-12 19:02:55,Ada,Lovelace,ada@example.com',
  '2026-08-19 19:10:31,Ada,Lovelace,ada@example.com',
  '2026-08-19 19:11:02,Grace,Hopper,grace@example.com',
  '',
].join('\n')

describe('a Jotform style export with a submission date', () => {
  const rows = parseCsv(JOTFORM)
  const mapping = guessMapping(rows[0] ?? [])

  it('recognises the submission date column', () => {
    expect(mapping).toEqual(['date', 'first', 'last', 'email'])
  })

  it('creates each person once, however many times they submitted', () => {
    const plan = buildImport(rows.slice(1), mapping, [], [], [], TODAY)
    expect(plan.people.map((p) => p.name).sort()).toEqual([
      'Ada Lovelace',
      'Alan Turing',
      'Grace Hopper',
    ])
  })

  it('keeps every submission as attendance, including the repeats', () => {
    const plan = buildImport(rows.slice(1), mapping, [], [], [], TODAY)
    expect(plan.attendance).toHaveLength(5)
    expect(plan.attendance.filter((a) => a.name === 'Ada Lovelace')).toHaveLength(3)
  })

  it('finds the distinct gathering dates, oldest first', () => {
    const plan = buildImport(rows.slice(1), mapping, [], [], [], TODAY)
    expect(plan.dates).toEqual(['2026-08-05', '2026-08-12', '2026-08-19'])
  })

  it('sets firstSeen to their earliest visit, not today', () => {
    const plan = buildImport(rows.slice(1), mapping, [], [], [], TODAY)
    const ada = plan.people.find((p) => p.name === 'Ada Lovelace')
    expect(ada?.firstSeen).toBe('2026-08-05')
    const grace = plan.people.find((p) => p.name === 'Grace Hopper')
    expect(grace?.firstSeen).toBe('2026-08-19')
  })

  it('still records attendance for someone already on the roster', () => {
    const plan = buildImport(rows.slice(1), mapping, existing(['Ada Lovelace']), [], [], TODAY)
    expect(plan.people.map((p) => p.name).sort()).toEqual(['Alan Turing', 'Grace Hopper'])
    expect(plan.attendance.filter((a) => a.name === 'Ada Lovelace')).toHaveLength(3)
  })

  it('falls back to today when a row has no readable date', () => {
    const plan = buildImport([['not a date', 'Zoe', 'Zed', '']], mapping, [], [], [], TODAY)
    expect(plan.people[0]?.firstSeen).toBe(TODAY)
    expect(plan.attendance).toEqual([])
  })

  it('collects no attendance at all when no date column is mapped', () => {
    const plan = buildImport(rows.slice(1), ['skip', 'first', 'last', 'email'], [], [], [], TODAY)
    expect(plan.attendance).toEqual([])
    expect(plan.dates).toEqual([])
  })
})
