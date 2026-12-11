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
