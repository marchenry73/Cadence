import { attendedCount, firstAttendance, joinedOn, longestStreak, currentStreak, missedRun, statusOf } from '../../store/derive'
import { isMeetingDay } from '../../lib/meeting'
import type { Person, Session, StoreState } from '../../store/types'

/**
 * What the database actually contains, versus what the screens show.
 *
 * This exists because of a real question nobody could answer from the app: the
 * roster read 110 when the church directory held about 153, and there was no
 * way to tell whether 43 people had been lost in an import, archived, merged
 * away, or had simply never existed. The answer turned out to be none of those
 * — but establishing that took reading the raw IndexedDB over a debug bridge,
 * which is not a thing a ministry leader can do on a Wednesday evening.
 *
 * Every count here is deliberately raw. Nothing is filtered for presentation,
 * because the entire point is to show where the screens and the storage
 * disagree.
 */

export interface PeopleHealth {
  total: number
  active: number
  archived: number
  neverAttended: number
  attendedAtLeastOnce: number
  archivedWithAttendance: Person[]
  duplicateIds: string[]
  blankNames: number
  possibleDuplicates: Array<{ key: string; people: Person[] }>
  /** Records sharing a phone or email. Families do this legitimately. */
  sharedContacts: Array<{ key: string; people: Person[] }>
}

export interface AttendanceHealth {
  totalRecords: number
  invalidPersonRefs: Array<{ date: string; personId: string }>
  duplicateKeys: Array<{ date: string; key: string }>
  importedWithoutTime: number
  recordsForArchivedPeople: number
}

export interface SessionHealth {
  total: number
  eligible: number
  unexpectedDates: Session[]
  duplicateDates: Array<{ date: string; count: number }>
  empty: Session[]
  earliest: string | null
  latest: string | null
}

export interface HealthReport {
  people: PeopleHealth
  attendance: AttendanceHealth
  sessions: SessionHealth
  /** Plain sentences, worst first. Empty means nothing needs attention. */
  warnings: string[]
}

/**
 * Strip everything but letters and lowercase, so "O'Brien", "OBrien" and
 * "o brien" collapse together. Used ONLY to propose duplicates for a human to
 * look at — never to merge anything automatically. Two people really can share
 * a name.
 */
function squash(name: string): string {
  return name.toLowerCase().replace(/[^a-z]/g, '')
}

/**
 * Short forms that a squashed comparison cannot see.
 *
 * "Mike Jones" and "Michael Jones" share no letters in the right order, so
 * spelling alone never puts them together — and this roster arrived as 182
 * spellings of about 100 people, largely because of exactly this. Each group is
 * one name; membership of the same group plus an identical surname is enough to
 * ask a human, and never enough to act on.
 */
const NICKNAMES: string[][] = [
  ['michael', 'mike', 'mikey', 'mick'],
  ['robert', 'rob', 'bob', 'bobby', 'robbie'],
  ['william', 'will', 'bill', 'billy', 'liam'],
  ['richard', 'rick', 'dick', 'richie', 'ricky'],
  ['james', 'jim', 'jimmy', 'jamie'],
  ['john', 'jon', 'johnny', 'jack'],
  ['joseph', 'joe', 'joey'],
  ['daniel', 'dan', 'danny'],
  ['christopher', 'chris', 'kit'],
  ['matthew', 'matt', 'matty'],
  ['anthony', 'tony', 'ant'],
  ['nicholas', 'nick', 'nicky'],
  ['benjamin', 'ben', 'benny'],
  ['alexander', 'alex', 'alec', 'xander'],
  ['jonathan', 'jon', 'jonny'],
  ['stephen', 'steven', 'steve', 'stevie'],
  ['thomas', 'tom', 'tommy'],
  ['edward', 'ed', 'eddie', 'ted'],
  ['charles', 'charlie', 'chuck'],
  ['andrew', 'andy', 'drew'],
  ['patrick', 'pat', 'paddy'],
  ['elizabeth', 'liz', 'beth', 'lizzie', 'eliza', 'betty'],
  ['katherine', 'catherine', 'kate', 'katie', 'kathy', 'cathy', 'kat'],
  ['margaret', 'maggie', 'meg', 'peggy'],
  ['jennifer', 'jen', 'jenny'],
  ['jessica', 'jess', 'jessie'],
  ['rebecca', 'becca', 'becky'],
  ['stephanie', 'steph', 'stephy'],
  ['samantha', 'sam', 'sammy'],
  ['alexandra', 'alex', 'lexi', 'sandra'],
  ['victoria', 'vicky', 'tori'],
  ['deborah', 'deb', 'debbie'],
  ['patricia', 'pat', 'patty', 'trish'],
  ['susan', 'sue', 'susie'],
  ['christina', 'christine', 'chris', 'tina'],
  ['danielle', 'dani', 'elle'],
  ['gabrielle', 'gabby', 'gabi'],
  ['nathaniel', 'nathan', 'nat', 'nate'],
  ['theodore', 'theo', 'ted', 'teddy'],
  ['francois', 'frank', 'francis', 'fran'],
]

