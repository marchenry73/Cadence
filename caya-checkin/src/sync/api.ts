import { SYNC_KEY, SYNC_URL } from './config'
import type { PullRow, PushResult, PushRow, Transport } from './engine'

/**
 * The ONLY code in the app that talks to the network.
 *
 * Everywhere else, lint forbids fetch (see .eslintrc.cjs), and the page's
 * security policy allows exactly one address beyond itself — SYNC_URL. Keeping
 * all of it in one short file is what makes "what does this app send, and to
 * whom" answerable by reading, rather than by hoping.
 *
 * It calls Supabase's plain web endpoints directly rather than adding the
 * Supabase library: three kinds of request do not justify a dependency, and a
 * dependency is one more thing that could decide to phone home.
 */

export interface SyncSession {
  email: string
  accessToken: string
  refreshToken: string
  /** Milliseconds since the epoch. */
  expiresAt: number
}

const SESSION_KEY = 'caya.sync.session'
/**
 * Whether sharing was ever turned on here. Kept separately from the sign-in
 * because the two answer different questions: the session says whether this
 * device can talk to the online copy right now, and this says whether it is
 * SUPPOSED to. Without it there is no way to tell a brand new tablet, which
 * should be left alone, from one whose sign-in quietly lapsed and is now
 * showing an empty ministry — and the second must be told, loudly.
 *
 * Cleared only when a leader deliberately stops sharing, never by an expiry.
 */
const SHARING_KEY = 'caya.sync.everOn'

export function sharingWasOn(): boolean {
  try {
    return localStorage.getItem(SHARING_KEY) === 'yes'
  } catch {
    return false
  }
}

function rememberSharing(on: boolean): void {
  try {
    if (on) localStorage.setItem(SHARING_KEY, 'yes')
    else localStorage.removeItem(SHARING_KEY)
  } catch {
    // Storage disabled: the banner simply cannot be offered on this device.
  }
}

export class SyncError extends Error {
  constructor(
    message: string,
    /** True when the problem is the connection, not the request. */
    readonly offline = false,
    /** True when the sign-in is no longer valid and must be redone. */
    readonly signedOut = false,
  ) {
    super(message)
  }
}

export function loadSession(): SyncSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Partial<SyncSession>
    if (!s.email || !s.accessToken || !s.refreshToken || typeof s.expiresAt !== 'number') return null
    return s as SyncSession
  } catch {
    return null
  }
}

function saveSession(session: SyncSession | null): void {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    // Storage disabled: the device simply has to sign in again next time.
  }
}

async function call(path: string, init: RequestInit, token?: string): Promise<Response> {
  try {
    return await fetch(`${SYNC_URL}${path}`, {
      ...init,
      headers: {
        apikey: SYNC_KEY,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    })
  } catch {
    throw new SyncError('No internet connection. Everything is saved on this device and will be sent later.', true)
  }
}

export interface TokenReply {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  user?: { email?: string }
  error?: string
  error_description?: string
  msg?: string
  message?: string
}

function toSession(reply: TokenReply, email: string): SyncSession {
  if (!reply.access_token || !reply.refresh_token) {
    throw new SyncError('The sign-in did not return a session.')
  }
  return {
    email: reply.user?.email ?? email,
    accessToken: reply.access_token,
    refreshToken: reply.refresh_token,
    expiresAt: Date.now() + (reply.expires_in ?? 3600) * 1000,
  }
}

function explain(reply: TokenReply, fallback: string): string {
  const raw = reply.error_description ?? reply.msg ?? reply.message ?? ''
  if (/invalid login credentials/i.test(raw)) return 'That email and password do not match.'
  if (/email not confirmed/i.test(raw)) {
    return 'That email has not been confirmed yet. Open the confirmation email, then sign in here.'
  }
  if (/already registered|already been registered/i.test(raw)) {
    return 'That email already has an account. Sign in instead.'
  }
  if (/password/i.test(raw)) return raw
  return raw || fallback
}

export async function signIn(email: string, password: string): Promise<SyncSession> {
  const res = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  })
  const reply = (await res.json().catch(() => ({}))) as TokenReply
  if (!res.ok) throw new SyncError(explain(reply, 'Could not sign in.'))
  const session = toSession(reply, email.trim())
  saveSession(session)
  rememberSharing(true)
  return session
}

export function signOut(): void {
  saveSession(null)
  rememberSharing(false)
}

/**
 * Only a definitive answer from the server that this sign-in is not acceptable
 * may throw the sign-in away. Anything else — a 500, a gateway error, a rate
 * limit — is a bad minute on the network, not a verdict about the leader.
 *
 * This mattered: the first version discarded the session on ANY non-OK reply,
 * which signed the leader out and left them looking at an app with nobody in
 * it, as though the ministry's records had been lost. A tablet that is merely
 * offline must keep its sign-in and try again.
 */
export function rejectsTheSignIn(status: number, reply: TokenReply): boolean {
  if (status !== 400 && status !== 401 && status !== 403) return false
  const raw = `${reply.error ?? ''} ${reply.error_description ?? reply.msg ?? reply.message ?? ''}`
  // A 400 with no explanation is ambiguous; keep the session rather than guess.
  return /invalid|revoked|expired|not found|already used|grant/i.test(raw)
}

