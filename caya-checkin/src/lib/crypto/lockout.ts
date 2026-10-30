/**
 * Failed-passcode counting that survives leaving the sign-in screen.
 *
 * The five-attempt lockout used to live in React state on the sign-in
 * component. Tapping "Back to check-in" and returning unmounted the component
 * and reset the counter, so the limit was five attempts per visit and there was
 * no limit on visits — and a reload did the same thing. On a tablet that sits
 * unattended on a table all evening, that is the whole protection gone.
 *
 * Kept in localStorage rather than sessionStorage deliberately: a lockout that
 * a reload clears is not a lockout.
 */

const KEY = 'caya.signinAttempts'

export const MAX_ATTEMPTS = 5
export const LOCKOUT_MS = 60_000

interface Record_ {
  /** Consecutive failures since the last success, per leader id. */
  failures: Record<string, number>
  /** Epoch ms until which that leader is locked out, per leader id. */
  until: Record<string, number>
}

const EMPTY: Record_ = { failures: {}, until: {} }

function read(): Record_ {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return EMPTY
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return EMPTY
    const obj = parsed as Partial<Record_>
    return {
      failures: typeof obj.failures === 'object' && obj.failures !== null ? obj.failures : {},
      until: typeof obj.until === 'object' && obj.until !== null ? obj.until : {},
    }
  } catch {
    // Storage disabled or corrupt. Falling back to no record is the same
    // behaviour as before this file existed, which is acceptable; throwing here
    // would lock every leader out of their own app.
    return EMPTY
  }
}

function write(value: Record_): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(value))
  } catch {
    // Nothing to do. The in-memory count still applies for this visit.
  }
}

/** Milliseconds remaining on this leader's lockout, or 0 if they may try. */
export function lockedFor(leaderId: string, now: number = Date.now()): number {
  const until = read().until[leaderId] ?? 0
  return Math.max(0, until - now)
}

/** How many consecutive failures stand against this leader. */
export function failureCount(leaderId: string): number {
  return read().failures[leaderId] ?? 0
}

/**
 * Record a wrong passcode. Returns the lockout in milliseconds that this
 * failure triggered, or 0 if they still have tries left.
 */
export function recordFailure(leaderId: string, now: number = Date.now()): number {
  const state = read()
  const count = (state.failures[leaderId] ?? 0) + 1

  if (count >= MAX_ATTEMPTS) {
    write({
      failures: { ...state.failures, [leaderId]: 0 },
      until: { ...state.until, [leaderId]: now + LOCKOUT_MS },
    })
    return LOCKOUT_MS
  }

  write({ ...state, failures: { ...state.failures, [leaderId]: count } })
  return 0
}

/** A correct passcode clears both the count and any expired lockout. */
export function recordSuccess(leaderId: string): void {
  const state = read()
  const failures = { ...state.failures }
  const until = { ...state.until }
  delete failures[leaderId]
  delete until[leaderId]
  write({ failures, until })
}
