# CAYA Check-In

An offline-first check-in app for a weekly young adult gathering. It replaces a Jotform
that ran into submission limits. There is no server, no account service, no analytics and
no telemetry — every record lives on the device that took it.

Two audiences, one app:

- **The check-in screen** (`/`) — a tablet at the door. Someone who has never seen it can
  sign themselves in, one-handed, in a few seconds.
- **The leader app** (`/app`, behind a passcode) — roster, profiles, follow-up queue,
  prayer requests, reports, settings.

---

## Read this first: the three trade-offs

These are consequences of having no server. They are not bugs, and no amount of further
work inside this design removes them.

### 1. There is no sync

Data lives on the device that recorded it. Two leaders checking people in on two phones
produce **two separate rosters**, and neither knows about the other. Twenty people
checking in on twenty of their own phones produce twenty rosters, each containing one
person.

The only way to move data between devices is a JSON backup: export on one, restore on the
other, which **replaces** everything on the destination. There is no merge.

Practically: pick one device as the door station and use it every week.

If shared, live, multi-device check-in ever becomes a real need, the honest fix is a
backend — not a cleverer file format. That would be a different application, and it would
mean data leaving the device.

### 2. Clearing browser data deletes everything

Everything is in IndexedDB. Clearing site data, uninstalling the app, or a factory reset
takes the roster, every gathering and every prayer request with it.

The app keeps **seven days of automatic snapshots**, but those live in the same IndexedDB,
so they protect you from "I deleted someone by accident on Tuesday" and from nothing else.

**Downloading a backup regularly is the real protection.** Setup → Download a backup.

### 3. A passcode on a device you are holding is a speed bump

The leader passcode stops a curious student who picks up the tablet. It does not stop
someone determined who has the unlocked tablet in their hands, because the data is on that
device and the app's own code is on it too.

What the passcode and the passphrase genuinely do:

- Passcodes are stored only as PBKDF2-SHA256 derivations (210,000 iterations, a unique
  16-byte salt each, constant-time compare). There is no plain-text passcode anywhere.
- With a group passphrase set, prayer request text and leader notes are encrypted with
  AES-256-GCM. The raw text is not in the database and cannot be found by searching it.

What they do not do: protect against someone who has the tablet, knows the passcode, and
means harm. Treat the door tablet like a folder of paper forms — because that is roughly
its security model.

---

## Running it

```bash
npm install
npm run dev
```

Then open <http://localhost:5173>.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Type-check and produce `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Unit tests (Vitest) |
| `npm run e2e` | Browser tests (Playwright) |
| `npm run lint` | ESLint, zero warnings allowed |
| `npm run format` | Prettier |

## Deploying to Netlify

The app is static files. Any static host works; `netlify.toml` is included and sets the
SPA redirect, the Content-Security-Policy and the cache headers.

**From the Netlify UI**

1. Push this folder to a Git repository.
2. In Netlify choose **Add new site → Import an existing project** and pick the repo.
3. Netlify reads `netlify.toml`, so the build command (`npm run build`) and publish
   directory (`dist`) are already correct. Press **Deploy**.

**From the command line**

```bash
npm install -g netlify-cli
netlify login
netlify deploy --build --prod
```

The first deploy asks which site to link to; answer "Create & configure a new site".

## Building the Android APK

The web build is bundled inside the APK, so the installed app never fetches anything and
works in airplane mode from the very first launch.

**Requirements:** Android SDK (platform 34 or newer) and **JDK 17**. Gradle does not work
on newer JDKs — Android Studio's bundled runtime is Java 25 and will fail with a bare
version number as the error.

```bash
npm run build
npx cap sync android
```

Then, with `JAVA_HOME` pointing at a JDK 17 installation:

```bash
cd android && ./gradlew assembleDebug
```

The file lands at `android/app/build/outputs/apk/debug/app-debug.apk`.

**Installing it on a tablet:** copy the APK across (USB, Drive, or any file transfer), open
it in the tablet's file manager, and allow "install from unknown sources" when prompted.
Android grants that permission **per app**, so the Google Drive app almost never has it —
if tapping the file there shows a prompt and then nothing happens, download it first and
open it from the Files app instead. This is a sideloaded app, so **it will not update
itself**; a new version means copying across a new APK.

