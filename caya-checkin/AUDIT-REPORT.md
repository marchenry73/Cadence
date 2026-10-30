# CAYA Check-In — audit and remediation

Build 1.2 (versionCode 3), 11 September 2026. 356 tests, lint clean, typecheck clean.

## The roster question: 110 vs 153

**Nothing was lost.** The database holds 197 people. 110 are on the roster; 87 are
archived, and those 87 are exactly the people who have never attended a single
gathering. Every person who has ever attended is on the roster. There are no
duplicate ids, no attendance pointing at people who do not exist, no duplicate
check-in keys and no blank names.

Your 153 is the church directory count. Of those, 87 have never come and 65 have.
A further 45 people attended who were never in the directory. 65 + 45 = 110 who
have attended; 87 + 110 = 197 on file.

The real problem was that one number was labelled "roster" when three different
populations exist. The tiles now say **Active roster**, and show how many are on
file and how many are archived beneath it.

## Bugs fixed

### Attendance and follow-up

- **Follow-up trusted an editable field over actual attendance.** `missedRun`,
  the "new" rule and "haven't seen them lately" all keyed on `firstSeen`, which
  the import stamped with the day of the import. Anyone who stopped coming in
  March reported zero missed gatherings and vanished from the follow-up queue.
  All three now reconcile that field against real attendance.
- **A fortnightly attender was flagged as drifting.** Thresholds now scale to how
  often a person actually comes. Someone who has come every other week for six
  months is not chased for missing the week they always miss; someone who came
  once and stopped gets no such patience.
- **People who never attended were labelled "missing".** They now read
  "never came", and none of the three attendance rules match them.
- **Deleting a person could wipe every streak.** Removing the last attendee of a
  gathering left an empty gathering behind, and every streak breaks against one.
  This is the same failure that showed your streaks wrong before, reached through
  a different door.
- **Reports counted gatherings on days you do not meet.** Four such dates exist in
  your data. Every figure now uses eligible gatherings only, and the screen says
  how many were excluded.

### Data honesty

- **413 check-ins claimed a 7:05pm arrival nobody witnessed.** The import wrote
  that exact time into 413 of 469 records so the field would not be empty. Records
  now carry their provenance, and an unknown time reads "not recorded".
- **First-timer counts came from the editable field**, not from a person's first
  real check-in.
- **Best and quietest night broke ties in opposite directions**, so a flat stretch
  read as a decline.
- **Percentages hid their denominators.** Guest return rate now reads "42%
  (21 of 50 guests)", and the trend warns when there are too few gatherings to
  mean anything.

### Safety and privacy

- **Android was uploading your whole database to Google.** `allowBackup` was
  `true`, which enrols the app in Android Auto Backup: every phone number, leader
  note and prayer request copied to whichever account owns the tablet, with no
  sign-in and no code in the app. Verified fixed in the shipped APK, not just the
  source.
- **The APK requested a credentials permission** the source never asked for,
  merged in from an unused Google auth plugin. Plugin removed.
- **Leader notes were never encrypted** although Setup said they were. They are
  now sealed with the same key as prayer requests.
- **Editing a note after a merge destroyed the merged-in text.** The box read its
  value once and never again, then saved the stale text over the new.
- **Five wrong passcodes was unlimited passcodes.** The counter lived in screen
  state, so leaving the screen or reloading reset it. It now survives both.
- **A check-in typed before the database finished loading was silently thrown
  away.** The screen said "You're checked in" and no record existed.
- **The confirmation appeared whether or not the write succeeded.** A failed
  check-in now says so and keeps the person there.
- **An archived person who checks in** is un-archived. They were counted in every
  statistic and invisible on every leader screen.
- **"Add someone" reported success when nothing was added** because the name
  already existed, and skipped capitalisation.
- **Turning off every meeting day** left check-in open on Wednesdays while the
  screen showed no days selected.

## New

- **History is read-only.** Leader access no longer means write access to six
  months of attendance. A date must be opened by name in Setup, with a
  confirmation, and closed again. Meeting days, special events and permission to
  edit are now three separate fields rather than one list doing all three jobs.
- **Data health** (Setup → Advanced) shows what is actually stored, warns about
  anything wrong, and will trace one person's numbers so you can hold them beside
  their profile.
- **Duplicate detection catches nicknames.** "Mike Jones" and "Michael Jones" are
  proposed for review. Nothing is ever merged automatically.
- **Follow-ups explain themselves.** Every entry says why, with the numbers.
  Outcomes can be recorded ("left a message", "no response"), and a person can be
  snoozed for a fortnight.
- **Longest streak** beside current streak, and "5 of the last 6" instead of 83%.
- **Restore validates before it writes.** Duplicate ids and impossible dates are
  refused outright; recoverable problems are shown as warnings; you see the counts
  before confirming. It never restores half a file.
- **Backup age** is shown in Setup, and nags after three weeks.
- **Status colours mean something.** Blue for a new guest, amber for drifting, red
  only for someone who has actually stopped, grey for a contact. Every pill prints
  its word too.
- **Dark mode form controls are readable.** `color-scheme` was never declared, so
  selects, date pickers and checkboxes rendered in light chrome over a dark page.

## Formulas, in plain English

| Figure | Definition |
|---|---|
| Current streak | Consecutive gatherings attended, counting back from the most recent one. Zero if they missed it. |
| Longest streak | The longest unbroken run they have ever had. |
| Missed in a row | Consecutive gatherings missed since they were last present, ignoring any held before they joined. |
| Joined on | The earlier of their first recorded check-in and their first-seen date. |
| Contact | Has never attended a single gathering. |
| New | First actually came within 21 days, and has attended twice or fewer. |
| Drifting | Has missed two of their own attendance cycles, never fewer than 2 gatherings. |
| Missing | Has missed three of their own cycles, never fewer than 4 gatherings. |
| Regular | Attended at least 60% of their last 6 eligible gatherings. |
| Occasional | Everything else. |
| First-time guest | Their earliest recorded check-in is this gathering. |
| Guest return rate | Of people whose first-ever visit fell in the range, the share who attended at least one more gathering. |
| Average attendance | Total present divided by eligible gatherings in the range. |
| Trend | Average of the second half of the range against the first. |
| Eligible gathering | Held on a day the group meets, or on a date opened as a special event. |

## Still offline

No backend, no server, no analytics, no telemetry. The only network permission is
for a Drive backup that is not built yet, and the page's own content security
policy currently blocks every host including Google's. A test fails if any of
those guards is weakened, and it was proved to fail by reintroducing the bug.

## Not done

- **Encrypted Google Drive backup.** Needs a Google Cloud OAuth client created
  under your own account first. I will not sign into your Google account or accept
  Google's terms for you.
- **The encryption key bundle is in no backup.** Restoring onto a new tablet would
  leave every sealed prayer request and note unreadable. This needs care and a
  decision from you about the passphrase.
- **Prayer CSV export writes ciphertext** while its dialog promises readable text.
- **Deleting a tag** removes it from everyone on one tap, with no confirmation.
- **Performance at 500 people** has not been measured. Your roster is 197.
- **Accessibility pass** (§34) not done.
- **Merge still uses a text confirmation** rather than showing the two records
  side by side.
