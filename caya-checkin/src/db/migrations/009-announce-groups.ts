import type { LooseState, Migration } from './index'

/**
 * Schema 9 records whether people are told their small group at check-in.
 *
 * True for every existing tablet, because that is exactly what the app did
 * before the setting existed. An upgrade must not quietly stop announcing
 * groups on a night when the groups are actually meeting.
 */
export const migration009: Migration = {
  to: 9,
  describe: 'Record whether to announce small groups at check-in',
  run: (state: LooseState): LooseState => {
    const settings = (state['settings'] ?? {}) as Record<string, unknown>
    return {
      ...state,
      settings: {
        ...settings,
        announceGroups:
          typeof settings['announceGroups'] === 'boolean' ? settings['announceGroups'] : true,
      },
    }
  },
}
