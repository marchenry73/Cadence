import { parseISO } from './dates'
import type { ISODate, Settings } from '../store/types'

/**
 * Whether the check-in screen should accept sign-ins on a given date.
 *
 * The group meets on Wednesdays. Letting people sign in on any other day is how
 * a Thursday gathering appeared in six months of history that only ever had
 * Wednesday ones, and a stray date quietly breaks every streak and every
 * "missed in a row" figure that counts back from the newest gathering.
 *
 * So other days are closed by default — but closed, not impossible. A leader can
 * open a specific date for a special event, because the group really does meet
 * outside Wednesdays sometimes and an app that refuses to record a real
 * gathering is worse than one that allows a stray tap.
 */
export function isMeetingDay(date: ISODate, settings: Settings): boolean {
  if (settings.specialDates.includes(date)) return true
  const days = settings.meetingDays.length > 0 ? settings.meetingDays : [3]
  return days.includes(parseISO(date).getDay())
}

const DAY_NAMES = [
  'Sundays',
  'Mondays',
  'Tuesdays',
  'Wednesdays',
  'Thursdays',
  'Fridays',
  'Saturdays',
]

/** "Wednesdays", or "Wednesdays and Sundays" — for telling someone why it is closed. */
export function meetingDaysLabel(settings: Settings): string {
  const days = (settings.meetingDays.length > 0 ? settings.meetingDays : [3])
    .slice()
    .sort((a, b) => a - b)
    .map((d) => DAY_NAMES[d] ?? '')
    .filter(Boolean)

  if (days.length === 0) return 'Wednesdays'
  if (days.length === 1) return days[0] ?? 'Wednesdays'
  return days.slice(0, -1).join(', ') + ' and ' + days[days.length - 1]
}

/**
 * Whether a leader may change who was recorded present on a given date.
 *
 * Deliberately NOT the same question as "did the group meet that day". Leader
 * access used to imply write access to all six months of history, so any
 * mis-tap on a roster row silently rewrote the past — and attendance history is
 * the one thing in this app that cannot be reconstructed from anywhere else.
 *
 * A date is read-only until someone opens it by name in Setup, and opening one
 * says nothing about whether it was a gathering.
 */
export function canEditAttendance(date: ISODate, settings: Settings): boolean {
  return settings.correctionDates.includes(date)
}

/**
 * The gatherings that statistics are allowed to count.
 *
 * A legitimate gathering is a session held on a day the group actually meets,
 * or on a date a leader opened as a special event. Anything else is a stray
 * check-in, and counting one is how a single accidental Thursday reset every
 * streak in the roster to zero.
 *
 * Kept here, next to the rule that decides whether check-in opens, so the two
 * can never drift apart.
 */
export function eligibleSessions<T extends { date: ISODate }>(
  sessions: readonly T[],
  settings: Settings,
): T[] {
  return sessions.filter((s) => isMeetingDay(s.date, settings))
}

/** Sessions recorded on a date the group does not meet. Shown in Data Health. */
export function straySessions<T extends { date: ISODate }>(
  sessions: readonly T[],
  settings: Settings,
): T[] {
  return sessions.filter((s) => !isMeetingDay(s.date, settings))
}

export const WEEKDAYS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
]
