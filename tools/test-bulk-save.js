#!/usr/bin/env node
// Many saves at once, as a calendar file or a Google sync makes them, and the
// queue of unsent edits being replaced safely.
//
// Every save used to read the whole queue and write the whole table back, so
// a file with a few thousand events froze the app. It also took the older
// edit of a row out of the queue before putting the newer one in: an app
// closed between the two lost both.
//
//   node tools/test-bulk-save.js
const path = require('path');
const { pathToFileURL } = require('url');
const mod = f => import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

// An IndexedDB that commits a transaction as a whole, and can be "closed" so
// that nothing after the current transaction is stored.
const stores = { cache: new Map(), meta: new Map(), outbox: new Map() };
let seq = 0, closeAfterWrites = Infinity;
const count = { queueReads: 0, cacheWrites: 0 };
globalThis.indexedDB = {
  open() {
    const req = {};
    const db = {
      transaction(name, mode) {
        const work = stores[name], writes = [];       // applied together, at the end
        const t = {
          objectStore: () => {
            const r = v => ({ result: v });
            return {
              get: k => r(structuredClone(work.get(k))),
              getAll: () => { if (name === 'outbox') count.queueReads++; return r([...work.values()].map(v => structuredClone(v))); },
              getAllKeys: () => r([...work.keys()]),
              put: (v, k) => { if (name === 'cache') count.cacheWrites++; const c = structuredClone(v); writes.push(() => work.set(k, c)); return r(k); },
              add: v => { const n = ++seq, c = { ...structuredClone(v), seq: n }; writes.push(() => work.set(n, c)); return r(n); },
              delete: k => { writes.push(() => work.delete(k)); return r(); },
              clear: () => { writes.push(() => work.clear()); return r(); }
            };
          }
        };
        busy++;
        setTimeout(() => {
          busy--;
          if (mode === 'readwrite') {
            if (name === 'outbox' && closeAfterWrites-- <= 0) return;      // the app is gone
            writes.forEach(w => w());
          }
          t.oncomplete?.();
        }, 0);
        return t;
      }
    };
    setTimeout(() => { req.result = db; req.onsuccess(); }, 0);
    return req;
  }
};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
let busy = 0;                               // transactions started and not finished
const wait = ms => new Promise(r => setTimeout(r, ms));
const rest = async () => { for (let quiet = 0; quiet < 5; quiet = busy ? 0 : quiet + 1) await wait(10); };
const queued = () => [...stores.outbox.values()];

// The server: answer(rows) returns null to accept, or { status, message }.
let session = null, answer = () => null;
const db = new Map(), calls = [];
const server = () => ({
  upsert: async body => {
    const rows = [].concat(body), no = answer(rows);
    calls.push(rows);
    if (no) return { data: null, status: no.status, error: { message: no.message } };
    rows.forEach(r => db.set(r.id || r.user_id, { ...db.get(r.id), ...r }));
    return { data: null, status: 201, error: null };
  }
});

