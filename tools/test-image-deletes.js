#!/usr/bin/env node
// Removing an image while offline used to leave the file in Storage for
// good. deleteImage() cleared the local copy and called Storage only if
// navigator.onLine said so, and nothing ever tried again, so the file kept
// counting against the user's storage with nothing pointing at it.
//
// images.js runs for real against a small in-memory IndexedDB (enough of the
// API for idb.js) and a stubbed Supabase Storage client, so the queue is
// written and read back through the same code the app uses.
//
//   node tools/test-image-deletes.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const root = path.join(__dirname, '..', 'www');
const mod = f => pathToFileURL(path.join(root, 'js', f)).href;

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

// ---- in-memory IndexedDB: open, transaction, objectStore get/put/delete/getAll/clear/add
const stores = new Map();
globalThis.indexedDB = {
  open() {
    const req = {};
    setTimeout(() => {
      req.result = {
        objectStoreNames: { contains: n => stores.has(n) },
        createObjectStore: n => { stores.set(n, new Map()); },
        transaction(name) {
          const t = {};
          const m = stores.get(name);
          const done = result => { setTimeout(() => t.oncomplete && t.oncomplete()); return { result }; };
          t.objectStore = () => ({
            get: k => done(structuredClone(m.get(k))),
            put: (v, k) => { m.set(k, structuredClone(v)); return done(k); },
            delete: k => { m.delete(k); return done(undefined); },
            getAll: () => done([...m.values()].map(v => structuredClone(v))),
            clear: () => { m.clear(); return done(undefined); },
            add: v => { const k = m.size + 1; m.set(k, { ...structuredClone(v), seq: k }); return done(k); }
          });
          return t;
        }
      };
      req.onupgradeneeded && req.onupgradeneeded();
      req.onsuccess && req.onsuccess();
    });
    return req;
  }
};

// ---- browser stubs
const setNav = onLine => Object.defineProperty(globalThis, 'navigator',
  { value: { onLine }, configurable: true, writable: true });
globalThis.URL.revokeObjectURL = () => {};

// What Storage does with a remove([path]) call: 'ok', 'net' (thrown, as
// fetch does), 'net-returned' (supabase-js hands a fetch failure back as
// {error}), or 'refuse' (RLS or a bad path). Per path, default 'ok'.
let behaviour = {};
const removed = [];
const calls = [];
globalThis.window = {
  supabase: {
    createClient: () => ({
      storage: {
        from: () => ({
          remove: async ([p]) => {
            calls.push(p);
            const b = behaviour[p] || 'ok';
            if (b === 'net') throw new TypeError('Failed to fetch');
            if (b === 'net-returned') return { data: null, error: { message: 'Failed to fetch' } };
            if (b === 'refuse') return { data: null, error: { message: 'new row violates row-level security policy' } };
            removed.push(p);
            return { data: [{ name: p }], error: null };
          }
        })
      }
    })
  }
};

