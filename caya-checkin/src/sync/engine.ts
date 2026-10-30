import { canonical, keyOf, splitKey } from './records'
import type { Incoming, Kind, RecordKey } from './records'

/**
 * Keeps this device and the online copy in step.
 *
 * No network code in here: the transport is passed in. That is what lets the
 * whole thing be tested against a stand-in server that follows exactly the
 * same rules as the real one (see engine.test.ts), and it keeps the only file
 * allowed to touch the network small enough to read in one sitting.
 *
 * WHAT IT REMEMBERS, per device:
 *   shadow   — the last version of every piece this device and the server
 *              agreed on. A difference between the shadow and the current
 *              state is a local edit.
 *   pending  — local edits not yet accepted by the server, each stamped with
 *              the moment it was first NOTICED. Stamping at notice rather than
 *              at send is what keeps an edit made offline on Tuesday from
 *              beating an edit made online on Wednesday just because it was
 *              sent later.
 *   cursor   — the server's sequence number this device has read up to.
 */

export interface PendingEdit {
  /** null means the piece was deleted here. */
  json: string | null
  at: number
}

export interface SyncMemory {
  cursor: number
  shadow: Record<RecordKey, string>
  pending: Record<RecordKey, PendingEdit>
  /** False until this device has made its first-connection decision. */
  initialised: boolean
}

export const FRESH_MEMORY: SyncMemory = { cursor: 0, shadow: {}, pending: {}, initialised: false }

/**
 * This device holds nothing, yet believes it has caught up.
 *
 * That pair of facts cannot both be right, and together they are invisible: the
 * cursor says nothing has happened since record N, so the ordinary cycle asks
 * for changes after N, is told truthfully that there are none, and reports that
 * everything is in order — in front of a screen with nobody on it. A leader
 * reads that as "the ministry's records are gone". Cleared site data, a
 * restored machine, or a browser evicting the database all arrive here.
 *
 * Saying so lets the caller start again from the first connection, which for an
 * empty device always means downloading, with nothing asked and nothing lost.
 *
 * Only when nothing is waiting to be sent. A device holding unsent check-ins is
 * not stranded, it is behind, and throwing that away to fetch a clean copy
 * would delete somebody's attendance.
 */
export function isStranded(
  memory: SyncMemory,
  local: { people: number; checkins: number },
): boolean {
  if (!memory.initialised) return false
  if (memory.cursor <= 0) return false
  if (Object.keys(memory.pending).length > 0) return false
  return local.people === 0 && local.checkins === 0
}

export interface PushRow {
  kind: Kind
  id: string
  data: unknown
  deleted: boolean
  updated_at: number
  v: number
}

export interface PushResult {
  kind: Kind
  id: string
  accepted: boolean
  // Present when rejected: the stored version, which is newer.
  data?: unknown
  deleted?: boolean
  updated_at?: number
  seq?: number
  v?: number
}

export interface PullRow {
  kind: Kind
  id: string
  data: unknown
  deleted: boolean
  updated_at: number
  seq: number
  v: number
}

export interface Transport {
  push(rows: PushRow[]): Promise<PushResult[]>
  pull(since: number, max: number): Promise<PullRow[]>
}

const PUSH_BATCH = 200
const PULL_PAGE = 1000
const KEYS: RecordKey = keyOf('keys', 'bundle')

/**
 * Notice local edits: anything in the current state that differs from what the
 * server last agreed.
 */
export function detectChanges(
  memory: SyncMemory,
  local: ReadonlyMap<RecordKey, string>,
  now: number,
): SyncMemory {
  const pending = { ...memory.pending }
  const keys = new Set<RecordKey>([
    ...local.keys(),
    ...Object.keys(memory.shadow),
    ...Object.keys(pending),
  ])

  for (const key of keys) {
    /**
     * The encryption key is set once and never replaced. If the online copy
     * already holds one, this device must not push its own over it — every
     * prayer request sealed with the other key would become unreadable.
     */
    if (key === KEYS && memory.shadow[KEYS] !== undefined) {
      delete pending[key]
      continue
    }

    const current = local.get(key) ?? null
    const agreed = memory.shadow[key] ?? null
    const baseline = key in pending ? (pending[key]?.json ?? null) : agreed

    if (current === agreed) {
      // Edited and then put back: nothing to send.
      delete pending[key]
    } else if (current !== baseline) {
      pending[key] = { json: current, at: now }
    }
  }

  return { ...memory, pending }
}