(async () => {
  const { S, save, remove, savePrefs, startRealtime } = await mod('state.js');
  const net = await mod('net.js');
  const { importICSEvents } = await mod('ics.js');
  S.user = { id: 'u1' };
  net.setAccount('u1');

  // ------------------------------------------------- a big calendar file
  const items = Array.from({ length: 400 }, (_, i) =>
    ({ of: i, title: 'E' + i, notes: null, day: `2026-12-${String(i % 28 + 1).padStart(2, '0')}`, start: 540, end: 600 }));
  const r = importICSEvents({ items });
  await rest();
  check('400 events from a file are all saved', r.imported === 400 && S.events.length === 400);
  check('...all of them queued for the server', queued().length === 400, String(queued().length));
  check('...in the order they were made', queued()[0].row.title === 'E0' && queued()[399].row.title === 'E399');
  check('...and kept on the device', stores.cache.get('events')?.length === 400);
  check('...without reading the queue or writing the table for each one', count.queueReads < 10 && count.cacheWrites < 10, JSON.stringify(count));

  // ------------------------------------------------- one row, many edits
  const id = S.events[0].id;
  save('events', { id, title: 'one' }); save('events', { id, title: 'two' });
  await rest();
  save('events', { id, title: 'three' });
  await rest();
  const mineOnly = queued().filter(o => o.row.id === id);
  check('edits to one block stay one write, the newest', mineOnly.length === 1 && mineOnly[0].row.title === 'three', JSON.stringify(mineOnly.map(o => o.row.title)));
  save('events', { id, title: 'four' }); remove('events', id);
  await rest();
  check('an edit and a delete together leave the delete', queued().filter(o => o.row.id === id).map(o => !!o.row.deleted_at).join() === 'true');

  // ------------------------------------------------- another account's edit
  stores.outbox.set(++seq, { seq, uid: 'u2', table: 'prefs', row: { user_id: 'u2', lang: 'fr' }, at: 1 });
  savePrefs({ lang: 'de' });
  await rest();
  check('another account’s queued edit is left alone', queued().some(o => o.uid === 'u2') && queued().some(o => o.uid === 'u1' && o.table === 'prefs'));

  // ------------------------------------------------- closed half way
  const other = S.events[0].id;
  save('events', { id: other, title: 'kept' });
  await rest();
  closeAfterWrites = 1;                     // one more write reaches the disk
  save('events', { id: other, title: 'newer' });
  await rest();
  check('an app closed while replacing a queued edit still has one', queued().filter(o => o.row.id === other).length === 1,
    JSON.stringify(queued().filter(o => o.row.id === other)));
  closeAfterWrites = Infinity;

  // ------------------------------------------------- an old echo of a setting
  let hear;
  const channel = { on(_e, f, fn) { if (f.table === 'prefs') hear = fn; return channel; }, subscribe() {} };
  globalThis.window = { supabase: { createClient: () => ({ channel: () => channel, removeChannel() {}, auth: { getSession: async () => ({ data: { session } }) }, from: server }) } };
  net.initNet();
  startRealtime();
  savePrefs({ theme: 'dark' });
  const first = { ...S.prefs, user_id: 'u1', updated_at: new Date(Date.now() - 2000).toISOString() };
  savePrefs({ theme: 'light' });
  hear({ new: { ...first, theme: 'dark' }, eventType: 'UPDATE' });
  check('a late echo of an older setting does not undo a newer one', S.prefs.theme === 'light', S.prefs.theme);
  hear({ new: { ...first, theme: 'system', updated_at: new Date(Date.now() + 5000).toISOString() }, eventType: 'UPDATE' });
  check('...but a newer one from another device is taken', S.prefs.theme === 'system', S.prefs.theme);

  // ------------------------------------------------- a server having a bad minute
  const start = async () => { await rest(); stores.outbox.clear(); stores.meta.clear(); S.events = []; db.clear(); calls.length = 0; answer = () => null; };
  const add = (title, extra) => save('events', { title, day: '2026-12-20', start_min: 60, end_min: 90, ...extra });
  const dropped = () => (stores.meta.get('rejected') || []).length;
  // Queue while offline, so that only the flush() below uploads.
  const offline = async fn => { navigator.onLine = false; fn(); await rest(); navigator.onLine = true; };
  session = { user: { id: 'u1' } };
  for (const [status, message] of [[503, 'upstream connect error'], [500, 'internal error'], [429, 'too many requests'], [401, 'JWT expired']]) {
    await start();
    await offline(() => add('Precious'));
    answer = () => ({ status, message });
    await net.flush(); await rest();
    check(`a ${status} from the server does not throw the edit away`, queued().length === 1 && dropped() === 0, `${queued().length} queued, ${dropped()} dropped`);
    answer = () => null;
    await net.flush(); await rest();
    check('...and it uploads once the server is back', db.size === 1 && queued().length === 0);
  }

  await start();
  await offline(() => add('Later'));
  answer = () => ({ status: 503, message: 'busy' });
  const later = [], realTimeout = setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => (ms >= 5000 ? (later.push(fn), 0) : realTimeout(fn, ms, ...a));
  await net.flush(); await rest();
  answer = () => null;
  check('it is tried again without waiting for another edit', later.length === 1, String(later.length));
  later.forEach(fn => fn()); await rest();
  globalThis.setTimeout = realTimeout;
  check('...and arrives', db.size === 1 && queued().length === 0);

  await start();
  await offline(() => { add('a'); add('poison'); add('b'); });
  answer = rows => rows.some(x => x.title === 'poison') ? { status: 500, message: 'row is cursed' } : null;
  await net.flush(); await net.flush(); await rest();
  check('one row the server always chokes on does not hold up the rest', db.size === 2 && queued().length === 1, `${db.size} sent, ${queued().length} left`);

  await start();
  await offline(() => { add('parent'); add('child'); });
  answer = rows => rows.some(x => x.title === 'parent') ? { status: 503, message: 'busy' } : { status: 409, message: 'violates foreign key constraint' };
  await net.flush(); await net.flush(); await rest();
  check('a row refused because an earlier one is still waiting is kept', queued().length === 2 && dropped() === 0, `${queued().length} queued, ${dropped()} dropped`);

  // ------------------------------------------------- uploading a big import
  await start();
  await offline(() => { for (let i = 0; i < 1000; i++) add('I' + i); });
  await net.flush(); await rest();
  check('1000 rows upload in a few requests', db.size === 1000 && calls.length <= 10, `${db.size} rows, ${calls.length} requests`);
  check('...and leave the queue', queued().length === 0, String(queued().length));

  await start();
  await offline(() => { for (let i = 0; i < 300; i++) add('I' + i); });
  answer = rows => rows.some(x => x.title === 'I77') ? { status: 400, message: 'violates check constraint' } : null;
  await net.flush(); await rest();
  check('one bad row among 300 is the only one refused', db.size === 299 && dropped() === 1 && queued().length === 0, `${db.size} sent, ${dropped()} dropped`);

  // A bulk upsert writes NULL to a column some of its rows lack, which would
  // wipe what the server holds there.
  await start();
  await offline(() => { add('plain'); add('with', { category_id: 'c1' }); add('plain2'); });
  await net.flush(); await rest();
  check('rows with different columns are not sent together',
    db.size === 3 && calls.every(rows => new Set(rows.map(x => Object.keys(x).sort().join())).size === 1));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
