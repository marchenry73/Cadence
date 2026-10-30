import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * The signed-in leader.
 *
 * Kept in sessionStorage, never localStorage: closing the tab signs you out, and
 * a tablet left on a table returns to the check-in screen by itself after half
 * an hour of nobody touching it.
 */

const SESSION_KEY = 'caya.leaderSession'
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000

interface StoredSession {
  leaderId: string
  at: number
}

interface AuthValue {
  leaderId: string | null
  signIn: (leaderId: string) => void
  signOut: () => void
}

const AuthContext = createContext<AuthValue | null>(null)

function readSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as StoredSession).leaderId === 'string' &&
      typeof (parsed as StoredSession).at === 'number'
    ) {
      return parsed as StoredSession
    }
    return null
  } catch {
    return null
  }
}

function writeSession(session: StoredSession | null): void {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
    else sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // A device that refuses storage simply signs the leader out on reload.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [leaderId, setLeaderId] = useState<string | null>(() => {
    const stored = readSession()
    if (!stored) return null
    if (Date.now() - stored.at > IDLE_TIMEOUT_MS) {
      writeSession(null)
      return null
    }
    return stored.leaderId
  })

  const lastActivity = useRef(Date.now())

  const signIn = useCallback((id: string) => {
    lastActivity.current = Date.now()
    writeSession({ leaderId: id, at: lastActivity.current })
    setLeaderId(id)
  }, [])

  const signOut = useCallback(() => {
    writeSession(null)
    setLeaderId(null)
  }, [])

  // Any real interaction counts as activity. The stored timestamp is refreshed
  // so the timeout survives a reload rather than restarting at zero.
  useEffect(() => {
    if (!leaderId) return
    const touch = () => {
      lastActivity.current = Date.now()
      writeSession({ leaderId, at: lastActivity.current })
    }
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'focus']
    for (const event of events) window.addEventListener(event, touch)

    const timer = setInterval(() => {
      if (Date.now() - lastActivity.current > IDLE_TIMEOUT_MS) signOut()
    }, 30_000)

    return () => {
      for (const event of events) window.removeEventListener(event, touch)
      clearInterval(timer)
    }
  }, [leaderId, signOut])

  const value = useMemo<AuthValue>(() => ({ leaderId, signIn, signOut }), [leaderId, signIn, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside an AuthProvider')
  return value
}