**Do not uninstall before installing an update.** Uninstalling deletes IndexedDB, which is
the entire roster, every gathering and every prayer request. Two debug builds produced on
the same machine share the same Android debug keystore, so a new APK installs straight over
the old one as an update and the data survives. Verify rather than assume:

```bash
apksigner verify --print-certs old.apk | grep "SHA-256 digest"
apksigner verify --print-certs new.apk | grep "SHA-256 digest"
```

Matching digests mean it will update in place. Only if they differ does Android refuse with
"App not installed", and only then is uninstalling necessary — in which case **download a
backup from Setup first**, because that uninstall takes everything with it.

For a release build, generate a keystore once and use `assembleRelease`. Keep the keystore
and its password somewhere safe and out of the repository; losing it means never being able
to update the app in place.

## How it is built

- **Vite + React 18 + TypeScript** in strict mode, plus `noUncheckedIndexedAccess` and
  `exactOptionalPropertyTypes`. No `any`.
- **State** is one typed store: a reducer behind React context. No Redux.
- **Storage** is IndexedDB via Dexie. `localStorage` holds only per-device UI preferences
  (the remembered person on the check-in screen). Leader sessions are in `sessionStorage`
  and end when the tab closes.
- **Every write goes through one store module.** No component touches Dexie directly.
  Writes are debounced ~400ms and flushed on `visibilitychange` and `pagehide`; check-ins
  bypass the debounce and commit immediately, because a sleeping tablet must not be able to
  swallow one.
- **PWA** via vite-plugin-pwa and Workbox, `registerType: 'autoUpdate'`, whole shell
  precached.
- **Charts** are hand-written inline SVG. No chart library.
- **Dates** are native `Date` and `Intl`. No date library. ISO dates are parsed at local
  midnight so nothing shifts a day across a timezone or a DST boundary.
- **Crypto** is `crypto.subtle` only.
- **QR codes** are generated by the bundled `qrcode` package, for one purpose only: showing
  the address of the hosted app so it can be installed on another device. Never an image
  service, because sending the address to a third party would be a network request.

### Android permissions

The APK requests **no permissions at all**. Capacitor's default `INTERNET` permission has
been removed: the whole app is bundled and served from `https://localhost`, so it never
needs the network, and without the permission Android will not let it use one even if a
future dependency tried to. The "all data stays on the device" rule is enforced by the
operating system, not only by our own good manners.

### There is no QR check-in

An earlier version could scan a personal QR code at the door. It was removed, and the
reason is worth recording so it does not get rebuilt by mistake.

The feature people actually want is the Jotform one: a code on the wall that everybody
scans with their own phone and checks in from there. That cannot work here. A phone that
checks itself in writes to *its own* database, so twenty people scanning produce twenty
separate rosters and the door tablet shows nothing. Jotform worked because a server
collected every submission.

Scanning in the other direction — the tablet reading a code held up by each person — did
work, but it solved a problem nobody had: typing two letters and tapping your name is
already faster than finding a picture in your photo roll.

If phone check-in becomes a genuine need, the fix is a backend, not a scanner.

### The network rule is enforced, not remembered

`fetch`, `XMLHttpRequest`, `WebSocket` and `navigator.sendBeacon` are ESLint errors, the
test setup throws if anything calls them, a Playwright test asserts no off-origin request
is ever made, and the CSP allows `connect-src 'self'` only.

### How the encryption is split

Prayer requests are written at the door, where nobody is signed in and no passphrase has
been typed. A single shared key would have to live on the kiosk, which means anyone
holding the tablet holds the key. So the keys are split:

- An **RSA-OAEP public key** sits in the database in the clear. The check-in screen uses it
  to seal anything it captures.
- The matching **private key** is wrapped with a key derived from the group passphrase, and
  is only unwrapped in memory after a leader signs in and enters that passphrase.

The kiosk can write. Only a leader can read. Each record gets a fresh AES-256-GCM key,
wrapped with the RSA key, because a prayer request can be longer than RSA can hold.

