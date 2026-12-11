# Night shift cycle log - Cadence

One entry per cycle. Earlier passes (1 to 25) are written up in
`MORNING_REPORT.md`; this log starts on 2026-12-11.

## 2026-12-11 · Pass 26: the task sheet's steps block

### 1. Proposal & competitor benchmark
In the task sheet, the "Steps" heading and the "Add a step" field are
English in all nine languages. The field's only name is its placeholder, so
once the user types, a screen reader cannot say what the field is. Pressing
Enter in it does nothing. To add five steps you type, reach for the Add
button, then tap back into the field, five times over.
Proposal: add `task.steps` and `task.addStep` to all nine packs. Name the
field and group the block. Make Enter add the step and keep focus in the
field.
Benchmark: Todoist subtasks, Things checklists and Structured's subtasks
all add on Enter and leave the cursor ready for the next one. None of them
leaves chrome untranslated.

### 2. Devil's advocate
- *Clutter:* this adds nothing visible. The label and placeholder are the
  same text the user already sees, just translated.
- *ES/FR length:* "Añadir un paso" and "Ajouter une étape" are about 30%
  longer than "Add a step". They sit in an input that takes the free width
  next to the Add button, so a placeholder that runs long is clipped inside
  the field, not pushed off the screen. "Étapes" is a short heading.
- *Dark mode / 360px:* no CSS or colour changes, and the layout is unchanged.
- *Enter could misfire:* with a CJK keyboard, Enter confirms the word being
  composed. Adding the step then would be wrong. Guarded with `isComposing`.
  An Enter on an empty field is already a no-op in `chkAdd`.
- *`enterkeyhint="done"`:* I tried it, then removed it. On some Android
  keyboards it closes the keyboard, which defeats adding several in a row.
- *Tests/ids/queries/sync:* `#chkInput`, `#checklistList`, the `data-act`
  names and the saved checklist shape are unchanged. Nothing touches the
  database or sync.
- *A simpler option:* translate only, and skip Enter. That leaves the worst
  part of the interaction in place, and the fix is six lines.

### 3. Refined solution
Kept, with `enterkeyhint` dropped. The heading gets an id that the block's
`role="group"` points at. The field gets an `aria-label` and a translated
placeholder. The sheet's `onMount` wires Enter to `sheetActions.chkAdd()`,
which is the same path as the button.

### 4. Implement
- `www/js/sheets.js`: `openTaskSheet()`.
- `www/js/i18n.js` and all nine `www/js/lang/*.js`: the two keys.
- `tools/test-i18n-strings.js`: both old literals added to the "gone" list.
- `tools/test-control-state.js`: two checks (the field is named; Enter is
  wired, with the IME guard).

### 5. Test, re-check & bug hunt
- `npm test`: 15/15 files pass (`test-control-state` 37/37).
- `npm run check`: 41/41 parse; 481 keys, all nine packs at 100% under strict.
- Re-read the diff. The only document-level key handler is Escape
  (`ui.js`), so Enter does not fire twice. Double Enter adds once (the field
  is empty the second time). Long step text already wraps (pass 15).
- Found: `tools/test-zz-tmp.js` had been removed upstream (`a960dce`), so
  that backlog item is closed. Steps cannot be edited or reordered; that went
  to the backlog.
- Not run: a real browser or phone. `tools/phone-check.js` still needs approval.

## 2026-12-11 · Pass 27: colour swatches have names in every language

### 1. Proposal & competitor benchmark
In the category sheet, a screen reader reads each colour swatch as its hex
code, character by character ("hash E 8 6 0 4 A"). The row above them is
labelled "Accent", which is the Settings theme word, not what a category's
colour is. Settings' accent swatches do have names, but `ACCENT_NAMES` is an
English table, so they are English in all nine languages.
Proposal: one table from hex to an i18n key for every colour either palette
offers, and one `colorName()` helper used by both swatch sets. Label the
category row "Colour" and make it the swatch group's name.
Benchmark: Apple Calendar names calendar colours ("Red", "Orange"…) for
VoiceOver, and Google Calendar names its event colours ("Tomato",
"Flamingo", "Sage") in every UI language. Both are already in
`COMPETITIVE-SCORECARD.md`'s list.

### 2. Devil's advocate
- *Clutter:* nothing new on screen. The names are spoken only. The one
  visible change is "Accent" becoming "Colour" over the category swatches.
