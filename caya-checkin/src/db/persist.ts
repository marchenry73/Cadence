import { db } from './schema'
import { migrate } from './migrations'
import { DEFAULT_SETTINGS, SCHEMA_VERSION } from '../store/types'
import type { Settings, StoreState } from '../store/types'

/**
 * Reading and writing the whole store.
 *
 * Writes are debounced and coalesced: the tablet sleeps mid-evening and the tab
 * gets frozen, so anything still sitting in a timer has to be flushed on
 * visibilitychange and pagehide or the last check-in of the night is lost.
 */

const WRITE_DELAY_MS = 400

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

let pending: StoreState | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let listeners: Array<(status: SaveStatus, at: number | null) => void> = []
let lastSavedAt: number | null = null

export function onSaveStatus(fn: (status: SaveStatus, at: number | null) => void): () => void {
  listeners.push(fn)
  return () => {
    listeners = listeners.filter((l) => l !== fn)
  }
}

function announce(status: SaveStatus): void {
  for (const fn of listeners) fn(status, lastSavedAt)
}

export async function loadState(): Promise<StoreState> {
  const [people, sessions, prayers, leaders, settingsRow, versionRow, savedRow] = await Promise.all([
    db.people.toArray(),
    db.sessions.toArray(),
    db.prayers.toArray(),
    db.leaders.toArray(),
    db.meta.get('settings'),
    db.meta.get('schemaVersion'),
    db.meta.get('lastSaved'),
  ])

  const storedVersion = typeof versionRow?.value === 'number' ? versionRow.value : SCHEMA_VERSION
  lastSavedAt = typeof savedRow?.value === 'number' ? savedRow.value : null

  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    ...((settingsRow?.value as Partial<Settings> | undefined) ?? {}),
  }

  const raw = { people, sessions, prayers, leaders, settings, schemaVersion: storedVersion }
  const { state } = migrate(raw as unknown as Record<string, unknown>)
  return state
}

/** Queues a write. Repeated calls inside the debounce window collapse into one. */
export function scheduleWrite(state: StoreState): void {
  pending = state
  announce('saving')
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void flushWrites(), WRITE_DELAY_MS)
}

/** Writes immediately. Safe to call when nothing is pending. */
export async function flushWrites(): Promise<void> {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  const state = pending
  if (!state) return
  pending = null

  try {
    await db.transaction(
      'rw',
      [db.people, db.sessions, db.prayers, db.leaders, db.meta],
      async () => {
        await Promise.all([
          db.people.clear(),
          db.sessions.clear(),
          db.prayers.clear(),
          db.leaders.clear(),
        ])
        await Promise.all([
          db.people.bulkAdd(state.people),
          db.sessions.bulkAdd(state.sessions),
          db.prayers.bulkAdd(state.prayers),
          db.leaders.bulkAdd(state.leaders),
        ])
        lastSavedAt = Date.now()
        await db.meta.bulkPut([
          { key: 'settings', value: state.settings },
          { key: 'schemaVersion', value: SCHEMA_VERSION },
          { key: 'lastSaved', value: lastSavedAt },
        ])
      },
    )
    announce('saved')
  } catch {
    // Put the state back so the next flush retries it rather than dropping it.
    pending = state
    announce('error')
  }
}

/**
 * A sleeping tablet does not run timers. These two events are the last moment
 * the browser reliably gives us, so both force a synchronous-as-possible flush.
 */
export function installFlushHandlers(): () => void {
  const onHide = () => {
    if (document.visibilityState === 'hidden') void flushWrites()
  }
  const onPageHide = () => void flushWrites()

  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', onPageHide)
  return () => {
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('pagehide', onPageHide)
  }
}

/** Test seam. Resets the module's timers and listeners between tests. */
export function resetPersistForTests(): void {
  if (timer) clearTimeout(timer)
  timer = null
  pending = null
  listeners = []
  lastSavedAt = null
}
