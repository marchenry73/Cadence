import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { KEEP_DAYS, listSnapshots, readSnapshot, takeSnapshot } from './snapshots'
import { DEFAULT_SETTINGS, SCHEMA_VERSION } from '../store/types'
import type { StoreState } from '../store/types'

function stateWith(peopleCount: number): StoreState {
  return {
    people: Array.from({ length: peopleCount }, (_, i) => ({
      id: 'p' + i,
      name: 'Person ' + i,
      preferred: '',
      phone: '',
      email: '',
      birthday: '',
      school: '',
      groupId: '',
      language: '',
      ministryLeader: false,
      tags: [],
      notes: '',
      firstSeen: '2026-01-01',
      archived: false,
      followups: [],
      snoozedUntil: '',
    })),
    sessions: [],
    prayers: [],
    leaders: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}

beforeEach(async () => {
  await db.open()
  await db.snapshots.clear()
})

describe('rolling snapshots', () => {
  it('keeps one snapshot per day, overwriting the same day', async () => {
    await takeSnapshot(stateWith(1), '2026-08-31')
    await takeSnapshot(stateWith(5), '2026-08-31')

    const list = await listSnapshots()
    expect(list).toHaveLength(1)
    expect(list[0]?.people).toBe(5)
  })

  it('keeps at most seven days and drops the oldest', async () => {
    for (let day = 1; day <= 10; day++) {
      await takeSnapshot(stateWith(day), `2026-08-${String(day).padStart(2, '0')}`)
    }

    const list = await listSnapshots()
    expect(list).toHaveLength(KEEP_DAYS)
    expect(list[0]?.date).toBe('2026-08-10')
    expect(list[list.length - 1]?.date).toBe('2026-08-04')
  })

  it('lists newest first', async () => {
    await takeSnapshot(stateWith(1), '2026-08-01')
    await takeSnapshot(stateWith(2), '2026-08-03')
    await takeSnapshot(stateWith(3), '2026-08-02')

    expect((await listSnapshots()).map((s) => s.date)).toEqual([
      '2026-08-03',
      '2026-08-02',
      '2026-08-01',
    ])
  })

  it('can be read back as a restorable payload', async () => {
    await takeSnapshot(stateWith(3), '2026-08-31')
    const payload = await readSnapshot('2026-08-31')
    expect(payload).not.toBeNull()
    const parsed = JSON.parse(payload ?? '{}') as { people: unknown[]; schemaVersion: number }
    expect(parsed.people).toHaveLength(3)
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION)
  })

  it('returns null for a day with no snapshot', async () => {
    expect(await readSnapshot('1999-01-01')).toBeNull()
  })

  it('lists a corrupt snapshot rather than hiding it', async () => {
    await db.snapshots.put({ date: '2026-08-31', at: Date.now(), payload: 'not json' })
    const list = await listSnapshots()
    expect(list).toHaveLength(1)
    expect(list[0]?.people).toBe(0)
  })
})
