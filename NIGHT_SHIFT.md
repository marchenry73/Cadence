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
  touched, so left open. Pass 7: focus moves to the new screen's heading on
  navigation, and day changes are spoken. Pass 8: closing a sheet and the
  repaint after a save no longer drop keyboard focus to `<body>`. Pass 9:
  deleting a row hands focus to the next row, not `<body>`. Pass 10: the
  search sheet, sign-in screen, skip link, streak toast, support thread and
  agenda empty state no longer stay English in other languages. Pass 12: same
  for the Ideal-self editor, Review's ideal card, onboarding chrome, the block
  sheet's goal/protect rows, the Goals/Tasks empty states and quick-add.
  Pass 13: Settings and the nav landmarks, so every screen's chrome is now
  translated; the customer's own ticket no longer shows operator tools.
  Pass 14: the public booking page `book.html`, which strangers see, had no
  error handling at all. It now handles a missing SDK, network failure versus
  "not found", stale slots, keyboard use, focus and phone layout. The app's
  own screens are still not checked on a narrow phone. Pass 15: user text
  with no spaces (a URL, a German compound) no longer cuts rows off at the
  right edge on a narrow phone. A real-browser 320px harness,
  `tools/phone-check.js`, is written, but it has not been run yet: launching
  the browser needed approval. Pass 16: still could not run it (approval
  again), so it did UI clarity for the other nine languages instead. About a
  quarter of every screen's text was English in all nine packs; every pack is
  now complete, and `npm run check` fails if one falls behind. Pass 17:
  the harness needed approval a third time. The public booking page, the one
  screen strangers see, was English-only; it now speaks the visitor's
  language from the app's own packs. Pass 18: approval a fourth time, so
  it fixed the offline-launch-in-English bug instead: a user's language pack
  now survives a deploy. Pass 19: approval a fifth time. Fixed image upload
  error handling instead: offline, HEIC and video each get their own message,
  and removing an image then cancelling no longer deletes the file. Pass 20:
  approval a sixth time. The block editor no longer offers an image a
  repeating block would silently drop; it says why instead, and warns on an
  image that saving would remove. The add-image control is now a real button.
  Pass 21: approval a seventh time. An image removed offline is now deleted
  from Storage later instead of never, and fixing it exposed a bug in
  `idb.js`: a missing key read as an object, which broke cross-device images
  and Google sync's push. Pass 22: approval an eighth time. The first-run
  sheet (interests, 27 suggested goals, starter categories) and Settings'
  suggested categories were English in every language; all nine packs now
  carry them. Pass 23: approval a ninth time. Goal ideas no longer offers,
  or adds a second time, a goal the user already has. Pass 24: approval a
  tenth time. Notifications and tone names now follow the user's language,
  and the task shade updates when tasks change. Settings no longer offers
  notification controls that cannot work on Android. Pass 25: approval an
  eleventh time. Every on/off and pick-one control now tells a screen reader
  its state (switches, segments, day strip, chips, swatches, milestones,
  checklist), the tabs' "current page" follows navigation, and ticking a
  task step no longer drops focus to `<body>`. Pass 26: the task sheet's
  steps block is translated and labelled, and Enter adds a step. Pass 27:
  colour swatches (category and accent) have translated spoken names, and
  the category sheet's colour row is no longer labelled "Accent". Pass 28:
  the suggested "Admin" colour is now a palette swatch, "Stone", so an Admin
  category opens with its colour picked. Pass 29 (audit): passes 26–28
  re-checked with no regression; "Find me a time" reasons and its "Best"
  badge were English in every language and are now translated. Pass 30:
  Today's lock and ↻ flags on blocks speak "Protected" / "Routine" in the
  chosen language instead of glyph names and English tooltips. Pass 31: the
  toast that explains a refused save over protected time is translated.
  Pass 32: dragging and quick-add can no longer book over protected time.)
- [ ] Re-audit everything from scratch after each pass and never settle.
- [x] **Protected time holds on every route** (gap analysis, pass 32). Drag on
  Today and Week, and both quick-add surfaces, now refuse a booking over
  protected time with the translated toast, as the block sheet did.
- [x] **Undo after delete** (gap analysis, pass 33: done for blocks, series,
  "just today" skips, tasks, goals and categories; Google-linked rows keep a
  plain "Deleted"). Deleting a block, task or goal is
  instant and permanent; the confirm sheet is the only guard. A toast with
  an Undo button that re-saves the removed row(s) locally is the Google
  Calendar / Todoist / Sunsama pattern, and replaces "are you sure?" friction
  with recovery. No migration: it re-saves what `remove()` dropped. Must cover
  a routine's overrides (`removeRoutineAndOverrides`) and image cleanup
  (`imagesToDelete` must wait until the undo window closes).
- [ ] **Desktop keyboard shortcuts** (gap analysis). Fantastical, Notion
  Calendar and Akiflow are judged on these within minutes. Minimal set: `N`
  quick-add, `T` today, `←`/`→` previous/next day, `/` search, `?` a
  translated cheat-sheet. Ignore keys while typing in a field or with a
  sheet open.

