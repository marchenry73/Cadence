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
