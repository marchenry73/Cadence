import { describe, expect, it } from 'vitest'
import { FRESH_MEMORY, beginWith, detectChanges, firstChoiceFor, readEverything, syncCycle } from './engine'
import type { PullRow, PushResult, PushRow, SyncMemory, Transport } from './engine'
import { applyRemote, countOf, decompose, keyOf } from './records'
import { EMPTY_STATE, reducer } from '../store/reducer'
import type { Person, StoreState } from '../store/types'

/**
 * A stand-in for the real server with the same two rules as caya_push and
 * caya_pull in supabase/001_sync.sql: a row wins if its updated_at is at least
 * the stored one, and every accepted write takes the next sequence number.
 * Those rules are also exercised against the real database in
 * supabase/test_sync.sql; this lets the device side be tested without it.
 */
class FakeServer implements Transport {
  rows = new Map<string, PullRow>()
  seq = 0
  pushes = 0

  push(rows: PushRow[]): Promise<PushResult[]> {
    this.pushes++
    return Promise.resolve(rows.map((r) => {
      const key = `${r.kind}/${r.id}`
      const stored = this.rows.get(key)
      if (stored && r.updated_at < stored.updated_at) {
        return { ...stored, accepted: false }
      }
      this.rows.set(key, {
        kind: r.kind,
        id: r.id,
        data: r.deleted ? null : r.data,
        deleted: r.deleted,
        updated_at: r.updated_at,
        seq: ++this.seq,
        v: r.v,
      })
      return { kind: r.kind, id: r.id, accepted: true }
    }))
  }

  pull(since: number, max: number): Promise<PullRow[]> {
    return Promise.resolve([...this.rows.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq).slice(0, max))
  }
}

const offline: Transport = {
  push: () => Promise.reject(new Error('offline')),
  pull: () => Promise.reject(new Error('offline')),
}

const V = 10

interface Device {
  state: StoreState
  memory: SyncMemory
  keys: string | null
}

function device(state: StoreState = EMPTY_STATE, keys: string | null = null): Device {
  return { state, memory: FRESH_MEMORY, keys }
}

/** Connect for the first time, taking whatever the rules decide. */
async function connect(d: Device, server: FakeServer, now: number, choice?: 'download' | 'combine'): Promise<void> {
  const local = decompose(d.state, d.keys ? JSON.parse(d.keys) : null)
  const snapshot = await readEverything(server)
  const decided = firstChoiceFor(countOf(d.state), snapshot)
  const pick = decided === 'ask' ? choice : decided
  if (!pick) throw new Error('needs a choice')
  const begun = beginWith(pick, local, snapshot, now)
  d.state = applyRemote(d.state, begun.incoming)
  d.memory = begun.memory
  if (begun.remoteKeys) d.keys = begun.remoteKeys
  await sync(d, server, now)
}

async function sync(d: Device, server: Transport, now: number): Promise<{ pushed: number; incoming: number; needsUpdate: boolean }> {
  const local = decompose(d.state, d.keys ? JSON.parse(d.keys) : null)
  const result = await syncCycle(d.memory, local, server, now, V)
  d.memory = result.memory
  d.state = applyRemote(d.state, result.incoming)
  if (result.remoteKeys) d.keys = result.remoteKeys
  return { pushed: result.pushed, incoming: result.incoming.length, needsUpdate: result.needsUpdate }
}

function person(id: string, name: string, groupId = ''): Person {
  return {
    id, name, preferred: '', phone: '', email: '', birthday: '', school: '', groupId,
    language: '', ministryLeader: false, tags: [], notes: '', firstSeen: '2026-01-01',
    archived: false, followups: [], snoozedUntil: '',
  }
}

/** The tablet as it really is: people, groups, a night of check-ins. */
function tablet(): StoreState {
  let s: StoreState = {
    ...EMPTY_STATE,
    people: [person('p1', 'Ada', 'gA'), person('p2', 'Ben', 'gB')],
    settings: {
      ...EMPTY_STATE.settings,
      group: 'CAYA Bible Study',
      groups: [
        { id: 'gA', name: 'Group A', leaderId: 'p1' },
        { id: 'gB', name: 'Group B', leaderId: '' },
      ],
    },
  }
  s = reducer(s, { type: 'checkIn', personId: 'p1', date: '2026-09-16', at: 100, by: '' })
  s = reducer(s, { type: 'checkIn', personId: 'p2', date: '2026-09-16', at: 200, by: '' })
  return s
}