## Competitor Benchmark
Full evidence is in `COMPETITIVE-SCORECARD.md` (Fantastical, Notion Calendar,
Amie, Structured, Sunsama, Akiflow, Motion, Google and Apple Calendar). This
is the short version each cycle checks against:
- **Capture is one keystroke.** Todoist, Things and Structured all add a
  subtask or step on Enter and keep the field open for the next one. Any
  "add" field in Cadence should behave the same.
- **Every language, every string.** Google and Apple Calendar ship no English
  leftovers in their localized builds. A single English label in a French
  sheet reads as unfinished.
- **Accessible state.** Apple and Google expose switch and selection state to
  VoiceOver and TalkBack. Cadence matched this in pass 25.
- **Dense days stay readable.** The field mostly fails here (lanes shrink
  with no floor). Cadence's collapse is a strength to keep.

## Competitor gap analysis
Written in pass 32 from `GAP-ANALYSIS.md`, `COMPETITIVE-SCORECARD.md` and the
code as it stands. Domain: a personal day planner (time-blocking, routines,
goals, tasks) on phone and web.

| Competitor | What it does that Cadence does not (checked in code) |
|---|---|
| **Structured** (day planner, iOS/Android) | All-day/multi-day items (vacations); undo; inbox-to-timeline drag. |
| **Sunsama** (daily planning) | Undo on every delete; keyboard-first planning; a guided "plan tomorrow" ritual (Cadence awards points for it but has no flow). |
| **Reclaim / Motion** (auto-scheduling) | Protected habits/focus time that NOTHING can book over (Cadence enforced it only in the block sheet until pass 32); time zones on booking links. |
| **Google Calendar / Fantastical** | Undo snackbar; keyboard shortcuts; all-day events; recurrence "ends on" date; time zones. |
| **Todoist / Things** (tasks) | Undo; edit and reorder subtasks in place. |

Gaps turned into Priority Queue items (night-shift-safe, no migration):
protected time on every route (done, pass 32), undo after delete, desktop
keyboard shortcuts. Gaps NOT queued because they need a schema change or a
device: all-day/multi-day events and a routine "ends on" date (new columns),
booking time zones (already in the backlog), Android notifications (needs a
plugin install and a device).

## Discovered Backlog
Ranked by impact. Scope is the Cadence app (`www/`, `android/`, `tools/`);
`caya-checkin/` is a separate app and was not audited.

- [x] **The Undo button failed AA in dark mode for plum and brick accents**
  (3.65 and 3.90 on the toast). Fixed in pass 34: the button mixes 30% of
  `--text` into `--accent-ink`, giving at least 5.52:1 for every accent in
  both themes. Test: `tools/test-toast-contrast.js`.
- [ ] **Dark `--accent-ink` fails AA for the plum accent app-wide** (pass 34).
  It is 4.32:1 on `--bg` and lower on cards. Brick is 4.62 on `--bg` and
  under 4.5 on `--surface-2`. It is used on the active tab, links, today
  markers and the agenda. Lighten it only as far as each accent needs (for
  example a larger white share), check the change with screenshots, and grow
  `test-toast-contrast.js` into a token-wide contrast test.
- [ ] **Commit the Undo window on sign-out** (pass 34). `signOut()` should
  call `commitUndo()` and `hideToast()` before flushing the outbox. Otherwise
  an Undo toast held open by hover survives sign-out: Ctrl+Z would then queue
  the previous user's row (rejected by RLS), and the deferred image delete
  would run with no session.

- [ ] **Drop the delete confirm sheet now that Undo exists?** (pass 33) Two
  guards is the friction competitors avoid. Decide after Undo has been tried
  on a phone; Google-linked rows would still need the confirm.
- [ ] **Spacing nit in `msg.deleted` lines** (pass 33): `'Undo','msg.copied'`
  in `i18n.js` and the language packs. Cosmetic.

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
- [x] **`www/book.html` loads a different SDK URL** (`supabase-js@2`, no path), which
  the service worker does not cache, so the booking page cannot open offline.
  Fixed in pass 14, with the rest of that page's error handling (below).
- [x] **The booking page failed silently or wrongly (pass 14).** If the SDK
  was blocked, the page stayed on "Loading…" forever. A network error was
  reported as "Link not found". A failed booked-times call was ignored, so
  taken times showed as open. "That slot was just taken" was shown raw, with
  the dead slot still selected. Slots were `<div onclick>`, and labels were
  not tied to their fields. Every one of these is fixed. Test: `tools/test-book.js`.
