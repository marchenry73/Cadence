const KEY = 'caya.openedAt'
/** The old key held only a date, which is what caused the bug below. */
const LEGACY_KEY = 'caya.openedFor'

/**
 * When the night's questions are asked, and when an answer counts.
 *
 * The first version stored only the DATE the doors were opened, and read it
 * once when the screen loaded. So opening the tablet just after midnight on a
 * Wednesday — which is what happened — answered the questions for the whole of
 * Wednesday, and at 2pm, when a leader actually arrived to set up, nothing was
 * asked. The screen had also stopped re-checking at all once it was mounted.
 *
 * Now the moment of opening is stored, and it only counts if it fell inside the
 * setup window on the same day. The window closes at 8pm: by then the night is
 * under way and a setup screen in front of the room is worse than none.
 *
 * Every function takes `now` rather than reading the clock, so the rules can be
 * tested at any hour without waiting for one.
 */

/** Before this hour an answer does not count, and nothing is asked. */
export const SETUP_OPENS_HOUR = 6
/** From this hour nothing is asked; the night has started. */
export const SETUP_CLOSES_HOUR = 20

export function inSetupWindow(now: Date): boolean {
  const hour = now.getHours()
  return hour >= SETUP_OPENS_HOUR && hour < SETUP_CLOSES_HOUR
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

/**
 * Whether the questions have already been answered for THIS evening.
 *
 * True only for an answer given today, at or after the window opened. An
 * answer at 00:30 is not an answer for the evening.
 */
export function answeredFor(now: Date, openedAt: number | null): boolean {
  if (openedAt === null) return false
  const at = new Date(openedAt)
  return sameLocalDay(at, now) && at.getHours() >= SETUP_OPENS_HOUR
}

/** Whether to put the questions in front of the leader right now. */
export function shouldAsk(
  now: Date,
  openedAt: number | null,
  { meetingToday, anyoneHere }: { meetingToday: boolean; anyoneHere: boolean },
): boolean {
  if (!meetingToday) return false
  if (!inSetupWindow(now)) return false
  // A room with people in it has plainly started, whatever the clock says.
  if (anyoneHere) return false
  return !answeredFor(now, openedAt)
}

export function readOpenedAt(): number | null {
  try {
    // The old date-only value is ignored on purpose: it cannot say when the
    // answer was given, which is the one thing that matters.
    localStorage.removeItem(LEGACY_KEY)
    const raw = localStorage.getItem(KEY)
    if (raw === null) return null
    const n = Number(raw)
    return Number.isFinite(n) ? n : null
  } catch {
    // Storage disabled. The questions are simply asked again; nothing is lost.
    return null
  }
}

export function markOpened(at: number): void {
  try {
    localStorage.setItem(KEY, String(at))
  } catch {
    // As above.
  }
}
