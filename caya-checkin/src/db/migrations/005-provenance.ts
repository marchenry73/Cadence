import { IMPORT_STAMP } from '../../store/types'
import type { LooseState, Migration } from './index'

/**
 * Decide whether a stored timestamp is a real observation.
 *
 * Two fingerprints mean "nobody read a clock for this":
 *
 *  - 0, which is how a check-in with no time at all was stored, and
 *  - exactly 19:05:00.000 local on the record's own date, which is the literal
 *    value the 2026 import wrote into 413 of 469 rows, and the same value the
 *    profile screen used whenever a leader ticked a past gathering.
 *
 * Getting this wrong in the safe direction costs one person's genuine 7:05pm
 * arrival being shown as unknown. Getting it wrong the other way asserts 413
 * arrival times that nobody ever witnessed.
 */
function classify(t: number, date: unknown): 'recorded' | 'imported' | 'corrected' {
  if (t <= 0) return 'imported'
  if (typeof date !== 'string') return 'recorded'

  const stamped = new Date(`${date}T00:00:00`)
  stamped.setHours(IMPORT_STAMP.hours, IMPORT_STAMP.minutes, 0, 0)
  return t === stamped.getTime() ? 'imported' : 'recorded'
}

/**
 * Schema 5 records where things came from, and separates three ideas that had
 * been sharing one list.
 *
 * Four changes, each undoing a place where the app was guessing:
 *
 *  1. Attendance gains `src`. An imported Jotform row has a date and no clock
 *     time, stored as t = 0. Every report rendered that as "7:00:00 PM" — the
 *     epoch in local time — against all 488 records, a time at which nobody
 *     checked in. Now the record says whether its time is real.
 *
 *  2. `openDates` becomes `specialDates`, and `correctionDates` is added
 *     alongside it. One list used to mean both "the group met that day" and,
 *     by implication, "a leader may edit that day". Those are different
 *     permissions and they now live in different fields, so opening a retreat
 *     for check-in no longer quietly opens six months of history for editing.
 *
 *  3. Follow-ups gain an outcome, so the next leader can see that someone
 *     already rang and what happened.
 *
 *  4. People gain a snooze date, so a leader who has just spoken to someone can
 *     stop them reappearing at the top of the queue next week.
 *
 * Nothing is dropped. A record whose time is genuinely unknown keeps its 0 and
 * gains the label that explains it.
 */
export const migration005: Migration = {
  to: 5,
  describe: 'Record where check-in times came from, and separate meeting days from editing permission',
  run: (state: LooseState): LooseState => {
    const settings = (state['settings'] ?? {}) as Record<string, unknown>

    /**
     * The old name first, then the new one, so that re-running this migration
     * over already-migrated data does not wipe the list.
     */
    const legacyOpen = settings['openDates']
    const special = settings['specialDates']
    const specialDates = Array.isArray(special)
      ? special
      : Array.isArray(legacyOpen)
        ? legacyOpen
        : []

    const corrections = settings['correctionDates']

    const sessions = Array.isArray(state['sessions']) ? state['sessions'] : []
    const migratedSessions = sessions.map((raw) => {
      const session = (raw ?? {}) as Record<string, unknown>
      const present = Array.isArray(session['present']) ? session['present'] : []
      const date = session['date']
      return {
        ...session,
        present: present.map((entry) => {
          const a = (entry ?? {}) as Record<string, unknown>
          const t = typeof a['t'] === 'number' ? a['t'] : 0
          return {
            ...a,
            t,
            src: typeof a['src'] === 'string' ? a['src'] : classify(t, date),
          }
        }),
      }
    })

    const people = Array.isArray(state['people']) ? state['people'] : []
    const migratedPeople = people.map((raw) => {
      const person = (raw ?? {}) as Record<string, unknown>
      const followups = Array.isArray(person['followups']) ? person['followups'] : []
      return {
        ...person,
        snoozedUntil: typeof person['snoozedUntil'] === 'string' ? person['snoozedUntil'] : '',
        followups: followups.map((entry) => {
          const f = (entry ?? {}) as Record<string, unknown>
          return {
            ...f,
            outcome: typeof f['outcome'] === 'string' ? f['outcome'] : '',
          }
        }),
      }
    })

    const nextSettings: Record<string, unknown> = {
      ...settings,
      specialDates,
      correctionDates: Array.isArray(corrections) ? corrections : [],
    }
    delete nextSettings['openDates']

    return {
      ...state,
      people: migratedPeople,
      sessions: migratedSessions,
      settings: nextSettings,
    }
  },
}
