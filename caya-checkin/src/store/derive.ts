import { birthdayWithinWeek, daysBetween, todayISO } from '../lib/dates'
import type { ISODate, Person, Session } from './types'

export type Status = 'new' | 'gone' | 'drifting' | 'regular' | 'occasional' | 'contact'

/**
 * Two caches that turn this file from quadratic into something a tablet can run.
 *
 * Measured at 500 people and 10,000 check-ins, the follow-up queue took nearly
 * seven seconds and a single roster render took three and a half — because every
 * derived value walks every session, and each walk rebuilt a Set of who was
 * present from scratch. Roughly a quarter of a million Sets for one screen.
 *
 * WeakMaps keyed on the objects themselves are safe here precisely because the
 * reducer never mutates: any change to a session or to the session list produces
 * a new object, which misses the cache and recomputes. A stale entry cannot
 * outlive the data it describes, and entries are collected when the state is.
 */
const attendedCache = new WeakMap<Session, Set<string>>()
const ascCache = new WeakMap<readonly Session[], Session[]>()

/** All sessions oldest first. Every other derived value reads this order. */
export function sessionsAsc(sessions: readonly Session[]): Session[] {
  const cached = ascCache.get(sessions)
  if (cached) return cached
  const sorted = [...sessions].sort((a, b) => a.date.localeCompare(b.date))
  ascCache.set(sessions, sorted)
  return sorted
}

function attendedSet(session: Session): Set<string> {
  const cached = attendedCache.get(session)
  if (cached) return cached
  const set = new Set(session.present.map((a) => a.p))
  attendedCache.set(session, set)
  return set
}

export function attendedCount(sessions: readonly Session[], pid: string): number {
  return sessions.reduce((n, s) => (attendedSet(s).has(pid) ? n + 1 : n), 0)
}

export function lastSeen(sessions: readonly Session[], pid: string): ISODate | null {
  const asc = sessionsAsc(sessions)
  for (let i = asc.length - 1; i >= 0; i--) {
    const session = asc[i]
    if (session && attendedSet(session).has(pid)) return session.date
  }
  return null
}

/**
 * The date of someone's first recorded check-in, or null if they have never been.
 *
 * This is a fact derived from attendance. `person.firstSeen` is a field a leader
 * can type into, and a bulk import stamps it with the day of the import — so the
 * two disagree for everybody who was imported, and the field is the one that
 * lies.
 */
export function firstAttendance(sessions: readonly Session[], pid: string): ISODate | null {
  for (const session of sessionsAsc(sessions)) {
    if (attendedSet(session).has(pid)) return session.date
  }
  return null
}

/**
 * The earliest date we have any evidence this person was part of the group.
 *
 * Two signals, and each is only ever "no later than this", so the earlier one
 * wins:
 *
 *  - their first recorded check-in, which is hard evidence they were here;
 *  - person.firstSeen, which a leader can set deliberately ("been here before")
 *    and which therefore carries real information a bare attendance log cannot.
 *
 * Taking whichever is earlier gets every case right. A bulk import stamps
 * firstSeen with the day of the import, so attendance corrects it. A leader
 * marking a long-time member whose early years predate the records corrects it
 * the other way. Trusting either one alone gets one of those two backwards.
 */
export function joinedOn(sessions: readonly Session[], person: Person): ISODate {
  const began = firstAttendance(sessions, person.id)
  if (began === null) return person.firstSeen
  return began < person.firstSeen ? began : person.firstSeen
}

/**
 * Consecutive sessions missed since the person was last present.
 *
 * Sessions held before someone joined are not counted against them. Without that
 * guard a person who joined last week would be marked "gone" on their second
 * visit purely because the group met forty times before they existed.
 *
 * Clamping to the raw firstSeen field was how an import broke the follow-up
 * queue: stamped with the day of the import, it made every earlier session
 * ineligible and reported 0 missed for people who had not been since March, so
 * they vanished from "haven't seen them lately" exactly when they needed calling.
 */
