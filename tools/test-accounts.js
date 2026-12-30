#!/usr/bin/env node
// What is on this device belongs to the account that made it.
//
// Signing out used to wipe IndexedDB whether or not the queued edits had been
// uploaded, so offline work was erased. A session that ended by itself wiped
// nothing, so the next account to sign in opened the last one's blocks and
// tried to upload its edits under the wrong name.
//
// Runs the real auth, state, net and idb modules against an in-memory
// IndexedDB and a fake Supabase that enforces "own rows only", as RLS does.
// launch() re-imports every module, which is what location.reload() amounts
// to: memory is gone, IndexedDB and localStorage are not.
//
//   node tools/test-accounts.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- IndexedDB, as much as idb.js uses
const stores = new Map();
let seq = 0;
let activity = 0;              // counts every database call and upload; see settle()
globalThis.indexedDB = {
  open() {
    const req = {};
    setTimeout(() => {
      req.result = {
        objectStoreNames: { contains: n => stores.has(n) },
        createObjectStore: n => { if (!stores.has(n)) stores.set(n, new Map()); },
        transaction(name) {
          const t = {}, m = stores.get(name);
          const done = result => { activity++; setTimeout(() => t.oncomplete && t.oncomplete()); return { result }; };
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
      req.onupgradeneeded();
      req.onsuccess();
    });
    return req;
  }
};

// ---- browser
const net = { onLine: true };
Object.defineProperty(globalThis, 'navigator', { value: net, configurable: true });
const ls = new Map();
globalThis.localStorage = {
  getItem: k => ls.has(k) ? ls.get(k) : null,
  setItem: (k, v) => { ls.set(k, String(v)); },
  removeItem: k => { ls.delete(k); }
};
let reloads = 0;
globalThis.location = { origin: 'http://x', pathname: '/', reload: () => { reloads++; } };
globalThis.structuredClone ??= v => JSON.parse(JSON.stringify(v));

// ---- Supabase. The session lives in localStorage, as the SDK keeps it, and
// signOut() keeps it when the request fails, which is what the SDK does.
const SESSION = 'sb-test-auth-token';
const db = new Map();          // table -> Map(id -> row)
const tbl = t => { if (!db.has(t)) db.set(t, new Map()); return db.get(t); };
const writes = [];
let hang = null;               // a promise every upsert waits for
let rpcError = null;
const offline = () => { if (!net.onLine) throw new TypeError('Failed to fetch'); };
const who = () => JSON.parse(localStorage.getItem(SESSION) || 'null')?.user.id || null;

function query(table) {
  const f = { eq: [], gt: [] };
  const rows = () => {
    offline();
    return [...tbl(table).values()]
      .filter(r => f.eq.every(([k, v]) => r[k] === v) && f.gt.every(([k, v]) => r[k] > v))
      .filter(r => r.user_id === who())
      .map(r => structuredClone(r));
  };
  const q = {
    select: () => q, order: () => q, limit: () => q,
    eq: (k, v) => { f.eq.push([k, v]); return q; },
    gt: (k, v) => { f.gt.push([k, v]); return q; },
    maybeSingle: async () => ({ data: rows()[0] || null, error: null }),
    then: (res, rej) => { try { res({ data: rows(), error: null }); } catch (e) { rej(e); } },
    upsert: async row => {
      offline();
      if (hang) await hang;
      activity++;
      writes.push({ as: who(), table, row: structuredClone(row) });
      if (row.user_id !== who()) return { error: { message: 'new row violates row-level security policy' } };
      tbl(table).set(row.id || row.user_id, structuredClone(row));
      return { error: null };
    }
  };
  return q;
}
globalThis.window = { supabase: { createClient: () => ({
  auth: {
    storageKey: SESSION,
    getSession: async () => ({ data: { session: JSON.parse(localStorage.getItem(SESSION) || 'null') } }),
    signOut: async () => {
      if (!net.onLine) return { error: { message: 'Failed to fetch' } };
      localStorage.removeItem(SESSION);
      return { error: null };
    }
  },
  from: query,
  rpc: async () => { offline(); return { data: null, error: rpcError }; }
}) } };

// ---- a launch of the app, as far as the data layer goes
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-acc-'));
let launches = 0;
async function launch(uid) {
  // A fresh copy of the modules, because node caches them by path.
  const dir = path.join(tmp, 'l' + (++launches));
  fs.cpSync(JS, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  const mod = f => import(pathToFileURL(path.join(dir, f)).href);
  const N = await mod('net.js'), St = await mod('state.js'), A = await mod('auth.js'), I = await mod('idb.js');
  N.initNet();
  if (uid) localStorage.setItem(SESSION, JSON.stringify({ user: { id: uid } }));
  St.S.user = { id: who() };
  const changed = await St.loadFromCache();
  return { N, A, I, S: St.S, St, changed, titles: () => St.S.events.map(e => e.title).sort().join() };
}
const outbox = () => [...(stores.get('outbox') || new Map()).values()];
const serverTitles = uid => [...tbl('events').values()].filter(r => r.user_id === uid && !r.deleted_at).map(r => r.title).sort().join();
// Until the database and the server have been left alone for 20 turns of the
// event loop, and never under 80 ms. Turns, not only time: on a busy PC the
// upload took longer than any fixed wait.
const settle = async () => {
  await sleep(80);
  for (let quiet = 0, seen = activity; quiet < 20; quiet++) {
    await sleep(0);
    if (activity !== seen) { seen = activity; quiet = -1; }
  }
};
const reset = () => { stores.forEach(m => m.clear()); ls.clear(); db.clear(); writes.length = 0; reloads = 0; net.onLine = true; hang = null; rpcError = null; };
const block = (app, title, extra = {}) => app.St.save('events', { title, day: '2026-12-12', start_min: 600, end_min: 660, ...extra });

(async () => {
  // ------------------------------------------------- offline, sign out, back
  let app = await launch('ann');
  block(app, 'Online'); await settle();
  net.onLine = false;
  block(app, 'Offline'); await settle();
  check('an edit made offline waits in the queue', outbox().length === 1 && await app.N.outboxCount() === 1);
  await app.A.signOut();
  check('signing out offline keeps the unsent edit', outbox().some(o => o.row.title === 'Offline'), JSON.stringify(outbox()));
  check('...and really signs out, though the server was not reached', who() === null);
  check('...and reloads', reloads > 0);
  check('...and clears the cached blocks from the device', !JSON.stringify([...stores.get('cache').values()]).includes('Online'));

  // Someone else uses the device in between.
  net.onLine = true;
  app = await launch('bob');
  check('another account sees none of it', app.titles() === '', app.titles());
  check('...and is not told it has changes waiting', await app.N.outboxCount() === 0);
  block(app, 'Bob block'); await settle();
  await app.N.flush();
  check('another account never sends it', !writes.some(w => w.as === 'bob' && w.row.user_id === 'ann'), JSON.stringify(writes));
  check('...and is not told a write was refused', (await app.N.droppedWrites()).length === 0);
  check('its own work uploads past the waiting edit', serverTitles('bob') === 'Bob block');
  await app.A.signOut();
  check('that sign-out does not touch the first account\'s edit', outbox().some(o => o.row.title === 'Offline'));

  app = await launch('ann');
  check('signing back in shows the unsent edit', app.titles().includes('Offline'), app.titles());
  await app.N.flush();
  check('...and uploads it', serverTitles('ann') === 'Offline,Online', serverTitles('ann'));
  check('...and then the queue is empty', outbox().length === 0);

  // ------------------------------------------------- a deletion made offline
  net.onLine = false;
  app.St.remove('events', app.S.events.find(e => e.title === 'Offline').id); await settle();
  await app.A.signOut();
  net.onLine = true;
  app = await launch('ann');
  await app.St.syncNow({ full: true });
  check('a block deleted offline does not reappear from the server', app.titles() === 'Online', app.titles());

  // ------------------------------------------------- a session ending itself
  reset();
  app = await launch('ann');
  block(app, 'Private'); app.St.savePrefs({ nickname: 'Annie' }); await settle();
  net.onLine = false;
  block(app, 'Unsent'); await settle();
  localStorage.removeItem(SESSION);       // expired: no sign-out ran
  net.onLine = true;
  app = await launch('bob');
  check('after an expired session the next account starts empty', app.titles() === '' && app.S.prefs.nickname === null,
    app.titles() + ' ' + app.S.prefs.nickname);
  check('...and is reported as a change of account', app.changed === true);
  await app.N.flush();
  check('...and its launch sends nothing for the other account', !writes.some(w => w.as === 'bob'));
  app = await launch('ann');
  check('the first account still has its unsent edit', app.titles() === 'Unsent', app.titles());
  app = await launch('ann');
  check('the same account relaunching keeps its cache', app.titles().includes('Unsent') && app.changed === false);

  // ------------------------------------------------- upgrading from before
  // Devices in use today have no owner recorded and untagged queue entries.
  const row = (id, u, title) => ({ id, user_id: u, title, updated_at: '2026-12-11T10:00:00.000Z' });
  const legacy = () => {
    stores.get('cache').set('events', [row('e1', 'ann', 'Old')]);
    stores.get('cache').set('prefs', { user_id: 'ann', nickname: 'Annie' });
    stores.get('outbox').set(++seq, { seq, table: 'events', row: row('e2', 'ann', 'Old unsent'), at: 1 });
    stores.get('meta').set('rejected', [{ table: 'events', id: 'x' }]);
  };
  reset(); legacy(); net.onLine = false;
  app = await launch('ann');
  check('updating the app keeps the cache and the queue', app.titles() === 'Old,Old unsent' && await app.N.outboxCount() === 1, app.titles());
  check('...and the warning about refused writes', (await app.N.droppedWrites()).length === 1);
  reset(); legacy();
  app = await launch('bob');
  check('but a cache from another account is not adopted', app.titles() === '' && (await app.N.droppedWrites()).length === 0, app.titles());
  app = await launch('ann');
  check('...and its owner gets the warning and the edit back', (await app.N.droppedWrites()).length === 1 && app.titles() === 'Old unsent', app.titles());

  // ------------------------------------------------- side queues travel too
  reset();
  app = await launch('ann');
  await app.I.metaSet('imageDeletes', [{ path: 'ann/a.webp', tries: 0 }]);
  await app.I.metaSet('google.pendingDeletes', ['g:1']);
  net.onLine = false;
  await app.A.signOut();
  net.onLine = true;
  app = await launch('bob');
  check('another account does not inherit queued image or Google deletes',
    (await app.I.metaGet('imageDeletes', [])).length === 0 && (await app.I.metaGet('google.pendingDeletes', [])).length === 0);
  app = await launch('ann');
  check('...and they come back with their owner',
    (await app.I.metaGet('imageDeletes', [])).length === 1 && (await app.I.metaGet('google.pendingDeletes', [])).join() === 'g:1');

  // ------------------------------------------------- an old edit comes back
  reset();
  app = await launch('ann');
  const b = block(app, 'v1'); await settle();
  net.onLine = false;
  app.St.save('events', { id: b.id, title: 'old device' }); await settle();
  await app.A.signOut();
  net.onLine = true;
  const later = new Date(Date.now() + 36e5).toISOString();
  tbl('events').set(b.id, { ...b, title: 'newer elsewhere', updated_at: later });
  app = await launch('ann');
  await app.N.flush();
  check('a leftover edit does not overwrite a newer one made elsewhere', serverTitles('ann') === 'newer elsewhere', serverTitles('ann'));
  check('...and does not stay queued', outbox().length === 0);

  // ------------------------------------------------- editing during an upload
  reset();
  app = await launch('ann');
  let open; hang = new Promise(r => { open = r; });
  const c = block(app, 'draft'); await settle();
  app.St.save('events', { id: c.id, title: 'final' }); await settle();
  hang = null; open();
  await settle(); await settle();
  check('an edit made during an upload is sent without another nudge',
    serverTitles('ann') === 'final' && outbox().length === 0, serverTitles('ann') + ' queued ' + outbox().length);

  // Sign-out while an upload is already running has to wait for it.
  hang = new Promise(r => { open = r; });
  block(app, 'last one'); await settle();
  const leaving = app.A.signOut();
  await settle(); hang = null; open();
  await leaving;
  check('signing out mid-upload waits for it and leaves nothing behind',
    serverTitles('ann') === 'final,last one' && outbox().length === 0, serverTitles('ann'));

  // ------------------------------------------------- deleting the account
  reset();
  app = await launch('ann');
  net.onLine = false;
  block(app, 'Keep me'); await settle();
  let threw = false;
  await app.A.deleteAccount().catch(() => { threw = true; });
  check('a deletion that failed is reported, not treated as done', threw && reloads === 0);
  check('...and nothing on the device is erased', who() === 'ann' && outbox().length === 1);
  net.onLine = true; rpcError = { message: 'boom' }; threw = false;
  await app.A.deleteAccount().catch(() => { threw = true; });
  check('the same when the server refuses', threw && who() === 'ann' && outbox().length === 1);
  rpcError = null;
  stores.get('outbox').set(++seq, { seq, uid: 'bob', table: 'events', row: row('e9', 'bob', 'Bob unsent'), at: 1 });
  await app.A.deleteAccount();
  check('a real deletion erases that account here', who() === null && !outbox().some(o => o.row.user_id === 'ann'));
  check('...but not another account\'s unsent work', outbox().some(o => o.row.title === 'Bob unsent'));

  // ------------------------------------------------- wiring
  const src = f => fs.readFileSync(path.join(JS, f), 'utf8');
  const so = src('auth.js').split('export async function signOut')[1].split('export async function deleteAccount')[0];
  check('sign-out closes an open Undo before it uploads',
    so.indexOf('closeUndo()') > 0 && so.indexOf('closeUndo()') < so.indexOf('flush()'));
  check('the sign-out sheet says what has not uploaded', /signOutPending/.test(src('view.settings.js')));
  check('app.js sends leftover edits at launch', /flushImageDeletes\(\)\.catch[^\n]*\r?\n\s*flush\(\)\.catch/.test(src('app.js')));
  check('device.js works offline (sw.js precaches it)',
    fs.readFileSync(path.join(JS, '..', 'sw.js'), 'utf8').includes("'./js/device.js'"));

  console.log(`\n${total - failed}/${total} passed`);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); });
