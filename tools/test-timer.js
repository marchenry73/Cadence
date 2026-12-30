#!/usr/bin/env node
// A focus timer that runs out while the app is closed is logged for the right
// person, on the day it ended, and only once that person is known.
//
// timer.js used to start ticking the moment it was imported, before boot knew
// who was signed in. A second later an expired timer was logged: with no user
// at all, or for whoever was signing in next, and dated at the launch rather
// than when the session ended (last night's session counted toward today).
// Signing out left the timer in localStorage for the next account.
// device.js is imported for real; it shares the storage key with timer.js.
//
//   node tools/test-timer.js
//
// Runs the real timer.js against a guest store (nothing queued or cached), a
// fake localStorage and a hand-driven setInterval.
process.env.TZ = 'America/Toronto';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const WWW = path.join(__dirname, '..', 'www', 'js');
const mod = f => pathToFileURL(path.join(WWW, f)).href;

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); }
};
globalThis.document = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.window = globalThis;
// Offline: what is queued stays queued and nothing reaches a server.
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });

// IndexedDB, as much as idb.js uses (save() caches and queues the row).
const stores = new Map();
let seq = 0;
globalThis.indexedDB = { open() {
  const req = {};
  setTimeout(() => {
    req.result = {
      objectStoreNames: { contains: n => stores.has(n) },
      createObjectStore: n => { stores.set(n, new Map()); },
      transaction(name) {
        const t = {}, m = stores.get(name);
        const done = result => { setTimeout(() => t.oncomplete?.()); return { result }; };
        t.objectStore = () => ({
          get: k => done(structuredClone(m.get(k))),
          put: (v, k) => { m.set(k, structuredClone(v)); return done(k); },
          delete: k => { m.delete(k); return done(undefined); },
          getAll: () => done([...m.values()].map(v => structuredClone(v))),
          getAllKeys: () => done([...m.keys()]),
          clear: () => { m.clear(); return done(undefined); },
          add: v => { const k = ++seq; m.set(k, { ...structuredClone(v), seq: k }); return done(k); }
        });
        return t;
      }
    };
    req.onupgradeneeded(); req.onsuccess();
  });
  return req;
} };

// Intervals run only when the test says so.
const intervals = new Map();
let nextId = 1;
globalThis.setInterval = fn => { const id = nextId++; intervals.set(id, fn); return id; };
globalThis.clearInterval = id => { intervals.delete(id); };
const runTicks = () => [...intervals.values()].forEach(fn => fn());

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

const KEY = 'cadence.timer';
const ME = 'me', OTHER = 'other';
// Yesterday 23:50 local: a session that ended before midnight.
const lastNight = (() => { const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(23, 50, 0, 0); return d.getTime(); })();
const stored = extra => store.set(KEY, JSON.stringify({ label: 'Write', minutes: 25, remaining: 1500, ...extra }));

