#!/usr/bin/env node
// Once calendar access is granted, nothing short of taking it away in Google
// may ask for it again.
//
// Signing in with Google asks for an email address only, and the refresh token
// that came back replaced the stored one that could read the calendar. So
// every sign-out and back in ended in "Reconnect Google". A busy moment at
// Google (a 403 for too many requests) did the same.
//
// Runs the real auth.js and google.js against a fake Google and a fake
// google-token function. Google is played twice: carrying earlier permissions
// over when asked to, and not, because the app must hold up either way.
//
//   node tools/test-gcal-reconnect.js
const path = require('path');
const { pathToFileURL } = require('url');
const mod = f => pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href;

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

const RealDate = Date;
let clock = new RealDate(2026, 9, 20, 12).getTime();
globalThis.Date = class extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(clock); }
  static now() { return clock; }
};
const HOUR = 3600e3;

// ---- IndexedDB, as much as idb.js uses
const stores = new Map();
globalThis.indexedDB = {
  open() {
    const req = {};
    setTimeout(() => {
      req.result = {
        objectStoreNames: { contains: n => stores.has(n) },
        createObjectStore: n => { stores.set(n, new Map()); },
        transaction(name) {
          const t = {}, m = stores.get(name);
          const done = result => { setTimeout(() => t.oncomplete && t.oncomplete()); return { result }; };
          t.objectStore = () => ({
            get: k => done(structuredClone(m.get(k))),
            put: (v, k) => { m.set(k, structuredClone(v)); return done(k); },
            delete: k => { m.delete(k); return done(undefined); },
            getAll: () => done([...m.values()]), clear: () => { m.clear(); return done(undefined); },
            add: v => { m.set(m.size + 1, v); return done(m.size); }
          });
          return t;
        }
      };
      req.onupgradeneeded();
      req.onsuccess();
    });
    return req;
  }
};

// ---- Google and Supabase
const CALENDAR = 'https://www.googleapis.com/auth/calendar';
let carriesOver = true;          // does Google honour include_granted_scopes?
let granted = new Set();         // what the user has ever allowed this app
let n = 0, session = null, stored = null, edge = 'up', busy = null, infoUp = true;
const access = new Map(), refresh = new Map();     // token -> its scopes
const issue = scopes => {
  const a = 'access' + (++n);
  access.set(a, { scopes, until: clock + HOUR });
  return a;
};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
globalThis.location = { origin: 'http://x', pathname: '/', reload() {} };
globalThis.window = { supabase: { createClient: () => ({
  auth: {
    getSession: async () => ({ data: { session } }),
    signInWithOAuth: async ({ options }) => {
      const asked = options.scopes.split(' ');
      const scopes = new Set(asked);
      if (carriesOver && options.queryParams?.include_granted_scopes === 'true') granted.forEach(s => scopes.add(s));
      asked.forEach(s => granted.add(s));
      const r = 'refresh' + (++n);
      refresh.set(r, scopes);
      session = { user: { id: 'u1', app_metadata: { provider: 'google' } }, access_token: 'jwt',
        provider_token: issue(scopes), provider_refresh_token: r };
      return { data: {}, error: null };
    }
  },
  from: table => ({
    upsert: async row => { if (table === 'google_tokens') stored = row.refresh_token; return { error: null }; },
    select: () => ({ limit: async () => ({ data: [], error: null }) })
  })
}) } };

const reply = (status, body = {}) => ({ ok: status < 300, status, json: async () => body });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.pathname.endsWith('/functions/v1/google-token')) {
    if (edge === 'down') return reply(500);
    if (!refresh.has(stored)) return reply(404);
    return reply(200, { access_token: issue(refresh.get(stored)), expires_in: 3600 });
  }
  if (u.pathname.endsWith('/tokeninfo')) {
    if (!infoUp) throw new TypeError('Failed to fetch');
    const t = access.get(new URLSearchParams(init.body).get('access_token'));
    return t && t.until > clock ? reply(200, { scope: [...t.scopes].join(' ') }) : reply(400);
  }
  const t = access.get(String(init.headers?.Authorization).replace('Bearer ', ''));
  if (!t || t.until <= clock) return reply(401);
  if (!t.scopes.has(CALENDAR)) return reply(403, { error: { status: 'PERMISSION_DENIED',
    message: 'Request had insufficient authentication scopes.', errors: [{ reason: 'insufficientPermissions' }] } });
  if (busy) return reply(403, { error: { errors: [{ reason: busy }], message: 'Rate Limit Exceeded' } });
  return reply(200, { items: [] });
};

(async () => {
  const { initNet } = await import(mod('net.js'));
  const { S } = await import(mod('state.js'));
  const A = await import(mod('auth.js')), G = await import(mod('google.js'));
  initNet();
  S.user = { id: 'u1' };

  // What app.js does when Google sends someone back: SIGNED_IN, then a sync.
  const arrive = async () => {
    const r = await A.captureGoogleRefreshToken(session);
    if (r.ok) G.resetGoogleSyncBlock();
    await G.syncGoogleCalendar({ force: true });
  };
  // Hours on, so that no token is left in memory: signing out reloads the page.
  const signInAgain = async () => { clock += 2 * HOUR; G.resetGoogleSyncBlock(); await A.signInWithProvider('google'); await arrive(); };
  const connect = async () => { clock += 1000; await A.requestGoogleCalendarAccess(); G.resetGoogleSyncBlock(); await arrive(); };
  // Supabase renews its own session in this time, and drops Google's tokens.
  const later = async () => {
    clock += 2 * HOUR;
    session = { ...session, provider_token: undefined, provider_refresh_token: undefined };
    await G.syncGoogleCalendar({ force: true });
  };
  const why = G.googleSyncBlockedReason;

  for (const carries of [true, false]) {
    carriesOver = carries;
    const when = carries ? '' : ' (Google not carrying permissions over)';
    granted = new Set(); stored = null; clock += 24 * HOUR;

    await signInAgain();
    check('signed in, calendar never allowed: it asks once' + when, why() === 'needs-calendar-consent', String(why()));
    await connect();
    check('allowing the calendar starts the sync at once' + when, why() === null, String(why()));
    await later();
    check('...and it is still running hours later' + when, why() === null, String(why()));
    await signInAgain();
    check('signing out and back in with Google does not ask again' + when, why() === null, String(why()));
    await later();
    check('...nor hours after that' + when, why() === null, String(why()));
  }

  infoUp = false; carriesOver = true;
  await signInAgain(); await later();
  check('nor when Google cannot say what was allowed', why() === null, String(why()));
  infoUp = true;

  for (const reason of ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded']) {
    await connect();
    busy = reason;
    await later();
    check(`Google being busy (${reason}) does not ask for permission`, why() === null, String(why()));
    busy = null;
    G.resetGoogleSyncBlock();
  }

  carriesOver = false; edge = 'down';
  await signInAgain();
  check('nor does a short outage of our own server right after signing in', why() === null, String(why()));
  edge = 'up';
  await G.syncGoogleCalendar({ force: true });
  check('...and the next sync works', why() === null, String(why()));

  refresh.clear();
  await later();
  check('access taken away in Google still asks', why() === 'expired' || await G.verifyGoogleRefreshToken() === 'needs-consent');

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
