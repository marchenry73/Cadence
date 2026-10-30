import { createContext, useContext, useEffect, useReducer, useRef, useState } from 'react'
import type { Dispatch, ReactNode } from 'react'
import { EMPTY_STATE, reducer } from './reducer'
import type { Action } from './reducer'
import {
  flushWrites,
  installFlushHandlers,
  loadState,
  onSaveStatus,
  scheduleWrite,
} from '../db/persist'
import type { SaveStatus } from '../db/persist'
import { loadKeyBundle } from '../db/keyStore'
import { takeSnapshot } from '../db/snapshots'
import { useKeys } from './KeyProvider'
import type { StoreState } from './types'

interface StoreValue {
  state: StoreState
  dispatch: Dispatch<Action>
  ready: boolean
  saveStatus: SaveStatus
  lastSavedAt: number | null
  /**
   * Marks the next state change as one that must not sit in the debounce window.
   * Call it immediately before dispatching a check-in: someone can reload or the
   * tablet can sleep within those 400ms, and a lost check-in is the one failure
   * this app cannot have.
   */
  commitNow: () => void
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, EMPTY_STATE)
  const [ready, setReady] = useState(false)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const { adopt } = useKeys()
  const hydrated = useRef(false)
  const commitImmediately = useRef(false)

  useEffect(() => {
    let cancelled = false
    void Promise.all([loadState(), loadKeyBundle()]).then(([loaded, bundle]) => {
      if (cancelled) return
      adopt(bundle)
      dispatch({ type: 'hydrate', state: loaded })
      hydrated.current = true
      setReady(true)
      // One automatic snapshot per day, taken as the app opens.
      void takeSnapshot(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [adopt])

  useEffect(() => onSaveStatus((status, at) => {
    setSaveStatus(status)
    setLastSavedAt(at)
  }), [])

  useEffect(() => installFlushHandlers(), [])

  // Persist on every change, but never write the empty placeholder over real data
  // before the first load has finished.
  useEffect(() => {
    if (!hydrated.current) return
    scheduleWrite(state)
    if (commitImmediately.current) {
      commitImmediately.current = false
      void flushWrites()
    }
  }, [state])

  const commitNow = () => {
    commitImmediately.current = true
  }

  return (
    <StoreContext.Provider
      value={{ state, dispatch, ready, saveStatus, lastSavedAt, commitNow }}
    >
      {children}
    </StoreContext.Provider>
  )
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStore must be used inside a StoreProvider')
  return value
}
