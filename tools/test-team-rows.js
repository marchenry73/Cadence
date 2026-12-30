#!/usr/bin/env node
// Teammates' blocks follow membership.
//
// The server lets a member read co-members' rows, and stops when either of
// them leaves. The app only asked for RECENT changes after launch, so a new
// teammate showed as free all day, and it never dropped a row the server had
// stopped returning, so a former teammate's schedule stayed on the device.
//
// Runs the real org.js, state.js and net.js against an in-memory IndexedDB and
// a fake Supabase that shows rows the way those rules do. The live policies
// are not in the repo.
//
//   node tools/test-team-rows.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const JS = path.join(__dirname, '..', 'www', 'js');
const mod = f => import(pathToFileURL(path.join(JS, f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};
const settle = () => new Promise(r => setTimeout(r, 120));

// ---- IndexedDB, as much as idb.js uses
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
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

// ---- Supabase
const OLD = '2026-01-01T10:00:00.000Z';      // long before any incremental pull
const block = (id, user_id) => ({ id, user_id, title: id, day: '2026-12-17', start_min: 600, end_min: 660, updated_at: OLD });
const db = {
  orgs: [{ id: 'o1', name: 'Crew', join_code: 'ABC234', owner_id: 'boss' }],
  org_members: [{ org_id: 'o1', user_id: 'boss', role: 'owner' }],
  profiles: [], prefs: [],
  events: [block('mine', 'me'), block('boss-old', 'boss'), block('pat-old', 'pat')]
};
const orgOf = u => db.org_members.find(m => m.user_id === u)?.org_id;
const visible = (table, r) => {
  if (table === 'profiles') return true;
  const us = orgOf('me');
  if (table === 'orgs') return r.id === us;
  if (table === 'org_members') return r.org_id === us;
  return r.user_id === 'me' || (!!us && orgOf(r.user_id) === us);
};
let asked = [], down = null;
const gates = {};                            // table -> promise its answer waits for
const from = table => {
  const where = [];
  let op = 'select', order = null, limit = Infinity;
  const run = async () => {
    if (op === 'select') asked.push(table);
    let hit = (db[table] || []).filter(r => visible(table, r) && where.every(f => f(r)));
    if (down === table) return { data: null, error: { message: 'boom' }, status: 500 };
    if (op === 'delete') { db[table] = db[table].filter(r => !hit.includes(r)); }
    if (order) hit.sort((a, b) => (a[order] < b[order] ? -1 : 1));
    const data = structuredClone(hit.slice(0, limit));
    if (op === 'select' && gates[table]) await gates[table];
    return { data, error: null, status: 200 };
  };
  const q = {
    select: () => q, delete: () => { op = 'delete'; return q; },
    upsert: () => ({ then: (ok, no) => Promise.resolve({ error: null, status: 200 }).then(ok, no) }),
    order: k => { order = k; return q; }, limit: n => { limit = n; return q; },
    eq: (k, v) => { where.push(r => r[k] === v); return q; },
    gt: (k, v) => { where.push(r => r[k] > v); return q; },
    in: (k, v) => { where.push(r => v.includes(r[k])); return q; },
    maybeSingle: async () => { const r = await run(); return { ...r, data: r.data?.[0] || null }; },
    then: (ok, no) => run().then(ok, no)
  };
  return q;
};
let realtime = {};
const channel = { on: (_e, f, fn) => { realtime[f.table] = fn; return channel; }, subscribe: () => channel };
globalThis.window = { supabase: { createClient: () => ({
  from, channel: () => channel, removeChannel() {},
  auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } } }) },
  rpc: async () => { db.org_members.push({ org_id: 'o1', user_id: 'me', role: 'member' }); return { data: 'o1', error: null }; }
}) } };

(async () => {
  const N = await mod('net.js'), St = await mod('state.js'), O = await mod('org.js');
  const { S } = St;
  const warn = console.warn; console.warn = () => {};
  const refresh = () => O.refreshWorkspace?.(0);
  const titles = () => S.events.map(e => e.id).sort().join();
  const cached = () => (stores.get('cache').get('events') || []).map(e => e.id).sort().join();
  const pulls = () => asked.filter(x => x === 'events').length;

  // ------------------------------------------------- launch, as app.js does it
  N.initNet();
  S.user = { id: 'me' };
  await St.loadFromCache();
  await St.syncNow({ full: true });
  St.startRealtime();
  await O.loadWorkspace();
  await settle();
  check('alone, only my own blocks are here', titles() === 'mine', titles());
  check('launch asks for the blocks once, not twice', pulls() === 1, String(pulls()));

  // ------------------------------------------------- joining
  await O.joinWorkspace('ABC234');
  await settle();
  await St.syncNow();
  check('after joining, a teammate\'s older blocks arrive', titles() === 'boss-old,mine', titles());

  // ------------------------------------------------- someone else joins
  db.org_members.push({ org_id: 'o1', user_id: 'pat', role: 'member' });
  await St.syncNow();
  await refresh(); await settle();
  check('someone who joins while the app is open shows up', S.members.some(m => m.user_id === 'pat'));
  check('...with their older blocks', titles() === 'boss-old,mine,pat-old', titles());
  asked = [];
  await refresh(); await settle();
  check('nothing new: no blocks are fetched again', pulls() === 0, String(pulls()));

  // ------------------------------------------------- someone else leaves
  db.org_members = db.org_members.filter(m => m.user_id !== 'pat');
  await refresh(); await settle();
  check('someone who left is dropped from the screen', titles() === 'boss-old,mine', titles());
  check('...and from the device', cached() === 'boss-old,mine', cached());
  realtime.events?.({ new: { ...block('pat-new', 'pat'), updated_at: new Date().toISOString() } });
  check('...and a late change of theirs is not taken in', titles() === 'boss-old,mine', titles());

  db.org_members.push({ org_id: 'o1', user_id: 'pat', role: 'member' });
  down = 'events';
  await refresh(); await settle();
  down = null;
  await refresh(); await settle();
  check('back again, and the first fetch failed: the next one gets them', titles() === 'boss-old,mine,pat-old', titles());

  // ------------------------------------------------- leaving
  let open; gates.events = new Promise(r => { open = r; });
  const late = St.syncNow({ full: true });          // answered before, arrives after
  await settle();
  let openTeam; gates.org_members = new Promise(r => { openTeam = r; });
  const stale = refresh();
  await settle();
  await O.leaveWorkspace();
  gates.org_members = null; openTeam(); await stale;
  check('a team check that was under way does not undo leaving', S.org === null && S.members.length === 0);
  gates.events = null; open(); await late; await settle();
  check('after leaving, only my own blocks are left', titles() === 'mine', titles());
  check('...on the device too', cached() === 'mine', cached());

  // ------------------------------------------------- being removed
  await O.joinWorkspace('ABC234'); await settle();
  check('joining again brings them back', titles() === 'boss-old,mine,pat-old', titles());
  db.org_members = db.org_members.filter(m => m.user_id !== 'me');
  await refresh(); await settle();
  check('removed by someone else: their blocks go, mine stay', S.org === null && titles() === 'mine' && cached() === 'mine', titles());

  // ------------------------------------------------- wiring
  const src = f => fs.readFileSync(path.join(JS, f), 'utf8');
  check('opening the Team screen looks again', /onMount\([^)]*\)\s*\{[^}]*refreshWorkspace\(/.test(src('view.team.js')));
  check('...and so does the timer', /setInterval\(\(\) => \{[\s\S]{0,400}refreshWorkspace\(/.test(src('app.js')));

  console.warn = warn;
  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
