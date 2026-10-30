import { lastSeen, sessionsAsc } from '../../store/derive'
import type { ISODate, Person, Session } from '../../store/types'

/**
 * Who is already checked in for a date. Everything on the check-in screen keys
 * off this, so nobody is ever offered a button that would double-count them.
 */
export function presentIds(sessions: readonly Session[], date: ISODate): Set<string> {
  const session = sessions.find((s) => s.date === date)
  return new Set(session?.present.map((a) => a.p) ?? [])
}

function firstName(person: Person): string {
  return person.preferred.trim() || (person.name.trim().split(/\s+/)[0] ?? person.name)
}

export { firstName }

/**
 * The "tap your name" grid: everyone who came to any of the last four gatherings,
 * is not already in tonight, and is not the remembered person. Capped at twelve
 * so the grid stays thumb-sized rather than becoming a directory.
 */
export function quickGrid(
  people: readonly Person[],
  sessions: readonly Session[],
  today: ISODate,
  rememberedId: string | null,
  limit = 12,
): Person[] {
  const recent = sessionsAsc(sessions)
    .filter((s) => s.date !== today)
    .slice(-4)
  const here = presentIds(sessions, today)

  const scored = people
    .filter((p) => !p.archived && !here.has(p.id) && p.id !== rememberedId)
    .map((person) => {
      const attended = recent.filter((s) => s.present.some((a) => a.p === person.id)).length
      const seen = lastSeen(recent, person.id) ?? ''
      return { person, attended, seen }
    })
    .filter((entry) => entry.attended > 0)

  scored.sort(
    (a, b) =>
      b.attended - a.attended ||
      b.seen.localeCompare(a.seen) ||
      a.person.name.localeCompare(b.person.name),
  )

  return scored.slice(0, limit).map((entry) => entry.person)
}

/**
 * Finding somebody by name when the typing is not perfect.
 *
 * The first version matched only the START of a word, so "herne" found nobody
 * even though Harold Vital-Herne was standing right there, and a single wrong
 * letter found nobody at all. Nothing is filtered out for being an imperfect
 * match any more — matches are RANKED, and the closest kind comes first:
 *
 *   0  a word starts with what was typed     "beau"       -> Beaunissant
 *   1  the name contains it anywhere         "herne"      -> Vital-Herne
 *   2  a word is a letter or two away        "beaunisant" -> Beaunissant
 *
 * Accents and hyphens are ignored throughout. A door tablet's keyboard rarely
 * produces them and many of this roster's names carry them, so "desir" has to
 * find "Désir" and "jean francois" has to find "Jean-Francois".
 */

/** Lower case, no accents, no punctuation — the form everything compares in. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * How many single-letter changes turn one word into the other, giving up as
 * soon as it passes `max` so a long roster stays instant.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const current: number[] = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      const value = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      )
      current[j] = value
      if (value < best) best = value
    }
    if (best > max) return max + 1
    previous = current
  }
  return previous[b.length] ?? max + 1
}

/**
 * How wrong a word may be and still count. Nothing is forgiven in a very short
 * word: at two or three letters, one slip turns a real name into a different
 * real name.
 */
function allowedSlips(part: string): number {
  if (part.length >= 7) return 2
  if (part.length >= 4) return 1
  return 0
}

export const NO_MATCH = 99

/** How well one typed part matches a person. Lower is better. */
export function tierFor(person: Person, part: string): number {
  if (!part) return 0
  const words = fold(person.name).split(' ').filter(Boolean)
  const preferred = fold(person.preferred)
  if (preferred) words.push(...preferred.split(' ').filter(Boolean))

  if (words.some((word) => word.startsWith(part))) return 0
  if (words.join(' ').includes(part)) return 1

  const slips = allowedSlips(part)
  if (slips > 0 && words.some((word) => editDistance(word, part, slips) <= slips)) return 2
  return NO_MATCH
}

export interface ScoredPerson {
  person: Person
  /** 0 starts with, 1 contains, 2 close spelling. Lower comes first. */
  tier: number
}

/**
 * Matching across the split first/last name boxes.
 *
 * A typed part that matches nothing at all rules the person out; otherwise the
 * two tiers add up, so somebody matched exactly on both parts comes above
 * somebody who needed a correction on one of them.
 */
export function matchNamePartsScored(
  people: readonly Person[],
  first: string,
  last: string,
  limit = 6,
): ScoredPerson[] {
  const f = fold(first)
  const l = fold(last)
  if (!f && !l) return []

  const out: ScoredPerson[] = []
  for (const person of people) {
    if (person.archived) continue
    const a = tierFor(person, f)
    if (a === NO_MATCH) continue
    const b = tierFor(person, l)
    if (b === NO_MATCH) continue
    out.push({ person, tier: a + b })
  }

  return out
    .sort((x, y) => x.tier - y.tier || x.person.name.localeCompare(y.person.name))
    .slice(0, limit)
}

export function matchNameParts(
  people: readonly Person[],
  first: string,
  last: string,
  limit = 6,
): Person[] {
  return matchNamePartsScored(people, first, last, limit).map((s) => s.person)
}

/** The same ranking for a single search box. */
export function matchName(people: readonly Person[], query: string, limit = 6): Person[] {
  const q = fold(query)
  if (!q) return []
  return people
    .filter((person) => !person.archived)
    .map((person) => ({ person, tier: tierFor(person, q) }))
    .filter((s) => s.tier !== NO_MATCH)
    .sort((x, y) => x.tier - y.tier || x.person.name.localeCompare(y.person.name))
    .slice(0, limit)
    .map((s) => s.person)
}

/**
 * Most recently seen first, but never across ranks: a close-spelling guess must
 * not jump above somebody whose name actually starts with what was typed,
 * however recently they came.
 */
export function sortByRecencyWithinTier(
  scored: readonly ScoredPerson[],
  sessions: readonly Session[],
): Person[] {
  return [...scored]
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier
      const aSeen = lastSeen(sessions, a.person.id) ?? ''
      const bSeen = lastSeen(sessions, b.person.id) ?? ''
      return bSeen.localeCompare(aSeen) || a.person.name.localeCompare(b.person.name)
    })
    .map((s) => s.person)
}

/** Most recently seen first, so the people most likely to be at the door lead. */
export function sortByRecency(people: readonly Person[], sessions: readonly Session[]): Person[] {
  return [...people].sort((a, b) => {
    const aSeen = lastSeen(sessions, a.id) ?? ''
    const bSeen = lastSeen(sessions, b.id) ?? ''
    return bSeen.localeCompare(aSeen) || a.name.localeCompare(b.name)
  })
}

export function initials(person: Person): string {
  const parts = person.name.trim().split(/\s+/)
  const first = parts[0]?.[0] ?? ''
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : ''
  return (first + last).toUpperCase()
}