const checkinsOn = (s: StoreState, date: string): string[] =>
  (s.sessions.find((x) => x.date === date)?.present ?? []).map((a) => a.p).sort()

describe('the first connection cannot damage the tablet', () => {
  it('uploads everything from the tablet when the online copy is empty', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    expect([...server.rows.keys()].filter((k) => k.startsWith('person/'))).toHaveLength(2)
    expect([...server.rows.keys()].filter((k) => k.startsWith('att/'))).toHaveLength(2)
  })

  it('gives a brand-new iPad exactly what the tablet has', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)

    const ipad = device()
    await connect(ipad, server, 2000)
    expect(ipad.state.people.map((p) => p.name).sort()).toEqual(['Ada', 'Ben'])
    expect(checkinsOn(ipad.state, '2026-09-16')).toEqual(['p1', 'p2'])
    expect(ipad.state.settings.groups.map((g) => g.name)).toEqual(['Group A', 'Group B'])
    expect(ipad.state.settings.group).toBe('CAYA Bible Study')
  })

  it("never lets a new iPad's empty defaults replace the tablet's groups", async () => {
    /**
     * The failure this design exists to prevent. The iPad's default settings
     * (no groups, group name "CAYA") are NEWER than the tablet's by clock. As
     * ordinary edits they would win and wipe the ministry's groups.
     */
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 5000) // later clock than the tablet
    await sync(t, server, 6000)

    expect(t.state.settings.groups.map((g) => g.name)).toEqual(['Group A', 'Group B'])
    expect(t.state.settings.group).toBe('CAYA Bible Study')
  })

  it('asks when both devices already hold data', () => {
    expect(firstChoiceFor({ people: 5, checkins: 9 }, { people: 3, checkins: 1 })).toBe('ask')
    expect(firstChoiceFor({ people: 0, checkins: 0 }, { people: 3, checkins: 1 })).toBe('download')
    expect(firstChoiceFor({ people: 5, checkins: 9 }, { people: 0, checkins: 0 })).toBe('upload')
  })

  it('leaves nothing to send straight after a download — no echo', async () => {
    const server = new FakeServer()
    await connect(device(tablet()), server, 1000)
    const ipad = device()
    await connect(ipad, server, 2000)
    const again = await sync(ipad, server, 3000)
    expect(again.pushed).toBe(0)
    expect(again.incoming).toBe(0)
  })
})