/** Every short form that belongs to the same name as this one, including itself. */
function nicknameGroup(first: string): Set<string> {
  const group = NICKNAMES.find((g) => g.includes(first))
  return new Set(group ?? [first])
}

/**
 * How many single-character edits turn one string into the other.
 *
 * Only used on surnames of six letters or more, where two edits is a typo
 * rather than a different name. At 197 people this runs on a few thousand
 * pairs, which is nothing; it would need rethinking at several thousand people.
 */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (cur[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    prev = cur
  }
  return prev[b.length] ?? 0
}

function splitName(name: string): { first: string; last: string } {
  const parts = name.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return {
    first: (parts[0] ?? '').replace(/[^a-z]/g, ''),
    last: (parts.slice(1).join('') || '').replace(/[^a-z]/g, ''),
  }
}

export function buildHealthReport(state: StoreState): HealthReport {
  const { people, sessions, settings } = state

  const ids = new Set<string>()
  const duplicateIds: string[] = []
  for (const p of people) {
    if (ids.has(p.id)) duplicateIds.push(p.id)
    ids.add(p.id)
  }

  const attendedIds = new Set<string>()
  let totalRecords = 0
  let importedWithoutTime = 0
  const invalidPersonRefs: Array<{ date: string; personId: string }> = []
  const duplicateKeys: Array<{ date: string; key: string }> = []

  for (const s of sessions) {
    const seen = new Set<string>()
    for (const a of s.present) {
      totalRecords++
      attendedIds.add(a.p)
      if (a.src === 'imported' || a.t <= 0) importedWithoutTime++
      if (!ids.has(a.p)) invalidPersonRefs.push({ date: s.date, personId: a.p })
      const key = a.op || `${s.date}:${a.p}`
      if (seen.has(key)) duplicateKeys.push({ date: s.date, key })
      seen.add(key)
    }
  }

  const archived = people.filter((p) => p.archived)
  const active = people.filter((p) => !p.archived)

  /**
   * Someone archived who nonetheless has attendance is the dangerous case:
   * they are counted in every statistic and invisible on every leader screen,
   * so a person who walked through the door is silently unreachable.
   */
  const archivedWithAttendance = archived.filter((p) => attendedIds.has(p.id))

  /**
   * Two passes, because they catch different mistakes: the same name typed
   * differently, and the same person entered under a short form.
   *
   * Both only ever PROPOSE. Nothing here merges anybody: two people really can
   * be called Sarah Okafor, and quietly collapsing them would destroy one of
   * their attendance histories with no way to tell it had happened.
   */
  const byName = new Map<string, Person[]>()
  for (const p of people) {
    const key = squash(p.name)
    if (!key) continue
    const bucket = byName.get(key)
    if (bucket) bucket.push(p)
    else byName.set(key, [p])
  }

  const pairs = new Map<string, Person[]>()
  for (const [key, group] of byName) {
    if (group.length > 1) pairs.set(key, group)
  }

  /**
   * Three name shapes, each found in this roster and each invisible to the
   * others:
   *
   *  1. A short form of the first name with the same surname — Mike / Michael.
   *  2. A first name that is literally the start of a longer one — Joi Lewis
   *     beside Joilynn Lewis. No nickname table will ever contain that pair.
   *  3. A whole name that is the start of a longer whole name — Dapheline Louis
   *     beside Dapheline Louis Desir, where a two-part surname was truncated on
   *     one of the two records. This one had twelve visits split across it.
   *
   * Only ever proposals. Rule 3 in particular will also surface "Marie Jean"
   * beside "Marie Jean Baptiste", who may well be two people.
   */
  const add = (key: string, a: Person, b: Person): void => {
    const existing = pairs.get(key)
    if (existing) {
      if (!existing.includes(b)) existing.push(b)
    } else {
      pairs.set(key, [a, b])
    }
  }

  /**
   * Names are taken apart once each, not once per pair.
   *
   * This loop compares every person with every other, so anything done inside
   * it happens a hundred and twenty thousand times at a roster of 500 — and
   * splitting, squashing and building a nickname set in there took the health
   * report from a third of a second to over two, which is long enough to freeze
   * the screen. The comparisons themselves are cheap; the string work was not.
   */
  const parsed = people.map((p) => {
    const parts = splitName(p.name)
    return {
      person: p,
      first: parts.first,
      last: parts.last,
      whole: squash(p.name),
      words: p.name.trim().toLowerCase().split(/\s+/).filter(Boolean),
      aliases: parts.first ? nicknameGroup(parts.first) : new Set<string>(),
    }
  })

  for (let i = 0; i < parsed.length; i++) {
    const A = parsed[i]
    if (!A) continue
    const a = A.person
    const an = A
    const aWhole = A.whole
    const aliases = A.aliases

    for (let j = i + 1; j < parsed.length; j++) {
      const B = parsed[j]
      if (!B) continue
      const b = B.person
      const bn = B
      const bWhole = B.whole
      if (!aWhole || !bWhole || aWhole === bWhole) continue

      // 1 and 2: same surname, related or shortened first name.
      if (an.last && an.first && bn.last === an.last && bn.first !== an.first) {
        const nick = aliases.has(bn.first)
        const shorter = an.first.length <= bn.first.length ? an.first : bn.first
        const longer = an.first.length <= bn.first.length ? bn.first : an.first
        /**
         * Both ends, because a short form can be either half of the full name:
         * Joi from Joilynn is the front, Chela from Mitchela is the back. Only
         * the second of those was caught at first, and "Chela Joseph" had four
         * visits sitting apart from "Mitchela Joseph" — the same phone number on
         * both records is what gave it away.
         */
        const shortened =
          shorter.length >= 3 && (longer.startsWith(shorter) || longer.endsWith(shorter))
        if (nick || shortened) {
          add(`${an.last}:${[an.first, bn.first].sort().join('/')}`, a, b)
          continue
        }
      }

      /**
       * 2b: the same first name against a surname one or two typos away —
       * "Saint-Jean" beside "Saintjean", say. Punctuation is already stripped,
       * so this only fires on genuinely different letters, and the surname has
       * to be long enough that two edits are not most of it.
       */
      if (
        an.first &&
        an.first === bn.first &&
        an.last &&
        bn.last &&
        an.last !== bn.last &&
        Math.min(an.last.length, bn.last.length) >= 6 &&
        editDistance(an.last, bn.last) <= 2
      ) {
        add(`typo:${an.first}:${[an.last, bn.last].sort().join('/')}`, a, b)
        continue
      }

      /**
       * 3: one full name is the beginning of the other. Guarded on a word
       * boundary so "Jon Smith" does not pair with "Jonathan Smithers", and on
       * a decent length so two-letter records cannot drag in half the roster.
       */
      const [shorter, longer] = aWhole.length <= bWhole.length ? [A, B] : [B, A]
      const shortWords = shorter.words
      const longWords = longer.words
      if (
        shortWords.length >= 2 &&
        longWords.length > shortWords.length &&
        shorter.whole.length >= 8 &&
        shortWords.every((w, k) => w === longWords[k])
      ) {
        add(`prefix:${shorter.whole}`, shorter.person, longer.person)
      }
    }
  }

  /**
   * Third signal: the same phone number or email on two records.
   *
   * The weakest of the three and the most interesting, because families share a
   * number. In this roster it finds one real duplicate (a woman entered twice,
   * once under a short form of her name) and one pair of relatives who are very
   * much two people. That ratio is the whole argument against merging on a
   * signal like this automatically.
   */
  const digits = (s: string): string => s.replace(/\D/g, '')
  const byContact = new Map<string, Person[]>()
  for (const p of people) {
    const phone = digits(p.phone)
    const email = p.email.trim().toLowerCase()
    for (const handle of [phone.length >= 10 ? `tel:${phone}` : '', email ? `mail:${email}` : '']) {
      if (!handle) continue
      const bucket = byContact.get(handle)
      if (bucket) bucket.push(p)
      else byContact.set(handle, [p])
    }
  }

  const sharedContacts = [...byContact.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([key, group]) => ({ key, people: group }))

  const possibleDuplicates = [...pairs.entries()].map(([key, group]) => ({ key, people: group }))

  const dateCounts = new Map<string, number>()
  for (const s of sessions) dateCounts.set(s.date, (dateCounts.get(s.date) ?? 0) + 1)

  const dates = sessions.map((s) => s.date).sort()
  const eligible = sessions.filter((s) => isMeetingDay(s.date, settings))

  const sessionHealth: SessionHealth = {
    total: sessions.length,
    eligible: eligible.length,
    unexpectedDates: sessions.filter((s) => !isMeetingDay(s.date, settings)),
    duplicateDates: [...dateCounts.entries()]
      .filter(([, n]) => n > 1)
      .map(([date, count]) => ({ date, count })),
    empty: sessions.filter((s) => s.present.length === 0),
    earliest: dates[0] ?? null,
    latest: dates[dates.length - 1] ?? null,
  }

  const peopleHealth: PeopleHealth = {
    total: people.length,
    active: active.length,
    archived: archived.length,
    neverAttended: people.filter((p) => !attendedIds.has(p.id)).length,
    attendedAtLeastOnce: people.filter((p) => attendedIds.has(p.id)).length,
    archivedWithAttendance,
    duplicateIds,
    blankNames: people.filter((p) => p.name.trim() === '').length,
    possibleDuplicates,
    sharedContacts,
  }

  const attendanceHealth: AttendanceHealth = {
    totalRecords,
    invalidPersonRefs,
    duplicateKeys,
    importedWithoutTime,
    recordsForArchivedPeople: archivedWithAttendance.length,
  }

  return {
    people: peopleHealth,
    attendance: attendanceHealth,
    sessions: sessionHealth,
    warnings: warningsFor(peopleHealth, attendanceHealth, sessionHealth),
  }
}

