import { attendedCount, currentStreak, lastSeen, missedRun, sessionsAsc } from '../../store/derive'
import { dayName } from '../../lib/dates'
import type { ISODate, Person, Session } from '../../store/types'

export interface RangeSpec {
  kind: 'last' | 'all' | 'custom'
  n?: number
  from?: string
  to?: string
}

export function sessionsInRange(sessions: readonly Session[], range: RangeSpec): Session[] {
  const asc = sessionsAsc(sessions)
  if (range.kind === 'all') return asc
  if (range.kind === 'last') return asc.slice(-(range.n ?? 8))
  return asc.filter(
    (s) => (!range.from || s.date >= range.from) && (!range.to || s.date <= range.to),
  )
}

export interface ReportTiles {
  average: number
  /** Change from the gathering before last to the last one. Null if unknowable. */
  trendPct: number | null
  /** The earlier of the two gatherings the change is measured across. */
  trendFrom: ISODate | null
  /** The later of the two. */
  trendTo: ISODate | null
  newGuests: number
  returnedPct: number | null
  /**
   * The two halves of the returned-guest fraction, kept so the screen can show
   * "42% (21 of 50)". At this group's size a bare percentage is untrustworthy:
   * 50% could be one guest out of two.
   */
  returnedOf: { returned: number; guests: number }
  distinct: number
  /** How many gatherings every figure above was computed from. */
  gatherings: number
  best: Session | null
  quietest: Session | null
  prayerCount: number
}

/**
 * The date each person was first actually present, derived from attendance
 * rather than from the `firstSeen` field.
 *
 * `firstSeen` is editable and gets set by imports, so it can name a date the
 * person never attended — which made "new guests" count people who were never
 * there. Earliest attendance cannot lie: it is either in the records or it is
 * not.
 */
export function firstAttendanceByPerson(sessions: readonly Session[]): Map<string, string> {
  const first = new Map<string, string>()
  for (const s of sessionsAsc(sessions)) {
    for (const a of s.present) {
      if (!first.has(a.p)) first.set(a.p, s.date)
    }
  }
  return first
}

function firstTimersAt(session: Session, firstAttendance?: Map<string, string>): number {
  const first = firstAttendance ?? firstAttendanceByPerson([session])
  return session.present.filter((a) => first.get(a.p) === session.date).length
}

export { firstTimersAt }

export function buildTiles(
  range: Session[],
  people: readonly Person[],
  allSessions: readonly Session[],
  prayerCount: number,
): ReportTiles {
  if (range.length === 0) {
    return {
      average: 0,
      trendPct: null,
      trendFrom: null,
      trendTo: null,
      newGuests: 0,
      returnedPct: null,
      returnedOf: { returned: 0, guests: 0 },
      distinct: 0,
      gatherings: 0,
      best: null,
      quietest: null,
      prayerCount,
    }
  }

  const counts = range.map((s) => s.present.length)
  const average = counts.reduce((a, b) => a + b, 0) / range.length

  /**
   * The change from one gathering to the next — the last two Wednesdays, and
   * nothing else.
   *
   * It used to average the second half of the range against the first, so over
   * eight gatherings it compared weeks 5-8 with weeks 1-4 and called the result
   * "the change". Nobody can check a number like that against anything they
   * remember, which is exactly why it read as nonsense: a leader who saw 25
   * people last week and 32 this week wants to be told +28%, not the drift of
   * two four-week averages.
   *
   * Always the last two gatherings on record. Today being a Wednesday or not
   * makes no difference — if tonight has not happened yet, the two most recent
   * completed Wednesdays are still the honest comparison.
   */
  let trendPct: number | null = null
  let trendFrom: ISODate | null = null
  let trendTo: ISODate | null = null
  if (range.length >= 2) {
    const asc = [...range].sort((a, b) => a.date.localeCompare(b.date))
    const latest = asc[asc.length - 1]
    const previous = asc[asc.length - 2]
    if (latest && previous) {
      const after = latest.present.length
      const before = previous.present.length
      trendFrom = previous.date
      trendTo = latest.date
      trendPct = before === 0 ? null : Math.round(((after - before) / before) * 100)
    }
  }

  // A guest is someone whose FIRST time present falls inside the range, not
  // someone whose editable firstSeen field happens to hold one of these dates.
  const firstAttendance = firstAttendanceByPerson(allSessions)
  const inRange = new Set(range.map((s) => s.date))
  const guests = people.filter((p) => {
    const first = firstAttendance.get(p.id)
    return first !== undefined && inRange.has(first)
  })
  /**
   * Guest return rate, stated precisely: of the people whose first-ever visit
   * fell inside this range, how many came to at least one more gathering after
   * it? A second attendance is by definition later than the first, so counting
   * two or more visits answers exactly that question.
   */
  const returned = guests.filter((p) => attendedCount(allSessions, p.id) >= 2).length
  const returnedPct = guests.length === 0 ? null : Math.round((returned / guests.length) * 100)

  const distinct = new Set(range.flatMap((s) => s.present.map((a) => a.p))).size

  const sortedByCount = [...range].sort(
    (a, b) => b.present.length - a.present.length || b.date.localeCompare(a.date),
  )

  /**
   * Both ends break a tie the same way: the most recent gathering wins. Taking
   * the head and the tail of one sorted list looks tidy but breaks ties in
   * opposite directions, so two nights of equal size would be reported as the
   * earliest and the latest for no reason a reader could work out.
   */
  const best = sortedByCount[0] ?? null
  const quietest =
    sortedByCount.length === 0
      ? null
      : sortedByCount.reduce((low, s) =>
          s.present.length < low.present.length ? s : low,
        )

  return {
    average,
    trendPct,
    trendFrom,
    trendTo,
    newGuests: guests.length,
    returnedPct,
    returnedOf: { returned, guests: guests.length },
    distinct,
    gatherings: range.length,
    best,
    quietest,
    prayerCount,
  }
}