- [ ] **Booking slots ignore the host's time zone.** `book.html` computes
  slots in the VISITOR's local time from the host's local routine times
  (`busyOn()` uses `new Date()`/`getDay()` of the visitor). A visitor in
  Vancouver booking a Toronto host sees the host's 9am as their own 9am. The
  booking is then stored three hours off from the free time it was computed
  against. `public_booking_link` returns no time zone. The fix needs a `tz`
  column on `booking_links` (or the host's profile), filled by the app, and the
  page converting with `Intl`. That is a migration, so it is not a night-shift job.
  Same-zone visitors (most of them, today) are unaffected.
- [x] **The booking page is English-only.** It has its own inline script and
  does not load `i18n.js`. Visitors are strangers whose language is unknown,
  so `navigator.language` should drive it. That means sharing the packs
  with a page that is not the app. Fixed in pass 17: `book.html` loads
  `js/i18n.js` by `import()`, picks `?lang=` then `navigator.languages`, and
  takes 34 `book.*` keys (translated in all 9 packs, so `check-i18n --strict`
  now guards this page too). Dates and non-English times come from Intl,
  and Arabic is right to left. If the strings cannot load, it shows an English
  "couldn't load" card with Retry. Test: `tools/test-book.js` (69 checks)
  runs the real packs.
- [ ] **Booking page: server error text is still English.** `create_booking`'s
  own messages (other than "just taken" / "too soon", which are mapped) are
  shown verbatim in English and replaced by a generic line in other
  languages. Returning error codes from the RPC would let every language
  say why. Needs a migration, so it is not a night-shift job.
- [x] **Language packs are not precached.** `js/lang/*.js` are absent from
  `SHELL` in `sw.js`; they are cached only when first fetched online. After
  a deploy the new build's cache starts without them, so an offline launch
  before any online one falls back to English (app and booking page).
  Fixed in pass 18 without adding all nine to `SHELL` (~210 KB per deploy per
  user): install carries forward the packs the previous build's cache held,
  refetched from the new build, keeping the old copy if the refetch fails
  (`carryLangPacks()`). The first-visit gap (pack imported before the worker
  controls the page) is closed by `index.html` re-requesting the pack on the
  first `controllerchange`. Test: `tools/test-sw.js` (16 cases).
- [ ] **`book.html` is not in the service worker's `SHELL`** (found in pass 18).
  It works offline only if it was opened online under the current build. It is
  a page strangers open from a link, usually once and online, so this is low
  priority; it would also need the booking RPCs, which are network anyway.
- [x] **Image upload: offline and HEIC give "Something went wrong"** (found in
  pass 18). `blockImageAdd` in `sheets.js` maps only too-big/bad-type; an
  offline upload gets the generic line instead of "needs a connection".
  `sniff()` accepts HEIC (and anything with `ftyp` at byte 4, which includes
  MP4/MOV video), but `createImageBitmap` cannot decode HEIC in Chrome or the
  Android WebView, so those fail generically too. Also, `$('#imgSlot')` is
  read after the await, so closing the sheet mid-upload throws, and an upload
  whose sheet is then cancelled leaves an orphaned file in Storage.
  Fixed in pass 19, with a worse bug found beside it: the ✕ on an image
  deleted the file from Storage at once, so removing it and then
  cancelling left the block pointing at a file that no longer existed. Now
  nothing is deleted until the sheet closes; `imagesToDelete()` in
  `images.js` decides what goes from what was saved. Offline, HEIC that
  cannot be decoded, and dropped connections have their own messages. Video
  brands are refused by the sniff, Save waits for an upload in flight, and
  an upload that finishes after the sheet closed is deleted.
  Test: `tools/test-images.js` (43 checks).
- [x] **Routines cannot hold an image** (found in pass 19). `occurrencesOn()`
  gives routine occurrences `image_path: null` and `blockSave` never writes
  one to `routines`. The image field still shows for "whole routine" scope
  and on a block being made to repeat, and an image added there is dropped
  on save. Since pass 19 the file is deleted instead of orphaned, but the
  user still loses it without being told. Either hide the field in those
  cases or add `image_path` to routines (a migration).
  Fixed in pass 20 the no-migration way: `blockKeepsImage()` in `images.js`
  mirrors `blockSave`'s branches. The field is repainted on every scope or
  repeat-day change. When the block will save as a routine it shows a note
  in place of the add button, and a warning under an attached image.
  Test: `tools/test-images.js` (63 checks).
- [ ] **Routines with images, properly** (follow-on from pass 20). If people
  want an image on a repeating block (a gym routine's plan, say), add
  `image_path` to `routines` (a migration). `occurrencesOn()` would carry it,
  and `blockKeepsImage()` would then always say yes. That function is the
  only place the UI asks.
- [ ] **Removing an image on a repeating block leaves focus on `<body>`**
  (found in pass 20). Once the block repeats there is no add button for the ✕
  to hand focus to. Minor: fall back to the image field's note or the
  heading.
- [x] **Removing an image while offline leaves the file in Storage** (found in
  pass 19). `deleteImage()` clears the local cache and calls Storage only
  when `navigator.onLine`. A removal saved offline is never retried, so the
  file stays in Storage and counts against the user's storage forever. It
  needs a deletion queue that the outbox flushes.
  Fixed in pass 21. A removal that cannot reach Storage (offline, or a
  dropped connection while "online") is queued in `meta.imageDeletes`.
  `flushImageDeletes()` retries it on `online`, when the app comes back into
  view, at launch, and before sign-out wipes IndexedDB. Queue writes are
  serialised. A refusal is dropped after 5 tries. Test:
  `tools/test-image-deletes.js` (25 checks).
- [x] **`idb.js` returned the IDBRequest for a missing key (found in pass 21).**
  `tx()` resolved `out.result !== undefined ? out.result : out`, so reading a
  key never written gave a truthy request object and `metaGet`/`cacheGet`
  never used their fallback. Effects, per the IndexedDB spec (not seen on a
  device): `imageUrl()` passed it to `createObjectURL`, which throws, so an
  image not cached on this device (uploaded elsewhere, or after a reinstall)
  never showed. `google.js` iterated it in `pushLocalChanges` and threw, so
  every Google sync pass failed before pushing local changes or saving marks
  (`queueGoogleDelete` threw too). Fixed: resolve `out.result`.
- [ ] **Verify Google two-way sync on a device after the idb fix.** Push
  probably never ran before pass 21 (see above). Once it does, months of
  local edits to Google-linked events may be pushed on the first pass, and
  `marks` start persisting for the first time. Watch the first sync on a
  real account for duplicate events or surprising overwrites.
- [ ] **Account deletion drops queued image removals.** `deleteAccount()` wipes IndexedDB without flushing the image
  queue. That is fine only if `delete_my_account` removes the user's Storage
  folder server-side. Check that read-only.
- [ ] **Booking page day counts and the confirmation email.** The openings
  count under each day stays in Latin digits while the date beside it uses
  the locale's (Arabic-Indic in ar). The confirmation email the RPC sends,
  if it sends one, is presumably English; its template is not in the repo.
- [x] **Hardcoded English outside i18n.** In `app.js`: 'Check your email', 'Check
  your email to confirm…', 'Continue with Google', 'or', 'Skip to content', the
  'Search' aria-label, and the streak toast. In `search.js`: 'Done'/'Task'. In
  `view.settings.js`: 'Support'/'Customer'/'Sent'. Fixed in pass 10, together
  with the rest of the search sheet (it never imported `t()`), the agenda's
  empty line, and `whenLabel()` (now Intl dates and relative days, so plurals
  are right). 19 keys, translated in all 9 packs. `t()` also stopped treating
  `$&` in user text as a replacement pattern. Test: `tools/test-i18n-strings.js`,
  which also fails if code calls `t()` with a key English does not define.
- [x] **Screens outside Settings: hardcoded English (pass 12).** 42 keys in
  all 9 packs: `ideal.js`, `onboarding.js` (chrome only), `sheets.js`,
  `view.calendar.js`, `view.goals.js`, `view.tasks.js`, `view.review.js`,
  `view.today.js`. Review's "{pct}% of the {name lower-cased} you said you
  wanted · you wanted it in the morning" is now one sentence with slots and a
  translated part of day. Quick-add examples stay English on purpose (the
  parser is English-only). Test: `tools/test-i18n-strings.js`.
- [x] **`sup.sent` was defined twice (found in pass 12).** Pass 10 re-declared
  it as 'Sent', so the support form's "Sent. We read every one of these."
  had silently become "Sent" in English and all nine packs. Removed the
  duplicate; the test now fails on any key defined twice in one file.
- [x] **Settings is now the last screen with hardcoded English.** Fixed in
  pass 13: 48 keys in all 9 packs (47 new plus `gsync.apiDisabled`), the week
  start uses Intl day names, and both nav landmarks (tab bar and sidebar) are
  labelled. Count toasts ("1 events imported") now put the number after a label.
  The admin-only support inbox and ticket metadata stay English on purpose.
- [x] **A customer's own ticket showed the operator's tools (found in pass 13).**
  "Your messages" opens the same sheet as the admin inbox. So customers saw
  their raw user id, customer number and device JSON, plus "Forward to my
  email" and a "Mark handled" button that closed their own ticket. Their
  opening message also sat on the support side of the thread. Now gated on
  `admin = !d.mine`.
- [x] **Alert tone names are English everywhere** (`TONES[k].label` in
  `notify.js`: Chime, Ping, Rise, Soft, Arcade, Coin…). They are names rather
  than sentences, so this is low priority. Keying them as `tone.<k>` would be quick.
  Done in pass 24 (`toneLabel()`; the emoji stays outside the translation).
- [ ] **Did RLS ever let a customer close their own ticket?** Pass 13 removed
  the button, not the permission. Check `setTicketStatus` against the live
  policies (read-only) before relying on the UI to guard it.
- [x] **Onboarding content is English in every language.** The nine interest
  names, the 27 suggested goals and the four starter categories in
  `onboarding.js` are content rather than chrome. Translating them means
  keying each one; starter category names are written to the database, so
  they would be created in the language active at first run (fine, but decide
  it deliberately).
  Fixed in pass 22: `onb.i.<area>`, `onb.g.<area>.<0-2>` and eight `cat.*`
  keys (shared with Settings' suggested-category chips, which were English
  too), in all nine packs. Decided: a tapped goal and a starter category are
  saved in the language active at the time, as the user's own text. Settings
  hides a suggestion whose English name already exists, so a user who
  onboarded in English and then switched language is not offered a
  duplicate. Test: `tools/test-i18n-strings.js`.
- [x] **Tapping a suggested goal twice adds it twice** (found in pass 22).
  The button disables after a tap, but reopening Goals → Ideas offers the
  same suggestions again with no sign that one is already a goal. Mark those
  whose title matches an existing goal (in the current language) as added.
  Fixed in pass 23: `hasGoalTitled()` in `util.js` matches the current
  language and English, ignoring case and spacing. A taken idea shows ✓, is
  spoken as "Already one of your goals" (`onb.added`, all nine packs), and is
  `aria-disabled`. It is not `disabled`, so focus stays on it instead of
  falling to `<body>`. The tap re-checks before saving.
  Test: `tools/test-goal-ideas.js` (36 checks, runs the real action).
- [x] **Notifications were English in every language, and the task shade never
  updated** (found in pass 24). The reminder body ("Starts at 9:00"), the
  shade's title ("3 tasks today", or "1 tasks today" on the web path) and its
  empty line, plus all 13 tone names in Settings, were literals. The shade was
  posted only when its switch was turned on, so ticking off one task made it
  wrong until the switch was flipped again. Sign-out left it pinned with the
  last account's task titles. Fixed in pass 24: 16 keys in all nine packs,
  `startTaskShade()` re-posts on store changes only when the text changes,
  and sign-out and account deletion clear it. Test: `tools/test-notify.js` (82 checks).
- [ ] **Android cannot show notifications at all** (found in pass 24).
  `@capacitor/local-notifications` is not in `package.json`, and the Android
  WebView has no web `Notification` API. So on the phone, reminders are only
  an in-app toast and tone while Cadence is open, and the task shade cannot
  exist. Pass 24 made Settings stop offering the shade switch and the "Turn
  on notifications" button there, because both could only fail (the button
  said "blocked, allow them in device settings", with nothing there to allow).
  The real fix is to `npm i @capacitor/local-notifications@6`, `npx cap sync`,
  add `POST_NOTIFICATIONS` for Android 13+, and build. It needs network and a
  device check, so it is not a night-shift job. When it lands, use a
  low-importance channel for the shade (id 9001). Otherwise each re-post
  after a tick-off may sound or vibrate.
  `startTaskShade()` and the Settings switch then work with no other change.
- [x] **Settings switches do not say whether they are on to a screen reader**
  (found in pass 24). `toggleRow()` and the shade row are `<button>`s whose
  state is only the `.switch.on` class. Add `role="switch"` and
  `aria-checked`. Use aria, not `data-*` (see the focus-restore note below).
  Fixed in pass 25, and widened: the same gap was in 21 controls across 10
  files (every segmented control, the Today day strip, onboarding interests,
  category swatches, milestone rows, the task checklist tick, which had no
  name at all). One switch helper (`switchRow`/`setSwitch`) and one pick
  helper (`setOn`/`pickOne`) in `ui.js` keep class and aria together.
  The tabs' `aria-current` was set once at boot and never moved; it does now.
  Settings toggles flip what the switch shows, not `!stored`, so an unset
  opt-out pref no longer needs two taps. Ticking or removing a checklist step
  keeps focus on the list. Test: `tools/test-control-state.js` (35 checks,
  including a scan that fails on the next stateful button with no aria).
- [x] **Task sheet "Steps" and "Add a step" are English in every language**
  (found in pass 25). `openTaskSheet()` in `sheets.js` hardcodes both, and
  the add field has only a placeholder, no label. Add `task.steps` and
  `task.addStep` to all nine packs, tie the label to `#chkInput`, and add
  both literals to `tools/test-i18n-strings.js`.
  Fixed in pass 26. The steps block is a named group, the field carries
  `aria-label`, and Enter in the field now adds the step, keeping focus
  there for the next one. Before, Enter did nothing. It skips an IME's
  composing Enter. Tests: `test-i18n-strings.js`, `test-control-state.js`
  (37 checks).
- [ ] **Steps cannot be reordered or edited in place** (found in pass 26).
  A step's text can only be removed and typed again, and order is fixed by
  when it was added. Todoist and Things both allow edit-in-place, and
  reorder with a drag (or long-press on a phone). Low priority. If it is
  done, move buttons beat drag for keyboard and screen reader users.
- [x] **Category colour swatches are named by hex** (found in pass 25).
  `openCategorySheet()` labels each swatch `#E8604A`; a screen reader spells
  out the code. Settings' accent swatches use `ACCENT_NAMES`; the category
  palette needs names too (translated).
  Fixed in pass 27, and widened: `ACCENT_NAMES` was English in every
  language too. One map, `COLOR_KEYS` in `config.js`, gives all 11 colours
  a `color.*` key (nine packs); `colorName()` in `ui.js` reads it for both
  swatch sets. The category sheet's colour row said "Accent"; it is now
  `set.catColor` ("Colour") and labels the swatch group. Test:
  `tools/test-control-state.js` (44 checks; fails if a palette colour is
  added without a name, or two colours share one).
- [x] **Suggested "Admin" category's colour is not in the palette** (found
  in pass 27). Settings' suggestion list gives `cat.admin` `#8A7E70`, which
  `CATEGORY_COLORS` does not offer. Editing that category shows no swatch
  selected (its colour is kept on save, so nothing is lost). Either add a
  neutral to the palette (with a `color.*` name) or pick a palette colour
  for the suggestion. The latter changes nothing already saved.
  Fixed in pass 28 the first way, because that also fixes Admin categories
  already saved: `#8A7E70` is a ninth swatch, "Stone" (`color.stone`, all
  nine packs), appended so onboarding's index picks are unchanged. Test:
  `tools/test-control-state.js` (47 checks; fails if a suggested colour
  leaves the palette).