export interface CycleResult {
  memory: SyncMemory
  /** Pieces to fold into this device's state. */
  incoming: Incoming[]
  /** The online copy's encryption key, when it holds one this device lacks. */
  remoteKeys: string | null
  /** A piece written by a newer version of the app was skipped. */
  needsUpdate: boolean
  pushed: number
  pulled: number
}

/**
 * One full exchange: send what changed here, then fetch what changed there.
 *
 * Sending first matters. A piece rejected because the server holds a newer
 * version comes straight back in the answer, so it is adopted in the same
 * cycle rather than lingering as a pending edit that will never win.
 */
export async function syncCycle(
  memory: SyncMemory,
  local: ReadonlyMap<RecordKey, string>,
  transport: Transport,
  now: number,
  schemaVersion: number,
): Promise<CycleResult> {
  let mem = detectChanges(memory, local, now)
  const incoming = new Map<RecordKey, string | null>()
  let remoteKeys: string | null = null
  let needsUpdate = false
  let pushed = 0
  let pulled = 0

  const adopt = (key: RecordKey, json: string | null): void => {
    const shadow = { ...mem.shadow }
    if (json === null) delete shadow[key]
    else shadow[key] = json
    const pending = { ...mem.pending }
    delete pending[key]
    mem = { ...mem, shadow, pending }
    if (key === KEYS) {
      if (json !== null && local.get(KEYS) === undefined) remoteKeys = json
      return
    }
    incoming.set(key, json)
  }

  // 1. Send.
  const toSend = Object.entries(mem.pending)
  for (let i = 0; i < toSend.length; i += PUSH_BATCH) {
    const batch = toSend.slice(i, i + PUSH_BATCH)
    const rows: PushRow[] = batch.map(([key, edit]) => {
      const { kind, id } = splitKey(key)
      return {
        kind,
        id,
        data: edit.json === null ? null : (JSON.parse(edit.json) as unknown),
        deleted: edit.json === null,
        updated_at: edit.at,
        v: schemaVersion,
      }
    })
    const results = await transport.push(rows)
    const sent = new Map(batch)

    for (const result of results) {
      const key = keyOf(result.kind, result.id)
      if (result.accepted) {
        const edit = sent.get(key)
        if (!edit) continue
        const shadow = { ...mem.shadow }
        if (edit.json === null) delete shadow[key]
        else shadow[key] = edit.json
        const pending = { ...mem.pending }
        // Only clear it if nothing newer was noticed while this was in flight.
        if (pending[key]?.at === edit.at) delete pending[key]
        mem = { ...mem, shadow, pending }
        pushed++
      } else {
        adopt(key, result.deleted ? null : canonical(result.data))
      }
    }
  }

  // 2. Fetch, page by page, in the server's own order.
  for (;;) {
    const page = await transport.pull(mem.cursor, PULL_PAGE)
    for (const row of page) {
      mem = { ...mem, cursor: Math.max(mem.cursor, row.seq) }
      pulled++
      if (row.v > schemaVersion) {
        // Written by a newer app. Folding in a shape this version does not
        // understand is how data gets mangled; skip it and say so.
        needsUpdate = true
        continue
      }
      const key = keyOf(row.kind, row.id)
      const json = row.deleted ? null : canonical(row.data)
      const mine = mem.pending[key]
      // A newer edit here wins; it is still pending and goes up next cycle.
      if (mine && mine.at > row.updated_at) continue
      if ((mem.shadow[key] ?? null) === json && !mine) continue
      adopt(key, json)
    }
    if (page.length < PULL_PAGE) break
  }

  return {
    memory: mem,
    incoming: [...incoming.entries()].map(([key, json]) => ({ key, json })),
    remoteKeys,
    needsUpdate,
    pushed,
    pulled,
  }
}

