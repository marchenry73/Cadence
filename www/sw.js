// Caches the app shell for instant boot + true offline. Data itself is
// handled by IndexedDB (js/idb.js) and Supabase — this SW only owns static
// files. CACHE_NAME bumps automatically on every deploy via the build step
// in the GitHub Action (see DEPLOY.md), so users always get the latest shell
// without a stale cache stranding them on old code.
const CACHE_NAME = 'cadence-shell-__BUILD__';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './css/app.css',
  './js/app.js', './js/config.js', './js/util.js', './js/idb.js', './js/device.js', './js/net.js',
  './js/state.js', './js/i18n.js', './js/ui.js', './js/auth.js', './js/password.js', './js/org.js',
  './js/images.js', './js/support.js', './js/timer.js', './js/phrase.js', './js/phrasedate.js', './js/sheets.js', './js/wrapup.js', './js/copyplan.js', './js/shareweek.js',
  './js/undo.js', './js/keys.js', './js/ics.js', './js/onboarding.js', './js/notify.js',
  './js/gamify.js', './js/ideal.js', './js/google.js', './js/update.js', './js/updatecard.js','./js/suggest.js', './js/search.js', './js/layout.js',
  './js/view.today.js', './js/view.calendar.js', './js/view.tasks.js',
  './js/view.goals.js', './js/view.review.js', './js/view.team.js', './js/view.settings.js'
];

// supabase-js is the one script the app cannot boot without, and it comes
// from jsDelivr, not from this origin. The fetch handler used to ignore every
// cross-origin request, so the SDK was never cached and a cold launch with no
// network died before boot() could do anything: initNet() threw and the
// splash screen stayed up for good. It lives in its own cache, NOT the
// per-build shell cache, so a deploy that installs while the CDN is
// unreachable does not throw away the only copy. Must match the <script> in
// index.html, which carries crossorigin="anonymous" so the response is a
// readable CORS one rather than an opaque one that cannot be checked for ok.
const SDK_CACHE = 'cadence-sdk-v1';
const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';

// Language packs (js/lang/xx.js) are NOT in SHELL: nine of them is ~210 KB
// on every deploy for every user, who reads one. They are cached when the
// app first imports one. But every deploy starts a fresh shell cache and
// activate() deletes the old one, so a pack cached last week was thrown
// away, and the first launch offline after a deploy came up in English.
// Instead, install carries forward whichever packs the previous build had
// cached — the languages this user has actually used — refetched from the
// new build. If that refetch fails, the old copy beats English: t() falls
// back to English one key at a time, so a stale pack only lacks new keys.
const LANG_PACK = /\/js\/lang\/[a-z]{2}\.js$/;

async function carryLangPacks(cache) {
  const old = (await caches.keys()).filter(k => k !== CACHE_NAME && k.startsWith('cadence-shell-'));
  const seen = new Set();
  for (const name of old) {
    const prev = await caches.open(name);
    for (const req of await prev.keys()) {
      const path = new URL(req.url).pathname;
      if (!LANG_PACK.test(path) || seen.has(path)) continue;
      seen.add(path);
      try {
        await cache.add(new Request(req.url, { cache: 'no-store' }));
      } catch {
        const hit = await prev.match(req).catch(() => null);
        if (hit) await cache.put(req, hit).catch(() => {});
      }
    }
  }
}

self.addEventListener('install', e => {
  e.waitUntil(Promise.all([
    caches.open(CACHE_NAME).then(async c => {
      await c.addAll(SHELL);
      // Best effort, like the SDK: never fail an install over a pack.
      await carryLangPacks(c).catch(() => {});
    }),
    // Best effort: a CDN hiccup must not fail the whole install. The fetch
    // handler fills this in on the next successful page load anyway.
    caches.open(SDK_CACHE).then(c => c.add(new Request(SDK_URL, { mode: 'cors' }))).catch(() => {})
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME && k !== SDK_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first for navigations and same-origin JS/CSS (so a deploy is live
// immediately); cache-first fallback keeps the app bootable offline.
//
// /downloads/ is excluded from the shell cache on purpose: it's a multi-MB
// APK, not app code, and has no reason to sit in Cache Storage just because
// someone tapped the update link — fetch it, don't keep it.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.href === SDK_URL) return e.respondWith(networkFirst(req, SDK_CACHE, false));
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/downloads/')) return;
  e.respondWith(networkFirst(req, CACHE_NAME, true));
});

// Only a successful response is stored. This used to put() whatever came
// back, so a 404 or 500 seen mid-deploy replaced the good copy and was then
// served offline from then on. A failed response still reaches the page
// as-is when online; it just never overwrites what is in the cache.
//
// The SDK is fetched through the normal HTTP cache rather than no-store:
// it is third-party and versioned by jsDelivr, so there is no deploy of
// ours for it to be stale against, and re-downloading it on every launch
// would only make boot slower.
function networkFirst(req, cacheName, shellFallback) {
  return fetch(req, shellFallback ? { cache: 'no-store' } : undefined).then(res => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(cacheName).then(c => c.put(req, copy)).catch(() => {});
    }
    return res;
  }).catch(() => caches.match(req).then(hit =>
    hit || (shellFallback ? caches.match('./index.html') : Response.error())));
}