- *ES/FR length:* "Couleur" and "Color" are short. The longest name,
  "Verde azulado" or "Bleu canard", is an aria-label, never drawn.
- *Dark mode / 360px:* no CSS and no colour values changed.
- *Fussy names:* "Teal" against "Moss", "Rust" against "Brick". Sighted users
  never see them. A screen reader user needs them to tell 8 swatches apart,
  and a test now fails if two colours share a name.
- *Tests/ids/sync:* the stored colour is still the hex. `data-value`,
  `data-act="catColor"` and `prefColor` are unchanged. `ACCENT_NAMES` had
  one importer, which now uses `colorName()`.
- *Key namespace:* `cat.*` means "a starter category name" here. I first
  used `cat.color`, then renamed it to `set.catColor`, so no one later lists
  `cat.*` keys and gets "Colour" as a suggested category.
- *A simpler option:* name only the category swatches, in English, like the
  accents. That keeps the English-in-French problem the benchmark says to fix.

### 3. Refined solution
Kept, with the key renamed. `COLOR_KEYS` in `config.js` replaces
`ACCENT_NAMES`. `colorName()` in `ui.js` falls back to the hex for a
colour neither palette offers. It matches case-insensitively.

### 4. Implement
- `www/js/config.js`: `COLOR_KEYS` (11 colours).
- `www/js/ui.js`: `colorName()`.
- `www/js/sheets.js`: `openCategorySheet()`. The swatches get names; the
  row is `set.catColor` and labels a `role="group"`.
- `www/js/view.settings.js`: the accent swatches use `colorName()`.
- `www/js/i18n.js` and all nine packs: 12 keys.
- `tools/test-control-state.js`: 7 checks.

### 5. Test, re-check & bug hunt
- `npm test`: 15/15 files pass (`test-control-state` 44/44).
- `npm run check`: 41/41 parse; 493 keys, all nine packs at 100% under strict.
- Re-read the diff. No import cycle: `config.js` imports nothing. `esc()`
  wraps every name, in case a translation ever holds a quote.
- Edge cases: a lower-case hex is matched. `null` gives an empty label, not
  "undefined". An unknown colour falls back to its hex.
- Found: Settings' suggested "Admin" category is `#8A7E70`, which the
  category palette does not offer. Editing it shows no swatch selected.
  Its colour is kept on save. Sent to the backlog.
- Not run: a real browser or phone.

## 2026-12-11 · Pass 28: the suggested "Admin" colour is now a palette colour

### 1. Proposal & competitor benchmark
Settings suggests an "Admin" category coloured `#8A7E70`, a warm grey. The
category sheet offers eight colours and that is not one of them. Editing an
Admin category opens with no swatch picked, so it looks as if the category
has no colour, and a screen reader hears eight unpressed swatches.
Proposal: add `#8A7E70` to the palette as a ninth swatch called "Stone"
(`color.stone`, all nine packs). Then every suggested category's colour is
one the sheet can show as picked.
Benchmark: Google Calendar's event and calendar palettes include a neutral
("Graphite"), and Apple Calendar offers "Brown". Both give admin-type entries
a colour that stays out of the way.

### 2. Devil's advocate
- *A simpler option:* give the Admin suggestion a palette colour instead.
  Rust (`#B54A42`) is the only one no other suggestion uses, but it sits
  next to Coral, which Deep work uses, so the two would be hard to tell
  apart in the week view. It would also do nothing for categories already
  saved as `#8A7E70`. Those would still open with no swatch picked.
- *Clutter:* one more swatch, nine instead of eight. At 360px the 44px
  swatches already wrap onto two rows, and that stays true. On desktop the
  30px swatches fit one row.
- *Dark mode:* this colour has been in use since the suggestion was added,
  on both themes. Nothing new is drawn on a background.
- *ES/FR length:* "Piedra" and "Gris pierre" are spoken names only. Plain
  "Pierre" was rejected because it reads as a man's name.
- *Index-based callers:* onboarding picks starter colours by index
  (`CATEGORY_COLORS[0]`, `[3]`…). Appending keeps those indices, and a
  test now pins the first eight.
- *Tests/ids/sync:* the stored value is still a hex. `data-act`,
  `data-value` and the schema are unchanged. No migration.

### 3. Refined solution
Kept. The colour is appended, not inserted. The French name is "Gris
pierre".