export interface MonthBucket {
  month: string
  gatherings: number
  average: number
  newGuests: number
}

export function byMonth(
  range: Session[],
  _people: readonly Person[],
  firstAttendance?: Map<string, string>,
): MonthBucket[] {
  const first = firstAttendance ?? firstAttendanceByPerson(range)
  const map = new Map<string, { total: number; count: number; guests: number }>()
  for (const session of range) {
    const key = session.date.slice(0, 7)
    const bucket = map.get(key) ?? { total: 0, count: 0, guests: 0 }
    bucket.total += session.present.length
    bucket.count += 1
    bucket.guests += firstTimersAt(session, first)
    map.set(key, bucket)
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, b]) => ({
      month,
      gatherings: b.count,
      average: b.count ? b.total / b.count : 0,
      newGuests: b.guests,
    }))
}

export interface DayBucket {
  day: string
  average: number
  gatherings: number
}

export function byDayOfWeek(range: Session[]): DayBucket[] {
  const map = new Map<string, { total: number; count: number }>()
  for (const session of range) {
    const key = dayName(session.date)
    const bucket = map.get(key) ?? { total: 0, count: 0 }
    bucket.total += session.present.length
    bucket.count += 1
    map.set(key, bucket)
  }
  return [...map.entries()]
    .map(([day, b]) => ({ day, average: b.count ? b.total / b.count : 0, gatherings: b.count }))
    .sort((a, b) => b.average - a.average)
}

export interface AttendanceRow {
  person: Person
  count: number
}

export function topAttenders(
  range: Session[],
  people: readonly Person[],
  limit = 12,
): AttendanceRow[] {
  return people
    .filter((p) => !p.archived)
    .map((person) => ({
      person,
      count: range.filter((s) => s.present.some((a) => a.p === person.id)).length,
    }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || a.person.name.localeCompare(b.person.name))
    .slice(0, limit)
}

export interface StreakRow {
  person: Person
  streak: number
}

export function onARoll(people: readonly Person[], sessions: readonly Session[]): StreakRow[] {
  return people
    .filter((p) => !p.archived)
    .map((person) => ({ person, streak: currentStreak(sessions, person.id) }))
    .filter((row) => row.streak >= 2)
    .sort((a, b) => b.streak - a.streak || a.person.name.localeCompare(b.person.name))
}

export interface MissingRow {
  person: Person
  missed: number
  last: string | null
}

export function notSeenLately(
  people: readonly Person[],
  sessions: readonly Session[],
): MissingRow[] {
  return people
    .filter((p) => !p.archived)
    .map((person) => ({
      person,
      missed: missedRun(sessions, person),
      last: lastSeen(sessions, person.id),
    }))
    .filter((row) => row.missed >= 2)
    .sort((a, b) => b.missed - a.missed || a.person.name.localeCompare(b.person.name))
}

export interface GroupRow {
  name: string
  people: number
  checkIns: number
}

export function byGroup(
  range: Session[],
  people: readonly Person[],
  groups: ReadonlyArray<{ id: string; name: string }>,
): GroupRow[] {
  const rows: GroupRow[] = groups.map((group) => {
    const members = people.filter((p) => !p.archived && p.groupId === group.id)
    const ids = new Set(members.map((m) => m.id))
    const checkIns = range.reduce(
      (n, s) => n + s.present.filter((a) => ids.has(a.p)).length,
      0,
    )
    return { name: group.name, people: members.length, checkIns }
  })

  const ungrouped = people.filter((p) => !p.archived && !p.groupId)
  if (ungrouped.length > 0) {
    const ids = new Set(ungrouped.map((m) => m.id))
    rows.push({
      name: 'No small group',
      people: ungrouped.length,
      checkIns: range.reduce((n, s) => n + s.present.filter((a) => ids.has(a.p)).length, 0),
    })
  }
  return rows.sort((a, b) => b.checkIns - a.checkIns)
}
