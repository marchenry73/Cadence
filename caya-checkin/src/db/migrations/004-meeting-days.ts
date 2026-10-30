import type { LooseState, Migration } from './index'

/**
 * Schema 4 records which weekdays the group actually meets on.
 *
 * Before this, the check-in screen accepted a sign-in on any day. That is how a
 * Thursday gathering ended up in six months of Wednesday history — and because
 * streaks and "missed in a row" count back from the newest gathering, a single
 * stray date silently resets everybody's streak.
 *
 * Existing devices default to Wednesday, which is the only day this group has
 * ever met. A leader can change it or open a one-off date in Setup.
 */
export const migration004: Migration = {
  to: 4,
  describe: 'Record which weekdays the group meets on',
  run: (state: LooseState): LooseState => {
    const settings = (state['settings'] ?? {}) as Record<string, unknown>
    const days = settings['meetingDays']
    const open = settings['openDates']

    return {
      ...state,
      settings: {
        ...settings,
        meetingDays: Array.isArray(days) && days.length > 0 ? days : [3],
        openDates: Array.isArray(open) ? open : [],
      },
    }
  },
}
