# NIGHT SHIFT MISSION - Cadence

## Strict Rules
- NEVER push to main/master, NEVER deploy to production, NEVER touch secrets or .env.
- Make ONE focused, high-value improvement per cycle, run the project's build and tests, critically re-check your diff, and commit ONLY passing work.
- Mark finished items [x], add newly discovered issues/improvements under Discovered Backlog, and log every commit in MORNING_REPORT.md.

## Priority Queue
- [x] Scan the entire project (README, TODOs, open bugs, UI/UX, tests, build config) and populate Discovered Backlog with the top 10 highest-impact fixes/improvements.
- [x] Fix any failing builds, lint warnings, broken links, or failing tests.
  (Pass 2: there was no way to run any of them. Added `npm test` / `npm run check`;
  both tests and all 41 shipped scripts pass. Untranslated strings remain, below.)
- [ ] Improve UI clarity, layout, mobile responsiveness, and error handling.
  (Pass 3: boot failure now shows a retry screen instead of a frozen splash, and
  the offline cold launch that caused it is fixed. Layout/responsiveness not yet
  touched, so left open.)
- [ ] Re-audit everything from scratch after each pass and never settle.

## Discovered Backlog
Ranked by impact. Scope is the Cadence app (`www/`, `android/`, `tools/`);
`caya-checkin/` is a separate app and was not audited.

- [x] **Evening activity counted toward tomorrow.** `at`/`done_at` are UTC ISO
  strings, but streaks, daily points, the month challenge, the 14-day strip and
  the Ideal Week score took the day with `.slice(0, 10)` (the UTC date) and
  compared it with local `todayISO()`. In Toronto, anything after 7pm landed on
  the next day. Fixed with `localDay()` in `util.js`; test in `tools/test-local-day.js`.
- [x] **The app can't start offline from a cold launch.** `index.html` loads supabase-js
  from jsDelivr. That's a cross-origin request, so `sw.js` never caches it, and
  `initNet()` throws when `window.supabase` is missing. `boot()` then rejects with
  no handler and the splash screen stays up for good. Fixed in pass 3: `sw.js`
  precaches and network-first serves that exact URL from a deploy-surviving
  `cadence-sdk-v1` cache, and a failed boot shows a translated retry screen that
  also reloads by itself on `online`. Not vendored: no copy of the SDK exists on
  this machine and the shift was local-only. Test: `tools/test-sw.js`.
- [ ] **Android signing identity is not in the repo.** Release is debug-signed (DEPLOY.md:94)
  with the machine-wide `~/.android/debug.keystore`. No keystore is tracked
  (`git ls-files | grep keystore` is empty for Cadence). This machine was rebuilt on
  2026-10-13, so the next APK may be signed with a different key, and the in-app
  update would then refuse to install over the old one. See the CLAUDE.md
  keystore section. Needs the old key recovered if it still exists.
- [x] **The service worker caches error responses.** `sw.js` fetch handler `put`s every
  response without checking `res.ok`. A 404 or 500 seen during a deploy gets
  stored and is served offline from then on. Fixed in pass 3 (only `res.ok` is stored).
- [x] **Silent truncation in `pull()`.** Every table except `activity` was
  fetched with no paging, so PostgREST's `max_rows` (default 1000) cut
  `events`/`tasks` off silently. Because `lastPull` advances, the cut rows were
  never fetched again. Fixed in pass 4: all tables use keyset paging on `id`
  (`pullTable()` in `net.js`). Test: `tools/test-pull-paging.js`.
- [x] **Incremental sync trusts each device's clock.** `save()` stamps
  `updated_at` with the client clock, and `pull(since)` compared it against
  another device's client-clock `lastPull`, so a device running a few minutes
  slow wrote rows its peers never pulled. Fixed in pass 5: every incremental
  pull reaches back `OVERLAP_MS` (10 min) before `since` (`pullFrom()` in
  `net.js`); merge is idempotent by id. Tests in `tools/test-pull-paging.js`.
