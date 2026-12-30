// Copy a day's or a week's blocks onto other days: a shift pattern, a
// timetable, a week that went well.
//
// Nothing already on a day is changed or removed, copying the same thing twice
// adds nothing the second time, and one Undo takes the whole copy back.
import { S, save, remove, notify, occurrencesOn, protectedClash, dayLoad, weekDays } from './state.js';
import { t, dateLabel } from './i18n.js';
import { esc, fmtTime, todayISO, addDays, fromISO, focusKey, moveFocus } from './util.js';
import { openSheet, closeSheet, registerActions, refocusByKey, haptic, toast, $ } from './ui.js';
import { awardPlanAhead } from './sheets.js';
import { offerUndo } from './undo.js';

const DAYS_SHOWN = 14, WEEKS_SHOWN = 4;

// ---------------------------------------------------------------- the rules

// What copying would do, without doing it. `pairs` is [{ occ, day }]: an
// occurrence and a day to put it on. Days gone by are left alone.
//   rows      the events to add
//   already   blocks the day has anyway: the same title and times, or a
//             routine that runs there by itself
//   refused   blocks that would land on protected time, as everywhere else
//   overlaps  how many of `rows` share time with something already there
export function planCopy(pairs) {
  const out = { rows: [], already: 0, refused: 0, overlaps: 0 };
  for (const { occ, day } of pairs) {
    if (day < todayISO()) continue;
    const there = occurrencesOn(day);
    const same = o => o.title === occ.title && o.start === occ.start && o.end === occ.end;
    const routine = occ.routine_id && S.routines.find(r => r.id === occ.routine_id);
    const own = routine && there.find(o => o.routine_id === routine.id);
    if (there.some(same) || (own && (occ.kind === 'routine' || own.kind === 'event'))) { out.already++; continue; }
    // A changed copy of a routine takes the place of the routine's own block
    // that day. Without routine_id both would be drawn.
    if (!occ.protected && protectedClash(day, occ.start, occ.end, own?.key)) { out.refused++; continue; }
    if (there.some(o => o !== own && o.start < occ.end && occ.start < o.end)) out.overlaps++;
    // No image: two blocks sharing one file lose it when either is deleted.
    out.rows.push({
      title: occ.title, day, start_min: occ.start, end_min: occ.end, category_id: occ.category_id,
      goal_id: occ.goal_id, protected: occ.protected, notes: occ.notes, routine_id: own ? routine.id : null
    });
  }
  return out;
}

// A week's routines run every week by themselves; only the rest is copied.
const oneOffs = day => occurrencesOn(day).filter(o => o.kind === 'event');

// ---------------------------------------------------------------- the button

// Beside a day's or a week's heading, when there is something to copy.
export function copyButton(kind, day) {
  const week = kind === 'week';
  if (!(week ? weekOf(day).some(d => oneOffs(d).length) : occurrencesOn(day).length)) return '';
  return `<button type="button" class="btn ghost sm copy-btn" data-act="openCopy" data-kind="${kind}" data-day="${day}"
    aria-label="${esc(t('copy.go'))}: ${esc(week ? weekLabel(day) : dateLabel(day))}">${esc(t('copy.go'))}</button>`;
}

const weekOf = first => Array.from({ length: 7 }, (_, i) => addDays(first, i));
const short = day => dateLabel(day, { month: 'short', day: 'numeric' });
const weekLabel = first => `${short(first)} – ${short(addDays(first, 6))}`;

// ---------------------------------------------------------------- the sheet

let session = null;   // { week, from, picked: Set of days, off: Set of block keys, page }

const daysFrom = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 86400000);
const firstShown = () => session.week
  ? addDays(weekDays(0)[0], session.page * WEEKS_SHOWN * 7)
  : addDays(todayISO(), session.page * DAYS_SHOWN);

function pairs() {
  const { week, from, picked, off } = session;
  const days = [...picked].sort();
  if (week) return days.flatMap(first => weekOf(from).flatMap((d, i) =>
    oneOffs(d).map(occ => ({ occ, day: addDays(first, i) }))));
  const chosen = occurrencesOn(from).filter(o => !off.has(o.key));
  return days.flatMap(day => chosen.map(occ => ({ occ, day })));
}

function dayGrid() {
  const start = firstShown();
  return `<div class="copy-days">${Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(start, i)).map(d => {
    const on = session.picked.has(d), load = dayLoad(d);
    return `<button type="button" class="daychip copy-day tap${on ? ' on' : ''}" aria-pressed="${on}" data-act="copyPick" data-day="${d}"
      aria-label="${esc(dateLabel(d))}"${d === session.from ? ' disabled' : ''}>
      <span class="dc-dow">${esc(dateLabel(d, { weekday: 'short' }))}</span>
      <span class="dc-num">${Number(d.slice(8))}</span>
      <span class="dc-dot" style="opacity:${load ? Math.min(1, load / 480) : 0}"></span>
    </button>`;
  }).join('')}</div>`;
}