### 4. Implement
- `www/js/config.js`: `#8A7E70` added to `CATEGORY_COLORS` and `COLOR_KEYS`.
- `www/js/i18n.js` and all nine packs: `color.stone`.
- `tools/test-control-state.js`: 3 checks. Every colour in `SUGGESTED_CATS`
  is in the palette. The first eight are unchanged. The neutral is named.

### 5. Test, re-check & bug hunt
- `npm test`: 15/15 files pass (`test-control-state` 47/47).
- `npm run check`: 41/41 parse. 494 keys, all nine packs at 100% under strict.
- Re-read the diff. The existing "no two colours share a name" check covers
  Stone too.
- Edge cases: a category saved in lower case (`#8a7e70`) would still show
  no swatch picked, because the sheet compares exactly. Every write path
  stores the palette's upper-case value, so I left it.
- Not run: a real browser or phone.

## Pass 29 — adversarial audit: "Find me a time" was English in every language

Audit of everything on `night-shift-2026-12-11` since it left `511f8f7`
(passes 26–28). `npm test` 15/15 and `npm run check` (41/41 parse, nine
packs at 100% strict) both passed before any change. Re-read the full code
diff line by line:
- Pass 26 (steps): Enter handler skips IME composition, `preventDefault`
  stops a form submit, an empty field is a no-op, focus stays put. Fine.
- Pass 27 (colour names): `colorName()` upper-cases before lookup, falls
  back to the hex, `esc()` on output. Fine. Settings' accent row is a
  `radiogroup` of tabbable radios with no arrow-key handling, while the
  category row is a group of `aria-pressed` buttons. Inconsistent but both
  announce state; noted, not fixed.
- Pass 28 (Stone): nine swatches wrap to two rows at 360px (44px each) and
  fit one row on desktop (30px). Category colours are used as fills and
  `--evc`, never as text on a surface, so no new contrast risk.
No regression found in tonight's commits. A wider sweep for visible English
that `check-i18n` cannot see (strings inside single-quoted HTML, return
values) found three. The worst is the one below.

### 1. Proposal & competitor benchmark
The task sheet's "Find me a time" list shows up to three slots, each with a
reason line ("inside your focus hours", "your next real opening"…), and the
first has a "Best" badge. All eight strings were hardcoded: `explain()` in
`suggest.js` returned English, and `sheets.js` wrote `<span class="sug-best">Best</span>`.
So a Spanish or French user got a whole feature in English, and it is the
feature that is meant to justify itself.
Proposal: eight keys (`sug.best`, `sug.why*`) in all nine packs; `explain()`
returns `t(key)`; the badge goes through `t()`.
Benchmark: Motion and Reclaim both explain auto-scheduling in the UI
language; Google Calendar's "Find a time" suggestions are fully localized.
An untranslated reason line is exactly the "unfinished" signal the
scorecard warns about.

### 2. Devil's advocate
- *Just drop the reason line.* Simpler, but the reason is the feature's
  point: it is what makes a suggestion trustworthy rather than a black box.
  Removing it is a product regression to dodge eight strings.
- *ES/FR length:* "casi todo dentro de tus horas de concentración" is
  about 45% longer than English. `.sug-why` wraps (no `nowrap`), and
  `.sug-main` has `min-width:0`, so at 360px it takes a second line rather
  than pushing the badge out. The badge is `flex-shrink:0`, so it never
  wraps mid-word; translations were kept to one short word ("Mejor",
  "Idéal", "Top") for that reason.
- *Pure engine:* `suggest.js` "writes nothing" and is otherwise logic.
  Importing `t` adds a dependency. Alternative: return a key and translate
  in `sheets.js`. Rejected: it changes the return shape (`why`) that the
  caller and any future caller read, for no gain; `i18n.js` has no imports,
  so there is no cycle.
- *Stale language:* the list is rebuilt on every tap, so a language change
  is picked up the next time it is opened. No caching to invalidate.
- *Dark mode, ids, sync:* no colours, ids, `data-act` values or stored data
  change.

### 3. Refined solution
Kept as proposed. `why` stays a string (now translated); the shape the
caller reads is unchanged.

### 4. Implement
- `www/js/suggest.js`: imports `t`; `explain()` returns `t('sug.why…')`.
- `www/js/sheets.js`: the badge is `t('sug.best')`, escaped.
- `www/js/i18n.js` and all nine packs: 8 keys.
- `tools/test-i18n-strings.js`: 4 literal scans, plus a behavioural test
  that calls `suggestTimes()` the way `sheets.js` does after `setLang('es')`
  and `setLang('fr')` and asserts every returned `why` is that pack's text
  and none is English; and that English still reads as before.