- [ ] **Skew beyond 10 minutes, and LWW by client clock.** The overlap covers
  normal phone clocks, not a device set wrong by hours. The same client
  stamps also decide last-writer-wins in `mergeRows()`, so a slow device's
  edit loses to an older edit from a correct one. The durable fix is a
  server trigger `updated_at = now()` on the synced tables (then the overlap
  only has to cover transaction commit lag). The live DDL is not in the repo:
  verify read-only first, and it needs a migration, so it is not a night-shift job.
- [ ] **Activity ceiling now keeps arbitrary rows, not the newest.** Keyset paging
  orders by uuid, so past 25,000 activity rows the rows kept are random rather
  than the most recent. Nobody is near that, and it warns, but if it matters,
  page activity by `(at desc, id)` instead.
- [x] **Auth error injected unescaped.** `paintAuth()` in `app.js` interpolates
  `err.message` straight into `innerHTML`. Wrapped in `esc()` in pass 3.
- [ ] **supabase-js is an unpinned third-party script with no integrity check.**
  `@2` floats, so jsDelivr can serve a new minor at any time, and there is no
  `integrity=` attribute. Pin an exact version, add SRI, and update `SDK_URL` in
  `sw.js` in the same change (`tools/test-sw.js` fails if the two drift). Better
  still, vendor it under `www/vendor/` and drop the CDN; needs network to fetch once.
- [ ] **`www/book.html` loads a different SDK URL** (`supabase-js@2`, no path), which
  the service worker does not cache, so the booking page cannot open offline.
  Point it at the same URL as `index.html`.
- [ ] **Hardcoded English outside i18n.** In `app.js`: 'Check your email', 'Check
  your email to confirm…', 'Continue with Google', 'or', 'Skip to content', the
  'Search' aria-label, and the streak toast. In `search.js`: 'Done'/'Task'. In
  `view.settings.js`: 'Support'/'Customer'/'Sent'. Add keys to EN and run
  `tools/check-i18n.js`.
- [x] **No `npm test`.** `tools/test-*.js` are run by nobody. Added `npm test`
  (`tools/run-tests.js`, discovers `tools/test-*.js`, fails on zero files) and
  `npm run check` (`tools/check-syntax.js` parses every file under `www/js` plus
  `sw.js`, then reports i18n gaps). `npm run check:i18n` is the strict gate.
- [ ] **91 UI strings are English in all 9 language packs** (each pack is 66%
  complete: review/points screens, Google-sync pause notices, guest mode, the
  focus timer, the coach lines). `npm run check:i18n` lists them. Translate them,
  then make `check` use `--strict` so the gap cannot reopen.
- [ ] **No test covers the points/streak maths in `gamify.js` / `state.js`.**
  Pass 1 changed how they bucket days and only `localDay()` itself is tested.
  Import them the way `test-gcal-filter.js` imports `google.js` and assert a
  streak across an evening completion.
- [ ] **README is a stale KingdomOS template.** It says to name the project `kingdomos`
  and to edit `YOUR_SUPABASE_URL` in `www/app.js`, which doesn't exist (config
  lives in `www/js/config.js`). Rewrite it around the real layout and DEPLOY.md.
- [x] **Screen-reader noise.** `#routeHost` has `aria-live="polite"` and is re-rendered
  in full on every save (`onChange` → `renderRoute(0, true)`), so assistive
  tech re-announces the whole screen after each tap. Fixed in pass 6: one
  polite `#srStatus` region in `index.html` (outside `#app`), written by
  `announce()` in `util.js`. Navigation speaks the screen name; toasts, which
  had never been spoken at all, now are too. Test: `tools/test-announce.js`.
- [ ] **Changing day on the same screen is silent.** Tapping a search result
  for another day while on Today repaints with `renderRoute(0, true)`, which
  (correctly) announces nothing, so a screen-reader user isn't told the day
  changed. `cadenceGoDay` should `announce()` the new day's label.
- [ ] **Navigation leaves focus on the tab button.** After a tab change, focus
  stays in the tab bar, so a keyboard/switch user must tab through the whole
  bar again to reach the new screen. Consider focusing `#scroller` (already
  `tabindex="-1"`) on `go()`, but not on initial boot.
