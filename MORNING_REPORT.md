# Morning Report (2026-12-10)

Automated overnight improvements made on branch `night-shift-2026-12-10`.

## Pass 1: project audit + fix for evening activity filed under tomorrow

- **Audit:** went through the Cadence web app, service worker, Android config,
  README/DEPLOY and tools. The top 10 findings, ranked, are now under
  Discovered Backlog in NIGHT_SHIFT.md. The most urgent open ones:
  - a cold start with no network sits on the splash screen forever, because
    supabase-js comes from a CDN the service worker never caches;
  - the Android signing key isn't in the repo, and the machine was rebuilt on
    2026-10-13, so in-app updates may stop installing.
- **Fixed: evening activity counted toward tomorrow.** Timestamps are stored
  as UTC, but every place that turned one into a calendar day took
  `.slice(0, 10)`, which gives the UTC date, and compared it with the local
  date. In Toronto, a task, focus session or check-in after 7pm counted toward
  tomorrow. The effects:
  - doing your work in the evening broke the streak;
  - points showed on the wrong day;
  - Sunday-night work dropped out of the week shown in Review;
  - the daily-login award rolled over at 7pm.

  Added `localDay(ts)` to `www/js/util.js` and routed every one of those spots
  through it: `gamify.js` (`dayOf`, month challenge), `state.js` (`streak`),
  `ideal.js` (on-day confirmations, focus minutes) and `app.js`
  (`awardDailyLogin`). A bare `YYYY-MM-DD` passes through unchanged, because
  `new Date('2026-12-10')` would read it as UTC midnight and move it back a day.
  Older rows are re-bucketed correctly too, since stored timestamps are
  absolute times.
- **Tests: none ran.** Every `node` command (the existing
  `tools/check-i18n.js` and `tools/test-gcal-filter.js`, `node --check`, and
  the new test) needed approval this session and was refused, so I couldn't
  run any of them.
  - I added `tools/test-local-day.js`: 10 cases with TZ pinned to
    America/Toronto. It covers evening UTC rollover, the Postgres `+00:00`
    format, a summer-time date, bare dates, null/empty and unparseable input.
  - **Please run these:** `node tools/test-local-day.js`,
    `node tools/test-gcal-filter.js`, `node tools/check-i18n.js`.
  - The repo has no build step, lint or `npm test` (now a backlog item), so
    there was nothing else to run.
- **Assumptions:**
  - The streak, points and Review are meant to follow the user's local day.
    That's how `todayISO()` and the calendar grid already work.
  - `caya-checkin/` is a separate app under this repo and was left out of the
    audit.