### 5. Test, re-check & bug hunt
- `npm test`: 15/15 files pass (the 11 new `test-i18n-strings` checks pass).
- `npm run check`: 41/41 parse. 502 keys, nine packs at 100% under strict.
- Re-read the diff. The behavioural test would have failed before the fix
  (the reasons came back English), so it is not a tautology. It uses
  tomorrow as the due date, so it still finds slots when run late at night.
- Edge cases: overdue due date (cap dropped, `whyDue` cannot fire — same as
  before); empty calendar; Arabic RTL (plain text, inherits `dir`).
- Not run: a real browser or phone.

### New ideas debated
1. **Today's block flags read as glyphs.** `view.today.js` draws
   `<span title="Protected">🔒</span>` and `<span title="Routine">↻</span>`
   inside the block button. The tooltips are English, and a screen reader
   folds the glyphs into the block's name ("Gym, 6–7, locked, clockwise
   open circle arrow"). *Against:* tiny visual elements; a fix adds a role.
   *For:* every user sees Today, and the name is spoken on every block.
   `role="img"` plus a translated `aria-label`/`title` (`block.routine`
   exists; `block.protected` is new) is a two-line fix. **Survives** — top
   of the backlog.
2. **Admin ticket sheet labels are English** (`Name`, `Customer`, `Mark
   handled`…, `view.settings.js` ~377–394). *Against:* only the admin sees
   it, and the admin reads English; ten keys × nine packs for one reader.
   **Killed.**
3. **Make `check-i18n` catch these.** It missed a `'<span…>Best</span>'`
   inside single quotes, `title="…"` attributes and English `return`
   values. *Against:* a broader regex means false positives (brand names
   like "Cadence", the English-only quick-add examples). *For:* this is the
   fourth pass to find strings by hand. An allow-list keeps it honest.
   **Survives**, after item 1 so it has fewer known hits to allow.

## Pass 30 — Today's block flags: glyph names and English tooltips

(Housekeeping first: pass 29 was complete but uncommitted when the last
session ended. Re-ran `npm test` and `npm run check` on it unchanged — both
green — and committed it as `d3ece88`.)

### 1. Proposal & competitor benchmark
Each Today block is a `<button>` whose accessible name is its content. A
protected block ends with `<span title="Protected">🔒</span>`, a routine
with `<span title="Routine">↻</span>`. So a screen reader announces "Gym,
6:00–7:00, locked, clockwise open circle arrow", and the hover tooltip is
English in every language.
Proposal: one `flag(cls, key, glyph)` helper rendering
`role="img" aria-label=t(key) title=t(key)`; reuse `block.routine`, add
`block.protected` to all ten packs.
Benchmark: Google Calendar and Fantastical announce recurring events as
"repeats" / "recurring" in the UI language rather than reading an icon;
Apple's guidance is that decorative symbols with meaning get a text label.
Nobody leaves glyph names in an event's spoken name.

### 2. Devil's advocate
- *Just `aria-hidden` the glyphs.* Two attributes, no keys. But
  "protected" is real state — it is why a drag or overlapping save gets
  refused — and "routine" tells you editing may affect a series. Hiding it
  takes information away from exactly the users who cannot see the lock.
- *Clutter / length:* the label is never drawn; only the hover tooltip
  shows it. Visual layout, dark mode and 360px are byte-for-byte the same
  (same classes, same glyph, no CSS change). ES/FR words ("Protegido",
  "Protégé") are one word, and spoken length does not matter at 360px.
- *Does `role="img"` inside a button work?* Yes: name-from-content takes an
  `img`'s `aria-label`, and children of `role="img"` are presentational, so
  the glyph itself is no longer read.
- *Ids, data-act, sync, tests:* no ids or actions change; the classes the
  CSS uses (`protect-flag`, `block-flag`) are kept; nothing stored.
- *Stale language:* Today re-renders on language change like every other
  string in the spine.

### 3. Refined solution
Kept as proposed. The helper is local to `view.today.js` (the only place
the flags are drawn; Week has none).

