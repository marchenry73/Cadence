import type { LooseState, Migration } from './index'

/**
 * Schema 7 marks the people who lead the ministry.
 *
 * Everybody starts false. There is no way to infer this from attendance or from
 * a name, and a wrong guess would quietly stop somebody being followed up — the
 * exact failure the follow-up queue exists to prevent.
 */
export const migration007: Migration = {
  to: 7,
  describe: 'Record who leads the ministry',
  run: (state: LooseState): LooseState => {
    const people = Array.isArray(state['people']) ? state['people'] : []
    return {
      ...state,
      people: people.map((raw) => {
        const person = (raw ?? {}) as Record<string, unknown>
        return {
          ...person,
          ministryLeader: person['ministryLeader'] === true,
        }
      }),
    }
  },
}