/** One refresh at a time per tab, so two requests cannot both spend the token. */
let refreshing: Promise<SyncSession> | null = null

async function refreshed(session: SyncSession): Promise<SyncSession> {
  // Renew a minute early rather than let a request fail on the edge.
  if (session.expiresAt - Date.now() > 60_000) return session
  if (refreshing) return refreshing
  refreshing = (async () => {
    /**
     * Supabase rotates the refresh token: the old one dies as soon as it is
     * spent. Two tabs (or a tab and the tablet's webview) waking together both
     * try, one wins, and the loser is told its token is invalid — which the
     * first version read as "this leader is signed out" and acted on. So look
     * in storage first: if another tab has already refreshed, that newer
     * session is the answer, and no request is needed at all.
     */
    const stored = loadSession()
    if (stored && stored.refreshToken !== session.refreshToken && stored.expiresAt - Date.now() > 60_000) {
      return stored
    }
    const res = await call('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: session.refreshToken }),
    })
    const reply = (await res.json().catch(() => ({}))) as TokenReply
    if (!res.ok) {
      // Lost the rotation race while this request was in flight.
      const now = loadSession()
      if (now && now.refreshToken !== session.refreshToken) return now
      if (rejectsTheSignIn(res.status, reply)) {
        saveSession(null)
        throw new SyncError('The sign-in has expired. Sign in again to keep sharing.', false, true)
      }
      throw new SyncError(
        'Could not reach the online copy to renew the sign-in. Everything is saved on this device and it will try again.',
        true,
      )
    }
    const next = toSession(reply, session.email)
    saveSession(next)
    return next
  })()
  try {
    return await refreshing
  } finally {
    refreshing = null
  }
}

async function rpc<T>(name: string, body: unknown): Promise<T> {
  const current = loadSession()
  if (!current) throw new SyncError('Not signed in.', false, true)
  const session = await refreshed(current)
  let res = await call(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(body) }, session.accessToken)
  /**
   * A 401 here means this access token is not accepted — usually because it
   * aged out between being renewed and being used. Earn a new one and try once
   * more before concluding anything about the sign-in: throwing it away on the
   * first 401 is what emptied the screen for a leader who was still perfectly
   * entitled to the data.
   */
  if (res.status === 401) {
    const renewed = await refreshed({ ...session, expiresAt: 0 })
    res = await call(
      `/rest/v1/rpc/${name}`,
      { method: 'POST', body: JSON.stringify(body) },
      renewed.accessToken,
    )
    if (res.status === 401) {
      saveSession(null)
      throw new SyncError('The sign-in is no longer valid. Sign in again.', false, true)
    }
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new SyncError(`The online copy refused the request (${res.status}). ${text.slice(0, 200)}`)
  }
  return (await res.json()) as T
}

export const supabaseTransport: Transport = {
  push: (rows: PushRow[]) => rpc<PushResult[]>('caya_push', { rows }),
  pull: (since: number, max: number) => rpc<PullRow[]>('caya_pull', { since, max_rows: max }),
}

/**
 * The people who can sign in, managed through the caya-users edge function.
 *
 * Normal sign-up sends a confirmation email, and this project's email sender
 * refused to send — so no account was ever created. The function creates
 * sign-ins already confirmed, but only for the very first person (while no
 * ministry exists) or when an existing admin adds someone.
 */
export interface Member {
  user_id: string
  email: string
  role: 'admin' | 'member'
  added_at: string
}

async function users<T>(body: Record<string, unknown>, signedIn: boolean): Promise<T> {
  let token: string | undefined
  if (signedIn) {
    const current = loadSession()
    if (!current) throw new SyncError('Not signed in.', false, true)
    token = (await refreshed(current)).accessToken
  }
  const res = await call('/functions/v1/caya-users', { method: 'POST', body: JSON.stringify(body) }, token)
  const reply = (await res.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>
  if (!res.ok) throw new SyncError(reply.error ?? `Request failed (${res.status}).`)
  return reply as T
}

/** Whether anybody has set the ministry up yet. */
export async function ministryExists(): Promise<boolean> {
  return (await users<{ setUp: boolean }>({ action: 'status' }, false)).setUp
}

/** First time only: create the ministry and its first admin, then sign in. */
export async function setUpMinistry(ministry: string, email: string, password: string): Promise<SyncSession> {
  await users({ action: 'setup', ministry, email: email.trim(), password }, false)
  return signIn(email, password)
}

export function listMembers(): Promise<{ people: Member[]; isAdmin: boolean }> {
  return users({ action: 'list' }, true)
}

export async function addMember(email: string, password: string, admin: boolean): Promise<void> {
  await users({ action: 'add', email: email.trim(), password, role: admin ? 'admin' : 'member' }, true)
}

export async function removeMember(userId: string): Promise<void> {
  await users({ action: 'remove', userId }, true)
}

export async function setMemberPassword(userId: string, password: string): Promise<void> {
  await users({ action: 'password', userId, password }, true)
}
