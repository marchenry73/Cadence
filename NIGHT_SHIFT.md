# NIGHT SHIFT MISSION - Cadence

## Strict Rules
- NEVER push to main/master, NEVER deploy to production, NEVER touch secrets or .env.
- Make ONE focused, high-value improvement per cycle, run the project's build and tests, critically re-check your diff, and commit ONLY passing work.
- Mark finished items [x], add newly discovered issues/improvements under Discovered Backlog, and log every commit in MORNING_REPORT.md.

## Priority Queue
- [x] Scan the entire project (README, TODOs, open bugs, UI/UX, tests, build config) and populate Discovered Backlog with the top 10 highest-impact fixes/improvements.
- [ ] Fix any failing builds, lint warnings, broken links, or failing tests.
- [ ] Improve UI clarity, layout, mobile responsiveness, and error handling.
- [ ] Re-audit everything from scratch after each pass and never settle.

## Discovered Backlog
Ranked by impact. Scope is the Cadence app (`www/`, `android/`, `tools/`);
`caya-checkin/` is a separate app and was not audited.

- [x] **Evening activity counted toward tomorrow.** `at`/`done_at` are UTC ISO
  strings, but streaks, daily points, the month challenge, the 14-day strip and
  the Ideal Week score took the day with `.slice(0, 10)` (the UTC date) and
  compared it with local `todayISO()`. In Toronto, anything after 7pm landed on
  the next day. Fixed with `localDay()` in `util.js`; test in `tools/test-local-day.js`.
- [ ] **The app can't start offline from a cold launch.** `index.html` loads supabase-js
  from jsDelivr. That's a cross-origin request, so `sw.js` never caches it, and
  `initNet()` throws when `window.supabase` is missing. `boot()` then rejects with
  no handler and the splash screen stays up for good. Vendor the SDK under
  `www/vendor/`, add it to `SHELL`, and catch boot failures with a visible retry.
- [ ] **Android signing identity is not in the repo.** Release is debug-signed (DEPLOY.md:94)
  with the machine-wide `~/.android/debug.keystore`. No keystore is tracked
  (`git ls-files | grep keystore` is empty for Cadence). This machine was rebuilt on
  2026-10-13, so the next APK may be signed with a different key, and the in-app
  update would then refuse to install over the old one. See the CLAUDE.md
  keystore section. Needs the old key recovered if it still exists.
- [ ] **The service worker caches error responses.** `sw.js` fetch handler `put`s every
  response without checking `res.ok`. A 404 or 500 seen during a deploy gets
  stored and is served offline from then on.
- [ ] **Possible silent truncation in `pull()`.** Every table except `activity` is
  fetched with no paging. PostgREST's `max_rows` (default 1000) would cut
  `events`/`tasks` off silently, the same bug class already fixed for `activity`.
  Check the project's max_rows setting (read-only check) or page all tables.
- [ ] **Auth error injected unescaped.** `paintAuth()` in `app.js` interpolates
  `err.message` straight into `innerHTML`. Wrap it in `esc()`.
- [ ] **Hardcoded English outside i18n.** In `app.js`: 'Check your email', 'Check
  your email to confirm…', 'Continue with Google', 'or', 'Skip to content', the
  'Search' aria-label, and the streak toast. In `search.js`: 'Done'/'Task'. In
  `view.settings.js`: 'Support'/'Customer'/'Sent'. Add keys to EN and run
  `tools/check-i18n.js`.
- [ ] **No `npm test`.** `tools/test-*.js` are run by nobody. Add a `test` script that
  discovers `tools/test-*.js` (not a fixed list), plus a `check` script that
  runs `node --check` on `www/js/*.js` and `check-i18n.js --strict`.
- [ ] **README is a stale KingdomOS template.** It says to name the project `kingdomos`
  and to edit `YOUR_SUPABASE_URL` in `www/app.js`, which doesn't exist (config
  lives in `www/js/config.js`). Rewrite it around the real layout and DEPLOY.md.
- [ ] **Screen-reader noise.** `#routeHost` has `aria-live="polite"` and is re-rendered
  in full on every save (`onChange` → `renderRoute(0, true)`), so assistive
  tech re-announces the whole screen after each tap. Announce route changes
  through a small dedicated live region instead.