### 4. Implement
- `www/js/view.today.js`: `flag()` helper; both call sites use it.
- `www/js/i18n.js` + nine packs: `block.protected`.
- `tools/test-i18n-strings.js`: 8 checks — no hardcoded English titles,
  the helper is `role="img"` with `aria-label=t(key)`, each call site uses
  the right key, and `block.protected` is translated in ES/FR and reads
  "Protected" in English.

### 5. Test, re-check & bug hunt
- `npm test`: 15/15 files pass; the first new check fails on the old code.
- `npm run check`: 41/41 parse, 503 keys, nine packs at 100% under strict.
- Re-read the diff: label is escaped (`esc(t(key))`), glyphs unchanged,
  classes unchanged. A block that is both protected and a routine gets
  both labels, in DOM order, as before.
- Long/odd input: no user text goes into the flag. Arabic: label inherits
  `dir`; the CSS already uses `inset-inline-*`.
- Not run: a real screen reader, browser or phone. Inline `node -e` and
  single-file `node tools/…` runs needed approval, so I used Edit and
  `npm test`.

### New ideas debated
1. **The protected-clash toast is English** (`sheets.js` ~537,
   `` `🔒 ${clash.title} is protected ${range}` ``). It is the line that
   explains why a save was refused. *Against:* a toast, briefly seen.
   *For:* it is the feature's only explanation at the moment it bites.
   **Survives** — added to the backlog.
2. **Show "Protected" as visible text on tall blocks.** *Against:* the lock
   is understood, and words would crowd the title on 360px in French.
   **Killed.**

## Pass 31 — The protected-time clash toast was English

### 1. Proposal & competitor benchmark
When a block save would overlap protected time, `blockSave` refuses it with
`` toast(`🔒 ${clash.title} is protected ${range}`) `` — an English template
in every language, shown at the one moment the feature explains itself.
Proposal: `block.clashProtected` = "{title} is protected time ({time})"
with slots, in all nine packs.
Benchmark: Reclaim and Motion explain a refused or moved booking in the
UI language with the name of the protected block; Google Calendar's
"Focus time" decline message is localized. Nobody leaves the refusal
reason in English.

### 2. Devil's advocate
- *It's a toast, seen for 2.6 s.* True, but it is spoken too (pass 6), and
  without it the user just sees their save silently not happen.
- *Word order:* a concatenated "X is protected Y" cannot be translated;
  slots let ja/zh put the title in quotes and ru use «».
- *Length / 360px:* the French line is ~30% longer; the toast wraps
  (`overflow-wrap` since pass 15), no layout change. Dark mode: same
  `warn` class, no colour touched.
- *Drop the 🔒?* Loses a visual cue. But the toast goes through
  `announce()`, so the glyph is read "locked" before the sentence, and the
  sentence already says "protected"; the `warn` style still marks it.
- *Ids, data, sync:* nothing stored, no ids or actions change.
- *Simpler:* nothing simpler than one key.

### 3. Refined solution
Kept, with the glyph dropped. While checking, found that drag and
quick-add never call `protectedClash()` at all — a bigger bug, logged for
the next pass rather than widened into this one.

### 4. Implement
- `www/js/sheets.js`: toast uses `t('block.clashProtected', {title, time})`.
- `www/js/i18n.js` + nine packs: `block.clashProtected`.
- `tools/test-i18n-strings.js`: 5 checks (template gone, key used with both
  slots, es/fr translated with slots filled and a `$&` title kept verbatim,
  English reads naturally).

### 5. Test, re-check & bug hunt
- `npm test`: 15/15 files pass; the first new check fails on the old code.
- `npm run check`: 41/41 parse, 504 keys, nine packs at 100% under strict.
- Diff re-read: the toast uses `textContent`, so a title with `<` is safe;
  `t()` does not treat `$&` as a pattern (tested). Long title: wraps.
- Found: drag/quick-add bypass protected time; three more English toasts.
  Both in the backlog.
- Not run: a real browser, screen reader or phone. Shell `cat >>` and
  chained commands needed approval, so files were edited with Edit.

## Pass 32 — Protected time now holds on drag and quick-add

