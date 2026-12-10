#!/usr/bin/env node
// The service worker, run for real against a fake Cache Storage and network.
//
// Two bugs lived here, both invisible until the network went away:
//   1. Every cross-origin request was ignored, so supabase-js (from jsDelivr)
//      was never cached and a cold offline launch hung on the splash screen.
//   2. Every response was cached, including a 404 or 500 seen mid-deploy,
//      which then replaced the good copy and was served offline for good.
//
// sw.js is a classic worker script, not a module, so it is evaluated in a vm
// context with just the globals it touches. The fetch handler is driven the
// way a browser drives it: a FetchEvent with respondWith().
//
//   node tools/test-sw.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ORIGIN = 'https://cadence.example';
const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
const src = fs.readFileSync(path.join(__dirname, '..', 'www', 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'www', 'index.html'), 'utf8');

// Fresh worker per case: the caches and the scripted network are its state.
function worker(network) {
  const stores = new Map();           // cacheName -> Map(url -> Response)
  const open = name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    const key = r => (typeof r === 'string' ? new URL(r, ORIGIN).href : r.url);
    return {
      put: async (req, res) => { m.set(key(req), res); },
      add: async req => {
        const res = await fetchImpl(req);
        if (!res.ok) throw new TypeError('add() got ' + res.status);
        m.set(key(req), res);
      },
      addAll: async reqs => { for (const r of reqs) await open(name).add(new Request(new URL(r, ORIGIN).href)); },
      match: async req => m.get(key(req)),
      keys: async () => [...m.keys()].map(u => new Request(u))
    };
  };
  const caches = {
    open: async name => open(name),
    keys: async () => [...stores.keys()],
    delete: async name => stores.delete(name),
    match: async req => {
      for (const name of stores.keys()) { const hit = await open(name).match(req); if (hit) return hit; }
      return undefined;
    }
  };
  async function fetchImpl(req) {
    const url = typeof req === 'string' ? new URL(req, ORIGIN).href : req.url;
    const r = network(url);
    if (r === 'offline') throw new TypeError('Failed to fetch');
    return new Response(r.body ?? 'x', { status: r.status ?? 200 });
  }
  const listeners = {};
  const self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} }
  };
  const ctx = vm.createContext({
    self, caches, fetch: fetchImpl, location: new URL(ORIGIN + '/'),
    URL, Request, Response, Promise, console
  });
  vm.runInContext(src.replace('__BUILD__', 'test'), ctx);

  return {
    stores,
    async install() {
      let p; listeners.install({ waitUntil: x => { p = x; } }); await p;
    },
    async activate() {
      let p; listeners.activate({ waitUntil: x => { p = x; } }); await p;
    },
    // Resolves to the Response the page would get, or undefined when the
    // worker declined to handle it (the browser then goes to the network).
    async get(url) {
      let p;
      listeners.fetch({ request: new Request(new URL(url, ORIGIN).href), respondWith: x => { p = x; } });
      if (!p) return undefined;
      const res = await p;
      await new Promise(r => setTimeout(r, 0)); // let the background put() land
      return res;
    }
  };
}

