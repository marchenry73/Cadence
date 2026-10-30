import { SCHEMA_VERSION } from '../../store/types'
import { migration002 } from './002-templates'
import { migration003 } from './003-capitalise-names'
import { migration004 } from './004-meeting-days'
import { migration005 } from './005-provenance'
import { migration006 } from './006-language'
import { migration007 } from './007-ministry-leaders'
import { migration008 } from './008-circle-count'
import { migration009 } from './009-announce-groups'
import { migration010 } from './010-away-tonight'
import type { StoreState } from '../../store/types'

/**
 * A migration takes the whole store as it was written by an older version and
 * returns it in the shape the next version expects.
 *
 * `to` is the schemaVersion the migration produces. The runner applies every
 * migration whose `to` is greater than the data's current version, in order.
 * Every future schema change adds an entry here plus a test that runs the old
 * shape through it.
 */
export interface Migration {
  to: number
  describe: string
  run: (state: LooseState) => LooseState
}

/** Old data is, by definition, not the current type. */
export type LooseState = Record<string, unknown>

export const MIGRATIONS: Migration[] = [migration002, migration003, migration004, migration005, migration006, migration007, migration008, migration009, migration010]

export function migrate(raw: LooseState): { state: StoreState; applied: string[] } {
  const from = typeof raw['schemaVersion'] === 'number' ? raw['schemaVersion'] : 0
  if (from > SCHEMA_VERSION) {
    throw new Error(
      `This backup was made by a newer version of the app (schema ${from}, this app reads ${SCHEMA_VERSION}). Update the app before restoring it.`,
    )
  }

  let state = raw
  const applied: string[] = []
  for (const migration of MIGRATIONS.slice().sort((a, b) => a.to - b.to)) {
    if (migration.to > from) {
      state = migration.run(state)
      applied.push(migration.describe)
    }
  }

  // Stamp the version in both places it lives. settings.schemaVersion is what a
  // downloaded backup reports, so letting it drift would produce a file claiming
  // to be an older shape than it actually is.
  state['schemaVersion'] = SCHEMA_VERSION
  const settings = (state['settings'] ?? {}) as Record<string, unknown>
  state['settings'] = { ...settings, schemaVersion: SCHEMA_VERSION }

  return { state: state as unknown as StoreState, applied }
}
