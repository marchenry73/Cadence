import { DEFAULT_TEMPLATES } from '../../store/types'
import type { LooseState, Migration } from './index'

/**
 * Schema 2 adds follow-up message templates to settings.
 *
 * A device written by schema 1 has no templates at all, so it gets the default
 * three. Anything already there is left alone — a leader who has edited their
 * wording must not have it replaced by an upgrade.
 */
export const migration002: Migration = {
  to: 2,
  describe: 'Add follow-up message templates',
  run: (state: LooseState): LooseState => {
    const settings = (state['settings'] ?? {}) as Record<string, unknown>
    const existing = settings['templates']
    if (Array.isArray(existing) && existing.length > 0) return state

    return {
      ...state,
      settings: { ...settings, templates: DEFAULT_TEMPLATES },
    }
  },
}
