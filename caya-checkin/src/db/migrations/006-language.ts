import type { LooseState, Migration } from './index'

/**
 * Schema 6 records which language each person can follow a small group in, and
 * who leads each small group.
 *
 * Everybody starts unrecorded rather than being guessed at. The whole point of
 * the field is to guarantee that a Creole-only speaker is never the one person
 * in the room who cannot follow — and a guess would break exactly that
 * guarantee while looking like it had been checked. "" keeps a person out of
 * Creole-speaking groups until a leader says what they speak.
 */
export const migration006: Migration = {
  to: 6,
  describe: 'Record which language each person speaks, for small groups',
  run: (state: LooseState): LooseState => {
    const people = Array.isArray(state['people']) ? state['people'] : []
    const settings = (state['settings'] ?? {}) as Record<string, unknown>
    const groups = Array.isArray(settings['groups']) ? settings['groups'] : []

    return {
      ...state,
      people: people.map((raw) => {
        const person = (raw ?? {}) as Record<string, unknown>
        return {
          ...person,
          language: typeof person['language'] === 'string' ? person['language'] : '',
        }
      }),
      settings: {
        ...settings,
        groups: groups.map((raw) => {
          const group = (raw ?? {}) as Record<string, unknown>
          return {
            ...group,
            leaderId: typeof group['leaderId'] === 'string' ? group['leaderId'] : '',
          }
        }),
      },
    }
  },
}