const okAll = () => ({ status: 200, body: 'fresh' });
const CASES = [
  ['index.html loads the SDK from exactly the URL the worker caches', async () => {
    return html.includes(`src="${SDK}"`) && /supabase\.js" crossorigin="anonymous"/.test(html);
  }],

  ['install precaches the SDK alongside the shell', async () => {
    const w = worker(okAll);
    await w.install();
    return [...w.stores.values()].some(m => m.has(SDK));
  }],

  ['install still succeeds when the CDN is down', async () => {
    const w = worker(url => (url === SDK ? 'offline' : { status: 200 }));
    await w.install();
    return [...w.stores.keys()].some(k => k.startsWith('cadence-shell-'));
  }],

  ['a cold offline launch is served the cached SDK', async () => {
    let online = true;
    const w = worker(url => (online ? { status: 200, body: 'sdk-v2' } : 'offline'));
    await w.get(SDK);
    online = false;
    const res = await w.get(SDK);
    return res && res.ok && (await res.text()) === 'sdk-v2';
  }],

  ['other cross-origin requests are left alone', async () => {
    const w = worker(okAll);
    return (await w.get('https://eznsmotrmzeryduwkuuf.supabase.co/rest/v1/tasks')) === undefined;
  }],

  ['a 404 during a deploy does not replace the good cached copy', async () => {
    let status = 200;
    const w = worker(() => (status === 'offline' ? 'offline' : { status, body: 'status-' + status }));
    await w.get('./js/app.js');       // good copy cached
    status = 404;
    const during = await w.get('./js/app.js');
    status = 'offline';
    const later = await w.get('./js/app.js');
    return during.status === 404 && later.ok && (await later.text()) === 'status-200';
  }],

  ['a 500 for the SDK is not cached either', async () => {
    let status = 200;
    const w = worker(() => (status === 'offline' ? 'offline' : { status, body: 'sdk-' + status }));
    await w.get(SDK);
    status = 500;
    await w.get(SDK);
    status = 'offline';
    const res = await w.get(SDK);
    return res.ok && (await res.text()) === 'sdk-200';
  }],

  ['an uncached SDK offline is a network error, not index.html', async () => {
    const w = worker(() => 'offline');
    const res = await w.get(SDK);
    return res.type === 'error';
  }],

  ['an uncached page offline still falls back to the shell', async () => {
    let online = true;
    const w = worker(() => (online ? { status: 200, body: 'shell' } : 'offline'));
    await w.get('./index.html');
    online = false;
    const res = await w.get('./some/deep/link');
    return res && (await res.text()) === 'shell';
  }],

  ['activating a new build keeps the SDK cache and drops the old shell', async () => {
    const w = worker(okAll);
    await w.install();
    w.stores.set('cadence-shell-OLD', new Map());
    await w.activate();
    const keys = [...w.stores.keys()];
    return keys.includes('cadence-sdk-v1') && keys.includes('cadence-shell-test') && !keys.includes('cadence-shell-OLD');
  }],

  // A user reading German had de.js in last build's cache. Activate deleted
  // that cache, so the first offline launch after a deploy was English.
  ['a deploy carries the language pack the user had, fresh from the new build', async () => {
    let online = true;
    const DE = ORIGIN + '/js/lang/de.js';
    const w = worker(url => (online ? { status: 200, body: url === DE ? 'de-new' : 'x' } : 'offline'));
    w.stores.set('cadence-shell-OLD', new Map([[DE, new Response('de-old')]]));
    await w.install();
    await w.activate();
    online = false;
    const res = await w.get('./js/lang/de.js');
    return !w.stores.has('cadence-shell-OLD') && res.ok && (await res.text()) === 'de-new';
  }],

  ['packs the user never used are not downloaded', async () => {
    const w = worker(okAll);
    w.stores.set('cadence-shell-OLD', new Map([[ORIGIN + '/js/lang/ja.js', new Response('ja')]]));
    await w.install();
    const shell = w.stores.get('cadence-shell-test');
    return shell.has(ORIGIN + '/js/lang/ja.js') && ![...shell.keys()].some(u => /lang\/(de|fr|ar)\.js/.test(u));
  }],

  ['if the pack cannot be refetched, the old copy is kept rather than none', async () => {
    const DE = ORIGIN + '/js/lang/de.js';
    const w = worker(url => (url === DE ? { status: 503 } : { status: 200 }));
    w.stores.set('cadence-shell-OLD', new Map([[DE, new Response('de-old')]]));
    await w.install();
    const hit = await w.stores.get('cadence-shell-test').get(DE);
    return hit && (await hit.text()) === 'de-old';
  }],

  ['a pack that fails to carry does not fail the install', async () => {
    const w = worker(url => (/lang/.test(url) ? 'offline' : { status: 200 }));
    w.stores.set('cadence-shell-OLD', new Map([[ORIGIN + '/js/lang/de.js', undefined]]));
    await w.install();
    return w.stores.get('cadence-shell-test').has(ORIGIN + '/js/app.js');
  }],

  ['other files in an old cache are not carried', async () => {
    const w = worker(okAll);
    w.stores.set('cadence-shell-OLD', new Map([[ORIGIN + '/js/retired.js', new Response('gone')]]));
    await w.install();
    return !w.stores.get('cadence-shell-test').has(ORIGIN + '/js/retired.js');
  }],

  ['index.html re-requests the pack once the worker first takes control', async () => {
    return /controllerchange[\s\S]{0,200}js\/lang\//.test(html) && /!navigator\.serviceWorker\.controller/.test(html);
  }]
];

(async () => {
  let failed = 0;
  for (const [name, fn] of CASES) {
    let ok = false, err = null;
    try { ok = await fn(); } catch (e) { err = e; }
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${err ? `  (${err.message})` : ''}`);
  }
  console.log(`\n${CASES.length - failed}/${CASES.length} service worker cases passed`);
  process.exit(failed ? 1 : 0);
})();