(async () => {
  // As at launch: a timer left running, which ran out last night.
  stored({ endsAt: lastNight, owner: ME });

  let S, timer, localDay;
  try {
    ({ S } = await import(mod('state.js')));
    ({ localDay } = await import(mod('util.js')));
    timer = await import(mod('timer.js'));
  } catch (e) {
    console.error('Could not import timer.js and its modules: ' + e.message);
    console.error('The focus timer is untested. That is a failure, not a skip.');
    process.exit(1);
  }
  S.guest = false;           // a signed-in launch: the timer is persisted
  S.user = null;            // boot has not found the session yet
  S.activity = [];
  const focus = () => S.activity.filter(a => a.kind === 'focus');

  runTicks();
  check('nothing is logged before the account is known', focus().length === 0,
    JSON.stringify(focus()));

  S.user = { id: ME };
  check('resumeTimer exists', typeof timer.resumeTimer === 'function');
  if (typeof timer.resumeTimer !== 'function') return finish();
  timer.resumeTimer(ME);
  runTicks();
  check('once it is, the session is logged once', focus().length === 1, `${focus().length} rows`);
  const row = focus()[0] || {};
  check('…for that account', row.user_id === ME, String(row.user_id));
  check('…on the day it ended, not the day the app opened', localDay(row.at) === localDay(new Date(lastNight).toISOString()),
    `${row.at}`);
  check('…with its label and length', row.detail === 'Write' && row.minutes === 25, JSON.stringify(row));
  check('…and the timer is stopped', !timer.snapshot().running);
  timer.resumeTimer(ME);
  runTicks();
  check('resuming again does not log it twice', focus().length === 1, `${focus().length} rows`);

  // Another account's timer on this device.
  S.activity = [];
  stored({ endsAt: lastNight, owner: OTHER });
  timer.resumeTimer(ME);
  runTicks();
  check("another account's finished timer is not logged as mine", focus().length === 0, JSON.stringify(focus()));
  check('…and is cleared', !timer.snapshot().running && !store.has(KEY));

  stored({ endsAt: Date.now() + 10 * 60000, owner: OTHER });
  timer.resumeTimer(ME);
  check("another account's running timer does not carry on", !timer.snapshot().running);

  // An older timer saved before owners were recorded.
  stored({ endsAt: Date.now() + 10 * 60000 });
  timer.resumeTimer(ME, { adopt: false });
  check('an unowned timer is dropped when the device changed hands', !timer.snapshot().running);
  stored({ endsAt: Date.now() + 10 * 60000 });
  timer.resumeTimer(ME, { adopt: true });
  check('…and kept when the device is still this account\'s', timer.snapshot().running);

  // Still running: it keeps going and logs when it ends.
  S.activity = [];
  const realNow = Date.now;
  stored({ endsAt: realNow() + 60000, owner: ME });
  timer.resumeTimer(ME);
  check('a timer still running carries on', timer.snapshot().running);
  Date.now = () => realNow() + 61000;
  runTicks();
  Date.now = realNow;
  check('…and is logged for me when it ends', focus().length === 1 && focus()[0].user_id === ME, JSON.stringify(focus()));

  // A timer started now belongs to whoever started it.
  timer.startTimer(25, 'Read');
  const saved = JSON.parse(store.get(KEY) || 'null');
  check('starting a timer records whose it is', saved?.owner === ME, JSON.stringify(saved));
  timer.pauseTimer();
  check('…and pausing keeps it', JSON.parse(store.get(KEY) || '{}').owner === ME);

  check('clearTimer exists', typeof timer.clearTimer === 'function');
  if (typeof timer.clearTimer === 'function') {
    timer.startTimer(25, 'Read');
    timer.clearTimer();
    check('clearTimer stops the timer', !timer.snapshot().running && intervals.size === 0);
    check('…and forgets it on this device', !store.has(KEY));
  }

  // signOut() and deleteAccount() hand the device back through device.js and
  // then reload, which is what stops the ticking.
  const device = await import(mod('device.js'));
  stored({ endsAt: Date.now() + 10 * 60000, owner: ME });
  await device.releaseDevice(ME);
  check('signing out forgets the stored timer', !store.has(KEY));
  stored({ endsAt: Date.now() + 10 * 60000, owner: ME });
  await device.eraseAccount(ME);
  check('so does deleting the account', !store.has(KEY));
  const auth = fs.readFileSync(path.join(WWW, 'auth.js'), 'utf8');
  check('signOut() and deleteAccount() go through device.js',
    /releaseDevice\(S\.user\?\.id\)/.test(auth) && /eraseAccount\(S\.user\?\.id\)/.test(auth));
  const app = fs.readFileSync(path.join(WWW, 'app.js'), 'utf8');
  check('afterSignIn resumes the timer for the signed-in account', /resumeTimer\(S\.user\?\.id/.test(app));
  const src = fs.readFileSync(path.join(WWW, 'timer.js'), 'utf8');
  check('timer.js no longer ticks at import', !/^if \(snapshot\(\)\.running\) tick\(\);/m.test(src));

  finish();
  // Let the fake IndexedDB's writes settle, then leave.
  setTimeout(() => process.exit(failed ? 1 : 0), 200);
})().catch(e => { console.error(e); process.exit(1); });

function finish() {
  if (failed) {
    console.error(`\n${failed} of ${total} failed.`);
    process.exit(1);
  }
  console.log(`\nAll ${total} passed.`);
}
