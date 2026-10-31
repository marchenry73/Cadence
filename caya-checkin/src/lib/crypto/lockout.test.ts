import { beforeEach, describe, expect, it } from 'vitest'
import { LOCKOUT_MS, MAX_ATTEMPTS, failureCount, lockedFor, recordFailure, recordSuccess } from './lockout'

/**
 * The five-attempt lockout on the leader passcode.
 *
 * Rewritten after the 2026-10-21 disk restore. The bug this file exists for is
 * worth restating, because it is invisible from the screen: the counter used to
 * live in React state on the sign-in component, so tapping "Back to check-in"
 * and returning reset it. Five attempts per visit, unlimited visits — on a
 * tablet that sits on a table unattended all evening, no protection at all.
 *
 * Every test therefore pokes the thing that has to survive: storage.
 */

beforeEach(() => {
  localStorage.clear()
})

describe('counting failures', () => {
  it('starts at nothing', () => {
    expect(failureCount('leader1')).toBe(0)
    expect(lockedFor('leader1')).toBe(0)
  })

  it('counts each failure', () => {
    recordFailure('leader1')
    recordFailure('leader1')
    expect(failureCount('leader1')).toBe(2)
  })

  it('counts each leader separately', () => {
    // One leader fumbling their passcode must not lock out the next person.
    recordFailure('leader1')
    recordFailure('leader1')
    expect(failureCount('leader2')).toBe(0)
  })

  it('forgets the failures once somebody gets in', () => {
    recordFailure('leader1')
    recordSuccess('leader1')
    expect(failureCount('leader1')).toBe(0)
    expect(lockedFor('leader1')).toBe(0)
  })
})

describe('the lockout itself', () => {
  const now = 1_700_000_000_000

  it('does not lock before the limit', () => {
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) recordFailure('leader1', now)
    expect(lockedFor('leader1', now)).toBe(0)
  })

  it('locks on the last allowed attempt', () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) recordFailure('leader1', now)
    expect(lockedFor('leader1', now)).toBe(LOCKOUT_MS)
  })

  it('counts down as time passes', () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) recordFailure('leader1', now)
    expect(lockedFor('leader1', now + 20_000)).toBe(LOCKOUT_MS - 20_000)
  })

  it('lets them try again once it expires', () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) recordFailure('leader1', now)
    expect(lockedFor('leader1', now + LOCKOUT_MS + 1)).toBe(0)
  })

  /**
   * The whole point of the file. Nothing here may be cleared by leaving the
   * screen, reloading, or closing the lid: the record has to be read back out
   * of storage, not held in a component.
   */
  it('survives a reload', () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) recordFailure('leader1', now)
    const stored = localStorage.getItem('caya.signinAttempts')
    expect(stored).toBeTruthy()
    expect(stored).toContain('leader1')
    // A reload is a fresh read of the same storage.
    expect(lockedFor('leader1', now)).toBe(LOCKOUT_MS)
  })

  it('is cleared by a correct passcode, not by waiting it out silently', () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) recordFailure('leader1', now)
    recordSuccess('leader1')
    expect(lockedFor('leader1', now)).toBe(0)
  })
})

describe('when storage misbehaves', () => {
  it('treats corrupt storage as no record rather than throwing', () => {
    // Throwing here would lock every leader out of their own app.
    localStorage.setItem('caya.signinAttempts', 'not json at all')
    expect(() => failureCount('leader1')).not.toThrow()
    expect(failureCount('leader1')).toBe(0)
  })

  it('ignores a record of the wrong shape', () => {
    localStorage.setItem('caya.signinAttempts', JSON.stringify({ failures: 'nope', until: 5 }))
    expect(failureCount('leader1')).toBe(0)
    expect(lockedFor('leader1')).toBe(0)
  })
})
