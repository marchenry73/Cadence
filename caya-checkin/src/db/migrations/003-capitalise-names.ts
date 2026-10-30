import { titleCaseName } from '../../lib/names'
import type { LooseState, Migration } from './index'

/**
 * Schema 3 capitalises names that were typed before the app did it for us.
 *
 * Android keyboards ignore `autoCapitalize`, so names entered on a tablet went
 * in exactly as typed — "nathaniel nicolad", "wilchenda Felix", "Stephanie c".
 * The check-in screen now tidies names itself, but that only helps new entries;
 * the roster already on the device stays as it was until something fixes it.
 *
 * The same conservative rule applies as everywhere else: a word is only touched
 * when it is entirely lower case, so "DeAngelo" and "McDonald" survive. Running
 * this twice is harmless, because title-casing an already-tidy name is a no-op.
 */
export const migration003: Migration = {
  to: 3,
  describe: 'Capitalise names entered before the keyboard fix',
  run: (state: LooseState): LooseState => {
    const people = state['people']
    if (!Array.isArray(people)) return state

    return {
      ...state,
      people: (people as unknown[]).map((entry): unknown => {
        if (typeof entry !== 'object' || entry === null) return entry
        const person = entry as Record<string, unknown>
        const next: Record<string, unknown> = { ...person }

        if (typeof person['name'] === 'string') {
          next['name'] = titleCaseName(person['name'])
        }
        if (typeof person['preferred'] === 'string' && person['preferred'].trim()) {
          next['preferred'] = titleCaseName(person['preferred'])
        }
        return next
      }),
    }
  },
}