**If the passphrase is forgotten, the encrypted records are gone.** There is no reset,
because there is no server to reset from.

## Data model

`Person`, `Session`, `Prayer`, `Leader`, `Settings` — see `src/store/types.ts`.

A **migration runner** keyed on `schemaVersion` runs on every load and on every restore.
Every future schema change ships a migration plus a test that runs the old shape through
it. A backup written by a newer version of the app is refused rather than half-read.

Check-ins carry an **idempotency key** (`date:personId`), so a double tap or a replayed
submission can never produce two records.

### Status rules, first match wins

| Status | Rule |
| --- | --- |
| `new` | First seen within 21 days **and** attended 2 or fewer times |
| `gone` | Missed 4 or more in a row |
| `drifting` | Missed 2 or more in a row |
| `regular` | Attended 60% or more of the last 6 gatherings |
| `occasional` | Everything else |

Gatherings held **before** a person's `firstSeen` are not counted against them. Without
that, anyone joining a group that has met forty times would be `gone` on their second
visit.

## Keeping the roster clean

Four things exist because a real roster gets messy in ways a fresh one never shows.

**Names are capitalised by the app, not the keyboard.** `autoCapitalize="words"` is only a
hint and Android ignores it, particularly with autocomplete off — which the check-in screen
needs. So names are tidied when a field is left and again on submit.

The rule is deliberately conservative: a word is only touched when it is **entirely lower
case**. "marc henry" becomes "Marc Henry"; "DeAngelo", "McDonald" and "LaToya" are left
exactly as typed. Blanket title-casing would quietly damage those names to satisfy a
format, which is worse than the problem it solves.

**First-timer status is editable.** Whether somebody counts as a first-timer comes from
their `firstSeen` date — it drives the orange "new" pill, the first-timer tile and the top
of the follow-up queue. Someone who has come for two years but was added to the roster
today would otherwise appear as a stranger to welcome. The profile has an editable First
seen date plus "First time tonight" and "Been here before" buttons.

**Duplicates can be merged.** "Mike Jones" and "Michael Jones" are one person entered
twice, and the profile can merge one into the other. The kept record wins on every field it
has filled in and the other fills the blanks, so nothing typed is lost. Tags are unioned,
both sets of notes are kept, `firstSeen` takes the earlier of the two — merging must never
make someone look newer than they are — and a night both records attended collapses to a
single check-in with the idempotency key rewritten to the kept person.

Merging cannot be reversed field by field, so undo captures the whole store first and
restores it wholesale.

**People can be added in bulk by name.** Setup → Advanced → Add a list of people takes
names one per line or comma-separated. The switch marked "These people have been before"
matters more than it looks: without it, twenty existing regulars added today all become
first-timers, all show the orange pill, and all land in the follow-up queue as people to
welcome. That is twenty pieces of wrong work.

## Importing from another system

Setup → Advanced → Import people accepts a CSV, TSV or pasted text from Elvanto, Planning
Center, Breeze, Jotform or any spreadsheet. Column meanings are guessed and every guess is
correctable with a dropdown. The parser handles quoted fields, escaped quotes, embedded
newlines and comma/tab/semicolon delimiters.

On import: existing names are skipped (never overwritten), small groups and tags named in
the file are created, birthdays are normalised from `YYYY-MM-DD`, `M/D/YYYY` and `MM-DD`,
and `firstSeen` is set to today.

## Testing

Unit tests cover every derived value at both sides of each boundary, the CSV parser
against deliberately nasty rows, the import mapper against a real Elvanto-shaped file, the
export escaping, the migration runner, and the crypto.

Two tests exist specifically to prove security claims rather than assert them in prose:

- no plain-text passcode is ever written to IndexedDB;
- with a passphrase set, the raw text of a prayer request cannot be found in IndexedDB.

Playwright covers the check-in flow end to end, including that a check-in survives a
reload, that a double tap cannot double-count, that a lower-case name is capitalised
without the keyboard, that a deliberately capitalised one is left alone, and that no
off-origin request is made.