- [x] **"Find me a time" was English in every language** (found in pass 29).
  `explain()` in `suggest.js` returned seven English reasons and `sheets.js`
  hardcoded the "Best" badge. Fixed in pass 29: `sug.best` and `sug.why*`
  in all nine packs. Test: `tools/test-i18n-strings.js` calls
  `suggestTimes()` in Spanish and French and checks the reasons.
- [x] **Today's block flags are English tooltips and spoken as glyphs**
  (found in pass 29). `view.today.js` ~241–242: `title="Protected"` 🔒 and
  `title="Routine"` ↻ inside the block button, so the button's spoken name
  ends "locked, clockwise open circle arrow". Fixed in pass 30: one
  `flag()` helper draws both as `role="img"` with a translated
  `aria-label` and `title` (`block.routine`, new `block.protected` in all
  nine packs). Test: `tools/test-i18n-strings.js` (8 checks).
- [x] **The protected-time clash toast is English** (found in pass 30).
  `sheets.js` ~537: `` toast(`🔒 ${clash.title} is protected ${fmtRange(…)}`) ``
  is the message shown when a save is refused because it would overlap
  protected time — the moment the feature explains itself. Needs a
  `block.clashProtected` key with `{title}` and `{time}` slots.
  Fixed in pass 31: `block.clashProtected` in all nine packs; the 🔒 is
  dropped because the toast is spoken and the sentence already says it.
  Test: `tools/test-i18n-strings.js` (5 checks).
