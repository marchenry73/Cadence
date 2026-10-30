import { describe, expect, it } from 'vitest'
import {
  addDays,
  birthdayMonthDay,
  birthdayWithinWeek,
  dayName,
  daysBetween,
  normaliseBirthday,
  parseISO,
  todayISO,
} from './dates'

describe('todayISO and parseISO', () => {
  it('formats a date with zero padding', () => {
    expect(todayISO(new Date(2026, 0, 5))).toBe('2026-01-05')
  })

  it('parses at local midnight, so a date never shifts by a day', () => {
    const d = parseISO('2026-08-31')
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(7)
    expect(d.getDate()).toBe(31)
    expect(d.getHours()).toBe(0)
  })

  it('round-trips through parse and format', () => {
    expect(todayISO(parseISO('2026-02-29'))).toBe('2026-03-01')
    expect(todayISO(parseISO('2024-02-29'))).toBe('2024-02-29')
  })
})

describe('daysBetween and addDays', () => {
  it('counts forward and backward', () => {
    expect(daysBetween('2026-08-01', '2026-08-31')).toBe(30)
    expect(daysBetween('2026-08-31', '2026-08-01')).toBe(-30)
    expect(daysBetween('2026-08-31', '2026-08-31')).toBe(0)
  })

  it('crosses a month and a year boundary', () => {
    expect(addDays('2026-08-31', 1)).toBe('2026-09-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
  })

  it('is unaffected by a daylight-saving transition', () => {
    // US DST begins 2026-03-08. A naive UTC implementation drifts by an hour here.
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08')
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09')
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2)
  })
})

describe('normaliseBirthday', () => {
  it('accepts a full ISO date', () => {
    expect(normaliseBirthday('1998-07-04')).toBe('1998-07-04')
    expect(normaliseBirthday('1998-7-4')).toBe('1998-07-04')
  })

  it('accepts a month and day only', () => {
    expect(normaliseBirthday('07-04')).toBe('07-04')
    expect(normaliseBirthday('7-4')).toBe('07-04')
  })

  it('accepts the slashed forms a spreadsheet exports', () => {
    expect(normaliseBirthday('7/4/1998')).toBe('1998-07-04')
    expect(normaliseBirthday('07/04/1998')).toBe('1998-07-04')
    expect(normaliseBirthday('7/4')).toBe('07-04')
  })

  it('expands a two digit year to the 1900s', () => {
    expect(normaliseBirthday('7/4/98')).toBe('1998-07-04')
  })

  it('trims surrounding whitespace', () => {
    expect(normaliseBirthday('  1998-07-04  ')).toBe('1998-07-04')
  })

  it('returns empty rather than a wrong date for anything it cannot read', () => {
    expect(normaliseBirthday('')).toBe('')
    expect(normaliseBirthday('n/a')).toBe('')
    expect(normaliseBirthday('July 4th')).toBe('')
    expect(normaliseBirthday('13-45')).toBe('')
    expect(normaliseBirthday('1998-13-01')).toBe('')
    expect(normaliseBirthday('1998-02-32')).toBe('')
  })
})

describe('birthdayMonthDay', () => {
  it('extracts month and day from either shape', () => {
    expect(birthdayMonthDay('1998-07-04')).toBe('07-04')
    expect(birthdayMonthDay('07-04')).toBe('07-04')
    expect(birthdayMonthDay('')).toBe('')
  })
})

describe('birthdayWithinWeek', () => {
  it('includes today and the following six days', () => {
    expect(birthdayWithinWeek('08-31', '2026-08-31')).toBe(true)
    expect(birthdayWithinWeek('09-06', '2026-08-31')).toBe(true)
  })

  it('excludes the seventh day and anything before today', () => {
    expect(birthdayWithinWeek('09-07', '2026-08-31')).toBe(false)
    expect(birthdayWithinWeek('08-30', '2026-08-31')).toBe(false)
  })

  it('wraps across the turn of the year', () => {
    expect(birthdayWithinWeek('01-02', '2026-12-30')).toBe(true)
    expect(birthdayWithinWeek('01-06', '2026-12-30')).toBe(false)
  })

  it('works from a full birthday with a year', () => {
    expect(birthdayWithinWeek('1998-08-31', '2026-08-31')).toBe(true)
  })

  it('is false when there is no birthday on file', () => {
    expect(birthdayWithinWeek('', '2026-08-31')).toBe(false)
  })
})

describe('dayName', () => {
  it('names the weekday', () => {
    expect(dayName('2026-08-31')).toBe('Monday')
    expect(dayName('2026-09-02')).toBe('Wednesday')
  })
})
