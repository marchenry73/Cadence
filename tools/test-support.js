#!/usr/bin/env node
// "Your messages" lists your own tickets, also when you are the admin.
//
// Row level security lets the admin read every ticket, so a query that leaves
// the owner to RLS showed the admin everyone's tickets under "Your messages",
// and a reply sent from there was stored as the customer's (from_admin false).
// This runs the real support.js against a fake that filters the way the live
// policies are described in support.js. The policies are not in the repo.
// Also: a bug report's row counts are the reporter's own, not their team's.
//
//   node tools/test-support.js
const path = require('path');
const { pathToFileURL } = require('url');
const mod = f => import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, userAgent: 'test', language: 'en' }, configurable: true });

// ---- IndexedDB, as much as idb.js uses (the outbox count in a bug report)
const stores = new Map();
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
          getAll: () => done([...m.values()].map(v => structuredClone(v)))
        });
        return t;
      }
    };
    req.onupgradeneeded(); req.onsuccess();
  });
  return req;
} };
// ---- what diagnostics() reads from the page
Object.assign(globalThis, {
  screen: { width: 360, height: 800 }, devicePixelRatio: 2, innerWidth: 360, innerHeight: 740,
  matchMedia: () => ({ matches: false }), location: { href: 'https://example.test/' }
});

const ADMIN = 'owner-1';
const tickets = [
  { id: 't1', ticket_no: 1, user_id: 'pat', subject: 'Sync broke', created_at: '2026-12-01T10:00:00Z' },
  { id: 't2', ticket_no: 2, user_id: ADMIN, subject: 'My own idea', created_at: '2026-12-02T10:00:00Z' },
  { id: 't3', ticket_no: 3, user_id: 'sam', subject: 'Crash', created_at: '2026-12-03T10:00:00Z' }
];
let who = null;
let down = false;      // the server answers with an error, as supabase-js does offline
const visible = r => who === ADMIN || r.user_id === who;   // the RLS the code relies on
const from = table => {
  const where = [];
  const q = {
    select: () => q,
    order: () => q,
    limit: () => q,
    eq: (k, v) => { where.push(r => r[k] === v); return q; },
    then: (ok, no) => Promise.resolve(down
      ? { data: null, error: { message: 'TypeError: Failed to fetch' } }
      : {
        data: table === 'support_tickets'
          ? structuredClone(tickets.filter(visible).filter(r => where.every(f => f(r))))
          : [],
        error: null
      }).then(ok, no)
  };
  return q;
};
globalThis.window = { supabase: { createClient: () => ({ from, rpc: async () => ({ data: who === ADMIN, error: null }) }) } };

(async () => {
  const N = await mod('net.js'), { S } = await mod('state.js'), SUP = await mod('support.js');
  N.initNet();

  who = ADMIN; S.user = { id: ADMIN };
  const mineAsAdmin = await SUP.myTickets();
  check('the admin\'s "Your messages" holds only the admin\'s own tickets',
    mineAsAdmin.length === 1 && mineAsAdmin[0].id === 't2', JSON.stringify(mineAsAdmin.map(r => r.id)));
  const inbox = await SUP.allTickets();
  check('...while the support inbox still holds everyone\'s', inbox.length === 3, String(inbox.length));

  who = 'pat'; S.user = { id: 'pat' };
  const mineAsPat = await SUP.myTickets();
  check('a customer sees their own tickets', mineAsPat.length === 1 && mineAsPat[0].id === 't1',
    JSON.stringify(mineAsPat.map(r => r.id)));

  who = null; S.user = null;
  let threw = false, none;
  try { none = await SUP.myTickets(); } catch { threw = true; }
  check('signed out: no tickets and no crash', !threw && Array.isArray(none) && none.length === 0);

  // A failed query is not an empty inbox: offline, "Your messages" said
  // "nothing yet" to someone waiting on a reply.
  down = true;
  const fails = async fn => { try { await fn(); return null; } catch (e) { return e; } };
  who = 'pat'; S.user = { id: 'pat' };
  const e1 = await fails(SUP.myTickets);
  check('"Your messages" fails loudly when the query fails, not with an empty list', !!e1, String(e1));
  who = ADMIN; S.user = { id: ADMIN };
  const e2 = await fails(SUP.allTickets);
  check('...and so does the support inbox', !!e2, String(e2));
  const e3 = await fails(() => SUP.ticketThread('t1'));
  check('...and so does a ticket\'s conversation', !!e3, String(e3));
  down = false;

  // A team member's state also holds teammates' rows (shared schedules), so a
  // bug report counted the whole team's events and tasks as the reporter's.
  S.user = { id: 'pat' }; S.prefs = { ...S.prefs, lang: 'en' };
  const own = n => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, user_id: 'pat' }));
  const theirs = n => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, user_id: 'sam' }));
  S.events = [...own(2), ...theirs(5)];
  S.tasks = [...own(3), ...theirs(4)];
  S.routines = [...own(1), ...theirs(2)];
  S.goals = [...own(4), ...theirs(1)];
  const d = await SUP.diagnostics();
  check('a bug report counts only the reporter\'s own rows, not teammates\'',
    JSON.stringify(d.counts) === JSON.stringify({ events: 2, tasks: 3, routines: 1, goals: 4 }),
    JSON.stringify(d.counts));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
