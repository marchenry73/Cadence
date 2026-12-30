// Authentication and the account lifecycle, including real self-service
// deletion (a Play Store and GDPR requirement, and simply the right thing).
import { sb, rpc, flush, isNetworkError, problem } from './net.js';
import { CONFIG } from './config.js';
import { S, notify } from './state.js';
import { releaseDevice, eraseAccount } from './device.js';
import { flushImageDeletes } from './images.js';

// Imported at the moment it is needed, not at the top: notify.js pulls in
// the UI layer, which auth (and google.js through it) should not load. The
// app has already loaded it by then, so this never touches the network.
async function clearTaskSummary() {
  try { (await import('./notify.js')).clearTaskSummary(); } catch { /* nothing to clear */ }
}

// An Undo still on screen would put this account's row back after it left.
// Closing it also queues its image deletions, so it goes before the uploads.
async function closeUndo() {
  try {
    const [{ hideToast }, { commitUndo }] = await Promise.all([import('./ui.js'), import('./undo.js')]);
    hideToast(); commitUndo();
  } catch { /* nothing open */ }
}

// Wait for `work`, but not forever: on a connection that is up but dead, a
// request can hang for minutes and the Sign out button would do nothing.
const within = (work, ms) => Promise.race([
  Promise.resolve(work).catch(() => {}), new Promise(done => setTimeout(done, ms))]);

// End the session on this device. The SDK keeps it when the server cannot be
// reached, so signing out offline reloaded into the same account. Removing
// what it stored is what it does itself once the server answers.
async function endSession() {
  await within(sb.auth.signOut(), 5000);
  try { ['', '-user', '-code-verifier'].forEach(s => localStorage.removeItem(sessionKey() + s)); } catch { /* storage off */ }
}

// Where the SDK keeps the session.
const sessionKey = () => sb.auth.storageKey
  || `sb-${new URL(CONFIG.supabaseUrl).hostname.split('.')[0]}-auth-token`;

function storedSession() {
  try {
    const s = JSON.parse(localStorage.getItem(sessionKey()));
    return s?.user?.id ? s : null;
  } catch { return null; }
}

// Who is signed in, for opening the app. An access token lasts about an hour,
// and one that has run out cannot be renewed without a connection. The SDK
// then reports no session at all, which would show the sign-in screen to
// someone whose account and data are right here. So a failure to REACH the
// server falls back to the stored session; a refusal FROM it does not. The
// stored one only opens this account's cache: the server still checks every
// request, and if it has ended the session, SIGNED_OUT follows on reconnect.
export async function currentSession() {
  const stored = storedSession();
  if (stored && !navigator.onLine) return stored;
  const { data, error } = await sb.auth.getSession();
  if (data?.session) return data.session;
  const unreachable = error && (error.name === 'AuthRetryableFetchError' || isNetworkError(error));
  return stored && unreachable ? stored : null;
}

export function onAuthChange(fn) {
  return sb.auth.onAuthStateChange((event, session) => fn(event, session));
}

const looksLikeEmail = s => /\S+@\S+\.\S+/.test(s);

// The sign-in and forgot-password fields both take an email or a username.
async function emailFor(identifier) {
  const typed = identifier.trim();
  if (looksLikeEmail(typed)) return typed;
  const resolved = await rpc('email_for_username', { uname: typed });
  if (!resolved) throw problem('auth.noUser');
  return resolved;
}

export async function signIn(identifier, password) {
  const email = await emailFor(identifier);
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signUp({ email, password, username, name }) {
  const clean = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(clean)) throw problem('auth.usernameRule');
  const free = await rpc('username_available', { uname: clean });
  if (!free) throw problem('auth.usernameTaken');

  // Email confirmation may be on, in which case there is no session yet and
  // the profile is written on first sign-in instead, perhaps on another
  // device. The name and username travel with the account until then.
  const { data, error } = await sb.auth.signUp({
    email: email.trim(), password, options: { data: { username: clean, full_name: name || null } }
  });
  if (error) throw error;
  // With confirmation on, an address that already has an account is reported
  // as a success, with no identities, and no email is sent.
  if (!data.session && data.user?.identities?.length === 0) throw problem('auth.emailTaken');
  if (data.session) await ensureProfile({ username: clean, full_name: name });
  return data;
}