- [x] **Drag and quick-add can book over protected time** (found in pass
  31). Fixed by an unlogged session whose work the 2026-12-11 auto-checkpoint
  (`9103700`) swept in with one check failing; audited and finished in pass
  32. One helper, `refuseProtected()` in `sheets.js`, is called by the block
  sheet, quick-add sheet, Today's line, Today drag and Week drag. Task → slot,
  "fill gaps" and "Find me a time" already avoid all busy time
  (`freeGaps`/`suggestTimes`). Test: `tools/test-protected.js` (30 checks). Only the block sheet's `blockSave` calls `protectedClash()`. Dragging
  a block on Today (`view.today.js` ~398–402) and quick-add (~507) save
  straight away, so the "Nothing else can be booked over it" promise is
  broken by the two fastest ways to move or add a block. Fix: check
  `protectedClash()` in both, snap a drag back with the pass 31 toast.
  Check `view.calendar.js` drags too. High priority — it is a broken promise,
  not a wording issue.
- [ ] **Three more English toasts** (found in pass 31): `sheets.js` ~772
  `` `Scheduled ${time}` `` (task → slot), `view.review.js` ~205
  `` `Badge earned — ${name}` ``, `view.today.js` ~511 `` `Task: ${title}` ``
  (quick-add). Badge names themselves may be English too; check `gamify.js`.
  Pass 32 found a fourth, twice: `` `Moved to ${day}` `` after a drag to
  another day, `view.today.js` ~410 and `view.calendar.js` ~85.