export function missedRun(sessions: readonly Session[], person: Person): number {
  const eligible = sessionsAsc(sessions).filter((s) => s.date >= joinedOn(sessions, person))
  let run = 0
  for (let i = eligible.length - 1; i >= 0; i--) {
    const session = eligible[i]
    if (!session) continue
    if (attendedSet(session).has(person.id)) break
    run++
  }
  return run
}

/**
 * Consecutive gatherings attended, counting back from the most recent one.
 *
 * Someone who was at the last three but missed the one before has a streak of
 * three. Someone who was not at the most recent gathering has a streak of zero,
 * however faithful they were before it — that is what "current" means.
 */
export function currentStreak(sessions: readonly Session[], pid: string): number {
  const asc = sessionsAsc(sessions)
  let streak = 0
  for (let i = asc.length - 1; i >= 0; i--) {
    const session = asc[i]
    if (!session) continue
    if (!attendedSet(session).has(pid)) break
    streak++
  }
  return streak
}

/**
 * The longest unbroken run of gatherings this person ever attended.
 *
 * Worth showing next to the current streak because the two answer different
 * questions. A current streak of 0 next to a longest of 14 says someone
 * faithful has just stopped, which is the single most useful thing a leader can
 * know. Current streak alone makes them look the same as someone who never came.
 */
export function longestStreak(sessions: readonly Session[], pid: string): number {
  let best = 0
  let run = 0
  for (const session of sessionsAsc(sessions)) {
    if (attendedSet(session).has(pid)) {
      run++
      if (run > best) best = run
    } else {
      run = 0
    }
  }
  return best
}

export interface AttendanceRate {
  attended: number
  of: number
  /** 0 to 1. Zero when `of` is zero, rather than NaN. */
  fraction: number
}

/**
 * How many of the last n gatherings this person attended, keeping the
 * denominator rather than throwing it away.
 *
 * "5 of the last 6" tells a leader something. "83%" hides whether that was five
 * gatherings out of six or ten out of twelve, and at this group's size the
 * difference decides whether the number means anything at all.
 *
 * Gatherings held before the person joined are excluded from both halves, so a
 * newcomer with perfect attendance reads 2 of 2 rather than 2 of 6.
 */
export function attendanceRate(
  sessions: readonly Session[],
  person: Person,
  n = 6,
): AttendanceRate {
  const joined = joinedOn(sessions, person)
  const recent = sessionsAsc(sessions)
    .filter((s) => s.date >= joined)
    .slice(-n)
  const attended = recent.reduce((c, s) => (attendedSet(s).has(person.id) ? c + 1 : c), 0)
  return {
    attended,
    of: recent.length,
    fraction: recent.length === 0 ? 0 : attended / recent.length,
  }
}

/**
 * The fraction of the last n gatherings this person attended. The denominator is
 * how many gatherings actually happened, so a young roster is not punished for
 * the group having met fewer than n times.
 */
export function recentRate(sessions: readonly Session[], pid: string, n = 6): number {
  const recent = sessionsAsc(sessions).slice(-n)
  if (recent.length === 0) return 0
  const attended = recent.reduce((count, s) => (attendedSet(s).has(pid) ? count + 1 : count), 0)
  return attended / recent.length
}

/**
 * How often this person comes when they are coming at all, expressed as the
 * typical number of gatherings between visits.
 *
 * 1 means most weeks. 2 means roughly every other week. 4 means about monthly.
 *
 * This exists because a fixed "missed 2 in a row" threshold is only correct for
 * weekly attenders. Applied to someone who has cheerfully come every other week
 * for six months, it flags them as drifting on the very week they are expected
 * to be absent — and a follow-up list that cries wolf about healthy people is
 * one leaders stop reading.
 */