### 1. Proposal & competitor benchmark
NIGHT_SHIFT.md had no "Competitor gap analysis" section, so I wrote one first
(Structured, Sunsama, Reclaim/Motion, Google/Fantastical, Todoist/Things) and
queued undo-after-delete and desktop shortcuts from it.
Top unchecked item, marked high priority: only the block sheet refused a
booking over protected time. Dragging a block on Today or Week and both
quick-add surfaces saved straight over it, breaking "nothing else can be
booked over it".
Benchmark: Reclaim and Motion treat protected habits and focus time as hard
constraints for every scheduling path, manual drag included, and say why
when they refuse.
Finding on arrival: the pre-shift auto-checkpoint `9103700` already held an
implementation (`refuseProtected()` in `sheets.js`, called from all five
routes, plus `tools/test-protected.js`), from a session that never logged
it. One of its 30 checks failed, so `npm test` was red at the start of the
shift. This pass is the audit that work never got, plus the fix.

### 2. Devil's advocate
- *Snapping a drag back is hostile.* It could leave a user wondering why the
  block jumped. But it speaks and shows the same translated toast as the
  sheet ("Deep work is protected time (6:00–7:00)") with a warn haptic. The
  alternative, a silent double-booking, is the bug.
- *Allow it with a warning instead?* That is what "protected" means
  elsewhere: no. Reclaim/Motion hard-block, and so does Cadence's own sheet.
  One rule on every route is easier to understand than one rule per gesture.
- *Moving the protected block itself.* It must still move freely: the
  helper skips when the dragged block is protected, as the sheet always did.
- *Quick-add loses the typed phrase?* No: both surfaces return before
  clearing, so only the time needs fixing.
- *Dark mode / 360px / ES-FR length:* no new UI. The toast already wraps and
  was translated in pass 31.
- *Ids, sync, data:* no ids, actions or schema change; a refusal writes
  nothing, so no outbox entry.
- *Simpler option:* there is none smaller than one guard per route.

### 3. Refined solution
Kept the existing implementation unchanged after reading it line by line.
The failing check was the test's fault, not the code's: its regex required
LF between lines, and this checkout has CRLF, so it could never pass on the
machine that builds the APK. Changed `\n` to `\s*` (anchored on the `{`).
Checked the other routes that create blocks: task → slot, "fill gaps" and
the task-sheet suggestion all place blocks via `freeGaps()` or
`suggestTimes()`, which already avoid every busy minute, protected or not.
Imports (Google, ICS) deliberately do not refuse; dropping someone else's
event silently would be worse.

### 4. Implement
- `tools/test-protected.js`: one regex made line-ending agnostic, with a
  comment saying why.
- `NIGHT_SHIFT.md`: competitor gap analysis section, two new queue items,
  the item marked done, three backlog findings.

### 5. Test, re-check & bug hunt
- `npm test`: 16/16 files pass (was 15/16 at the start of the shift);
  `test-protected.js` 30/30.
- `npm run check`: 41/41 parse, 504 keys, nine packs at 100% under strict.
- Re-read the checkpoint's code diff: Today drag resets `top` on refusal
  (the transform is already cleared); Week drag clears the transform before
  asking, so the block is back without a repaint. `ignoreKey` is the
  dragged occurrence's key, so a block never clashes with itself. Moving
  a routine occurrence to another day ignores `r:id:fromDay`, which is
  correct (the same routine on the target day is a different occurrence).
- Edge cases: touching edges (end == start) are allowed and tested; a
  deleted protected block guards nothing (tested); French toast (tested).
  Double drop: each pointerup is one decision; a refusal saves nothing.
- Found, logged: `Moved to …` toast is English (Today and Week); source-shape
  tests assume LF; the auto-checkpoint commits without running tests.
- Not run: a real browser, phone or screen reader. Running a single test
  file with `node tools/…` and redirecting output to a file needed approval,
  so the whole suite was run and filtered.

## Pass 33 (2026-12-11) — Undo after delete

### 1. Proposal & competitor benchmark
Top unchecked queue item. Deleting a block, task, goal or category was
instant and permanent behind a confirm sheet. Google Calendar, Todoist and
Sunsama all show "Deleted · Undo" in a snackbar for a few seconds. Proposal:
the delete toast carries an Undo button for 6 s that writes the dropped rows
back through the normal outbox.

Finding on arrival: a complete implementation (`www/js/undo.js`, `restore()`
in `state.js`, an action-capable `toast()` in `ui.js`, wiring in four delete
actions, nine packs, `tools/test-undo.js`) was sitting uncommitted and
unlogged, last touched 09:13, an hour before this pass started. It reads as
an earlier cycle of this shift that was cut off before step 5. This pass is
that audit, then the commit.

