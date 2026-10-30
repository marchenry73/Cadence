import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { flushWrites, loadState, resetPersistForTests, scheduleWrite } from './persist'
import { DEFAULT_SETTINGS, SCHEMA_VERSION } from '../store/types'
import type { StoreState } from '../store/types'

function emptyState(): StoreState {
  return {
    people: [],
    sessions: [],
    prayers: [],
    leaders: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}

beforeEach(async () => {
  resetPersistForTests()
  await db.open()
  await Promise.all([
    db.people.clear(),
    db.sessions.clear(),
    db.prayers.clear(),
    db.leaders.clear(),
    db.meta.clear(),
    db.snapshots.clear(),
  ])
})

afterEach(() => {
  resetPersistForTests()
})

describe('loadState', () => {
  it('returns an empty store with default settings on a fresh device', async () => {
    const state = await loadState()
    expect(state.people).toEqual([])
    expect(state.sessions).toEqual([])
    expect(state.settings.group).toBe('CAYA')
    expect(state.settings.schemaVersion).toBe(SCHEMA_VERSION)
  })

  it('fills in any setting a stored object is missing', async () => {
    await db.meta.put({ key: 'settings', value: { group: 'Midweek' } })
    const state = await loadState()
    expect(state.settings.group).toBe('Midweek')
    expect(state.settings.contactMode).toBe(DEFAULT_SETTINGS.contactMode)
    expect(state.settings.askPrayer).toBe(DEFAULT_SETTINGS.askPrayer)
  })
})

describe('writing', () => {
  it('round-trips a check-in through the database', async () => {
    const state = emptyState()
    state.people.push({
      id: 'p1',
      name: 'Ada Lovelace',
      preferred: 'Ada',
      phone: '',
      email: '',
      birthday: '',
      school: '',
      groupId: '',
      language: '',
      ministryLeader: false,
      tags: [],
      notes: '',
      firstSeen: '2026-08-31',
      archived: false,
      followups: [],
      snoozedUntil: '',
    })
    state.sessions.push({
      id: 's1',
      date: '2026-08-31',
      label: '',
      note: '',
      present: [{ p: 'p1', t: 1, op: '2026-08-31:p1', by: '', src: 'recorded' }],
    })

    scheduleWrite(state)
    await flushWrites()

    const reloaded = await loadState()
    expect(reloaded.people).toHaveLength(1)
    expect(reloaded.people[0]?.name).toBe('Ada Lovelace')
    expect(reloaded.sessions[0]?.present).toHaveLength(1)
  })

  it('coalesces rapid writes so only the last one lands', async () => {
    const first = emptyState()
    first.settings.group = 'One'
    const second = emptyState()
    second.settings.group = 'Two'

    scheduleWrite(first)
    scheduleWrite(second)
    await flushWrites()

    const reloaded = await loadState()
    expect(reloaded.settings.group).toBe('Two')
  })

  it('flushing with nothing pending is harmless', async () => {
    await expect(flushWrites()).resolves.toBeUndefined()
  })

  it('records when the last save happened', async () => {
    scheduleWrite(emptyState())
    await flushWrites()
    const row = await db.meta.get('lastSaved')
    expect(typeof row?.value).toBe('number')
  })

  it('replaces rows rather than accumulating them', async () => {
    const state = emptyState()
    state.settings.tags = ['a']
    scheduleWrite(state)
    await flushWrites()

    const fewer = emptyState()
    scheduleWrite(fewer)
    await flushWrites()

    expect(await db.people.count()).toBe(0)
    const reloaded = await loadState()
    expect(reloaded.settings.tags).toEqual([])
  })
})
