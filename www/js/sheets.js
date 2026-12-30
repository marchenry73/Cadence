// Every editor in the app. Sheets, not pages: they slide up over the current
// screen, keep its context visible behind them, and drag away.
import { S, save, remove, catById, categories, overlapsOn, protectedClash, mine, logActivity, goalMilestones } from './state.js';
import { CATEGORY_COLORS } from './config.js';
import { t, dateLabel, dayNames, currentLang } from './i18n.js';
import { esc, fmtRange, fmtTime, todayISO, addDays, fromISO, clamp } from './util.js';
import { readPhrase } from './phrase.js';
import { openSheet, closeSheet, confirmSheet, toast, haptic, registerActions, readForm, $, field, guestBlocked, switchRow, setSwitch, pickOne, colorName } from './ui.js';
import { uploadImage, deleteImage, pickFile, hydrateImages, imagesToDelete, blockKeepsImage } from './images.js';
import { startTimer } from './timer.js';
import { suggestTimes, firstSlot } from './suggest.js';
import { offerUndo, snapshot } from './undo.js';

let draft = {};

const timeValue = min => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const minsFrom = (v, fallback = 540) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ''));
  return m ? clamp(Number(m[1]) * 60 + Number(m[2]), 0, 1440) : fallback;
};

// The end of a block. A time field has no 24:00, so midnight reads "00:00",
// and as an end that can only mean the end of the day.
const endFrom = (v, fallback) => minsFrom(v, fallback) || 1440;

// A task's estimate: at least 5 minutes, at most a week. The server refuses a
// number too big for its column, and a refused row is lost.
const estimate = v => clamp(Math.round(Number(v)) || 30, 5, 7 * 1440);

const catOptions = selected => `<select class="input" name="category_id">
  <option value="">${esc(t('common.none'))}</option>
  ${categories().map(c => `<option value="${c.id}"${c.id === selected ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}
</select>`;

// ------------------------------------------------------------------ blocks

const goalOptions = selected => `<select class="input" name="goal_id">
  <option value="">${esc(t('common.none'))}</option>
  ${mine('goals').map(g => `<option value="${g.id}"${g.id === selected ? ' selected' : ''}>${esc(g.title)}</option>`).join('')}
