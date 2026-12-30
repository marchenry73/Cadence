// Wrap up the day: what got done, a tick for the blocks nobody confirmed, and
// one tap for each unfinished task: done, tomorrow, or off the calendar.
//
// Every tap is saved at once and tapping it again takes it back, so closing
// the sheet halfway loses nothing and there is no list of pending changes.
import { S, save, mine, notify, openTasks, occurrencesOn, isBlockDone, markBlockDone, unmarkBlockDone } from './state.js';
import { t } from './i18n.js';
import { esc, fmtTime, fmtDur, todayISO, addDays, minutesNow, localDay, clamp, focusKey, focusLost, moveFocus } from './util.js';
import { openSheet, closeSheet, registerActions, refocusByKey, haptic, toast, $ } from './ui.js';

const DONE_SHOWN = 8;

// ---------------------------------------------------------------- the day

// The evening starts when the focus hours end, kept between 15:00 and 20:00.
// Focus hours that run past midnight say nothing about it, so 20:00.
export const eveningFrom = () => S.prefs.focus_end > S.prefs.focus_start
  ? clamp(S.prefs.focus_end, 15 * 60, 20 * 60) : 20 * 60;

// Tasks that were for this day or an earlier one. One without a date was
// never promised to today, so it is not asked about.
const unfinished = day => openTasks().filter(x => x.due_date && x.due_date <= day)
  .sort((a, b) => a.due_date.localeCompare(b.due_date));

const over = (o, day) => day < todayISO() || o.end <= minutesNow();
const unticked = day => occurrencesOn(day).filter(o => over(o, day) && !isBlockDone(o, day));

function finished(day) {
  const focus = mine('activity').filter(a => a.kind === 'focus' && localDay(a.at) === day);
  return {
    titles: [
      ...occurrencesOn(day).filter(o => isBlockDone(o, day)).map(o => o.title),
      ...mine('tasks').filter(x => localDay(x.done_at) === day).map(x => x.title)
    ],
    focus: focus.reduce((a, x) => a + (x.minutes || 0), 0)
  };
}

// Closed days are remembered on this device only: it hides a card, nothing
// else reads it. A guest's stays in memory, like everything of theirs.
const CLOSED_KEY = 'cadence.dayClosed';
let closed = '';
const stamp = day => `${S.user?.id}|${day}`;
const isClosed = day => {
  if (closed === stamp(day)) return true;
  try { return !S.guest && localStorage.getItem(CLOSED_KEY) === stamp(day); } catch { return false; }
};
function setClosed(day) {
  closed = stamp(day);
  try { if (!S.guest) localStorage.setItem(CLOSED_KEY, closed); } catch { /* storage off */ }
}

// The card on Today. Only in the evening, only until the day is closed, and
// not on a day with nothing to show or sort out.
export function wrapCard() {
  const day = todayISO();
  if (minutesNow() < eveningFrom() || isClosed(day)) return '';
  const left = unfinished(day).length + unticked(day).length;
  const did = finished(day);
  if (!left && !did.titles.length && !did.focus) return '';
  return `<button class="wrap-card tap" data-act="openWrapUp">
    <span class="wrap-moon" aria-hidden="true">🌙</span>
    <span class="wrap-card-main">
      <b>${esc(t('wrap.title'))}</b>
      <span class="dim small">${esc(left ? t('wrap.left', { n: left }) : t('wrap.clear'))}</span>
    </span>
  </button>`;
}

// ---------------------------------------------------------------- the sheet

// What the sheet opened with. The rows stay put while they are being sorted:
// a task that left the list on being tapped could not be tapped back.
let session = null;

const pickOf = task => task.done_at ? 'done'
  : task.due_date === addDays(session.day, 1) ? 'tomorrow'
  : !task.due_date ? 'later' : '';

const tasksNow = () => session.tasks
  .map(({ id, due }) => ({ task: mine('tasks').find(x => x.id === id), due }))
  .filter(x => x.task);   // deleted on another device meanwhile

function choose({ task, due }, pick) {
  save('tasks', {
    id: task.id,
    due_date: pick === 'tomorrow' ? addDays(session.day, 1) : pick === 'later' ? null : due,
    done_at: pick === 'done' ? new Date().toISOString() : null
  }, { silent: true });
}

const pickButton = (task, now, pick, label) =>
  `<button type="button" class="wrap-pick tap${now === pick ? ' on' : ''}" aria-pressed="${now === pick}"
    data-act="wrapTask" data-id="${task.id}" data-pick="${pick}" aria-label="${esc(label)}: ${esc(task.title)}">${esc(label)}</button>`;

function taskRow({ task, due }) {
  const now = pickOf(task);
  return `<div class="wrap-row">
    <div class="wrap-name">${esc(task.title)}${due < session.day ? ` <span class="danger-text small">${esc(t('task.overdue'))}</span>` : ''}</div>
    <div class="wrap-picks" role="group" aria-label="${esc(task.title)}">
      ${pickButton(task, now, 'done', t('common.done'))}
      ${pickButton(task, now, 'tomorrow', t('app.tomorrow'))}
      ${pickButton(task, now, 'later', t('wrap.noDate'))}
    </div>
  </div>`;
}