describe('both devices at the door on the same night', () => {
  it('keeps every check-in from both devices', async () => {
    /**
     * Stored as one list per night, the second device to sync would have
     * overwritten the first one's arrivals. Each check-in is its own piece.
     */
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 1100)

    t.state = reducer(t.state, { type: 'addPerson', id: 'p3', name: 'Cal', phone: '', email: '', firstSeen: '2026-09-23' })
    t.state = reducer(t.state, { type: 'checkIn', personId: 'p1', date: '2026-09-23', at: 2000, by: '' })
    ipad.state = reducer(ipad.state, { type: 'checkIn', personId: 'p2', date: '2026-09-23', at: 2001, by: '' })

    await sync(t, server, 3000)
    await sync(ipad, server, 3001)
    await sync(t, server, 3002)

    expect(checkinsOn(t.state, '2026-09-23')).toEqual(['p1', 'p2'])
    expect(checkinsOn(ipad.state, '2026-09-23')).toEqual(['p1', 'p2'])
    expect(ipad.state.people.map((p) => p.name).sort()).toEqual(['Ada', 'Ben', 'Cal'])
  })

  it('makes one Wednesday, not two, when both devices open the same night', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 1100)
    t.state = reducer(t.state, { type: 'checkIn', personId: 'p1', date: '2026-09-23', at: 2000, by: '' })
    ipad.state = reducer(ipad.state, { type: 'checkIn', personId: 'p2', date: '2026-09-23', at: 2001, by: '' })
    await sync(t, server, 3000)
    await sync(ipad, server, 3001)
    await sync(t, server, 3002)
    expect(t.state.sessions.filter((s) => s.date === '2026-09-23')).toHaveLength(1)
    expect(ipad.state.sessions.filter((s) => s.date === '2026-09-23')).toHaveLength(1)
  })

  it('does not double-count a person checked in on both devices', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 1100)
    t.state = reducer(t.state, { type: 'checkIn', personId: 'p1', date: '2026-09-23', at: 2000, by: '' })
    ipad.state = reducer(ipad.state, { type: 'checkIn', personId: 'p1', date: '2026-09-23', at: 2005, by: '' })
    await sync(t, server, 3000)
    await sync(ipad, server, 3001)
    await sync(t, server, 3002)
    expect(checkinsOn(t.state, '2026-09-23')).toEqual(['p1'])
    expect(checkinsOn(ipad.state, '2026-09-23')).toEqual(['p1'])
  })

  it('carries an undone check-in across, and drops the empty night with it', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 1100)
    t.state = reducer(t.state, { type: 'checkIn', personId: 'p1', date: '2026-09-23', at: 2000, by: '' })
    await sync(t, server, 2100)
    await sync(ipad, server, 2200)
    expect(checkinsOn(ipad.state, '2026-09-23')).toEqual(['p1'])

    t.state = reducer(t.state, { type: 'undoCheckIn', personId: 'p1', date: '2026-09-23' })
    await sync(t, server, 3000)
    await sync(ipad, server, 3100)
    // A phantom empty Wednesday would reset every streak on the roster.
    expect(ipad.state.sessions.some((s) => s.date === '2026-09-23')).toBe(false)
  })
})

describe('when two devices edit the same thing', () => {
  it('keeps the later edit', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 1100)

    t.state = reducer(t.state, { type: 'updatePerson', id: 'p2', patch: { phone: '111' } })
    await sync(t, server, 2000)
    ipad.state = reducer(ipad.state, { type: 'updatePerson', id: 'p2', patch: { phone: '222' } })
    await sync(ipad, server, 3000)
    await sync(t, server, 3100)
    expect(t.state.people.find((p) => p.id === 'p2')?.phone).toBe('222')
    expect(ipad.state.people.find((p) => p.id === 'p2')?.phone).toBe('222')
  })

  it('dates an offline edit from when it was made, not from when it was sent', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 1100)

    // Tablet goes offline and edits at 2000.
    t.state = reducer(t.state, { type: 'updatePerson', id: 'p2', patch: { phone: 'OLD OFFLINE' } })
    await expect(sync(t, offline, 2000)).rejects.toThrow('offline')
    t.memory = detectChanges(t.memory, decompose(t.state, null), 2000)

    // iPad edits the same person later, at 3000, online.
    ipad.state = reducer(ipad.state, { type: 'updatePerson', id: 'p2', patch: { phone: 'NEWER' } })
    await sync(ipad, server, 3000)

    // Tablet reconnects at 9000. Its edit is older, so it must lose.
    await sync(t, server, 9000)
    expect(t.state.people.find((p) => p.id === 'p2')?.phone).toBe('NEWER')
  })

  it("does not touch settings the other device didn't change", async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 1100)
    t.state = reducer(t.state, { type: 'setSettings', settings: { announceGroups: false } })
    ipad.state = reducer(ipad.state, { type: 'setSettings', settings: { group: 'CAYA Renamed' } })
    await sync(t, server, 2000)
    await sync(ipad, server, 2100)
    await sync(t, server, 2200)
    expect(t.state.settings.announceGroups).toBe(false)
    expect(t.state.settings.group).toBe('CAYA Renamed')
    expect(ipad.state.settings.announceGroups).toBe(false)
  })
})

describe('deletions and merges', () => {
  it('carries a merged duplicate across, attendance and all', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 1100)
    t.state = reducer(t.state, { type: 'mergePeople', keepId: 'p1', mergeId: 'p2' })
    await sync(t, server, 2000)
    await sync(ipad, server, 2100)
    expect(ipad.state.people.map((p) => p.id)).toEqual(['p1'])
    expect(checkinsOn(ipad.state, '2026-09-16')).toEqual(['p1'])
  })
})