function weekList() {
  const start = firstShown();
  return `<div class="copy-weeks">${Array.from({ length: WEEKS_SHOWN }, (_, i) => addDays(start, i * 7)).map(d => {
    const on = session.picked.has(d);
    return `<button type="button" class="copy-week tap${on ? ' on' : ''}" aria-pressed="${on}" data-act="copyPick" data-day="${d}"
      ${d === session.from ? 'disabled' : ''}>${esc(weekLabel(d))}</button>`;
  }).join('')}</div>`;
}

function body() {
  const { week, from, off, page } = session;
  const last = addDays(firstShown(), (week ? WEEKS_SHOWN * 7 : DAYS_SHOWN) - 1);
  return `
    ${week ? '' : `<div class="section-head"><h3 class="eyebrow">${esc(t('copy.what'))}</h3></div>
      <div class="wrap-blocks">${occurrencesOn(from).map(o => {
        const on = !off.has(o.key);
        return `<button type="button" class="trow-mini wrap-tick tap" aria-pressed="${on}" data-act="copyBlock" data-key="${esc(o.key)}">
          <span class="task-check${on ? ' on' : ''}"></span><span class="ttitle-mini">${esc(o.title)}</span>
          <span class="dim small mono">${esc(fmtTime(o.start, S.prefs.clock24))}</span></button>`;
      }).join('')}</div>`}
    <div class="section-head"><h3 class="eyebrow">${esc(t(week ? 'copy.toWeeks' : 'copy.toDays'))}</h3></div>
    <div class="cal-nav copy-nav">
      <button type="button" class="icon-btn" data-act="copyPage" data-dir="-1" aria-label="${esc(t('copy.earlier'))}"${page ? '' : ' disabled'}>‹</button>
      <span class="small dim">${esc(short(firstShown()))} – ${esc(short(last))}</span>
      <button type="button" class="icon-btn" data-act="copyPage" data-dir="1" aria-label="${esc(t('copy.later'))}">›</button>
    </div>
    ${week ? weekList() : dayGrid()}`;
}

// What pressing Copy will do, said beside the button. Outside the part that is
// drawn again on every tap, so that a screen reader keeps hearing it.
function outcome() {
  if (!session.picked.size) return t('copy.pick');
  const list = pairs(), plan = planCopy(list);
  return [
    t('copy.adds', { n: plan.rows.length }),
    plan.already && t('copy.already', { n: plan.already }),
    plan.refused && t('copy.refused', { n: plan.refused }),
    plan.overlaps && t('copy.overlaps', { n: plan.overlaps }),
    list.some(x => x.occ.image_path) && t('copy.noImages')
  ].filter(Boolean).join(' · ');
}

export function openCopy({ kind, day }) {
  const week = kind === 'week';
  const ahead = week ? daysFrom(weekDays(0)[0], day) + 7 : daysFrom(todayISO(), day) + 1;
  session = { week, from: day, picked: new Set(), off: new Set(),
    page: Math.max(0, Math.floor(ahead / (week ? WEEKS_SHOWN * 7 : DAYS_SHOWN))) };
  openSheet({
    title: t(week ? 'copy.week' : 'copy.day'),
    body: `<div class="sheet-sub">${esc(week ? weekLabel(day) : dateLabel(day))}</div>
      ${week ? `<p class="field-hint">${esc(t('copy.routines'))}</p>` : ''}
      <div id="copyBody">${body()}</div>`,
    footer: `<div class="copy-foot"><p class="small" id="copySay" aria-live="polite">${esc(outcome())}</p>
      <button class="btn primary" data-act="copyGo">${esc(t('copy.go'))}</button></div>`
  });
}

function repaint(node) {
  const host = $('#copyBody');
  if (!host) return;
  const key = focusKey(node);
  host.innerHTML = body();
  // "Earlier" switches itself off on the first page.
  if (!refocusByKey(key, host)) moveFocus($('#copyBody [data-act=copyPage][data-dir="1"]'));
  $('#copySay').textContent = outcome();
}

const flip = (set, x) => { if (!set.delete(x)) set.add(x); };

registerActions({
  openCopy: d => { haptic('light'); openCopy(d); },
  copyBlock: (d, node) => { flip(session.off, d.key); haptic('light'); repaint(node); },
  copyPick: (d, node) => { flip(session.picked, d.day); haptic('light'); repaint(node); },
  copyPage: (d, node) => { session.page = Math.max(0, session.page + Number(d.dir)); repaint(node); },
  copyGo: () => {
    if (!session.picked.size) { toast(t('copy.pick'), 'warn'); return; }
    // Worked out again here: a sync may have changed a day since it was drawn.
    const { rows } = planCopy(pairs());
    if (!rows.length) { toast(outcome(), 'warn'); return; }
    const ids = rows.map(row => save('events', row, { silent: true }).id);
    [...new Set(rows.map(r => r.day))].forEach(awardPlanAhead);
    notify('save:events');
    haptic('success');
    closeSheet();
    offerUndo({ message: t('copy.done', { n: ids.length }), undone: t('copy.undone'),
      undo: () => ids.forEach(id => remove('events', id)) });
  }
});
