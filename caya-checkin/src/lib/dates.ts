import type { ISODate } from '../store/types'

/** Today in the device's own timezone, as an ISODate. */
export function todayISO(now: Date = new Date()): ISODate {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Parses an ISODate as local midnight, never UTC, so no date ever shifts by a day. */
export function parseISO(date: ISODate): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
}

export function daysBetween(from: ISODate, to: ISODate): number {
  const ms = parseISO(to).getTime() - parseISO(from).getTime()
  return Math.round(ms / 86_400_000)
}

export function addDays(date: ISODate, days: number): ISODate {
  const d = parseISO(date)
  d.setDate(d.getDate() + days)
  return todayISO(d)
}

/**
 * Accepts the shapes a real spreadsheet contains and returns "MM-DD" or
 * "YYYY-MM-DD". Anything it cannot read confidently becomes "" rather than a
 * wrong date, because a wrong birthday is worse than a missing one.
 */
export function normaliseBirthday(raw: string): string {
  const value = raw.trim()
  if (!value) return ''

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value)
  if (iso) {
    const [, y, m, d] = iso
    if (!validMonthDay(Number(m), Number(d))) return ''
    return `${y}-${pad(m)}-${pad(d)}`
  }

  const mmdd = /^(\d{1,2})-(\d{1,2})$/.exec(value)
  if (mmdd) {
    const [, m, d] = mmdd
    if (!validMonthDay(Number(m), Number(d))) return ''
    return `${pad(m)}-${pad(d)}`
  }

  const slashed = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(value)
  if (slashed) {
    const [, m, d, y] = slashed
    if (!validMonthDay(Number(m), Number(d))) return ''
    const year = (y ?? '').length === 2 ? `19${y}` : y
    return `${year}-${pad(m)}-${pad(d)}`
  }

  const slashedNoYear = /^(\d{1,2})\/(\d{1,2})$/.exec(value)
  if (slashedNoYear) {
    const [, m, d] = slashedNoYear
    if (!validMonthDay(Number(m), Number(d))) return ''
    return `${pad(m)}-${pad(d)}`
  }

  return ''
}

function pad(value: string | undefined): string {
  return String(value ?? '').padStart(2, '0')
}

function validMonthDay(month: number, day: number): boolean {
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false
  if (month < 1 || month > 12) return false
  if (day < 1 || day > 31) return false
  return true
}

/** The "MM-DD" part of a birthday in either supported shape. */
export function birthdayMonthDay(birthday: string): string {
  if (!birthday) return ''
  return birthday.length === 5 ? birthday : birthday.slice(5)
}

/**
 * True when a birthday falls in the next 7 days, today included. Wraps across
 * the end of the year, so 12-30 is "this week" on 01-02.
 */
export function birthdayWithinWeek(birthday: string, today: ISODate): boolean {
  const md = birthdayMonthDay(birthday)
  if (!md) return false
  for (let offset = 0; offset < 7; offset++) {
    if (birthdayMonthDay(addDays(today, offset)) === md) return true
  }
  return false
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function dayName(date: ISODate): string {
  return DAY_NAMES[parseISO(date).getDay()] ?? ''
}

/** "Wednesday, 31 August" — what a person reads at the door, not a machine. */
export function longDate(date: ISODate): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(parseISO(date))
}

/**
 * Reads the date out of a submission timestamp.
 *
 * Jotform writes things like "2026-08-26 19:05:12" or "08/26/2026 19:05:12", and
 * a spreadsheet re-save can drop the time entirely. Only the date matters here,
 * because a gathering is a day. Anything unreadable returns "" rather than a
 * guess, so a bad row is skipped instead of inventing a gathering.
 */
export function parseAttendanceDate(raw: string): ISODate {
  const value = raw.trim()
  if (!value) return ''

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value)
  if (iso) {
    const [, y, m, d] = iso
    const month = Number(m)
    const day = Number(d)
    if (month < 1 || month > 12 || day < 1 || day > 31) return ''
    return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }

  // US ordering, which is what Jotform exports by default.
  const slashed = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(value)
  if (slashed) {
    const [, m, d, y] = slashed
    const month = Number(m)
    const day = Number(d)
    if (month < 1 || month > 12 || day < 1 || day > 31) return ''
    return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }

  return ''
}

/**
 * A date a volunteer reads at a glance: 2026-09-09 becomes "Sep 9".
 *
 * Used wherever a figure is attributed to specific nights — "Sep 9 against
 * Sep 2" — because a percentage nobody can trace back to two real Wednesdays
 * is a percentage nobody can check.
 */
export function shortDate(date: ISODate): string {
  return parseISO(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