- [ ] **Source-shape tests assume LF line endings** (found in pass 32). This
  checkout is CRLF (`core.autocrlf`), so a regex with a literal `\n` across
  lines can never match here. `test-protected.js` shipped failing for that
  reason alone. Either add `.gitattributes` with `* text=auto eol=lf` (a
  repo-wide renormalise, so its own commit) or have each test's `read()`
  strip `\r`.
- [ ] **The auto-checkpoint committed a failing test** (found in pass 32).
  The pre-shift checkpoint commits whatever is in the tree without running
  `npm test`, so an interrupted session's half-checked work lands looking
  finished. Worth having the checkpoint script run `npm test` and say so in
  its message when it fails.
- [ ] **`check-i18n` misses English inside single-quoted HTML, `title=`
  attributes and `return` values** (found in pass 29). This is how the
  suggestion strings and the block flags slipped through. Widen the scan
  with an allow-list (brand "Cadence", the English-only quick-add examples
  in `view.today.js`, admin-only ticket labels).
- [ ] **Settings' accent row is a `radiogroup` with no arrow keys** (found
  in pass 29). Each radio is tabbable and arrows do nothing, unlike a
  native radio group. The category sheet's colour row uses `aria-pressed`
  buttons instead. Pick one pattern; `aria-pressed` buttons need no key
  handling. Low priority.
