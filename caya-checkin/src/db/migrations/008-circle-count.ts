import type { LooseState, Migration } from './index'

/**
 * Schema 8 records how many circles actually meet on a night.
 *
 * Nothing is inferred. 0 means "one circle per standing group", which is
 * exactly what every existing tablet was already doing, so an upgrade changes
 * no arrangement until somebody deliberately picks a number.
 *
 * The standing groups are untouched by this. They are the crew — who sits with
 * whom week after week — and the circle count is only how many rooms those
 * crews are folded into tonight.
 */
export const migration008: Migration = {
  to: 8,
  describe: 'Record how many small-group circles meet',
  run: (state: LooseState): LooseState => {
    const settings = (state['settings'] ?? {}) as Record<string, unknown>
    return {
      ...state,
      settings: {
        ...settings,
        circleCount: typeof settings['circleCount'] === 'number' ? settings['circleCount'] : 0,
      },
    }
  },
}