/**
 * Worst first, and each one says what it means rather than only what it counted.
 * A warning nobody can act on is noise, so anything harmless stays silent.
 */
function warningsFor(
  people: PeopleHealth,
  attendance: AttendanceHealth,
  sessions: SessionHealth,
): string[] {
  const out: string[] = []

  if (people.duplicateIds.length > 0) {
    out.push(
      `${people.duplicateIds.length} people share an internal id. Their attendance is mixed together and both records will behave strangely.`,
    )
  }

  if (attendance.invalidPersonRefs.length > 0) {
    out.push(
      `${attendance.invalidPersonRefs.length} check-ins point at someone who is no longer on the roster. They are counted in attendance totals but belong to nobody.`,
    )
  }

  if (people.archivedWithAttendance.length > 0) {
    out.push(
      `${people.archivedWithAttendance.length} archived people have actually attended: ${people.archivedWithAttendance
        .map((p) => p.name)
        .join(', ')}. They count in the statistics but cannot be seen on the roster.`,
    )
  }

  if (attendance.duplicateKeys.length > 0) {
    out.push(
      `${attendance.duplicateKeys.length} gatherings recorded the same person twice on the same night.`,
    )
  }

  if (sessions.empty.length > 0) {
    out.push(
      `${sessions.empty.length} gatherings have nobody recorded at them. An empty gathering still breaks every streak that spans it.`,
    )
  }

  if (sessions.unexpectedDates.length > 0) {
    out.push(
      `${sessions.unexpectedDates.length} gatherings fall on a day the group does not meet: ${sessions.unexpectedDates
        .map((s) => s.date)
        .join(', ')}. Either open those dates as special events or correct them.`,
    )
  }

  if (sessions.duplicateDates.length > 0) {
    out.push(`${sessions.duplicateDates.length} dates have more than one gathering recorded.`)
  }

  if (people.blankNames > 0) {
    out.push(`${people.blankNames} people have no name. They cannot be found or checked in.`)
  }

  if (people.possibleDuplicates.length > 0) {
    out.push(
      `${people.possibleDuplicates.length} names look like they could be the same person entered twice. Review them before merging — two people really can share a name.`,
    )
  }

  if (people.sharedContacts.length > 0) {
    out.push(
      `${people.sharedContacts.length} phone numbers or emails appear on more than one record. Some of these are the same person entered twice; others are family sharing a number. Check each one before merging.`,
    )
  }

  if (people.neverAttended > 0) {
    out.push(
      `${people.neverAttended} people on file have never attended a gathering. That is normal for an imported directory, and it is why the roster count is lower than the directory count.`,
    )
  }

  if (attendance.importedWithoutTime > 0) {
    out.push(
      `${attendance.importedWithoutTime} check-ins were imported with a date but no clock time. Reports show these as "not recorded" rather than inventing one.`,
    )
  }

  return out
}