export async function resetPassword(identifier) {
  const { error } = await sb.auth.resetPasswordForEmail(await emailFor(identifier), {
    redirectTo: location.origin + location.pathname
  });
  if (error) throw error;
}

// What is wrong with a new password, as a translation key, or null. The
// server may be stricter (problemKey() in net.js).
export function passwordProblem(password, repeat) {
  if (password.length < 8) return 'auth.passwordShort';
  return password === repeat ? null : 'auth.passwordMismatch';
}

// For whoever is signed in, which includes someone who followed a reset link.
export async function setPassword(password) {
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw error;
}

export async function usernameAvailable(u) {
  const clean = String(u || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(clean)) return false;
  return await rpc('username_available', { uname: clean });
}

// Usernames to try for an account that has not got one: what was typed at
// sign-up, else the start of the email, then variants of it. The database
// wants 3 to 20 of [a-z0-9_], and no two alike.
function usernameIdeas(user) {
  const wanted = user.user_metadata?.username || (user.email || '').split('@')[0];
  const base = String(wanted).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20) || 'user';
  const variant = () => `${base.slice(0, 15)}_${1000 + Math.floor(Math.random() * 9000)}`;
  const ideas = Array.from({ length: 5 }, variant);
  return base.length >= 3 ? [base, ...ideas] : ideas;
}

const DUPLICATE = '23505';

export async function ensureProfile(patch = {}) {
  const user = S.user || (await sb.auth.getUser()).data.user;
  if (!user) return null;
  const { data: existing, error: readError } = await sb.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
  // "Could not look" is not "has none": carrying on would write a made-up
  // username over the real one.
  if (readError) throw readError;
  if (existing && !Object.keys(patch).length) { S.profile = existing; return existing; }

  const row = {
    user_id: user.id,
    full_name: existing?.full_name ?? user.user_metadata?.full_name ?? null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    ...patch
  };
  // A name someone chose is tried once and refused out loud. One made up
  // here is swapped for another if it is taken.
  const chosen = patch.username || existing?.username;
  const names = chosen ? [chosen] : usernameIdeas(user);
  let result;
  for (const username of names) {
    result = await sb.from('profiles').upsert({ ...row, username }, { onConflict: 'user_id' }).select().maybeSingle();
    if (result.error?.code !== DUPLICATE) break;
  }
  if (result.error) throw result.error;
  S.profile = result.data;
  notify('profile');
  return result.data;
}

export async function saveProfile(patch) {
  const { data, error } = await sb.from('profiles')
    .update(patch).eq('user_id', S.user.id).select().maybeSingle();
  if (error) throw error;
  S.profile = data;
  notify('profile');
  return data;
}

export async function signOut() {
  await closeUndo();
  // Send what is queued while there is still a session. Whatever cannot go
  // now (no connection) stays on the device under this account and is sent
  // the next time it signs in here.
  await within(flush(), 8000);
  await within(flushImageDeletes(), 4000);
  // The task shade is an ongoing notification the user cannot swipe away,
  // and it lists this account's task titles. Leaving it up would show them
  // on the sign-in screen and to whoever signs in next.
  await clearTaskSummary();
  // If storage fails here the cache still names its owner, so the next
  // account to sign in will not be shown it.
  try { await releaseDevice(S.user?.id); } catch {}
  await endSession();
  location.reload();
}

// Throws if the server did not delete the account, and then nothing here is
// touched. It used to erase the device and sign out either way, so someone
// offline was told, in effect, that their account was gone when it was not.
export async function deleteAccount() {
  await rpc('delete_my_account');
  await clearTaskSummary();
  try { await eraseAccount(S.user?.id); } catch {}
  await endSession();
  location.reload();
}


// ------------------------------------------------------------------ OAuth
//
// Google refuses to run OAuth inside an embedded WebView (it returns
// disallowed_useragent), which is exactly what the Capacitor Android build
// is. So the two platforms take different routes to the same place:
//
//   web     — ordinary redirect in the current tab, back to the app URL.
//   native  — open the consent screen in a REAL browser tab, then catch the
//             redirect coming back through the app's custom URL scheme and
//             install the session by hand.
//
// The native path needs `com.yourname.kingdomos://auth` allowlisted under
// Supabase → Authentication → URL Configuration → Redirect URLs, and the
// matching BROWSABLE intent-filter in AndroidManifest.xml.
const NATIVE_REDIRECT = 'com.yourname.kingdomos://auth';

