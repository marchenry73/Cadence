import { describe, expect, it } from 'vitest'
import {
  PBKDF2_ITERATIONS,
  constantTimeEquals,
  derivePin,
  fromBase64,
  makePin,
  randomSalt,
  toBase64,
  verifyPin,
} from './pin'

/**
 * The leader passcode.
 *
 * Rewritten after the 2026-10-21 disk restore. The standing rule for this app
 * is that a passcode is never stored in plain text, and these are what hold
 * that rule up — along with the things that make the stored form worth
 * anything: a salt per leader, a work factor, and a comparison that does not
 * leak how much of a guess was right.
 *
 * Slow by design. PBKDF2 at 210,000 iterations takes a moment, and a test
 * suite that quietly dropped the iteration count to run faster would be
 * testing a weaker thing than the app ships.
 */

describe('base64 round trip', () => {
  it('survives the trip', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 255])
    expect([...fromBase64(toBase64(bytes))]).toEqual([...bytes])
  })

  it('handles an empty value without throwing', () => {
    expect([...fromBase64(toBase64(new Uint8Array()))]).toEqual([])
  })
})

describe('the salt', () => {
  it('is different every time', () => {
    // A shared salt means one precomputed table breaks every leader at once.
    const salts = new Set(Array.from({ length: 20 }, () => randomSalt()))
    expect(salts.size).toBe(20)
  })

  it('is long enough to be worth having', () => {
    expect(fromBase64(randomSalt()).length).toBeGreaterThanOrEqual(16)
  })
})

describe('deriving the stored form', () => {
  it('keeps a real work factor', () => {
    // Dropping this is the quiet way to make every stored passcode guessable.
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(200_000)
  })

  it('is deterministic for the same passcode and salt', async () => {
    const salt = randomSalt()
    expect(await derivePin('2468', salt)).toBe(await derivePin('2468', salt))
  })

  it('gives a different answer under a different salt', async () => {
    const a = await derivePin('2468', randomSalt())
    const b = await derivePin('2468', randomSalt())
    expect(a).not.toBe(b)
  })

  it('gives a different answer for a different passcode', async () => {
    const salt = randomSalt()
    expect(await derivePin('2468', salt)).not.toBe(await derivePin('2469', salt))
  })

  /**
   * The rule the whole file serves: never store a passcode in plain text.
   */
  it('never contains the passcode itself', async () => {
    const pin = '246813'
    const hash = await derivePin(pin, randomSalt())
    expect(hash).not.toContain(pin)
    expect(fromBase64(hash).length).toBeGreaterThanOrEqual(32)
  })
})

describe('comparing without leaking', () => {
  it('accepts an exact match', () => {
    expect(constantTimeEquals('abc123', 'abc123')).toBe(true)
  })

  it('rejects anything else', () => {
    expect(constantTimeEquals('abc123', 'abc124')).toBe(false)
    expect(constantTimeEquals('abc123', 'abc12')).toBe(false)
    expect(constantTimeEquals('', 'a')).toBe(false)
  })

  it('rejects a difference in the first character as surely as the last', () => {
    // Not a timing measurement — a reminder that neither returns early.
    expect(constantTimeEquals('xbc123', 'abc123')).toBe(false)
    expect(constantTimeEquals('abc12x', 'abc123')).toBe(false)
  })

  it('treats two empty strings as equal', () => {
    expect(constantTimeEquals('', '')).toBe(true)
  })
})

describe('setting and checking a passcode', () => {
  it('accepts the right passcode', async () => {
    const { pinHash, pinSalt } = await makePin('2468')
    expect(await verifyPin('2468', pinHash, pinSalt)).toBe(true)
  })

  it('rejects the wrong one', async () => {
    const { pinHash, pinSalt } = await makePin('2468')
    expect(await verifyPin('2469', pinHash, pinSalt)).toBe(false)
    expect(await verifyPin('', pinHash, pinSalt)).toBe(false)
  })

  it('gives two leaders different stored forms for the same passcode', async () => {
    const a = await makePin('2468')
    const b = await makePin('2468')
    expect(a.pinHash).not.toBe(b.pinHash)
    expect(a.pinSalt).not.toBe(b.pinSalt)
  })

  /**
   * A leader with no passcode set must not be openable by anybody who happens
   * to submit an empty one — "no passcode on file" has to mean refusal, not a
   * free pass.
   */
  it('refuses when there is nothing stored to check against', async () => {
    expect(await verifyPin('2468', '', '')).toBe(false)
    expect(await verifyPin('', '', '')).toBe(false)
  })
})
