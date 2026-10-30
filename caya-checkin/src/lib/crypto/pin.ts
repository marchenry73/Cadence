/**
 * Passcode hashing.
 *
 * The threat model is someone picking up the tablet, so the passcode is never
 * stored, only a PBKDF2-SHA256 derivation of it with a per-leader random salt.
 * 210,000 iterations is the OWASP floor for PBKDF2-SHA256 and costs roughly a
 * fifth of a second on a cheap tablet, which nobody notices once per evening.
 */

export const PBKDF2_ITERATIONS = 210_000
const SALT_BYTES = 16
const KEY_BITS = 256

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export function fromBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function randomSalt(): string {
  const salt = new Uint8Array(SALT_BYTES)
  crypto.getRandomValues(salt)
  return toBase64(salt)
}

export async function derivePin(pin: string, saltB64: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: fromBase64(saltB64),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    key,
    KEY_BITS,
  )
  return toBase64(new Uint8Array(bits))
}

/**
 * Compares in time that does not depend on where the first difference is, so a
 * wrong passcode cannot be narrowed down by measuring how fast it was rejected.
 */
export function constantTimeEquals(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a)
  const right = new TextEncoder().encode(b)
  // Length is compared without an early return by folding it into the result.
  let diff = left.length ^ right.length
  const max = Math.max(left.length, right.length)
  for (let i = 0; i < max; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0)
  }
  return diff === 0
}

export async function makePin(pin: string): Promise<{ pinHash: string; pinSalt: string }> {
  const pinSalt = randomSalt()
  const pinHash = await derivePin(pin, pinSalt)
  return { pinHash, pinSalt }
}

export async function verifyPin(
  pin: string,
  pinHash: string,
  pinSalt: string,
): Promise<boolean> {
  if (!pinHash || !pinSalt) return false
  const candidate = await derivePin(pin, pinSalt)
  return constantTimeEquals(candidate, pinHash)
}