let abandonNative = null;    // ends the native attempt still waiting, if any

const isNative = () => !!window.Capacitor?.isNativePlatform?.();

// Google only needs email+profile to identify someone. calendar.readonly is
// a *sensitive* scope: asking for it here would drag the whole sign-in flow
// into Google's verification review, so it is requested separately, later,
// only if the user actually imports a calendar.
const GOOGLE_SCOPES = 'email profile';

export async function signInWithProvider(provider = 'google', { extraScopes = '' } = {}) {
  const options = {
    redirectTo: isNative() ? NATIVE_REDIRECT : location.origin + location.pathname,
    scopes: provider === 'google' ? (GOOGLE_SCOPES + (extraScopes ? ' ' + extraScopes : '')) : undefined,
    // include_granted_scopes: whatever this person allowed before comes along.
    // Without it, signing in again gave a key that could not read the calendar.
    queryParams: provider === 'google' ? { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' } : undefined
  };

  if (!isNative()) {
    const { data, error } = await sb.auth.signInWithOAuth({ provider, options });
    if (error) throw error;
    return data;
  }

  // Native: ask Supabase for the URL instead of letting it navigate the
  // WebView, then hand that URL to the system browser.
  const { data, error } = await sb.auth.signInWithOAuth({
    provider, options: { ...options, skipBrowserRedirect: true }
  });
  if (error) throw error;
  if (!data?.url) throw new Error('Could not start Google sign-in');

  const { Browser, App } = window.Capacitor.Plugins;
  // Closing the browser without signing in reports nothing, so that attempt is
  // still listening. Left there, it would take the next one's one-time code
  // and whichever came second would fail.
  abandonNative?.();
  const session = await new Promise((resolve, reject) => {
    let settled = false;
    let handle = null;
    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      handle?.remove?.();
      Browser?.close?.().catch(() => {});
      fn(arg);
    };
    // Not finish(): that closes the browser, which the new attempt is opening.
    abandonNative = () => { settled = true; handle?.remove?.(); resolve(null); };

    App.addListener('appUrlOpen', async ({ url }) => {
      if (settled || !url || !url.startsWith(NATIVE_REDIRECT)) return;
      try {
        // Supabase returns either ?code=... (PKCE) or #access_token=...
        const u = new URL(url);
        const hash = new URLSearchParams((u.hash || '').replace(/^#/, ''));
        const err = u.searchParams.get('error_description') || hash.get('error_description');
        if (err) return finish(reject, new Error(err));

        const code = u.searchParams.get('code');
        if (code) {
          const r = await sb.auth.exchangeCodeForSession(code);
          if (r.error) return finish(reject, r.error);
          return finish(resolve, r.data.session);
        }
        const access_token = hash.get('access_token');
        const refresh_token = hash.get('refresh_token');
        if (access_token && refresh_token) {
          const r = await sb.auth.setSession({ access_token, refresh_token });
          if (r.error) return finish(reject, r.error);
          return finish(resolve, r.data.session);
        }
        finish(reject, new Error('Google sign-in returned nothing usable'));
      } catch (e) {
        finish(reject, e);
      }
    }).then(h => {
      handle = h;
      // If the listener registered only after the redirect already fired,
      // the promise would hang forever — bail out rather than freeze.
      if (settled) h.remove?.();
    });

    Browser.open({ url: data.url }).catch(e => finish(reject, e));
  });

  return { session, user: session?.user || null };
}

// Calendar access is asked for only when someone actually imports a
// calendar — a second, narrower consent rather than a scary one at
// sign-up. Re-running OAuth with the extra scope upgrades the same
// account; it does not create a second one.
export function requestGoogleCalendarAccess() {
  return signInWithProvider('google', { extraScopes: CALENDAR_SCOPE });
}

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';

// Does this access token reach the calendar? Null when Google cannot say (no
// connection, or the token has run out).
async function reachesCalendar(token) {
  if (!token) return null;
  try {
    const res = await fetch('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST', body: new URLSearchParams({ access_token: token })
    });
    return res.ok ? String((await res.json()).scope || '').split(' ').includes(CALENDAR_SCOPE) : null;
  } catch { return null; }
}

// The Google access token Supabase hands back after OAuth — what a live
// calendar import needs. Null when the user signed in with a password.
//
// Supabase never refreshes this, and Google expires it after about an
// hour, so a session token alone means sync dies quietly after one hour.
// When it runs out we trade the stored refresh token for a fresh one via
// the google-token Edge Function (the exchange needs the Google client
// secret, which must never reach a browser).
let cachedToken = null;      // { token, expiresAt }
let lastCaptured = null;     // the refresh token last seen on a session

// Google issues the refresh token exactly once, on the FIRST consent with
// access_type=offline, and Supabase surfaces it ONLY on the session object
// handed to the auth-state listener — it is never persisted to storage, so
// by the next page load it is gone for good.
//
// The first version of this called getSession() during boot and quietly
// found nothing, because by then the value had already been dropped. It
// now takes the session directly from the SIGNED_IN event, which is the
// one moment the token is guaranteed to exist.
//
// Returns a reason rather than a bare boolean: a silent false here is
// indistinguishable from "worked", and this failing is exactly what makes
// sync start nagging for a reconnect later.
export async function captureGoogleRefreshToken(session = null) {
  if (!session) {
    const { data } = await sb.auth.getSession();
    session = data?.session;
  }
  if (!session?.user?.id) return { ok: false, reason: 'no_session' };
  const refresh = session.provider_refresh_token;
  // A password sign-in legitimately has none; so does a Google sign-in where
  // Google decided not to re-issue one (it only does so with prompt=consent).
  if (!refresh) return { ok: false, reason: 'no_refresh_token_in_session' };
  // Just back from Google: a token fetched before that may know less than this
  // one. (The SDK repeats SIGNED_IN on every return to the tab.)
  if (refresh !== lastCaptured) { lastCaptured = refresh; cachedToken = null; }
  // The stored key exists to sync the calendar. One that cannot must not
  // replace one that can, or the user is asked to reconnect for signing in.
  if (await reachesCalendar(session.provider_token) === false) return { ok: false, reason: 'no_calendar_scope' };

  const { error } = await sb.from('google_tokens')
    .upsert({ user_id: session.user.id, refresh_token: refresh, updated_at: new Date().toISOString() },
            { onConflict: 'user_id' });
  if (error) return { ok: false, reason: 'write_failed', detail: error.message };
  return { ok: true, reason: 'stored' };
}

// Why the last refresh failed, so a caller can tell a permanent problem
// (nothing stored, access revoked -> the user must reconnect) from a
// transient one (function down, no network -> just try again shortly).
// Latching sync off for a transient blip would demand a pointless tap.
let lastRefreshFailure = null;   // 'needs_consent' | 'transient' | null
export function googleRefreshFailureReason() { return lastRefreshFailure; }

// A password account has no Google refresh token and never will, so the
// launch check must not mistake that for something broken. Reads the
// identity Supabase recorded at sign-up rather than guessing from whether
// a token happens to be present right now.
export async function isGoogleAccount() {
  const { data } = await sb.auth.getSession();
  const meta = data?.session?.user?.app_metadata || {};
  return meta.provider === 'google' || (meta.providers || []).includes('google');
}

async function refreshViaEdge() {
  const { data } = await sb.auth.getSession();
  const jwt = data?.session?.access_token;
  if (!jwt) return null;
  try {
    const res = await fetch(`${CONFIG.supabaseUrl}/functions/v1/google-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' }
    });
    if (!res.ok) {
      // 404 covers both "never stored" and "revoked", and neither is fixable
      // by retrying — only by asking the user for consent again.
      lastRefreshFailure = res.status === 404 ? 'needs_consent' : 'transient';
      return null;
    }
    const body = await res.json();
    if (!body?.access_token) { lastRefreshFailure = 'transient'; return null; }
    // Expire our copy a minute early so a token never dies mid-request.
    cachedToken = {
      token: body.access_token,
      expiresAt: Date.now() + Math.max(0, (Number(body.expires_in) || 3600) - 60) * 1000
    };
    lastRefreshFailure = null;
    return cachedToken.token;
  } catch {
    lastRefreshFailure = 'transient';   // network blip, not a consent problem
    return null;
  }
}

export async function providerToken({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.token;
  if (forceRefresh) cachedToken = null;
  if (!forceRefresh) {
    // Right after sign-in the session token is real and unexpired — use it
    // rather than burning an Edge Function call on every sync.
    const { data } = await sb.auth.getSession();
    const fromSession = data?.session?.provider_token;
    if (fromSession) return fromSession;
  }
  return await refreshViaEdge();
}