const head = (text, extra = '') =>
  `<div class="section-head"><h3 class="eyebrow">${esc(text)}</h3>${extra ? `<span class="dim small mono">${esc(extra)}</span>` : ''}</div>`;

function body() {
  const { day, did } = session;
  const blocks = occurrencesOn(day).filter(o => session.blocks.includes(o.key));
  const tasks = tasksNow();
  const waiting = tasks.filter(x => !pickOf(x.task)).length;
  const more = did.titles.length - DONE_SHOWN;

  const next = addDays(day, 1);
  const plan = occurrencesOn(next);
  const due = openTasks().filter(x => x.due_date === next);
  const ahead = [
    plan.length && t('wrap.nextBlocks', { n: plan.length, time: fmtTime(plan[0].start, S.prefs.clock24) }),
    due.length && t('wrap.nextTasks', { n: due.length, t: fmtDur(due.reduce((a, x) => a + (x.est_min || 30), 0)) })
  ].filter(Boolean);

  return `
    ${did.titles.length || did.focus ? `${head(t('wrap.did'), did.focus ? `${t('timer.focus')} ${fmtDur(did.focus)}` : '')}
      ${did.titles.length ? `<ul class="wrap-did">${did.titles.slice(0, DONE_SHOWN).map(x => `<li>${esc(x)}</li>`).join('')}
        ${more > 0 ? `<li class="dim">+${more}</li>` : ''}</ul>` : ''}` : ''}
    ${blocks.length ? `${head(t('wrap.happened'))}
      <div class="wrap-blocks">${blocks.map(o => {
        const on = isBlockDone(o, day);
        return `<button type="button" class="trow-mini wrap-tick tap" aria-pressed="${on}" data-act="wrapBlock" data-key="${esc(o.key)}">
          <span class="task-check${on ? ' on' : ''}"></span><span class="ttitle-mini">${esc(o.title)}</span>
          <span class="dim small mono">${esc(fmtTime(o.start, S.prefs.clock24))}</span></button>`;
      }).join('')}</div>` : ''}
    ${tasks.length ? `${head(t('wrap.unfinished'))}
      ${tasks.map(taskRow).join('')}
      <p class="field-hint">${esc(t('wrap.noDateHint'))}</p>
      ${waiting > 1 ? `<div class="btn-row">
        <button type="button" class="btn ghost sm wrap-all" data-act="wrapRest" data-pick="tomorrow">${esc(t('wrap.restTomorrow'))}</button>
        <button type="button" class="btn ghost sm wrap-all" data-act="wrapRest" data-pick="later">${esc(t('wrap.restNoDate'))}</button>
      </div>` : ''}` : ''}
    ${!blocks.length && !tasks.length ? `<p class="dim">${esc(t('wrap.clear'))}</p>` : ''}
    ${head(t('app.tomorrow'))}
    <p class="wrap-next">${esc(ahead.length ? ahead.join(' · ') : t('wrap.nextEmpty'))}</p>`;
}

export function openWrapUp() {
  const day = todayISO();
  session = {
    day, did: finished(day),
    blocks: unticked(day).map(o => o.key),
    tasks: unfinished(day).map(x => ({ id: x.id, due: x.due_date }))
  };
  openSheet({
    title: t('wrap.title'),
    body: `<div id="wrapBody">${body()}</div>`,
    footer: `<button class="btn primary" data-act="wrapClose">${esc(t('wrap.close'))}</button>`
  });
}

// Draw it again after a tap, with focus back on the button that was pressed,
// or on the way out when that button has gone ("the rest", once there is none).
function repaint(node) {
  const host = $('#wrapBody');
  if (!host) return;
  const key = focusKey(node);
  host.innerHTML = body();
  if (!refocusByKey(key, host)) moveFocus($('#sheet [data-act=wrapClose]'));
}

registerActions({
  openWrapUp: () => openWrapUp(),
  wrapBlock: (d, node) => {
    const occ = occurrencesOn(session.day).find(o => o.key === d.key);
    if (!occ) return;
    if (isBlockDone(occ, session.day)) unmarkBlockDone(occ, session.day);
    else markBlockDone(occ, session.day);
    haptic('light');
    repaint(node);
  },
  wrapTask: (d, node) => {
    const row = tasksNow().find(x => x.task.id === d.id);
    if (!row) return;
    choose(row, pickOf(row.task) === d.pick ? '' : d.pick);
    notify('save:tasks');
    haptic('light');
    repaint(node);
  },
  wrapRest: (d, node) => {
    tasksNow().filter(x => !pickOf(x.task)).forEach(x => choose(x, d.pick));
    notify('save:tasks');
    haptic('success');
    repaint(node);
  },
  wrapClose: () => {
    setClosed(session.day);
    haptic('success');
    closeSheet();
    window.cadenceRerender();
    // The card that opened this is gone now, so focus has nowhere to return.
    if (focusLost()) moveFocus($('#routeTitle'));
    toast(t('wrap.closed'), 'good');
  }
});
