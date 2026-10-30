I have an Android app I built and use every week. I want you to review it and tell me what to improve. Below is a full description. Ask me questions if anything is unclear, then give me specific, concrete suggestions I can hand to a developer.

## What it is

**CAYA Check-In** — an attendance app for a weekly young-adult church ministry. It replaced a Jotform that ran out of free submissions.

It runs on a single Android tablet that sits on a table by the door. People arriving for the gathering tap their own name in, themselves. Leaders use the same app afterwards to see who came, who has stopped coming, and who to call.

Typical night: 20 to 60 people. It has to stay fast at 500 people on the roster.

## The hard rules it was built under

These are non-negotiable and any suggestion has to respect them:

- **Completely offline.** No backend, no server, no accounts service, no analytics, no telemetry. All data lives on the tablet. Any network request other than loading the app itself is a bug.
- **No cloud sync today.** Backups are manual file exports.
- **Passcodes are never stored in plain text.**
- **Minimal, pinned dependencies.**
- No push notifications and no SMS or email sending. To contact someone the app opens the phone's own dialler, SMS app or mail app with a `tel:`, `sms:` or `mailto:` link.
- No payments, no children's-ministry safety features, no multi-church support.

## Technology

- React 18 + TypeScript (strict, no `any`) + Vite
- Data in IndexedDB via Dexie. Browser local storage only for per-device display preferences. Session storage only for a leader's signed-in session.
- One typed store: a reducer behind a React context, with a single persistence module. Writes are debounced about 400ms and flushed when the app is backgrounded or closed. Check-ins bypass the debounce and commit immediately, because a person taps their name and walks away.
- Every check-in carries an idempotency key of `date:personId`, so a double tap cannot create two records.
- Schema migrations run on load, keyed to a stored schema version. Currently version 4.
- Packaged for Android with Capacitor. The whole app is bundled in the APK and works with the tablet in aeroplane mode. It is also a progressive web app with a service worker.
- Charts are hand-written inline SVG, no charting library.

## The data model

- **Person** — first and last name, preferred name, phone, email, birthday, school, small group, tags, free-text notes, a "first seen" date, an archived flag, and a log of follow-up contacts.
- **Session** — one per gathering, identified by date. Holds a list of who was present, each with a timestamp, the idempotency key, and who recorded it (blank if the person checked themselves in).
- **Prayer request** — text, who it came from, when, and a status a leader can move along.
- **Leader** — name and a passcode hash.
- **Settings** — small groups, tags, message templates, which weekdays the group meets on, and one-off dates a leader has opened.

## The five screens

**1. Check-In** — the screen the tablet sits on all evening.

- Two fields: First name and Last name. No roster is displayed, so nobody can browse the list of who attends.
- As you type, matching names from the roster appear **above** the fields, because on a tablet the on-screen keyboard covers anything below them. You tap yourself and the suggestions clear.
- A returning person is matched and checked in. The matching tolerates misspellings, missing last names, and nicknames.
- Email and phone are only asked of someone the app does not recognise, so regulars are not asked every week.
- Names are automatically capitalised.
- Optional prayer request box.
- **The screen is closed on days the group does not meet.** It only accepts check-ins on Wednesdays, unless a leader has explicitly opened a specific date for a special event. This exists because stray sign-ins on other days corrupted six months of statistics.

**2. Roster** — the leader's working list.

- Four tiles at the top: how many are here tonight, how many first-timers, roster size, and the change versus the previous gathering. On a non-meeting day the tiles describe the most recent gathering instead.
- Search by name, phone, email, group or tag.
- Filter by: everyone, here tonight, archived, status, small group, or tag.
- Sort by: here first, name, recently seen, most attended, least attended, newest, or needs attention.
- Each row shows the name, when they were last here, their small group, and a status badge.
- Tapping a row checks someone in or out manually, with an undo.

**3. Person profile** — opens from any roster row.

- All their details, editable in place.
- Attendance count, current streak, how many gatherings missed in a row, last seen date, status.
- A strip of the recent gatherings that a leader can tap to correct the record retroactively, including marking that someone was present on a past night.
- Set whether this was their first time or whether they had been coming before.
- Merge two records that turn out to be the same person, with undo.
- Buttons that open the phone's dialler, SMS app or mail app.
- Their prayer requests and follow-up history.

**4. Follow-ups** — a prioritised call list, in three sections.

- *Reach out first*: brand-new guests nobody has contacted yet, and people who have stopped coming entirely.
- *Checking in*: people who are drifting.
- *Birthdays this week*.
- Message templates a leader can fill in and send through their own phone.

**5. Reports**

- Range presets (last 4, 8, 12, 26 gatherings, all time) or a custom date range.
- Tiles: average attendance, trend of the second half versus the first, new guests, what percentage of guests came back, distinct people, best night, quietest night, prayer requests.
- Charts: attendance over time with first-timers overlaid, new guests by month, who shows up most.
- Tables: on a roll (streaks), haven't seen them lately, by small group, which night works, month by month, and every gathering. Tapping a gathering shows exactly who was there and at what time.
- CSV export.

Plus a **Setup** area with leader accounts and passcodes, small groups, tags, meeting days, message templates, CSV import, export and backup.

## How people and statuses are classified

Every person gets one status, first match wins:

- **contact** — has never attended a single gathering. A name on an imported list.
- **new** — first came within the last 21 days and has attended 2 or fewer times.
- **missing** — has missed the last 4 or more gatherings.
- **drifting** — has missed the last 2 or 3.
- **regular** — attended at least 60% of the last 6 gatherings.
- **occasional** — everything else.

"Missed in a row" never counts gatherings held before the person joined.

## Real history in it

The tablet holds roughly 100 real people and six months of real attendance, imported from a church directory export and from the old Jotform records. That import is the source of most of the difficulty: the directory had 152 contacts under 182 different spellings that had to be merged down to about 100 real people, many contacts have never actually attended, and the imported check-ins have a date but no clock time.

## What I want from you

Review the above and tell me:

1. Anything about the design that will confuse a volunteer leader who gets no training.
2. Anything about the check-in flow that will be slow or awkward for a queue of people arriving at once on a tablet.
3. Statistics or labels that could mislead someone into calling the wrong person, or not calling someone they should.
4. What a good attendance app has that this is missing, given the constraints above.
5. Anything in the data model that will cause pain later.

Be specific and concrete. Prioritise your suggestions: tell me which two or three matter most and which are nice-to-have. Respect the offline, no-backend rule — do not suggest anything that needs a server.