### 2. Devil's advocate
- *Undo that lies.* A Google-linked row queues a delete for Google the
  moment it goes, so restoring it locally would be re-deleted or duplicated
  by the next sync. Answer: `undoable()` refuses Undo for any row with an
  `external_id`, which keeps the old plain "Deleted".
- *Images.* The block's file used to be deleted when the sheet closed, so
  Undo would bring back a broken picture. Answer: the event's own image and
  a series' override images are held back and deleted when the window
  closes: on timeout, on the next toast, or when the app goes to the
  background.
- *Sync races.* The tombstone may already be on the server. `restore()`
  sends `deleted_at: null` with a newer `updated_at`, and the outbox
  coalesces by row id, so the last write wins on every device. A late
  realtime echo of the tombstone is older and loses in `mergeRows()`.
- *Keep the confirm sheet too?* Two guards is friction, but removing the
  confirm is a separate, riskier change. Kept both for now (logged).
- *360px / ES-FR / dark:* "Eliminado · Deshacer" and "Supprimé · Annuler"
  are short. The toast wraps (`flex-wrap`, `overflow-wrap:anywhere`) within
  88vw. Colours are `--accent-ink` on `--surface-2`, defined in both themes.
  The button is at least 44×44. RTL uses logical padding.
- *A11y.* A button cannot sit inside `aria-hidden`. For an action toast the
  host is un-hidden and only its text is hidden (still spoken once by
  `announce()`). The host goes `inert` when it hides, and does not time out
  while hovered or focused. Ctrl/Cmd+Z works, but not while typing or with
  a sheet open.
- *Simpler option:* a "Restore last deleted" item in Settings. Rejected:
  nobody would find it, and every competitor uses the snackbar.

### 3. Refined solution
Kept the implementation as found after reading it line by line. A routine's
"just today" delete restores only the skip list, so an edit made in the
meantime survives. Categories, which showed nothing on delete before, now
say "Deleted" with Undo.

### 4. Implement
No code changes in this pass beyond the work found. I left a cosmetic
spacing nit (`'Undo','msg.copied'`) in the ten language lines because the
in-place edit command needed approval.

### 5. Test, re-check & bug hunt
- `npm test`: 17/17 files; `test-undo.js` 57/57 (toast lifecycle, held-back
  images, background, Ctrl+Z guards, restore patching, user_id kept, French,
  delete wiring, Google refusal, SW shell).
- `npm run check`: all scripts parse, nine packs at 100% strict.
- Re-read the full diff. Double-tap on Undo: the button handler clears
  `onEnd` first, and a second `runUndo()` returns false with nothing
  pending. Replaced toast: `onEnd` only commits its own offer. The other
  `remove()` call sites (`blockSave` kind changes, Google import) are not
  user deletes and are unchanged. `blockSave`'s clear-all-days path still
  deletes images at once (tested).
- Not run: a real browser, phone or screen reader (`phone-check.js` needs
  approval). If the app is killed without a `visibilitychange`, one image
  file would be left orphaned in Storage. That is harmless and logged.

## Pass 34 (2026-12-11) — Adversarial audit of the branch; Undo button contrast in dark mode

### Audit of everything on night-shift-2026-12-11 (since 9103700)
Two commits: 362aa5f (protected time on drag and quick-add) and 6021f46
(Undo after delete). I ran the full suite at the start: `npm test` 17/17
files, `npm run check` 42/42 parse, nine packs at 100% strict. I re-read the
whole app diff (`undo.js`, `restore()`, the action toast, four delete
actions, ten packs, sw.js shell) for:
- **Sync and stale data.** Deletes are soft (tombstone upserts), and no
  delete action cascades to child rows (`goalDelete` leaves milestones,
  `catDelete` leaves blocks), so a single-row snapshot is complete.
  `restore()` re-upserts with `deleted_at:null` and a newer `updated_at`. OK.
- **Double submit.** A second Undo click is blocked by `inert` plus
  `pending=null`. OK.
- **Toast hold leaking onto plain toasts.** Plain toasts are
  `pointer-events:none` and have nothing focusable, so the hold listeners
  can never fire on them. OK.
- **SW.** `CACHE_NAME` is stamped per deploy, so the CSS change reaches
  installed clients. OK.
- **ES/FR at 360px.** "Eliminado · Deshacer" and "Supprimé · Annuler" fit,
  and the toast wraps. OK.
- **Contrast. FAILED.** Nothing measured the Undo button. The last pass
  asserted "`--accent-ink` on `--surface-2`, defined in both themes", but
  being defined is not the same as passing.
