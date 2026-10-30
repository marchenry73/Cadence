import type { LooseState, Migration } from './index'

/**
 * Schema 10 replaces the circle count with the leaders who are away tonight.
 *
 * `circleCount` was a bare number of circles. What actually decides the shape
 * of a night is which leaders are in the building, so that is recorded instead,
 * against a date so it clears itself the following week.
 *
 * Nothing is lost by dropping the old value: it only ever said how many rooms
 * to fold the groups into for ONE evening, and every existing tablet had it at
 * 0, meaning "one per group" — exactly what an empty away list now means.
 */
export const migration010: Migration = {
  to: 10,
  describe: 'Record which leaders are away tonight',
  run: (state: LooseState): LooseState => {
    const settings = { ...((state['settings'] ?? {}) as Record<string, unknown>) }
    delete settings['circleCount']

    const existing = settings['awayTonight'] as { date?: unknown; groupIds?: unknown } | undefined
    const valid =
      existing &&
      typeof existing.date === 'string' &&
      Array.isArray(existing.groupIds) &&
      existing.groupIds.every((g) => typeof g === 'string')

    settings['awayTonight'] = valid ? existing : { date: '', groupIds: [] }
    return { ...state, settings }
  },
}
