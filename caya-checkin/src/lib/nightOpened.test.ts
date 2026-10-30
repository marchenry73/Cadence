import { describe, expect, it } from 'vitest'
import { answeredFor, inSetupWindow, shouldAsk } from './nightOpened'

/** A Wednesday, local time. */
const at = (hour: number, minute = 0, day = 16): Date => new Date(2026, 8, day, hour, minute)
const wednesday = { meetingToday: true, anyoneHere: false }

describe('the exact thing that went wrong', () => {
  it('still asks at 2pm when the tablet was opened just after midnight', () => {
    /**
     * March: "It asked me at midnight, but it didn't ask me at 2pm." The old
     * code stored only the date, so the 00:30 answer covered all of Wednesday.
     */
    const openedJustAfterMidnight = at(0, 30).getTime()
    expect(shouldAsk(at(14), openedJustAfterMidnight, wednesday)).toBe(true)
  })

  it('does not ask at midnight at all', () => {
    expect(shouldAsk(at(0, 30), null, wednesday)).toBe(false)
  })
})

describe('the setup window', () => {
  it('asks during the afternoon', () => {
    expect(shouldAsk(at(14), null, wednesday)).toBe(true)
  })

  it('asks right up to 8pm', () => {
    expect(shouldAsk(at(19, 59), null, wednesday)).toBe(true)
  })

  it('stops asking at 8pm', () => {
    expect(shouldAsk(at(20, 0), null, wednesday)).toBe(false)
    expect(shouldAsk(at(22, 0), null, wednesday)).toBe(false)
  })

  it('opens at 6am', () => {
    expect(inSetupWindow(at(5, 59))).toBe(false)
    expect(inSetupWindow(at(6, 0))).toBe(true)
  })
})

describe('an answer, once given', () => {
  it('stops the question for the rest of the evening', () => {
    const answeredAt = at(15).getTime()
    expect(shouldAsk(at(15, 1), answeredAt, wednesday)).toBe(false)
    expect(shouldAsk(at(19, 30), answeredAt, wednesday)).toBe(false)
  })

  it('counts a morning answer', () => {
    expect(answeredFor(at(14), at(9).getTime())).toBe(true)
  })

  it('does not carry over to next week', () => {
    const lastWednesday = new Date(2026, 8, 9, 15).getTime()
    expect(shouldAsk(at(14), lastWednesday, wednesday)).toBe(true)
  })

  it('does not carry over from the day before', () => {
    const tuesdayEvening = new Date(2026, 8, 15, 18).getTime()
    expect(shouldAsk(at(14), tuesdayEvening, wednesday)).toBe(true)
  })
})

describe('when not to ask at all', () => {
  it('never on a day the group does not meet', () => {
    expect(shouldAsk(at(14), null, { meetingToday: false, anyoneHere: false })).toBe(false)
  })

  it('never once somebody has checked in', () => {
    // A setup screen in front of a queue is worse than no setup screen.
    expect(shouldAsk(at(14), null, { meetingToday: true, anyoneHere: true })).toBe(false)
  })
})