- **Sign-out inside the Undo window (minor).** If the toast is held by
  hover, `pending` survives sign-out. Ctrl+Z on the auth screen would then
  queue the old user's row into the outbox, where RLS rejects it, and the
  deferred image delete would run with no session. Logged to the backlog
  (this cycle fixes one thing).

### 1. Proposal & competitor benchmark
Make the Undo button clear WCAG AA 4.5:1 on the toast for every accent in
both themes, and add a test that measures it. Google Calendar, Gmail and
Todoist snackbars all use a dedicated, lighter "inverse primary" colour for
the action, rather than the brand colour used on page text, for exactly this
reason: the snackbar is a different surface.

Measured (13px bold is not large text, so the bar is 4.5):

| accent | light, before | dark, before | light, after | dark, after |
|---|---|---|---|---|
| coral #E8604A | 4.64 | 5.69 | 6.36 | 7.36 |
| ochre #C97A3A | 4.56 | 5.78 | 6.29 | 7.43 |
| plum #6E5A8C | 7.46 | **3.65** | 8.80 | 5.52 |
| sage #5E8563 | 5.57 | 4.81 | 7.23 | 6.59 |
| brick #B0473F | 6.96 | **3.90** | 8.41 | 5.76 |

### 2. Devil's advocate
- *Fix the token, not the button.* Dark `--accent-ink` also fails on plain
  `--bg` for plum (4.32). True, and that is the bigger bug. But it repaints
  tabs, links and today markers app-wide in every accent, which is a design
  call to make with screenshots and not at 3am. The button is new on this
  branch and is what this branch broke. The global token goes to the backlog
  with numbers.
- *Mixing toward `--text` muddies the hue.* 30% toward the ink still reads
  as the accent, and light mode comes out darker, which is the safer
  direction. A per-accent table would be exact, but it would be five magic
  values that rot when an accent is added.
- *A test that parses CSS is brittle.* It resolves only `#hex`, `var()` and
  `color-mix(in oklab)`, and throws on anything else rather than guessing.
  It checks its own maths against known pairs (21:1, #777 = 4.48) first, so
  a resolver that returns black cannot pass silently.
- *Dark mode, 360px, ES/FR, ids.* Colour only. No layout, string or id
  change.

### 3. Refined solution
`.toast-act` color is `color-mix(in oklab, var(--accent-ink) 70%, var(--text))`.
The lowest result is 5.52:1, for plum in dark mode. The new
`tools/test-toast-contrast.js` also covers plain, good and warn toast text.

### 4. Implement
- `www/css/app.css`: one declaration plus a comment explaining why.
- `tools/test-toast-contrast.js` (new, 22 checks). It reads the accent list
  from `config.js` and both theme blocks from `app.css`.

### 5. Test, re-check & bug hunt
- First run: the new test failed exactly the two dark cases above (20/22),
  confirming it measures. After the fix it passes 22/22.
- `npm test`: 18/18 files. `npm run check`: 42/42 parse, nine packs at 100%.
- Re-read the diff: one CSS declaration and one new test file. Hover is
  unchanged (`--accent-weak` background) and so is the focus ring.
- Not run: a real-browser check. `node tools/<file>` needed approval, so the
  test runs only through `npm test`.

### Ideas debated
1. **Commit the Undo window on sign-out.** Call `commitUndo()` and
   `hideToast()` at the top of `signOut()`, before the outbox flush, so a
   held-open Undo cannot put one user's row into the next session's queue.
   Against: it is rare (it needs hover-hold plus sign-out within the
   window). For: two lines, testable, and it closes a cross-account path.
   **Survives.**
2. **Raise dark `--accent-ink` for every accent.** Plum is 4.32 on `--bg`
   (and lower on cards). Brick is 4.62 on `--bg` but under 4.5 on
   `--surface-2`. Against: it repaints every accent's text in dark mode.
   For: it is an AA failure on the most-used chrome (the active tab, links)
   for 2 of 5 accents. Do it by lightening only when needed, and extend
   `test-toast-contrast.js` into a token-wide contrast test.
   **Survives, high priority.**
3. **Drop the delete confirmation now that Undo exists.** Against: Undo is
   six seconds long, refused for Google rows, and untested on a phone.
   Removing the confirm would make the Google-row delete instant and
   unrecoverable. **Killed** until Undo covers Google rows or has been used
   on a device.