export function typicalGap(sessions: readonly Session[], person: Person): number {
  const asc = sessionsAsc(sessions)
  const attendedAt = asc
    .map((s, i) => (attendedSet(s).has(person.id) ? i : -1))
    .filter((i) => i >= 0)
  if (attendedAt.length === 0) return 1

  /**
   * Measured only across the stretch they were actually turning up — first
   * visit to last visit — and deliberately NOT up to today.
   *
   * Dividing every gathering since they joined by every visit they made
   * conflates two completely different people: one who has cheerfully come
   * every other week for six months, and one who came once in January and was
   * never seen again. Both score "one visit in three", so the second would be
   * granted a fortnightly attender's patience and quietly wait out the year
   * without ever reaching the follow-up list.
   *
   * Counting only the active stretch gives the January visitor a span of a
   * single gathering and a gap of 1, so every week since counts against them,
   * while the fortnightly attender still keeps their wider margin.
   */
  const first = attendedAt[0] ?? 0
  const last = attendedAt[attendedAt.length - 1] ?? 0
  const span = last - first + 1
  const gap = Math.round(span / attendedAt.length)

  // Below 1 is meaningless; above 4 would let someone vanish for a whole season
  // before anybody was told.
  return Math.min(4, Math.max(1, gap))
}

/**
 * The thresholds at which someone counts as drifting or as having stopped,
 * scaled to how often they normally come. Exposed so the UI can explain itself
 * rather than asserting a verdict.
 */
export function driftThresholds(
  sessions: readonly Session[],
  person: Person,
): { drifting: number; gone: number } {
  const gap = typicalGap(sessions, person)
  return {
    // Two of their own cycles missed, never fewer than two gatherings.
    drifting: Math.max(2, gap * 2),
    // Three cycles, never fewer than four gatherings.
    gone: Math.max(4, gap * 3),
  }
}

/** First match wins, exactly in this order. */
export function statusOf(
  sessions: readonly Session[],
  person: Person,
  today: ISODate = todayISO(),
): Status {
  const attended = attendedCount(sessions, person.id)

  /**
   * Never walked through the door. They are a name on a list — a contact — and
   * calling them "missing" tells a leader someone stopped coming who never
   * started. An imported directory is full of these.
   */
  if (firstAttendance(sessions, person.id) === null) return 'contact'

  // Recently arrived. Keying this on the firstSeen field alone meant an import
  // re-labelled the entire roster "new"; keying it on attendance alone would
  // ignore a leader marking someone as having been here for years.
  if (daysBetween(joinedOn(sessions, person), today) <= 21 && attended <= 2) return 'new'

  const missed = missedRun(sessions, person)
  const limit = driftThresholds(sessions, person)
  if (missed >= limit.gone) return 'gone'
  if (missed >= limit.drifting) return 'drifting'

  if (attendanceRate(sessions, person, 6).fraction >= 0.6) return 'regular'
  return 'occasional'
}

export type QueueSection = 'Reach out first' | 'Checking in' | 'Birthdays this week'

/**
 * Why this person is on the list. The UI must never show "needs attention"
 * without one of these, so the type makes the reason mandatory rather than
 * optional.
 */
export type QueueReason =
  | 'first-visit'
  | 'visited-once'
  | 'stopped-coming'
  | 'attendance-dropped'
  | 'missing-recently'
  | 'birthday'

export interface QueueEntry {
  person: Person
  priority: 0 | 1 | 2 | 3
  section: QueueSection
  kind: QueueReason
  /** Plain language, with the dates and counts a leader needs to act. */
  reason: string
  /** The numbers behind the sentence, so the UI can show its working. */
  detail: { missed: number; attended: number; of: number }
}

/** "3 gatherings", but "1 gathering". Small thing; it is read by volunteers. */
function gatherings(n: number): string {
  return n === 1 ? '1 gathering' : `${n} gatherings`
}

function pct(fraction: number): string {
  return `${Math.round(fraction * 100)}%`
}

/**
 * A materially worse recent pattern than this person's own earlier one.
 *
 * Returns null unless there is enough history either side to compare — with
 * four gatherings of data, "dropped from 100% to 50%" means they missed one
 * week, and putting that in front of a leader as a concern is noise.
 *
 * Deliberately measured against the person's own past, not against the group
 * average. Someone who has always come fortnightly has not declined.
 */
