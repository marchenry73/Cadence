import { describe, expect, it } from 'vitest'
import { rejectsTheSignIn } from './api'
import { FRESH_MEMORY, isStranded } from './engine'
import type { SyncMemory } from './engine'

/**
 * The two ways a leader ended up looking at an app with nobody in it.
 *
 * Both were silent, and silence is what made them dangerous: the app reported
 * that everything was fine while showing an empty ministry, which reads as "the
 * records are gone" to the person holding the tablet. Neither had a test, and
 * neither could have been caught by looking at the screen afterwards, because
 * an empty screen is exactly what a brand new tablet shows.
 */

describe('what is allowed to throw away a sign-in', () => {
  /**
   * The original code discarded the session on ANY non-OK reply. A bad minute
   * at the server, or a rate limit, therefore signed the leader out of their
   * own ministry — and because this app's local copy can be empty, signing out
   * is indistinguishable from losing everything.
   */
  it('keeps the sign-in when the server is merely having trouble', () => {
    for (const status of [500, 502, 503, 504, 429, 408]) {
      expect(rejectsTheSignIn(status, { error: 'server_error' }), `status ${status}`).toBe(false)
    }
  })

  it('keeps the sign-in when a 400 arrives with no explanation', () => {
    // Ambiguous. Guessing "signed out" here is the expensive way to be wrong.
    expect(rejectsTheSignIn(400, {})).toBe(false)
  })

  it('gives up only when the server says this sign-in is not acceptable', () => {
    expect(rejectsTheSignIn(400, { error: 'invalid_grant' })).toBe(true)
    expect(rejectsTheSignIn(401, { error_description: 'Refresh Token has expired' })).toBe(true)
    expect(rejectsTheSignIn(400, { msg: 'Invalid Refresh Token: Already Used' })).toBe(true)
    expect(rejectsTheSignIn(403, { message: 'refresh token revoked' })).toBe(true)
  })

  /**
   * Supabase rotates refresh tokens, so two tabs waking at once produce one
   * winner and one "already used". That is a race, not a verdict — but it IS a
   * definitive rejection of the token that was sent, so the rule reports true
   * and the caller is the half that has to check storage for the newer session
   * before acting on it. This test pins the division of labour.
   */
  it('treats a spent token as rejected, leaving the race for the caller to notice', () => {
    expect(rejectsTheSignIn(400, { error_description: 'Already Used' })).toBe(true)
  })
})

describe('a device that holds nothing but thinks it is up to date', () => {
  const caughtUp: SyncMemory = { cursor: 42, shadow: {}, pending: {}, initialised: true }
  const empty = { people: 0, checkins: 0 }
  const some = { people: 197, checkins: 538 }

  it('is recognised as stranded, so it reads everything again', () => {
    expect(isStranded(caughtUp, empty)).toBe(true)
  })

  it('is not stranded once it actually holds people', () => {
    expect(isStranded(caughtUp, some)).toBe(false)
  })

  it('is not stranded when it holds check-ins but no people', () => {
    // Impossible in practice, but it still has data, so it must not be wiped.
    expect(isStranded(caughtUp, { people: 0, checkins: 3 })).toBe(false)
  })

  /**
   * The guard that matters most. A tablet with unsent check-ins is behind, not
   * stranded; starting again would fetch a clean copy and take tonight's
   * attendance with it.
   */
  it('never calls a device stranded while it has work waiting to be sent', () => {
    const waiting: SyncMemory = {
      ...caughtUp,
      pending: { 'person/abc': { json: '{"name":"Marie"}', at: 1 } },
    }
    expect(isStranded(waiting, empty)).toBe(false)
  })

  it('leaves a first connection alone, which has its own path', () => {
    expect(isStranded(FRESH_MEMORY, empty)).toBe(false)
    expect(isStranded({ ...caughtUp, initialised: false }, empty)).toBe(false)
  })

  it('leaves alone a device that has genuinely never seen a record', () => {
    // cursor 0 with an empty ministry online: nothing to download, nothing wrong.
    expect(isStranded({ ...caughtUp, cursor: 0 }, empty)).toBe(false)
  })
})
