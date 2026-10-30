import { describe, expect, it } from 'vitest'
import { isMeetingDay, meetingDaysLabel } from './meeting'
import { DEFAULT_SETTINGS } from '../store/types'
import type { Settings } from '../store/types'

const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...over })

// 2026-09-09 is a Wednesday; 2026-09-10 a Thursday; 2026-09-11 a Friday.
describe('isMeetingDay', () => {
  it('is open on a Wednesday by default', () => {
    expect(isMeetingDay('2026-09-09', settings())).toBe(true)
    expect(isMeetingDay('2026-09-02', settings())).toBe(true)
  })

  it('is closed on every other day by default', () => {
    expect(isMeetingDay('2026-09-10', settings())).toBe(false)
    expect(isMeetingDay('2026-09-11', settings())).toBe(false)
    expect(isMeetingDay('2026-09-13', settings())).toBe(false)
  })

  it('opens a one-off date a leader has added', () => {
    const s = settings({ specialDates: ['2026-09-11'] })
    expect(isMeetingDay('2026-09-11', s)).toBe(true)
    // and only that date
    expect(isMeetingDay('2026-09-10', s)).toBe(false)
  })

  it('honours a group that meets on more than one day', () => {
    const s = settings({ meetingDays: [0, 3] })
    expect(isMeetingDay('2026-09-13', s)).toBe(true) // Sunday
    expect(isMeetingDay('2026-09-09', s)).toBe(true) // Wednesday
    expect(isMeetingDay('2026-09-10', s)).toBe(false)
  })

  it('falls back to Wednesday if the list is somehow empty', () => {
    // Better than locking the door on every day of the week.
    const s = settings({ meetingDays: [] })
    expect(isMeetingDay('2026-09-09', s)).toBe(true)
    expect(isMeetingDay('2026-09-10', s)).toBe(false)
  })

  it('is not fooled by a timezone shifting the date', () => {
    // Dates are parsed at local midnight, so this stays a Wednesday everywhere.
    expect(isMeetingDay('2026-03-11', settings())).toBe(true)
  })
})

describe('meetingDaysLabel', () => {
  it('names one day', () => {
    expect(meetingDaysLabel(settings())).toBe('Wednesdays')
  })

  it('names two days readably', () => {
    expect(meetingDaysLabel(settings({ meetingDays: [0, 3] }))).toBe('Sundays and Wednesdays')
  })

  it('names three days with commas', () => {
    expect(meetingDaysLabel(settings({ meetingDays: [1, 3, 5] }))).toBe(
      'Mondays, Wednesdays and Fridays',
    )
  })
})