export function attendanceDrop(
  sessions: readonly Session[],
  person: Person,
): { before: number; after: number } | null {
  const joined = joinedOn(sessions, person)
  const since = sessionsAsc(sessions).filter((s) => s.date >= joined)
  // Six on each side: enough that one missed week cannot swing the verdict.
  if (since.length < 12) return null

  const half = Math.floor(since.length / 2)
  const earlier = since.slice(0, half)
  const later = since.slice(half)

  const rate = (list: Session[]): number =>
    list.length === 0 ? 0 : list.filter((s) => attendedSet(s).has(person.id)).length / list.length

  const before = rate(earlier)
  const after = rate(later)

  // Only a real fall from a real habit. Someone who came 20% of the time and
  // now comes 10% has not changed in any way a leader can act on.
  if (before < 0.5) return null
  if (after >= before * 0.6) return null

  return { before, after }
}

function lastFollowupAt(person: Person): number | null {
  if (person.followups.length === 0) return null
  return person.followups.reduce((latest, f) => Math.max(latest, f.at), 0)
}

function daysSinceLastFollowup(person: Person, now: number): number | null {
  const at = lastFollowupAt(person)
  if (at === null) return null
  return Math.floor((now - at) / 86_400_000)
}

/**
 * One entry per matching rule, so a person can legitimately appear twice: once
 * because they have drifted and once because it is their birthday. Sorted by
 * priority, then name. Archived people never appear.
 */
export function followupQueue(
  people: readonly Person[],
  sessions: readonly Session[],
  today: ISODate = todayISO(),
  now: number = Date.now(),
): QueueEntry[] {
  const entries: QueueEntry[] = []

  /**
   * Anybody who was at the most recent gathering is left off the attendance
   * rules entirely.
   *
   * You saw them on Wednesday. A list that tells a leader to chase somebody they
   * spoke to two days ago is a list they stop trusting, and it was burying the
   * people who genuinely have not been seen. This applies to brand-new guests
   * too: a first-timer who came again last week has already come back, which is
   * the outcome the follow-up was for.
   *
   * Birthdays are deliberately exempt below — being at a gathering is not a
   * reason to skip someone's birthday.
   */
  const asc = sessionsAsc(sessions)
  const lastGathering = asc[asc.length - 1]
  const seenAtLastGathering = new Set((lastGathering?.present ?? []).map((a) => a.p))

  for (const person of people) {
    if (person.archived) continue

    /**
     * Somebody who has never been to a single gathering is a contact, not a
     * guest to welcome or a regular who has drifted. Importing a church
     * directory otherwise puts a hundred strangers at the top of the queue as
     * "new", drowning the few people who actually came last week. statusOf
     * returns 'contact' for them, and none of the three rules below match it.
     *
     * Birthdays are deliberately unaffected below — a birthday is a fact about
     * a person, not about their attendance.
     */
    const status = statusOf(sessions, person, today)
    const sinceFollowup = daysSinceLastFollowup(person, now)
    const seen = lastSeen(sessions, person.id)
    const missed = missedRun(sessions, person)
    const rate = attendanceRate(sessions, person, 6)
    const detail = { missed, attended: rate.attended, of: rate.of }
    const attended = attendedCount(sessions, person.id)

    /**
     * A leader who has just spoken to someone can silence them for a while.
     * Without this the only way to clear the queue is to stop reading it.
     * Birthdays ignore the snooze — it is a different kind of prompt.
     */
    const snoozed = person.snoozedUntil !== '' && today <= person.snoozedUntil
    /**
     * Ministry leaders are not chased. A volunteer reading this list should not
     * be ringing the person who runs the ministry to ask why they missed a
     * Wednesday — they were most likely away doing something for it. Their
     * birthday still appears below, because a birthday is not chasing.
     */
    const leads = person.ministryLeader
    const seenAtLast = seenAtLastGathering.has(person.id)

    if (!snoozed && !leads && !seenAtLast && status === 'new' && sinceFollowup === null) {
      const began = firstAttendance(sessions, person.id)
      const onceAndGone = attended === 1 && missed >= 1
      entries.push({
        person,
        priority: 0,
        section: 'Reach out first',
        kind: onceAndGone ? 'visited-once' : 'first-visit',
        reason: onceAndGone
          ? `Came once on ${began} and has missed ${gatherings(missed)} since. Nobody has been in touch.`
          : `First came ${began}. Nobody has been in touch yet.`,
        detail,
      })
    }

    if (!snoozed && !leads && !seenAtLast && status === 'gone' && (sinceFollowup === null || sinceFollowup >= 45)) {
      entries.push({
        person,
        priority: 1,
        section: 'Reach out first',
        kind: 'stopped-coming',
        reason: `Missed the last ${gatherings(missed)}. Last here ${seen}.`,
        detail,
      })
    }

    if (!snoozed && !leads && !seenAtLast && status === 'drifting' && (sinceFollowup === null || sinceFollowup >= 21)) {
      const gap = typicalGap(sessions, person)
      entries.push({
        person,
        priority: 2,
        section: 'Checking in',
        kind: 'missing-recently',
        reason:
          gap === 1
            ? `Usually here every week, but has missed the last ${gatherings(missed)}.`
            : `Usually here about every ${gatherings(gap)}, and has now missed ${gatherings(missed)}.`,
        detail,
      })
    }

    /**
     * A decline that the missed-run rules cannot see: somebody still turning up
     * occasionally, so their run of absences never gets long, but at half the
     * rate they used to. Only raised where there is enough history for the
     * comparison to mean anything.
     */
    if (!snoozed && !leads && !seenAtLast && status !== 'gone' && status !== 'drifting' && status !== 'contact') {
      const drop = attendanceDrop(sessions, person)
      if (drop !== null) {
        entries.push({
          person,
          priority: 2,
          section: 'Checking in',
          kind: 'attendance-dropped',
          reason: `Attendance dropped from ${pct(drop.before)} to ${pct(drop.after)}. Last here ${seen}.`,
          detail,
        })
      }
    }

    if (birthdayWithinWeek(person.birthday, today)) {
      entries.push({
        person,
        priority: 3,
        section: 'Birthdays this week',
        kind: 'birthday',
        reason: `Birthday on ${person.birthday}.`,
        detail,
      })
    }
  }

  return entries.sort(
    (a, b) => a.priority - b.priority || a.person.name.localeCompare(b.person.name),
  )
}

