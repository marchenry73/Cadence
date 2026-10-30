import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useStore } from '../store/StoreProvider'
import { useKeys } from '../store/KeyProvider'
import { db } from '../db/schema'
import { saveKeyBundle } from '../db/keyStore'
import { SCHEMA_VERSION } from '../store/types'
import type { KeyBundle } from '../lib/crypto/secretbox'
import { SyncError, loadSession, setUpMinistry, signIn, signOut, supabaseTransport } from './api'
import { FRESH_MEMORY, beginWith, firstChoiceFor, isStranded, readEverything, syncCycle } from './engine'
import type { FirstChoice, ServerSnapshot, SyncMemory } from './engine'
import { countOf, decompose } from './records'
import type { Incoming } from './records'

/**
 * Runs sharing in the background, and tells the screens how it is going.
 *
 * The door never waits on it. A check-in is saved on this device first, as it
 * always was; sharing happens afterwards, a few seconds later, and if there is
 * no internet it simply tries again. The worst a dead connection can do is
 * delay when the other device sees something — it can never lose a check-in.
 */

export type SyncPhase =
  | 'signed-out'
  | 'connecting'
  | 'needs-choice'
  | 'syncing'
  | 'idle'
  | 'offline'
  | 'error'

export interface SyncStatus {
  phase: SyncPhase
  email: string | null
  lastSyncedAt: number | null
  message: string
  /** Local edits not yet accepted by the online copy. */
  waiting: number
  /** Another device is running a newer version of the app. */
  needsUpdate: boolean
  /** Only while phase is 'needs-choice'. */
  choice: { local: { people: number; checkins: number }; online: { people: number; checkins: number } } | null
}

interface SyncValue {
  status: SyncStatus
  signIn: (email: string, password: string) => Promise<void>
  /** First time only: create the ministry and its first admin, then sign in. */
  setUp: (ministry: string, email: string, password: string) => Promise<void>
  choose: (choice: FirstChoice) => Promise<void>
  /**
   * Forget how far this device had got, and ask the first-connection question
   * again. Called after restoring a backup: without it, the restored data would
   * look like a flood of edits and be pushed out as if someone had typed it —
   * including deleting, on the other device, everything the backup lacked.
   */
  forget: () => void
  syncNow: () => void
  stop: () => void
}

const MEMORY_KEY = 'syncMemory'
/** How often to look for the other device's changes while the app is open. */
const POLL_MS = 15_000
/** How long after an edit to send it — long enough to batch a burst of taps. */
const AFTER_EDIT_MS = 2_000

const SyncContext = createContext<SyncValue | null>(null)

async function loadMemory(): Promise<SyncMemory> {
  const row = await db.meta.get(MEMORY_KEY)
  const value = row?.value as Partial<SyncMemory> | undefined
  if (!value || typeof value.cursor !== 'number') return FRESH_MEMORY
  return {
    cursor: value.cursor,
    shadow: value.shadow ?? {},
    pending: value.pending ?? {},
    initialised: value.initialised === true,
  }
}