</select>`;

export function openBlockSheet(opts = {}) {
  const occ = opts.occ || null;
  const day = opts.day || S.day;
  draft = {
    kind: occ?.kind || 'event',
    id: occ?.id || null,
    routine_id: occ?.routine_id || null,
    day,
    scope: 'once',
    // Which weekdays this repeats on. Seeded from the routine when editing
    // one, empty otherwise - an empty list means "does not repeat", which is
    // what every block was permanently stuck as before.
    // Seeded from the routine whenever this block belongs to one - INCLUDING
    // a one-off override, which is an event carrying routine_id. Seeding those
    // empty made the picker lie: a block from a Mon-Fri series showed no days
    // selected, so turning one on read as "also repeat on Monday" and acted as
    // "repeat ONLY on Monday", quietly dropping the other four.
    days: (occ && occ.routine_id
      ? (S.routines.find(r => r.id === occ.routine_id)?.days || [])
      : []).slice(),
    image_path: occ?.image_path || null,
    // Image bookkeeping for this session; see imagesToDelete() in images.js.
    // Nothing is deleted from Storage until the sheet closes and it is known
    // whether the edit was saved.
    origImage: occ?.image_path || null,
    uploads: [],
    start: occ ? occ.start : (opts.start ?? 540),
    end: occ ? occ.end : Math.min(1440, opts.end ?? (opts.start ?? 540) + 60),
    title: occ?.title || opts.title || '',
    category_id: occ?.category_id || null,
    goal_id: occ?.goal_id || null,
    protectedTime: !!occ?.protected,
    notes: occ?.notes || ''
  };

  const isRoutine = draft.kind === 'routine';
  const session = draft;
  openSheet({
    title: occ ? t('block.edit') : t('block.new'),
    body: `
      <div class="sheet-sub">${esc(dateLabel(day))}</div>
      ${isRoutine ? `
        <div class="scope-pick" data-seg="scope">
          <button type="button" class="seg-item on" aria-pressed="true" data-act="scopePick" data-value="once">${esc(t('block.editOnce'))}</button>
          <button type="button" class="seg-item" aria-pressed="false" data-act="scopePick" data-value="series">${esc(t('block.routine'))}</button>
        </div>` : ''}
      ${field(t('block.title'), `<input class="input" name="title" value="${esc(draft.title)}" placeholder="${esc(t('block.title'))}" autocomplete="off">`)}
      <div class="field-row">
        ${field(t('block.start'), `<input class="input" type="time" name="start" value="${timeValue(draft.start)}" step="300">`)}
        ${field(t('block.end'), `<input class="input" type="time" name="end" value="${timeValue(draft.end)}" step="300">`)}
      </div>
      <div class="chip-row">
        ${[15, 30, 60, 120].map(m => `<button type="button" class="chip tap" data-act="blockLen" data-min="${m}">${m < 60 ? m + 'm' : (m / 60) + 'h'}</button>`).join('')}
      </div>
      ${field(t('block.repeats'), `<div class="day-pick" data-seg="days" role="group" aria-label="${esc(t('block.repeats'))}">
        ${dayNames(true, S.prefs.week_starts).map((nm, i) => {
          const dow = (i + S.prefs.week_starts) % 7;
          const on = draft.days.includes(dow);
          return `<button type="button" class="day-dot${on ? ' on' : ''}" data-act="repeatDay" data-dow="${dow}"
            aria-pressed="${on}" aria-label="${esc(nm)}">${esc(nm.slice(0, 1))}</button>`;
        }).join('')}
      </div>`, t('block.repeatsHint'))}
      ${field(t('block.category'), catOptions(draft.category_id))}
      ${field(t('block.goal'), goalOptions(draft.goal_id), t('block.goalHint'))}
      ${switchRow(`<span aria-hidden="true">🔒 </span>${esc(t('block.protect'))}`, draft.protectedTime,
        'data-act="toggleProtect"', esc(t('block.protectHint')))}
      ${field(t('block.notes'), `<textarea class="input" name="notes" rows="2">${esc(draft.notes)}</textarea>`)}
      <div class="field">
        <span class="field-label">${esc(t('block.image'))}</span>
        <div id="imgSlot" data-shown="${esc(shownKey(draft))}">${imageSlot(draft)}</div>
      </div>
      <div id="clashWarn"></div>`,
    footer: `
      ${occ ? `<button class="btn ghost danger-text" data-act="blockDelete">${esc(t('common.delete'))}</button>` : ''}
      ${isRoutine ? `<button class="btn ghost" data-act="blockSkip">${esc(t('block.skipOnce'))}</button>` : ''}
      <button class="btn primary" data-act="blockSave">${esc(t('common.save'))}</button>`,
    onMount: root => {
      hydrateImages(root);
      const check = () => showClash(root);
      root.querySelectorAll('input[name=start],input[name=end]').forEach(n => n.addEventListener('change', check));
      check();
    },
    // Every close, saved or not: Save, Delete, Skip, the close button, a
    // scrim tap and Escape all come through here.
    onDismiss: () => {
      session.closed = true;
      imagesToDelete({
        orig: session.origImage, uploads: session.uploads, kept: session.kept, saved: session.saved
      }).forEach(p => deleteImage(p));
    }
  });
}

const IMAGE_ERRORS = {
  'too-big': 'msg.imageTooBig', 'bad-type': 'msg.badImage',
  heic: 'msg.imageHeic', offline: 'msg.imageOffline'
};
const imageErrorText = e => t(IMAGE_ERRORS[e?.message] || 'msg.somethingWrong');

// The image field for this draft as it stands. Routines have no image column,
// so a block about to be saved as one says so instead of offering an image
// that blockSave() would drop: no add button, and a warning on an image that
// is already there (it can still be removed, or the repeat days cleared).
const imageSlot = d => {
  const keeps = blockKeepsImage(d);
  if (!d.image_path) return keeps
    ? `<button type="button" class="img-empty tap" data-act="blockImageAdd">
         <span aria-hidden="true">＋</span><span class="img-empty-label">${esc(t('block.addImage'))}</span></button>`
    : `<div class="img-empty img-off"><span class="img-empty-label">${esc(t('block.imageRepeats'))}</span></div>`;
  return `<div class="img-preview"><img data-img="${esc(d.image_path)}" alt="">
       <button type="button" class="icon-btn img-x" data-act="blockImageRemove" aria-label="${esc(t('block.removeImage'))}">✕</button></div>
    ${keeps ? '' : `<div class="warnbar img-warn">${esc(t('block.imageDropped'))}</div>`}`;
};

// Everything the image field's markup depends on.
const shownKey = d => `${d.image_path || ''}|${blockKeepsImage(d)}`;

// Repaint the image field after anything that changes it: an upload, a
// removal, or a scope/repeat-day change that decides whether it can be kept.
// Left alone mid-upload; the upload repaints when it finishes.
function paintImage(d) {
  const slot = $('#imgSlot');
  if (!slot || d.closed || d.uploading) return;
  // Most repeat-day taps change nothing here; rebuilding would flash the image.
  const key = shownKey(d);
  if (slot.dataset.shown === key) return;
  slot.dataset.shown = key;
  slot.innerHTML = imageSlot(d);
  hydrateImages(slot);
}

function showClash(root) {
  const f = readForm(root);
  const start = minsFrom(f.start, draft.start), end = endFrom(f.end, draft.end);
  const ignore = draft.id ? (draft.kind === 'routine' ? 'r:' + draft.routine_id + ':' + draft.day : 'e:' + draft.id) : null;
  const clash = overlapsOn(draft.day, start, Math.max(end, start + 5), ignore)[0];
  const host = $('#clashWarn', root);
  if (host) host.innerHTML = clash
    ? `<div class="warnbar">${esc(t('block.overlap', { title: clash.title }))} · ${esc(fmtRange(clash.start, clash.end, S.prefs.clock24))}</div>`
    : '';
}

// ------------------------------------------------------------------ tasks

const checklistHTML = items => items.map((c, i) => `
  <div class="ms-row" style="display:flex;align-items:center;gap:8px">
    <button type="button" class="ms-check${c.done ? ' on' : ''}" aria-pressed="${!!c.done}" aria-label="${esc(c.text)}" data-act="chkToggle" data-i="${i}"></button>
    <span style="flex:1;${c.done ? 'text-decoration:line-through;opacity:.55' : ''}">${esc(c.text)}</span>
    <button type="button" class="icon-btn" aria-label="${esc(t('common.delete'))}: ${esc(c.text)}" data-act="chkRemove" data-i="${i}">✕</button>
  </div>`).join('');

// The list is repainted whole after every change, which dropped keyboard
// focus to <body>. Put it back on the row the user was on (or the nearest
// one left, or the add field when the list is empty).
function repaintChecklist(focusIndex, act = 'chkToggle') {
  const host = $('#checklistList');
  if (!host) return;
  host.innerHTML = checklistHTML(draft.checklist);
  if (focusIndex == null) return;
  const n = draft.checklist.length;
  const target = n
    ? host.querySelector(`[data-act="${act}"][data-i="${Math.min(focusIndex, n - 1)}"]`)
    : $('#chkInput');
  target?.focus({ preventScroll: true });
}

export function openTaskSheet(taskId = null) {
  const task = taskId ? S.tasks.find(x => x.id === taskId) : null;
  draft = { id: task?.id || null, checklist: Array.isArray(task?.checklist) ? task.checklist.map(c => ({ ...c })) : [] };
  openSheet({
    title: task ? t('task.edit') : t('task.new'),
    body: `
      ${field(t('task.title'), `<input class="input" name="title" value="${esc(task?.title || '')}" autocomplete="off">`)}
      <div class="field-row">
        ${field(t('task.due'), `<input class="input" type="date" name="due_date" value="${esc(task?.due_date || '')}">`)}
        ${field(t('task.estimate'), `<input class="input" type="number" name="est_min" min="5" step="5" value="${task?.est_min ?? 30}">`)}
      </div>
      ${field(t('block.category'), catOptions(task?.category_id))}
      <div class="field-row">
        ${field(t('task.importance'), rangeInput('importance', task?.importance ?? 5))}
        ${field(t('task.urgency'), rangeInput('urgency', task?.urgency ?? 5))}
      </div>
      <div class="field">
        <span class="field-label">${esc(t('sug.when'))}</span>
        <button type="button" class="btn ghost sm" data-act="suggestWhen" style="width:100%">${esc(t('sug.find'))}</button>
        <div id="sugList"></div>
      </div>
      ${field(t('block.notes'), `<textarea class="input" name="notes" rows="2">${esc(task?.notes || '')}</textarea>`)}
      <div class="field" role="group" aria-labelledby="chkHead">
        <span class="field-label" id="chkHead">${esc(t('task.steps'))}</span>
        <div id="checklistList">${checklistHTML(draft.checklist)}</div>
        <div class="field-row" style="margin-top:6px">
          <input class="input" id="chkInput" placeholder="${esc(t('task.addStep'))}" aria-label="${esc(t('task.addStep'))}" autocomplete="off">
          <button type="button" class="btn ghost sm" data-act="chkAdd">${esc(t('common.add'))}</button>
        </div>
      </div>`,
    footer: `
      ${task ? `<button class="btn ghost danger-text" data-act="taskDelete">${esc(t('common.delete'))}</button>` : ''}
      <button class="btn primary" data-act="taskSave">${esc(t('common.save'))}</button>`,
    // Enter adds the step and leaves the field focused for the next one;
    // before, it did nothing. isComposing: an IME's Enter confirms a word.
    onMount: root => {
      $('#chkInput', root)?.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        sheetActions.chkAdd();
      });
    }
  });
}

const rangeInput = (name, value) =>
  `<div class="range-wrap"><input type="range" name="${name}" min="1" max="10" value="${value}"
     oninput="this.nextElementSibling.textContent=this.value"><output>${value}</output></div>`;

// ------------------------------------------------------------------ goals

export function openGoalSheet(goalId = null) {
  const g = goalId ? S.goals.find(x => x.id === goalId) : null;
  draft = { id: g?.id || null };
  openSheet({
    title: g ? t('goal.edit') : t('goal.new'),
    body: `
      ${field(t('goal.title'), `<input class="input" name="title" value="${esc(g?.title || '')}" autocomplete="off">`)}
      <div class="field-row">
        ${field(t('goal.area'), `<input class="input" name="area" value="${esc(g?.area || 'personal')}">`)}
        ${field(t('goal.horizon'), `<select class="input" name="horizon">
          ${['quarter', 'year', 'life'].map(h => `<option value="${h}"${g?.horizon === h ? ' selected' : ''}>${esc(t('goal.h.' + h))}</option>`).join('')}
        </select>`)}
      </div>
      ${field(t('goal.target'), `<input class="input" type="date" name="target_date" value="${esc(g?.target_date || '')}">`)}
      ${field(t('goal.why'), `<textarea class="input" name="why" rows="2">${esc(g?.why || '')}</textarea>`)}`,
    footer: `
      ${g ? `<button class="btn ghost danger-text" data-act="goalDelete">${esc(t('common.delete'))}</button>` : ''}
      <button class="btn primary" data-act="goalSave">${esc(t('common.save'))}</button>`
  });
}

export function openCheckinSheet(goalId) {
  const g = S.goals.find(x => x.id === goalId);
  // Goals with milestones get their progress from the milestone checklist —
  // a separate slider here would silently do nothing when saved, so only
  // offer it for goals that don't have milestones to fall back on.
  const hasMilestones = goalMilestones(goalId).length > 0;
  draft = { goal_id: goalId, hasMilestones };
  openSheet({
    title: t('goal.addCheckin'),
    body: `
      ${hasMilestones ? '' : field(t('goal.progress'), rangeInput('progress', g?.progress ?? 0).replace('min="1" max="10"', 'min="0" max="100" step="5"'))}
      ${field(t('block.notes'), `<textarea class="input" name="note" rows="3"></textarea>`)}`,
    footer: `<button class="btn primary" data-act="checkinSave">${esc(t('common.save'))}</button>`
  });
}

// ------------------------------------------------------------------ categories

export function openCategorySheet(catId = null) {
  const c = catId ? catById(catId) : null;
  draft = { id: c?.id || null, color: c?.color || CATEGORY_COLORS[0] };
  const palette = CATEGORY_COLORS;
  openSheet({
    title: c ? t('common.edit') : t('set.addCategory'),
    body: `
      ${field(t('block.title'), `<input class="input" name="name" value="${esc(c?.name || '')}" autocomplete="off">`)}
      <div class="field"><span class="field-label" id="catColorLabel">${esc(t('set.catColor'))}</span>
        <div class="swatches" data-seg="color" role="group" aria-labelledby="catColorLabel">
          ${palette.map(p => `<button type="button" class="swatch${p === draft.color ? ' on' : ''}" aria-pressed="${p === draft.color}"
            style="background:${p}" data-act="catColor" data-value="${p}" aria-label="${esc(colorName(p))}"></button>`).join('')}
        </div>
      </div>`,
    footer: `
      ${c ? `<button class="btn ghost danger-text" data-act="catDelete">${esc(t('common.delete'))}</button>` : ''}
      <button class="btn primary" data-act="catSave">${esc(t('common.save'))}</button>`
  });
}

// ------------------------------------------------------------------ quick add

// One field that takes "gym 6-7am" or "call mum tomorrow 3pm 45m" and works
// out what you meant, in the app's language or in English (phrase.js).
// Anything it cannot parse becomes a task.
export function openQuickAdd() {
  draft = {};
  openSheet({
    title: t('common.add'),
    body: `
      <input class="input input-lg" name="phrase" autocomplete="off" autocapitalize="sentences"
             aria-label="${esc(t('today.nlLabel'))}" aria-describedby="qaPreview"
             placeholder="${esc(phraseExamples())}">
      <div class="qa-preview" id="qaPreview" aria-live="polite"></div>`,
    footer: `<button class="btn primary" data-act="quickAddCommit">${esc(t('common.add'))}</button>`,
    onMount: root => {
      const input = $('input[name=phrase]', root);
      const update = () => { $('#qaPreview', root).innerHTML = previewPhrase(input.value); };
      input.addEventListener('input', update);
      // isComposing: an IME's Enter confirms a word, it does not submit.
      input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitQuickAdd(); } });
      input.focus();
      update();
    }
  });
}

export const phraseExamples = () => `${t('today.nlEg1')} · ${t('today.nlEg2')}`;

// 1/2 is January 2 in some countries and the first of February in most. The
// app's "English" does not say which; the device's own region does.
function dayComesFirst() {
  const order = new Intl.DateTimeFormat(globalThis.navigator?.language || undefined, { day: 'numeric', month: 'numeric' })
    .formatToParts(new Date()).map(x => x.type);
  return order.indexOf('day') < order.indexOf('month');
}

export function parsePhrase(text) {
  const named = tag => categories().find(c => c.name.toLowerCase().startsWith(tag.toLowerCase()));
  const p = readPhrase(text, { lang: currentLang(), today: todayISO(), day: S.day, clock24: !!S.prefs.clock24,
    dayFirst: dayComesFirst(), isTag: x => !!named(x) });
  if (!p) return null;
  const { title, day, start, end, days } = p;
  const category_id = (p.tag && named(p.tag)?.id) || null;
  return start == null
    ? { type: 'task', title, day, category_id, est_min: estimate(p.minutes) }
    : { type: 'block', title, day, start, end, category_id, days };
}

// "28 Dec" typed on the 29th is a year away, and only the year shows it.
export const phraseDay = day => dateLabel(day, { weekday: 'short', month: 'short', day: 'numeric',
  ...(day.slice(0, 4) !== todayISO().slice(0, 4) && { year: 'numeric' }) });

// Exported so Today's bar can show the same read-back rather than keeping
// a second copy of it in step with this one.
export function previewPhrase(text) {
  const p = parsePhrase(text);
  if (!p) return `<span class="dim">${esc(t('block.title'))}…</span>`;
  const cat = p.category_id ? catById(p.category_id)?.name : null;
  const ws = S.prefs.week_starts || 0;
  const when = p.days
    ? `${t('block.repeats')}: ${dayNames(true, ws).filter((_, i) => p.days.includes((i + ws) % 7)).join(', ')}`
    : phraseDay(p.day);
  return p.type === 'block'
    ? `<b>${esc(p.title)}</b><span class="dim"> · ${esc(when)} · ${esc(fmtRange(p.start, p.end, S.prefs.clock24))}${cat ? ' · ' + esc(cat) : ''}</span>`
    : `<b>${esc(p.title)}</b><span class="dim"> · ${esc(t('nav.tasks'))} · ${esc(when)} · ${p.est_min}${esc(t('common.minutes'))}${cat ? ' · ' + esc(cat) : ''}</span>`;
}

// The one rule for every way a block lands on the calendar (the block
// sheet, quick-add, dragging on Today or Week): it may not overlap
// protected time, and the user is told why. A block that is itself
// protected may, as the block sheet always allowed. Returns true when
// refused, so the caller leaves everything as it was. Imports (Google, ICS)
// do not ask: refusing there would silently drop someone else's event.
export function refuseProtected(day, start, end, ignoreKey = null, selfProtected = false) {
  if (selfProtected) return false;
  const clash = protectedClash(day, start, end, ignoreKey);
  if (!clash) return false;
  // No 🔒 in front: the sentence already says "protected", and the toast
  // is spoken, so a glyph would be read out as "locked" first.
  toast(t('block.clashProtected', { title: clash.title, time: fmtRange(clash.start, clash.end, S.prefs.clock24) }), 'warn');
  haptic('warn');
  return true;
}

// Save what parsePhrase() read. Shared by the two add lines (this sheet and
// Today's bar). False when protected time refused it: nothing is saved, and
// the caller leaves the text where it is so the time can be fixed.
export function savePhrase(p) {
  if (p.type === 'block' && p.days) {
    // A repeat has to be free on each of its days, not only the first.
    const week = Array.from({ length: 7 }, (_, i) => addDays(todayISO(), i));
    if (week.some(d => p.days.includes(fromISO(d).getDay()) && refuseProtected(d, p.start, p.end))) return false;
    save('routines', { title: p.title, start_min: p.start, end_min: p.end, category_id: p.category_id, days: p.days, skip_dates: [] });
    awardPlanAhead(p.day);
  } else if (p.type === 'block') {
    if (refuseProtected(p.day, p.start, p.end)) return false;
    save('events', { title: p.title, day: p.day, start_min: p.start, end_min: p.end, category_id: p.category_id });
    awardPlanAhead(p.day);
  } else {
    save('tasks', { title: p.title, due_date: p.day, est_min: p.est_min, category_id: p.category_id, importance: 5, urgency: 5 });
  }
  return true;
}

function commitQuickAdd() {
  const p = parsePhrase($('input[name=phrase]')?.value);
  if (!p) { toast(t('block.title')); return; }
  if (!savePhrase(p)) return;
  haptic('success');
  closeSheet();
  toast(t('msg.saved'), 'good');
}

// ------------------------------------------------------------------ actions

// Planning tomorrow the night before is the single habit that makes the rest
// work, so it earns points — once per day planned, not once per block, and
// whichever way the block was booked.
export function awardPlanAhead(day) {
  if (!day || day <= todayISO()) return;
  const already = S.activity.some(a => a.user_id === S.user?.id
    && a.kind === 'plan-ahead' && a.detail === day);
  if (!already) logActivity('plan-ahead', day);
}

// Removing a routine has to take its day-specific overrides with it.
// Those are events carrying routine_id, and left behind they point at a
// routine that no longer exists and render forever as ordinary blocks with
// no route back. There are TWO ways to remove a routine - the Delete button
// with the series scope, and clearing every repeat day and saving - and
// only the first one did this.
//
// Returns the overrides' image paths. Deleted on the spot unless the caller
// defers them (an Undo window, which deletes them when it closes).
function removeRoutineAndOverrides(routineId, { deferImages = false } = {}) {
  if (!routineId) return [];
  const images = [];
  // filter() copies first, so removing while iterating is safe.
  mine('events').filter(e => e.routine_id === routineId).forEach(e => {
    if (e.image_path) images.push(e.image_path);
    remove('events', e.id);
  });
  remove('routines', routineId);
  if (!deferImages) images.forEach(p => deleteImage(p));
  return images;
}

// Undo cannot honestly cover a row linked to Google: deleting it queues a
// delete for Google at once (see undo.js). Those keep a plain "Deleted".
const undoable = entries => entries.length > 0 && entries.every(({ row }) => !row.external_id);

export const sheetActions = {
  sheetClose: () => closeSheet(),

  scopePick: (d, node) => {
    draft.scope = d.value;
    pickOne(node, '.seg-item');
    paintImage(draft);
  },

  toggleProtect: (d, node) => {
    draft.protectedTime = !draft.protectedTime;
    setSwitch(node, draft.protectedTime);
    haptic('light');
  },

  blockLen: d => {
    const root = $('#sheet');
    const start = minsFrom(readForm(root).start, draft.start);
    $('input[name=end]', root).value = timeValue(Math.min(1440, start + Number(d.min)));
    showClash(root);
    haptic('light');
  },

  blockImageAdd: async () => {
    if (guestBlocked()) return;
    // This sheet's own draft. The sheet can close while the picker is open
    // or the upload is in flight, and `draft` may belong to another by then.
    const d = draft;
    if (d.uploading || !blockKeepsImage(d)) return;
    const file = await pickFile();
    if (!file || d.closed) return;
    d.uploading = true;
    const slot = $('#imgSlot');
    slot.innerHTML = `<div class="img-empty">${esc(t('block.uploading'))}…</div>`;
    delete slot.dataset.shown; // so the repaint after the upload always lands
    let ok = false;
    try {
      const path = await uploadImage(file);
      // Closed mid-upload: nothing will ever point at this file.
      if (d.closed) { deleteImage(path); return; }
      d.uploads.push(path);
      d.image_path = path;
      ok = true;
    } catch (e) {
      if (!d.closed) toast(imageErrorText(e), 'warn');
    } finally {
      d.uploading = false;
    }
    // Painted from the draft as it is NOW: repeat days toggled during the
    // upload decide whether this shows as kept or as about to be dropped.
    paintImage(d);
    if (ok) haptic('success');
  },

  // Only the draft changes. The file goes when the sheet closes, and only if
  // the edit was saved (or it was uploaded here and never kept).
  blockImageRemove: () => {
    draft.image_path = null;
    paintImage(draft);
    // The ✕ that had focus is gone; the add button took its place.
    $('#imgSlot [data-act=blockImageAdd]')?.focus();
  },

  repeatDay: (d, node) => {
    const dow = Number(d.dow);
    const i = draft.days.indexOf(dow);
    if (i >= 0) draft.days.splice(i, 1); else draft.days.push(dow);
    // Toggled in place rather than by re-rendering the sheet: a re-render
    // would rebuild every input from `draft`, and nothing syncs typing back
    // into it, so the title you were halfway through would vanish.
    const on = draft.days.includes(dow);
    node.classList.toggle('on', on);
    node.setAttribute('aria-pressed', String(on));
    paintImage(draft);
    haptic('light');
  },
  blockSave: () => {
    // Saving now would drop the image being uploaded, silently.
    if (draft.uploading) { toast(t('block.uploading') + '…'); return; }
    const f = readForm();
    const title = (f.title || '').trim();
    if (!title) { toast(t('block.title'), 'warn'); return; }
    const start = minsFrom(f.start, draft.start);
    const end = endFrom(f.end, draft.end);
    if (end <= start) { toast(t('block.endFirst'), 'warn'); return; }

    // Protected time is the whole promise of the feature: refuse the save
    // rather than quietly double-booking over it.
    const ignore = draft.id ? (draft.kind === 'routine' ? 'r:' + draft.routine_id + ':' + draft.day : 'e:' + draft.id) : null;
    if (refuseProtected(draft.day, start, end, ignore, !!draft.protectedTime)) return;

    const patch = {
      title, start_min: start, end_min: end,
      category_id: f.category_id || null,
      goal_id: f.goal_id || null,
      protected: !!draft.protectedTime,
      notes: (f.notes || '').trim() || null
    };

    const repeats = draft.days.length > 0;
    // The image the saved row ends up pointing at. Routines carry no image,
    // so every branch that saves a routine or removes the event keeps none.
    let kept = null;

    if (draft.kind === 'routine' && draft.scope === 'series') {
      // Clearing every day would orphan the routine - it would exist and
      // never occur - so an empty set deletes it instead.
      if (repeats) save('routines', { id: draft.routine_id, ...patch, days: draft.days.slice() });
      // Clearing every day is a delete, so it has to clean up like one.
      else removeRoutineAndOverrides(draft.routine_id);
    } else if (draft.kind === 'routine') {
      // "Just today" becomes a one-off block that shadows the routine.
      save('events', {
        ...patch, day: draft.day, routine_id: draft.routine_id, image_path: draft.image_path || null
      });
      kept = draft.image_path;
    } else if (repeats && draft.routine_id) {
      // This event exists to override a routine on one day, so it is part
      // of that series. Converting it into a SECOND routine deletes the
      // override — which is the only thing suppressing the parent that day
      // — so the parent reappears next to the new one: two copies of the
      // same block, every week. The protected-time check above cannot catch
      // that, because it runs while the override still hides the parent.
      //
      // A judgement call, and worth naming: an event has no scope picker,
      // so nothing asks whether "make this repeat" means this series or a
      // new one. Editing the series is the only reading that cannot leave
      // two overlapping copies behind.
      save('routines', { id: draft.routine_id, ...patch, days: draft.days.slice() });
      remove('events', draft.id);
    } else if (repeats) {
      // Days chosen on a one-off: this becomes a routine. An event being
      // converted gives up its row, because leaving it behind would draw the
      // block twice on its own day - once as the event, once as the
      // occurrence, which occurrencesOn() only suppresses when the event
      // points at the routine it is overriding.
      save('routines', { ...patch, days: draft.days.slice(), skip_dates: [] });
      if (draft.id) remove('events', draft.id);
    } else {
      save('events', {
        id: draft.id, ...patch, day: draft.day,
        routine_id: draft.routine_id || null, image_path: draft.image_path || null
      });
      kept = draft.image_path;
    }
    draft.saved = true;
    draft.kept = kept || null;
    awardPlanAhead(draft.day);
    haptic('success');
    closeSheet();
    toast(t('msg.saved'), 'good');
  },

  blockDelete: async () => {
    // The scope picker only renders for a routine, so this can only be
    // true when there is a series to delete. blockSave has branched on
    // draft.scope all along; this never did, which made Delete on a
    // routine identical to blockSkip below it.
    const series = !!draft.routine_id && draft.scope === 'series';
    const routine = series ? S.routines.find(x => x.id === draft.routine_id) : null;
    // Ask the question that matches what is about to happen. "Delete this?"
    // is honest about one block and misleading about every future one.
    const ok = await confirmSheet({
      title: t('common.delete'),
      message: series ? t('msg.confirmDeleteSeries') : t('msg.confirmDelete')
    });
    if (!ok) return;
    // What Undo would put back, taken before anything is dropped.
    let rows = [], uncovered = null;
    if (routine) {
      rows = [...snapshot('routines', [routine]),
        ...snapshot('events', mine('events').filter(e => e.routine_id === routine.id))];
    } else if (draft.kind === 'routine') {
      const r = S.routines.find(x => x.id === draft.routine_id);
      // Only the skip list goes back, so an edit made meanwhile survives.
      if (r) rows = [{ table: 'routines', row: { id: r.id, skip_dates: [...(r.skip_dates || [])] } }];
    } else if (draft.id) {
      rows = snapshot('events', [S.events.find(e => e.id === draft.id)]);
      // This block stands in for a routine on its day. Deleting only the block
      // uncovers the routine's own, so the thing just deleted comes back.
      const r = S.routines.find(x => x.id === draft.routine_id);
      if (r && !(r.skip_dates || []).includes(draft.day)) {
        uncovered = r;
        rows.push({ table: 'routines', row: { id: r.id, skip_dates: [...(r.skip_dates || [])] } });
      }
    }
    const canUndo = undoable(rows);
    // No branch below leaves a row pointing at an image from this editor
    // (a routine's own occurrence never has one), so closing deletes them -
    // except the event's own saved image while it can still be undone,
    // which offerUndo() deletes when the window closes.
    const ownImage = canUndo && draft.kind === 'event' ? draft.origImage : null;
    draft.saved = true;
    draft.kept = ownImage;
    // The confirmation is its own layer now, so it no longer closes this
    // editor on the way out. Close it deliberately instead of by accident.
    closeSheet();
    let images = ownImage ? [ownImage] : [];
    if (routine) {
      images = removeRoutineAndOverrides(routine.id, { deferImages: true });
    } else if (draft.kind === 'routine') {
      // "Just today" on a routine: still a skip, which is correct.
      const r = S.routines.find(x => x.id === draft.routine_id);
      if (r) save('routines', { id: r.id, skip_dates: [...(r.skip_dates || []), draft.day] });
    } else if (draft.id) {
      if (uncovered) save('routines', { id: uncovered.id, skip_dates: [...(uncovered.skip_dates || []), draft.day] }, { silent: true });
      remove('events', draft.id);
    }
    offerUndo({ rows: canUndo ? rows : [], images });
  },

  blockSkip: () => {
    const r = S.routines.find(x => x.id === draft.routine_id);
    if (r) save('routines', { id: r.id, skip_dates: [...(r.skip_dates || []), draft.day] });
    haptic('light');
    closeSheet();
  },

  // Reads the form live rather than the saved task, so suggestions reflect
  // what you're typing right now — change the estimate, get different slots.
  suggestWhen: () => {
    const f = readForm();
    const host = $('#sugList');
    if (!host) return;
    const picks = suggestTimes({
      title: (f.title || '').trim(),
      estMin: estimate(f.est_min),
      dueDate: f.due_date || null,
      categoryId: f.category_id || null
    });
    if (!picks.length) {
      host.innerHTML = `<p class="dim small" style="margin:8px 0 0">${esc(t('sug.none'))}</p>`;
      return;
    }
    host.innerHTML = `<div class="sug-list">${picks.map((p, i) => `
      <button type="button" class="sug-row tap" data-act="suggestPick"
        data-day="${p.day}" data-start="${p.start}" data-end="${p.end}">
        <span class="sug-main">
          <span class="sug-when">${esc(dateLabel(p.day, { weekday: 'short', month: 'short', day: 'numeric' }))} · ${esc(fmtTime(p.start, S.prefs.clock24))}</span>
          <span class="sug-why">${esc(p.why)}</span>
        </span>
        ${i === 0 ? `<span class="sug-best">${esc(t('sug.best'))}</span>` : ''}
      </button>`).join('')}</div>`;
    haptic('light');
  },

  // Accepting a suggestion books the time AND saves the task, so one tap
  // finishes the job instead of leaving a half-filled form behind.
  suggestPick: d => {
    const f = readForm();
    const title = (f.title || '').trim();
    if (!title) { toast(t('task.title'), 'warn'); return; }
    save('tasks', {
      id: draft.id, title,
      due_date: f.due_date || null,
      est_min: estimate(f.est_min),
      category_id: f.category_id || null,
      importance: Number(f.importance) || 5,
      urgency: Number(f.urgency) || 5,
      checklist: draft.checklist || [],
      notes: (f.notes || '').trim() || null
    });
    save('events', {
      title, day: d.day,
      start_min: Number(d.start), end_min: Number(d.end),
      category_id: f.category_id || null
    });
    awardPlanAhead(d.day);
    haptic('success');
    closeSheet();
    toast(t('sug.scheduled', {
      d: dateLabel(d.day, { weekday: 'short' }),
      t: fmtTime(Number(d.start), S.prefs.clock24)
    }), 'good');
    window.cadenceRerender();
  },

  taskSave: () => {
    const f = readForm();
    const title = (f.title || '').trim();
    if (!title) { toast(t('task.title'), 'warn'); return; }
    save('tasks', {
      id: draft.id, title,
      due_date: f.due_date || null,
      est_min: estimate(f.est_min),
      category_id: f.category_id || null,
      importance: Number(f.importance) || 5,
      urgency: Number(f.urgency) || 5,
      checklist: draft.checklist || [],
      notes: (f.notes || '').trim() || null
    });
    haptic('success');
    closeSheet();
    toast(t('msg.saved'), 'good');
  },

  chkAdd: () => {
    const input = $('#chkInput');
    const text = (input?.value || '').trim();
    if (!text) return;
    draft.checklist.push({ text, done: false });
    input.value = '';
    repaintChecklist();   // focus was on the add field or button, outside the list
    haptic('light');
  },
  chkToggle: d => {
    const i = Number(d.i);
    if (!draft.checklist[i]) return;
    draft.checklist[i].done = !draft.checklist[i].done;
    repaintChecklist(i);
    haptic('light');
  },
  chkRemove: d => {
    const i = Number(d.i);
    draft.checklist.splice(i, 1);
    repaintChecklist(i, 'chkRemove');
  },

  taskDelete: async () => {
    const ok = await confirmSheet({ title: t('common.delete'), message: t('msg.confirmDelete') });
    if (!ok) return;
    // The confirmation is its own layer now, so it no longer closes this
    // editor on the way out. Close it deliberately instead of by accident.
    closeSheet();
    const rows = snapshot('tasks', [S.tasks.find(x => x.id === draft.id)]);
    remove('tasks', draft.id);
    offerUndo({ rows: undoable(rows) ? rows : [] });
  },

  // Drop the task into the day's earliest slot that fits its estimate,
  // preferring the focus window. Tells you where it went.
  taskToCalendar: () => {
    const task = S.tasks.find(x => x.id === draft.id);
    if (!task) { toast(t('msg.somethingWrong'), 'warn'); return; }
    const need = task.est_min || 30;
    // Another day only when that is the day on screen. S.day keeps the last
    // one looked at, which the task list does not show.
    const day = S.route === 'today' && S.day > todayISO() ? S.day : todayISO();
    const start = firstSlot(day, need, { focus: true });
    if (start == null) { toast(t('task.noSlotToday'), 'warn'); return; }
    save('events', {
      title: task.title, day,
      start_min: start, end_min: Math.min(1440, start + need),
      category_id: task.category_id || null
    });
    awardPlanAhead(day);
    haptic('success');
    closeSheet();
    toast(t('sug.scheduled', { d: dateLabel(day, { weekday: 'short' }), t: fmtTime(start, S.prefs.clock24) }), 'good');
  },

  goalSave: () => {
    const f = readForm();
    const title = (f.title || '').trim();
    if (!title) { toast(t('goal.title'), 'warn'); return; }
    save('goals', {
      id: draft.id, title,
      area: (f.area || 'personal').trim(),
      horizon: f.horizon || 'year',
      target_date: f.target_date || null,
      why: (f.why || '').trim() || null
    });
    haptic('success');
    closeSheet();
    toast(t('msg.saved'), 'good');
  },

  goalDelete: async () => {
    const ok = await confirmSheet({ title: t('common.delete'), message: t('msg.confirmDelete') });
    if (!ok) return;
    // The confirmation is its own layer now, so it no longer closes this
    // editor on the way out. Close it deliberately instead of by accident.
    closeSheet();
    const rows = snapshot('goals', [S.goals.find(x => x.id === draft.id)]);
    remove('goals', draft.id);
    offerUndo({ rows: undoable(rows) ? rows : [] });
  },

  checkinSave: () => {
    const f = readForm();
    save('checkins', {
      goal_id: draft.goal_id, at: new Date().toISOString(),
      progress: Number(f.progress) || 0, note: (f.note || '').trim() || null
    });
    // Only goals without milestones use the manual progress field — for
    // milestone goals, goalProgress() always derives it from the checklist.
    if (!draft.hasMilestones) save('goals', { id: draft.goal_id, progress: Number(f.progress) || 0 });
    haptic('success');
    closeSheet();
  },

  catColor: (d, node) => {
    draft.color = d.value;
    pickOne(node, '.swatch');
  },

  catSave: () => {
    const f = readForm();
    const name = (f.name || '').trim();
    if (!name) { toast(t('block.title'), 'warn'); return; }
    save('categories', { id: draft.id, name, color: draft.color, ...(!draft.id && { sort: categories().length }) });
    haptic('success');
    closeSheet();
  },

  catDelete: async () => {
    const ok = await confirmSheet({ title: t('common.delete'), message: t('msg.confirmDelete') });
    if (!ok) return;
    // The confirmation is its own layer now, so it no longer closes this
    // editor on the way out. Close it deliberately instead of by accident.
    closeSheet();
    // It never said anything before; a category is the row whose loss
    // shows most (every block in it goes grey), so it gets Undo too.
    const rows = snapshot('categories', [S.categories.find(x => x.id === draft.id)]);
    remove('categories', draft.id);
    offerUndo({ rows: undoable(rows) ? rows : [] });
  },

  quickAddCommit: () => commitQuickAdd(),

  startFocusFor: d => {
    startTimer(Number(d.minutes) || 25, d.label || '');
    logActivity('focus-start', d.label || '', Number(d.minutes) || 25);
    closeSheet();
  }
};

registerActions(sheetActions);