- [ ] **The category sheet matches a saved colour case-sensitively** (found
  in pass 28). `p === draft.color` in `openCategorySheet()`. Every write
  path stores the palette's upper-case hex, so nothing hits this today. A
  colour imported or written in lower case would open with no swatch
  picked. Compare upper-cased, the way `colorName()` does.
- [ ] **Goal ideas: a goal saved in a third language is offered again**
  (found in pass 23). Only the current language and English are compared. So
  an idea tapped in German shows as new again after switching to French or
  English. That is rare, and the cost is a duplicate the user can delete. A
  full fix stores the suggestion key on the goal (a column, so a migration)
  or compares against every pack (loads all nine).
- [x] **`tools/test-zz-tmp.js` is now tracked** (found in pass 23; removed
  upstream in `a960dce`, confirmed gone in pass 26). The
  pre-shift auto-checkpoint `29c7abe` committed it, though its header says
  "Not committed". It is a no-op that `npm test` counts as a file.
  `git rm tools/test-zz-tmp.js` needed approval.
- [x] **(Split into the items above in pass 12.) About 35 more hardcoded English strings, found in pass 10.** This time
  they are in screens, not just the shell: `ideal.js` (the Ideal-self editor
  and its toasts), `onboarding.js` ('Show ideas', 'Pick at least one', the
  finish toast), `sheets.js` ('Protect this time', 'No free slot…'),
  `view.calendar.js` (Previous/Next month aria-labels, though `cal.prevMonth`
  and `cal.nextMonth` already exist), `view.goals.js`/`view.tasks.js` (empty
  states), `view.review.js` (ideal-self buttons, review toast),
  `view.settings.js` (notifications, Google sync, board toggle, messages,
  ticket sheet), and `view.today.js` (quick-add aria-label and hint toast).
  `grep -nE ">[A-Z][a-z']+( [a-zA-Z'’,]+)+[.…!?]?<|toast\('[A-Z]|aria-label=\"[A-Z][a-z]" www/js/*.js`
  lists them. Same recipe as pass 10. Add each file's literals to the
  "old literals" list in `tools/test-i18n-strings.js`.
- [x] **No `npm test`.** `tools/test-*.js` are run by nobody. Added `npm test`
  (`tools/run-tests.js`, discovers `tools/test-*.js`, fails on zero files) and
  `npm run check` (`tools/check-syntax.js` parses every file under `www/js` plus
  `sw.js`, then reports i18n gaps). `npm run check:i18n` is the strict gate.
- [x] **91 UI strings are English in all 9 language packs** (each pack is 66%
  complete: review/points screens, Google-sync pause notices, guest mode, the
  focus timer, the coach lines). `npm run check:i18n` lists them. Translate them,
  then make `check` use `--strict` so the gap cannot reopen.
  Done in pass 16: 92 keys in all 9 packs, so every pack is at 100% of 381.
  The 92 are the 90 that were left plus the two literals below. `npm run check`
  is now strict, and `tools/test-i18n-strings.js` checks every EN key in every
  pack, with its slots, instead of a hand-kept list.
- [ ] **`check-i18n.js` reads keys with a regex, comments included.** A comment
  containing `"word":` counts as a key; pass 16 hit this with its own comment.
  Under `--strict` it fails loudly, so nothing gets past it, but the message is
  confusing. Strip `//` comments before matching, or import the module.
- [ ] **Translations are machine-written and unreviewed by a native speaker.**
  Pass 16's 92 keys × 9 were written by the model and spot-checked: slots,
  fragments, and an "acknowledge vs discard" wording on `app.droppedAck`.
  Worth a native read of the Review/coach lines in ar, hi and ja especially.
- [x] **No test covers the points/streak maths in `gamify.js` / `state.js`.**
  Done in pass 11: `tools/test-gamify.js` (29 checks, TZ pinned to Toronto)
  runs the real selectors. It found two bugs, both fixed: `totalPoints()`
  dropped every block confirmed the morning after (it collected days by
  confirmation time, `pointsOn()` scores by the block's day), and
  `unmarkBlockDone()` (plus the on-time lookup in `ideal.js`) did not filter
  by user, so unticking a shared routine could delete another member's row.
- [ ] **Level can go backwards; badges cannot.** `level()` derives from
  `totalPoints()`, so pass 11's fix raises some users' level silently (good),
  but deleting a completed task or unticking a block lowers it, and a badge
  already awarded stays. Decide whether points are a ledger or a view; today
  they are a view and badges are a ledger, which disagree.
- [ ] **README is a stale KingdomOS template.** It says to name the project `kingdomos`
  and to edit `YOUR_SUPABASE_URL` in `www/app.js`, which doesn't exist (config
  lives in `www/js/config.js`). Rewrite it around the real layout and DEPLOY.md.