describe('the encryption key', () => {
  it('reaches a new device, so it can open prayer requests with the passphrase', async () => {
    const server = new FakeServer()
    const t = device(tablet(), JSON.stringify({ publicKey: 'pk', wrappedPrivateKey: 'w', wrapIv: 'i', salt: 's' }))
    await connect(t, server, 1000)
    const ipad = device()
    await connect(ipad, server, 1100)
    expect(ipad.keys).not.toBeNull()
    expect((JSON.parse(ipad.keys ?? '{}') as { publicKey: string }).publicKey).toBe('pk')
  })

  it("is never replaced by another device's different key", async () => {
    // Replacing it would make every request sealed with the first key unreadable.
    const server = new FakeServer()
    const t = device(tablet(), JSON.stringify({ publicKey: 'FIRST', wrappedPrivateKey: 'w', wrapIv: 'i', salt: 's' }))
    await connect(t, server, 1000)
    const other = device(
      { ...tablet(), people: [person('x', 'Xavier')] },
      JSON.stringify({ publicKey: 'SECOND', wrappedPrivateKey: 'w', wrapIv: 'i', salt: 's' }),
    )
    await connect(other, server, 5000, 'combine')
    await sync(other, server, 6000)
    const stored = server.rows.get(keyOf('keys', 'bundle'))
    expect((stored?.data as { publicKey: string }).publicKey).toBe('FIRST')
  })
})

describe('safety', () => {
  it('sends nothing and changes nothing when nothing changed', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    const before = server.seq
    const again = await sync(t, server, 2000)
    expect(again.pushed).toBe(0)
    expect(again.incoming).toBe(0)
    expect(server.seq).toBe(before)
  })

  it('skips, and reports, data written by a newer version of the app', async () => {
    const server = new FakeServer()
    const t = device(tablet())
    await connect(t, server, 1000)
    await server.push([{ kind: 'person', id: 'future', data: { name: 'From v99' }, deleted: false, updated_at: 5000, v: 99 }])
    const result = await sync(t, server, 6000)
    expect(result.needsUpdate).toBe(true)
    expect(t.state.people.some((p) => p.id === 'future')).toBe(false)
  })

  it('combining keeps what only this device had, and the online copy wins a clash', async () => {
    const server = new FakeServer()
    await connect(device(tablet()), server, 1000)
    const other = device({
      ...EMPTY_STATE,
      people: [person('p1', 'Ada LOCAL'), person('only-here', 'Zed')],
    })
    await connect(other, server, 2000, 'combine')
    expect(other.state.people.find((p) => p.id === 'p1')?.name).toBe('Ada')
    expect(other.state.people.some((p) => p.id === 'only-here')).toBe(true)
    expect(server.rows.has('person/only-here')).toBe(true)
  })

  it('making this device the online copy removes what only the online copy had', async () => {
    // Used after restoring a backup: the restored data should be the truth.
    const server = new FakeServer()
    const first = device({ ...EMPTY_STATE, people: [person('gone', 'Only Online')] })
    await connect(first, server, 1000)
    const restored = device({ ...EMPTY_STATE, people: [person('kept', 'From Backup')] })
    const snapshot = await readEverything(server)
    const begun = beginWith('upload', decompose(restored.state, null), snapshot, 2000)
    restored.memory = begun.memory
    await sync(restored, server, 2000)
    expect(server.rows.get('person/gone')?.deleted).toBe(true)
    expect(server.rows.get('person/kept')?.deleted).toBe(false)
    await sync(first, server, 3000)
    expect(first.state.people.map((p) => p.id)).toEqual(['kept'])
  })

  it('replacing drops what only this device had', async () => {
    const server = new FakeServer()
    await connect(device(tablet()), server, 1000)
    const other = device({ ...EMPTY_STATE, people: [person('only-here', 'Zed')] })
    await connect(other, server, 2000, 'download')
    expect(other.state.people.some((p) => p.id === 'only-here')).toBe(false)
    expect(server.rows.has('person/only-here')).toBe(false)
  })
})