/** What the online copy holds, counted, for the first-connection decision. */
export interface ServerSnapshot {
  rows: Map<RecordKey, string | null>
  cursor: number
  people: number
  checkins: number
}

export async function readEverything(transport: Transport): Promise<ServerSnapshot> {
  const rows = new Map<RecordKey, string | null>()
  let cursor = 0
  for (;;) {
    const page = await transport.pull(cursor, PULL_PAGE)
    for (const row of page) {
      cursor = Math.max(cursor, row.seq)
      rows.set(keyOf(row.kind, row.id), row.deleted ? null : canonical(row.data))
    }
    if (page.length < PULL_PAGE) break
  }
  let people = 0
  let checkins = 0
  for (const [key, json] of rows) {
    if (json === null) continue
    if (key.startsWith('person/')) people++
    if (key.startsWith('att/')) checkins++
  }
  return { rows, cursor, people, checkins }
}

export type FirstChoice =
  /** The online copy is empty: this device's data becomes the online copy. */
  | 'upload'
  /** This device is empty, or the leader chose it: take the online copy as is. */
  | 'download'
  /** Both hold data and the leader chose to keep both. Online wins a clash. */
  | 'combine'

/**
 * The first connection is the one moment a device can do real damage.
 *
 * A brand-new iPad holds nothing but default settings. Treated as ordinary
 * edits, those defaults would look newer than the tablet's real ones — and
 * the first sync would replace the ministry's groups with an empty list. So a
 * device's first connection never sends anything by default: it reads the
 * online copy, and only then does this decide, or asks the leader to.
 */
export function firstChoiceFor(
  local: { people: number; checkins: number },
  server: { people: number; checkins: number },
): FirstChoice | 'ask' {
  const localEmpty = local.people === 0 && local.checkins === 0
  const serverEmpty = server.people === 0 && server.checkins === 0
  if (serverEmpty) return 'upload'
  if (localEmpty) return 'download'
  return 'ask'
}

/**
 * Carry out the first-connection decision. Returns the memory to keep and the
 * pieces to fold into this device.
 */
export function beginWith(
  choice: FirstChoice,
  local: ReadonlyMap<RecordKey, string>,
  server: ServerSnapshot,
  now: number,
): { memory: SyncMemory; incoming: Incoming[]; remoteKeys: string | null } {
  const shadow: Record<RecordKey, string> = {}
  for (const [key, json] of server.rows) if (json !== null) shadow[key] = json

  const incoming: Incoming[] = []
  const pending: Record<RecordKey, PendingEdit> = {}
  const serverKeys = server.rows.get(KEYS) ?? null
  const remoteKeys = serverKeys !== null && !local.has(KEYS) ? serverKeys : null

  if (choice === 'upload') {
    /**
     * This device's data becomes the online copy. Everything here goes up, and
     * anything online that this device does not have is deleted — which is
     * what makes it a replacement rather than a merge. When the online copy is
     * empty (the usual first connection) there is nothing to delete.
     */
    for (const [key, json] of local) pending[key] = { json, at: now }
    for (const [key, json] of server.rows) {
      if (json === null || local.has(key)) continue
      if (key === KEYS || key.startsWith('setting/')) continue
      pending[key] = { json: null, at: now }
    }
    return {
      memory: { cursor: server.cursor, shadow, pending, initialised: true },
      incoming,
      remoteKeys: null,
    }
  }

  for (const [key, json] of server.rows) {
    if (key === KEYS) continue
    incoming.push({ key, json })
  }

  if (choice === 'download') {
    // Replace: anything only this device had is removed from this device.
    for (const key of local.keys()) {
      if (key === KEYS || key.startsWith('setting/')) continue
      if (!server.rows.has(key)) incoming.push({ key, json: null })
    }
  } else {
    // Combine: what only this device had is kept, and sent up.
    for (const [key, json] of local) {
      if (!server.rows.has(key) && key !== KEYS) pending[key] = { json, at: now }
    }
  }

  return {
    memory: { cursor: server.cursor, shadow, pending, initialised: true },
    incoming,
    remoteKeys,
  }
}