- [x] **Screen-reader noise.** `#routeHost` has `aria-live="polite"` and is re-rendered
  in full on every save (`onChange` → `renderRoute(0, true)`), so assistive
  tech re-announces the whole screen after each tap. Fixed in pass 6: one
  polite `#srStatus` region in `index.html` (outside `#app`), written by
  `announce()` in `util.js`. Navigation speaks the screen name; toasts, which
  had never been spoken at all, now are too. Test: `tools/test-announce.js`.
- [x] **Changing day on the same screen is silent.** Fixed in pass 7:
  `cadenceGoDay` announces the new day's long date (day-strip chips and
  search results), only when the day actually changed.
- [x] **Navigation leaves focus on the tab button.** Fixed in pass 7: `go()`
  moves focus to the screen heading `#routeTitle` (`tabindex="-1"`, no ring)
  rather than `#scroller`, because a focused unnamed container can make a
  screen reader read its whole content - the noise pass 6 removed. The live
  region is used only if focus can't move (`moveFocus()` in `util.js`). Boot
  never takes focus. Test: `tools/test-announce.js`.
- [x] **Closing a sheet drops focus on the floor.** Fixed in pass 8:
  `openSheet()` records the opener (before the layer below goes inert, which
  would blur it) and `closeSheet()` hands focus back, unless focus already
  moved elsewhere on purpose. The same pass fixed the bigger version of the
  bug: every save's same-route repaint (`renderRoute(0, true)`) rebuilt the
  screen and dropped focus too. Both find the rebuilt control through
  `focusKey()`/`findByKey()` in `util.js`. Test: `tools/test-focus-return.js`.
- [x] **Deleting a row leaves focus nowhere.** Fixed in pass 9, generically
  rather than per view: before a same-route repaint `renderRoute` records the
  focused row's neighbours of the same kind (`siblingKeys()` in `util.js`, same
  tag and `data-act`). If the row is gone afterwards, focus goes to the next
  row, then the previous, then the screen heading. A row that still exists but
  can't take focus is left alone. Restoring now also requires focus to be
  actually lost (`focusLost()`), so a sheet that opened meanwhile keeps it.
  Test: `tools/test-focus-return.js`.
- [ ] **Watch: controls whose `data-*` changes with state.** Focus restore
  identifies a control by `data-act` plus its `data-*`. A control that put
  its state in a data attribute (say `data-on="1"` flipping to `"0"`) would
  now count as "gone" and hand focus to a neighbour. None exists today
  (pass 9 searched for conditional `data-*` on `data-act` controls; only
  onboarding and support have them, and they're outside route lists). Put
  state in `aria-pressed`/`class`, not in `data-*`.
- [x] **Long words in user text cut rows off on a narrow phone (pass 15).**
  Nothing in `app.css` wrapped a word too long for its line, except the
  support thread. A flex item will not shrink below its longest word, so one
  pasted URL in a task, goal, milestone or category name pushed the row's
  other parts past the edge. `.screen-scroll` clips sideways, so they were
  cut off, not scrollable. Fixed with `overflow-wrap:break-word` on body, and
  `min-width:0` or `anywhere` on the eleven affected rows. Test:
  `tools/test-flex-wrap.js`, which finds both risky markup shapes in the views.
- [ ] **Run `tools/phone-check.js` (written in pass 15, never run).** Run it with
  `node tools/phone-check.js --shots <dir>` (or `npm run check:phone`). It
  starts headless Edge with a throwaway profile and stubs supabase-js. Every
  non-localhost request is blocked. It signs in as a guest and visits every
  screen and the FAB sheet at 320px, listing anything cut off at the right
  edge. Running node, or the new npm script, needed approval tonight, so it
  has never run and may need fixes. Once it works, it also covers the
  real-browser item below. (Passes 16 to 24: still needed approval,
  for both `node tools/phone-check.js` and `npm run check:phone`.)
- [x] **Hardcoded English that `check-i18n` cannot see** (fixed in pass 16 as
  `today.left` and `goal.thisWeek`): `· … left` in the
  hero's time line (`view.today.js`, running block), and `… this week` on each
  goal card (`view.goals.js`). They are literals, not `t()` keys, so neither
  the i18n checker nor the strings test counts them.
- [ ] **No real-browser check of any of the focus work (passes 6 to 8).**
  Everything is tested against fakes and source shape. (Pass 8 reads the
  opener before setting `inert`, which is right whether or not the browser
  blurs a node whose ancestor goes inert.) A Playwright smoke
  test against `tools/serve.js` in guest mode would cover it, and needs no
  network once Playwright is installed.
