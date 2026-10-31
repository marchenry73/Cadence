import { describe, expect, it } from 'vitest'
import { MIGRATIONS, migrate } from './index'
import { DEFAULT_SETTINGS, SCHEMA_VERSION } from '../../store/types'

/**
 * The runner that brings old data forward.
 *
 * Rewritten after the 2026-10-21 disk restore. This is the layer where a
 * mistake is permanent: it runs against the records a tablet has been
 * accumulating since 2026 and against any backup a leader restores, and if it
 * drops a field, nobody finds out by looking at the screen — the data is simply
 * gone the next time the app writes itself back to disk.
 *
 * So the rules under test are the runner's own promises rather than any one
 * migration's details: run everything newer than the data, in order, once, and
 * never lose what you were not asked to change.
 */

describe('the set of migrations itself', () => {
  it('has no two migrations claiming the same version', () => {
    const versions = MIGRATIONS.map((m) => m.to)
    expect(new Set(versions).size).toBe(versions.length)
  })

  it('reaches exactly the version the app expects', () => {
    // If a migration is added without bumping SCHEMA_VERSION, old data stops
    // being migrated at all and arrives in the new code in the old shape.
    const highest = Math.max(...MIGRATIONS.map((m) => m.to))
    expect(highest).toBe(SCHEMA_VERSION)
  })

  it('leaves no gap in the chain', () => {
    // A gap means data sitting at the missing version is carried forward by
    // nothing, which is how a field quietly never gets created.
    const versions = MIGRATIONS.map((m) => m.to).sort((a, b) => a - b)
    for (let i = 1; i < versions.length; i++) {
      expect(versions[i]! - versions[i - 1]!).toBe(1)
    }
  })

  it('describes each one, because the restore screen lists them to a leader', () => {
    for (const m of MIGRATIONS) expect(m.describe.trim().length).toBeGreaterThan(0)
  })
})

describe('bringing old data forward', () => {
  it('applies every migration to data with no version at all', () => {
    const { state, applied } = migrate({ people: [], sessions: [] })
    expect(applied).toHaveLength(MIGRATIONS.length)
    expect(state.settings.schemaVersion).toBe(SCHEMA_VERSION)
  })

  it('applies nothing to data already current', () => {
    const { applied } = migrate({ schemaVersion: SCHEMA_VERSION, settings: {} })
    expect(applied).toEqual([])
  })

  it('applies only what is newer than the data', () => {
    const { applied } = migrate({ schemaVersion: SCHEMA_VERSION - 1, settings: {} })
    expect(applied).toHaveLength(1)
  })

  it('runs them in order, oldest first', () => {
    // Out of order, a later migration can read a field an earlier one has not
    // created yet and quietly write a default over real data.
    const { applied } = migrate({ schemaVersion: 0, settings: {} })
    const order = MIGRATIONS.slice()
      .sort((a, b) => a.to - b.to)
      .map((m) => m.describe)
    expect(applied).toEqual(order)
  })

  /**
   * Stamped in both places. settings.schemaVersion is what a downloaded backup
   * reports about itself, so if it drifts the file claims to be an older shape
   * than it is — and restoring it later re-runs migrations over data that has
   * already had them, which is how a field gets double-converted.
   */
  it('stamps the version in both places it lives', () => {
    const { state } = migrate({ schemaVersion: 1, settings: {} })
    expect((state as unknown as Record<string, unknown>)['schemaVersion']).toBe(SCHEMA_VERSION)
    expect(state.settings.schemaVersion).toBe(SCHEMA_VERSION)
  })

  it('refuses a backup from a newer app rather than mangling it', () => {
    // Downgrading silently would drop whatever the newer version added.
    expect(() => migrate({ schemaVersion: SCHEMA_VERSION + 1 })).toThrow(/newer version/i)
  })

  /**
   * Migrations ADD fields to a person — a language, a leader flag, provenance
   * on an attendance row — so the records are not expected to come out
   * untouched. What must survive is everything that was already there: an
   * identity, a name, a date, the text of a prayer request. Losing any of
   * those is unrecoverable, because the migrated shape is what gets written
   * back over the original.
   */
  it('never loses the data it was given', () => {
    const { state } = migrate({
      schemaVersion: 1,
      people: [{ id: 'p1', name: 'Maureen Pierre', phone: '813-555-0142' }],
      sessions: [{ id: 's1', date: '2026-10-28', present: [{ p: 'p1' }] }],
      prayers: [{ id: 'r1', text: 'kept' }],
      settings: {},
    })
    expect(state.people).toHaveLength(1)
    expect(state.people[0]?.id).toBe('p1')
    expect(state.people[0]?.name).toBe('Maureen Pierre')
    expect(state.people[0]?.phone).toBe('813-555-0142')

    expect(state.sessions[0]?.date).toBe('2026-10-28')
    expect(state.sessions[0]?.present[0]?.p).toBe('p1')

    expect(state.prayers[0]?.id).toBe('r1')
    expect(state.prayers[0]?.text).toBe('kept')
  })

  it('survives data with no settings at all', () => {
    // Some of the earliest writes predate the settings object entirely.
    expect(() => migrate({ people: [] })).not.toThrow()
  })

  it('is safe to run twice, which a restore does', () => {
    const once = migrate({ schemaVersion: 0, settings: {}, people: [] })
    const twice = migrate(once.state as unknown as Record<string, unknown>)
    expect(twice.applied).toEqual([])
    expect(twice.state).toEqual(once.state)
  })
})

describe('what schema 10 did to the circle count', () => {
  it('drops the old count and records who is away instead', () => {
    const { state } = migrate({
      schemaVersion: 9,
      settings: { ...DEFAULT_SETTINGS, schemaVersion: 9, circleCount: 3 },
    })
    expect((state.settings as unknown as Record<string, unknown>)['circleCount']).toBeUndefined()
    expect(state.settings.awayTonight).toEqual({ date: '', groupIds: [] })
  })

  it('keeps an away list that is already there and valid', () => {
    const away = { date: '2026-10-28', groupIds: ['g1'] }
    const { state } = migrate({
      schemaVersion: 9,
      settings: { ...DEFAULT_SETTINGS, schemaVersion: 9, awayTonight: away },
    })
    expect(state.settings.awayTonight).toEqual(away)
  })

  it('replaces a malformed away list rather than trusting it', () => {
    const { state } = migrate({
      schemaVersion: 9,
      settings: { ...DEFAULT_SETTINGS, schemaVersion: 9, awayTonight: { date: 7, groupIds: 'g1' } },
    })
    expect(state.settings.awayTonight).toEqual({ date: '', groupIds: [] })
  })
})