(async () => {
  setNav(true);
  const I = await import(mod('images.js'));
  const N = await import(mod('net.js'));
  const { metaGet, metaSet } = await import(mod('idb.js'));
  N.initNet();
  // ---------------------------------------------------------------- idb.js
  // A key never written must read as missing. idb.js used to resolve the
  // IDBRequest itself when its result was undefined, so every fallback was
  // skipped. The queue below depends on this, and so do imageUrl() and
  // Google sync's pending deletes.
  const I2 = await import(mod('idb.js'));
  const miss = await metaGet('never-written', ['fallback']);
  check('metaGet of a missing key returns the fallback, not the request object',
    Array.isArray(miss) && miss[0] === 'fallback', Object.prototype.toString.call(miss));
  check('cacheGet of a missing key returns the fallback', (await I2.cacheGet('nope', 7)) === 7);
  check('idb.get of a missing image is falsy (imageUrl must not createObjectURL it)',
    !(await I2.idb.get('cache', 'img:never')));
  await metaSet('k', 0);
  check('a stored falsy value is still returned as itself', (await metaGet('k', 9)) === 0);

  const queued = async () => (await metaGet('imageDeletes', [])).map(q => q.path).sort().join(',');
  const reset = async () => { behaviour = {}; removed.length = 0; calls.length = 0; await metaSet('imageDeletes', []); };

  // ---------------------------------------------------------------- online
  await I.deleteImage('u1/a.webp');
  check('online: the file is removed from Storage at once', removed.join() === 'u1/a.webp');
  check('online: nothing is queued', await queued() === '');

  // ---------------------------------------------------------------- offline
  await reset();
  setNav(false);
  await I.deleteImage('u1/b.webp');
  check('offline: Storage is not called', calls.length === 0);
  check('offline: the removal is queued', await queued() === 'u1/b.webp');
  await I.deleteImage('u1/b.webp');
  check('removing the same file twice queues it once', await queued() === 'u1/b.webp');
  await I.flushImageDeletes();
  check('a flush while still offline sends nothing and keeps the queue',
    calls.length === 0 && await queued() === 'u1/b.webp');
  setNav(true);
  await I.flushImageDeletes();
  check('back online: the queued file is removed', removed.join() === 'u1/b.webp');
  check('…and the queue is empty', await queued() === '');

  // ---------------------------------------------------------------- lie-fi
  // navigator.onLine is true but the request fails: the old code swallowed
  // that with .catch() and lost the removal just the same.
  await reset();
  behaviour = { 'u1/c.webp': 'net', 'u1/d.webp': 'net-returned' };
  await I.deleteImage('u1/c.webp');
  await I.deleteImage('u1/d.webp');
  check('a dropped connection (thrown or returned) queues the removal',
    await queued() === 'u1/c.webp,u1/d.webp');

  // ---------------------------------------------------------------- several at once
  // Deleting a block fires one deleteImage per file without awaiting; each
  // reads and rewrites the queue, so unserialised they would lose entries.
  await reset();
  setNav(false);
  await Promise.all(['u1/e1', 'u1/e2', 'u1/e3', 'u1/e4'].map(p => I.deleteImage(p)));
  check('four removals fired at once are all queued', await queued() === 'u1/e1,u1/e2,u1/e3,u1/e4');

  // A flush stops at the first network failure and keeps the rest untouched.
  setNav(true);
  behaviour = { 'u1/e2': 'net' };
  await I.flushImageDeletes();
  check('a flush removes what it can before the connection drops', removed.join() === 'u1/e1');
  check('…stops there rather than trying the rest', calls.join() === 'u1/e1,u1/e2');
  check('…and keeps everything not yet removed', await queued() === 'u1/e2,u1/e3,u1/e4');
  behaviour = {};
  await I.flushImageDeletes();
  check('the next flush finishes the job', await queued() === '');

  // ---------------------------------------------------------------- refusals
  await reset();
  behaviour = { 'u1/f.webp': 'refuse' };
  await I.deleteImage('u1/f.webp');
  const first = (await metaGet('imageDeletes', []))[0];
  check('a refusal is queued with one try counted', first?.path === 'u1/f.webp' && first.tries === 1, JSON.stringify(first));
  for (let i = 1; i < I.DELETE_TRIES; i++) await I.flushImageDeletes();
  check(`a refusal is dropped after ${I.DELETE_TRIES} tries, not retried forever`,
    await queued() === '' && calls.length === I.DELETE_TRIES, `calls ${calls.length}`);

  // ---------------------------------------------------------------- the pure rule
  const q = [{ path: 'a', tries: 0 }, { path: 'b', tries: 0 }, { path: 'c', tries: I.DELETE_TRIES - 1 }, { path: 'd', tries: 2 }];
  const next = I.nextDeleteQueue(q, { a: 'gone', b: 'refused', c: 'refused' });
  check('nextDeleteQueue: gone goes, refused counts, last try drops, untried is untouched',
    JSON.stringify(next) === JSON.stringify([{ path: 'b', tries: 1 }, { path: 'd', tries: 2 }]), JSON.stringify(next));

  // ---------------------------------------------------------------- wiring
  const src = f => fs.readFileSync(path.join(root, 'js', f), 'utf8');
  const app = src('app.js');
  check('app.js retries queued removals when the connection comes back',
    /addEventListener\('online'[\s\S]{0,200}flushImageDeletes\(\)/.test(app));
  check('app.js retries them when the app comes back into view',
    /visibilitychange[\s\S]{0,250}flushImageDeletes\(\)/.test(app));
  const auth = src('auth.js');
  const so = auth.slice(auth.indexOf('export async function signOut'));
  check('sign-out flushes queued removals before clearing IndexedDB',
    so.indexOf('flushImageDeletes()') > 0 && so.indexOf('flushImageDeletes()') < so.indexOf('releaseDevice('));
  check('images.js no longer gates Storage on navigator.onLine alone',
    !/if \(navigator\.onLine\) await sb\.storage/.test(src('images.js')));

  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