export interface MissedEntry {
  person: Person
  /** Gatherings missed in a row, counting back from the most recent one. */
  missed: number
  /** The last date they were actually here, or null if never. */
  last: ISODate | null
  /** How many of the recent gatherings they made, with the denominator. */
  rate: AttendanceRate
  /** True when they have never attended at all — a directory contact. */
  neverCame: boolean
}

/**
 * Everyone who has missed at least `atLeast` gatherings in a row.
 *
 * The follow-up queue decides for a leader who is worth chasing; this answers
 * the question a leader asks out loud instead — "who has missed the last two?"
 * — and hands back the phone numbers to do something about it.
 *
 * Counted in GATHERINGS, never in days. Somebody who comes fortnightly has not
 * drifted because a fortnight passed, and a run of missed Wednesdays is the
 * only measure that means the same thing for everybody.
 *
 * Two groups are held back unless asked for, because including them is what
 * made the old list unreadable:
 *   - people who have never come at all, who are contacts rather than absentees;
 *   - ministry leaders, who are not chased for missing a week.
 */
export function missedAtLeast(
  people: readonly Person[],
  sessions: readonly Session[],
  atLeast: number,
  options: { includeNeverCame?: boolean; includeLeaders?: boolean } = {},
): MissedEntry[] {
  const minimum = Math.max(1, Math.floor(atLeast))
  return people
    .filter((person) => !person.archived)
    .filter((person) => options.includeLeaders === true || !person.ministryLeader)
    .map((person) => ({
      person,
      missed: missedRun(sessions, person),
      last: lastSeen(sessions, person.id),
      rate: attendanceRate(sessions, person, 6),
      neverCame: attendedCount(sessions, person.id) === 0,
    }))
    .filter((entry) => (options.includeNeverCame === true ? true : !entry.neverCame))
    .filter((entry) => entry.missed >= minimum)
    .sort(
      (a, b) =>
        b.missed - a.missed ||
        (a.last ?? '').localeCompare(b.last ?? '') ||
        a.person.name.localeCompare(b.person.name),
    )
}
