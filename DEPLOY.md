# Deploying Cadence

Cadence is already live at **https://marchenry73.github.io/Cadence/** via GitHub Pages —
not Vercel (an earlier version of this doc described a Vercel setup that was never
actually used; ignore any mention of it elsewhere).

---

## How a deploy happens

Every push to `main` triggers `.github/workflows/pages.yml`, which publishes the whole
`www/` folder to GitHub Pages automatically — typically live within a minute or two.
There is no manual upload step. `git push`, then check the Actions tab if you want to
watch it happen.

The landing page is at `/welcome/`; the app itself is at the root (`/`) — Capacitor's
`server.url` in `capacitor.config.json` points the Android app straight at that root
URL, so it must keep serving the sign-in screen, not the landing page.

---

## Releasing a new Android app

The web app and the Android app are the same code — Capacitor just wraps the live site
in a native shell. Installed apps look at `www/version.json` when they open and when they
come back to the front. From 2.6.0 on they download the file, check it and open Android's
installer themselves; older ones show a download link. A browser only offers a reload.

**1. Raise the numbers together** (`npm test` fails when they disagree):

- `www/js/config.js` → `CONFIG.version` and `build`
- `android/app/build.gradle` → `versionName` (the same) and `versionCode` (at least 1
  higher). Android and the in-app updater go by `versionCode` alone.
- `www/version.json` → **only `page`** (the same version). It tells open browser tabs to
  reload. Leave the other fields: they describe the app file that is there now, and
  step 4 writes them. Never edit them by hand.

(2.6.0 / 7 was published on 2026-12-30. The next release is versionCode 8.)

**2. Build** (JDK 17 or 21, set in `JAVA_HOME`; run each line on its own and look for the APK afterwards):

```
npm install
npx cap sync android
cd android
./gradlew testDebugUnitTest assembleDebug
```

`cap sync` is not optional: it regenerates `capacitor.build.gradle` and
`capacitor.settings.gradle`, and the tracked copies lack `@capacitor/app`, which Google
sign-in needs. The result is `android/app/build/outputs/apk/debug/app-debug.apk`.

**3. Check that phones can install it:**

```
npm run release-note -- --check
```

It reads the package, version and signing key out of the APK with the Android SDK's
own tools, and refuses an old build, a version code phones already have, or **another
signing key**. Android installs an update only over an app signed with the same key. This PC
has the right one: 2.6.0, built here on 2026-12-29, carries the key of the published 2.5.0
and installed over it on a test phone. Keep a copy of `debug.keystore` somewhere safe; this
repository is public, so not here. Should it ever be lost, `--new-key` releases anyway, but
then everyone has to remove Cadence and install it again by hand (signed-in data comes back
from the server).

**4. Put it in place** (copies the APK over `www/downloads/cadence-latest.apk` and writes
`version.json` to match: version, versionCode, size, sha256):

```
npm run release-note -- "One short line: what is new"
```

The line is what people read in the update banner, so write it for them.

**5. Copy the same APK to the shared folder**, overwriting `cadence.apk` (one file per app;
no dates, no versions, no second copy). The folder is the one named in `CLAUDE.md`.
There is no rollback copy: rebuild from git if a build is broken.

**6. Test and publish.** `npm test`, then commit `www/version.json` and
`www/downloads/cadence-latest.apk` **in one commit** (apart, phones would be told about a
file that is not there, or refuse it as damaged) and push to `main`. Then open the
app on a phone that has the previous version: it should offer the update, show the
download, and open Android's installer. The first time, Android also asks to allow
Cadence to install apps.

### Good to know

- **Deleting `www/downloads/cadence-latest.apk` breaks in-app updating.** It was deleted
  from the working tree once, on 2026-09-11, and restored from git.
- The updater takes files only from
  `https://marchenry73.github.io/Cadence/downloads/`. The address is in `www/js/update.js`
  (`DOWNLOADS`), `android/app/build.gradle` (`UPDATE_FILES_URL`) and `tools/release-note.js`.
- A **debug** build is right here. A debug APK of an Expo app has no JavaScript in it;
  Capacitor's has the web app in `android/app/src/main/assets/public/` and shows the live
  site anyway. Release signing is not set up.
- **The APK contains the previous APK**, because `cap sync` copies all of `www/`. The published
  2.5.0 is 22 MB and 2.6.0 came out at 26 MB; people download all of it, and it grows with
  each release. Nothing uses the copy, since the app shows the live site. Leaving it out would
  be a small change in `build.gradle`; it waits for the owner because `CLAUDE.md` says to keep it.
- **The app icon** is `www/icons/icon.svg`, as a vector for Android 8 and up
  (`res/drawable-v24/ic_launcher_foreground.xml`; `tools/test-icons.js` compares them). After
  changing it, `node tools/make-icons.js` draws the pictures Android 7.1 and older use.
  **It has not been run yet, so those phones still show the old blue X.**
- The installer permission (`REQUEST_INSTALL_PACKAGES`) is not allowed on Google Play. A
  Play build needs it and the updater removed, and a proper release key (`README.md` Part 3).
- If the build fails with `AccessDeniedException` or "unable to delete directory" inside
  `android/app/build/`, something holds the folder: a leftover Gradle process, or
  OneDrive if the project is in a synced folder.

---

## Database changes

Run new `supabase-schema-*.sql` files in the Supabase SQL Editor:
https://supabase.com/dashboard/project/eznsmotrmzeryduwkuuf/sql/new

**Known gap:** the core tables (`categories`, `routines`, `events`, `tasks`, `goals`,
`milestones`, `checkins`, `activity`, `prefs`) were created directly in the SQL Editor
early on and were never captured as a migration file here — so the live schema and its
RLS policies can't currently be reviewed or rebuilt from this repo. `dump-live-schema.sql`
has a ready-to-run query for pulling the real structure back out; run it and check the
result in as a baseline migration when there's a spare few minutes.

---

## Before charging anyone

- **Privacy policy and terms** — required by app stores and expected by business buyers
- **Billing** (Stripe) — currently no way to take payment
- See `GAP-ANALYSIS.md` for the full list of what's missing before this is sellable