async function saveMemory(memory: SyncMemory): Promise<void> {
  await db.meta.put({ key: MEMORY_KEY, value: memory })
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const { state, dispatch, ready } = useStore()
  const { bundle, adopt } = useKeys()

  const [status, setStatus] = useState<SyncStatus>(() => {
    const session = loadSession()
    return {
      phase: session ? 'connecting' : 'signed-out',
      email: session?.email ?? null,
      lastSyncedAt: null,
      message: '',
      waiting: 0,
      needsUpdate: false,
      choice: null,
    }
  })

  // The latest state and key, read by the background loop without restarting it.
  const stateRef = useRef(state)
  stateRef.current = state
  const bundleRef = useRef<KeyBundle | null>(bundle)
  bundleRef.current = bundle

  const memoryRef = useRef<SyncMemory | null>(null)
  const snapshotRef = useRef<ServerSnapshot | null>(null)
  const running = useRef(false)
  const again = useRef(false)

  const fold = useCallback(
    (incoming: Incoming[], remoteKeys: string | null) => {
      if (incoming.length > 0) dispatch({ type: 'mergeRemote', incoming })
      if (remoteKeys && !bundleRef.current) {
        const keys = JSON.parse(remoteKeys) as KeyBundle
        void saveKeyBundle(keys)
        adopt(keys)
      }
    },
    [dispatch, adopt],
  )

  const fail = useCallback((err: unknown) => {
    const e = err instanceof SyncError ? err : new SyncError(err instanceof Error ? err.message : String(err))
    setStatus((s) => ({
      ...s,
      phase: e.signedOut ? 'signed-out' : e.offline ? 'offline' : 'error',
      email: e.signedOut ? null : s.email,
      message: e.message,
    }))
  }, [])

  const cycle = useCallback(async () => {
    if (!ready || !loadSession()) return
    if (running.current) {
      again.current = true
      return
    }
    running.current = true
    try {
      if (!memoryRef.current) memoryRef.current = await loadMemory()
      const memory = memoryRef.current
      const local = decompose(stateRef.current, bundleRef.current)

      /**
       * Empty but convinced it is up to date: start again from the first
       * connection, which for an empty device downloads without asking. See
       * isStranded for why this case is otherwise invisible.
       */
      const stranded = isStranded(memory, countOf(stateRef.current))

      // First connection on this device: look before sending anything.
      if (!memory.initialised || stranded) {
        // Already waiting for the leader to answer; do not re-read everything.
        if (snapshotRef.current) return
        setStatus((s) => ({ ...s, phase: 'connecting', message: 'Looking at the online copy…' }))
        const snapshot = await readEverything(supabaseTransport)
        // Read again: a check-in may have happened while the snapshot loaded.
        const localCount = countOf(stateRef.current)
        const decided = firstChoiceFor(localCount, snapshot)
        if (decided === 'ask') {
          snapshotRef.current = snapshot
          setStatus((s) => ({
            ...s,
            phase: 'needs-choice',
            message: '',
            choice: { local: localCount, online: { people: snapshot.people, checkins: snapshot.checkins } },
          }))
          return
        }
        const begun = beginWith(decided, local, snapshot, Date.now())
        memoryRef.current = begun.memory
        await saveMemory(begun.memory)
        fold(begun.incoming, begun.remoteKeys)
        again.current = true
        return
      }

      setStatus((s) => ({ ...s, phase: 'syncing' }))
      const result = await syncCycle(memory, local, supabaseTransport, Date.now(), SCHEMA_VERSION)
      memoryRef.current = result.memory
      await saveMemory(result.memory)
      fold(result.incoming, result.remoteKeys)
      setStatus((s) => ({
        ...s,
        phase: 'idle',
        message: '',
        lastSyncedAt: Date.now(),
        waiting: Object.keys(result.memory.pending).length,
        needsUpdate: s.needsUpdate || result.needsUpdate,
        choice: null,
      }))
    } catch (err) {
      fail(err)
    } finally {
      running.current = false
      if (again.current) {
        again.current = false
        setTimeout(() => void cycle(), 300)
      }
    }
  }, [ready, fold, fail])

  // Send shortly after every edit.
  useEffect(() => {
    if (!ready || !loadSession()) return
    const t = setTimeout(() => void cycle(), AFTER_EDIT_MS)
    return () => clearTimeout(t)
  }, [state, bundle, ready, cycle])

  // Look for the other device's changes while open, and whenever the app comes
  // back to the front or the connection returns.
  useEffect(() => {
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible') void cycle()
    }, POLL_MS)
    const wake = (): void => void cycle()
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void cycle()
    }
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(tick)
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [cycle])

  const value: SyncValue = {
    status,
    signIn: async (email, password) => {
      const session = await signIn(email, password)
      setStatus((s) => ({ ...s, phase: 'connecting', email: session.email, message: '' }))
      void cycle()
    },
    setUp: async (ministry, email, password) => {
      const session = await setUpMinistry(ministry, email, password)
      setStatus((s) => ({ ...s, phase: 'connecting', email: session.email, message: '' }))
      void cycle()
    },
    choose: async (choice) => {
      const snapshot = snapshotRef.current
      if (!snapshot) return
      const local = decompose(stateRef.current, bundleRef.current)
      const begun = beginWith(choice, local, snapshot, Date.now())
      memoryRef.current = begun.memory
      await saveMemory(begun.memory)
      fold(begun.incoming, begun.remoteKeys)
      snapshotRef.current = null
      setStatus((s) => ({ ...s, phase: 'syncing', choice: null }))
      setTimeout(() => void cycle(), 300)
    },
    syncNow: () => void cycle(),
    forget: () => {
      memoryRef.current = FRESH_MEMORY
      void saveMemory(FRESH_MEMORY)
      if (loadSession()) setTimeout(() => void cycle(), 500)
    },
    /**
     * Stop sharing on this device. Everything stays on this device exactly as
     * it is; it just stops being sent. Signing in again starts afresh with the
     * first-connection question, so nothing is sent before a leader decides.
     */
    stop: () => {
      signOut()
      memoryRef.current = FRESH_MEMORY
      void saveMemory(FRESH_MEMORY)
      setStatus({
        phase: 'signed-out',
        email: null,
        lastSyncedAt: null,
        message: '',
        waiting: 0,
        needsUpdate: false,
        choice: null,
      })
    },
  }

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}

export function useSync(): SyncValue {
  const value = useContext(SyncContext)
  if (!value) throw new Error('useSync must be used inside a SyncProvider')
  return value
}
