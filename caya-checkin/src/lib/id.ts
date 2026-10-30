const ALPHABET = '23456789abcdefghijkmnpqrstuvwxyz'

/**
 * A short random id. Ambiguous characters are left out so an id stays readable
 * if it ever has to be read aloud or typed. 12 chars of a 32 char alphabet is
 * 60 bits, which is far beyond collision range for a roster of hundreds.
 */
export function newId(length = 12): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (const byte of bytes) {
    out += ALPHABET[byte % ALPHABET.length]
  }
  return out
}

/**
 * An idempotency key for a check-in. Derived from the person and the date so a
 * replayed or double-tapped submission collapses onto the same key.
 */
export function checkInOp(personId: string, date: string): string {
  return `${date}:${personId}`
}