export interface PersonTrace {
  person: Person
  rawRecords: number
  eligibleGatherings: number
  present: number
  missed: number
  joined: string
  firstAttended: string | null
  currentStreak: number
  longestStreak: number
  missedInARow: number
  status: string
}

/**
 * Every number the app shows about one person, computed here from the raw data,
 * so a leader can hold it beside the profile screen and see whether the two
 * agree. This is the check that catches a calculation drifting, rather than
 * trusting that it has not.
 */
export function tracePerson(state: StoreState, person: Person): PersonTrace {
  const { sessions, settings } = state
  const eligible = sessions.filter((s) => isMeetingDay(s.date, settings))
  const joined = joinedOn(sessions, person)
  const since = eligible.filter((s) => s.date >= joined)
  const present = attendedCount(sessions, person.id)

  return {
    person,
    rawRecords: sessions.reduce(
      (n, s) => n + s.present.filter((a) => a.p === person.id).length,
      0,
    ),
    eligibleGatherings: since.length,
    present,
    missed: since.length - since.filter((s) => s.present.some((a) => a.p === person.id)).length,
    joined,
    firstAttended: firstAttendance(sessions, person.id),
    currentStreak: currentStreak(sessions, person.id),
    longestStreak: longestStreak(sessions, person.id),
    missedInARow: missedRun(sessions, person),
    status: statusOf(sessions, person),
  }
}
