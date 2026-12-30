// Tasks — swipe right to complete, swipe left to schedule. Sorted by the
// importance/urgency score so the top of the list is always the right thing
// to do next, not just the oldest thing.
import { S, mine, openTasks, overdueTasks, taskScore, catById, save, remove, justTouched } from './state.js';
import { firstSlot } from './suggest.js';
import { t, dateLabel } from './i18n.js';
import { esc, fmtDur, todayISO } from './util.js';
import { openTaskSheet } from './sheets.js';
import { registerActions, haptic, toast, installRowSwipes, revealFound } from './ui.js';

// Fill today's free time with the tasks that matter most: highest
// importance/urgency score first, each dropped into the earliest slot left
// today that holds its estimate. Slots are worked out again after every
// placement, so nothing double-books. Returns null when every open task is
// already on the calendar: a second tap used to add them all again. A block
// does not know its task, so that is told by the title.
function placeTasksInGaps() {
  const today = todayISO();
  const booked = new Set(mine('events').filter(e => e.day >= today).map(e => e.title));
  const list = openTasks().filter(x => !booked.has(x.title)).sort((a, b) => taskScore(b) - taskScore(a));
  if (!list.length) return null;
  let placed = 0;
  for (const task of list) {
    const need = task.est_min || 30;
    const start = firstSlot(today, need);
    if (start == null) continue;             // a shorter one may still fit
    save('events', {
      title: task.title, day: today,
      start_min: start, end_min: start + need,
      category_id: task.category_id || null
    });
    placed++;
  }
  return placed;
}

function row(task) {
  const cat = catById(task.category_id);
  const steps = Array.isArray(task.checklist) ? task.checklist : [];
  const overdue = task.due_date && task.due_date < todayISO() && !task.done_at;
  return `<div class="swipe-row${justTouched('tasks', task.id) ? ' is-found' : ''}" data-swipe data-swipe-right="taskComplete" data-id="${task.id}">
    <div class="swipe-under left"><span>✓ ${esc(t('common.done'))}</span></div>
    <div class="task-line">
      <button class="task-check${task.done_at ? ' on' : ''}" data-act="toggleTask" data-id="${task.id}"
        aria-pressed="${task.done_at ? 'true' : 'false'}"
        aria-label="${esc(task.done_at ? t('task.markNotDone') : t('task.markDone'))}: ${esc(task.title)}"></button>
      <button class="task-row tap" data-act="editTask" data-id="${task.id}">
      <span class="task-main">
        <span class="task-title${task.done_at ? ' strike' : ''}">${esc(task.title)}</span>
        <span class="task-meta">
          ${cat ? `<i class="dot" style="background:${cat.color}"></i>${esc(cat.name)}` : ''}
          ${task.due_date ? `<span class="${overdue ? 'danger-text' : ''}">${esc(dateLabel(task.due_date, { month: 'short', day: 'numeric' }))}</span>` : ''}
          <span>${esc(fmtDur(task.est_min || 30))}</span>
          ${steps.length ? `<span class="mono">${steps.filter(s => s.done).length}/${steps.length}</span>` : ''}
        </span>
      </span>
      </button>
    </div>
  </div>`;
}

export default {
  id: 'tasks',
  render() {
    const overdue = overdueTasks();
    const open = openTasks().filter(t => !overdue.includes(t)).sort((a, b) => taskScore(b) - taskScore(a));
    const doneAll = mine('tasks').filter(t => t.done_at).sort((a, b) => (b.done_at || '').localeCompare(a.done_at || ''));
    // The cap keeps this list browsable. It must not hide the one row the
    // user explicitly searched for: search switches the filter to "done",
    // and finishing thirty-one things used to make the thirty-first
    // unfindable — right filter, no row, nothing to scroll to.
    const done = doneAll.slice(0, 30);
    const wanted = doneAll.find(t => justTouched('tasks', t.id));
    if (wanted && !done.includes(wanted)) done.unshift(wanted);

    return `<div class="pad">
      <div class="segmented">
        ${['open', 'done'].map(f => `<button class="seg-item${S.taskFilter === f ? ' on' : ''}" aria-pressed="${S.taskFilter === f}"
          data-act="taskFilter" data-f="${f}">${esc(t('task.' + f))}</button>`).join('')}
      </div>
      ${S.taskFilter === 'open' ? `
        <div class="btn-row" style="margin-bottom:4px">
          <button class="btn ghost sm" data-act="autoSchedule">⚡ ${esc(t('task.fillToday'))}</button>
        </div>
        ${overdue.length ? `<div class="section-head"><span class="eyebrow danger-text">${esc(t('task.overdue'))}</span></div>
          <div class="list">${overdue.map(row).join('')}</div>` : ''}
        <div class="section-head"><span class="eyebrow">${esc(t('task.open'))}</span></div>
        ${open.length ? `<div class="list">${open.map(row).join('')}</div>`
          : `<div class="empty-state big">
              <div class="empty-glyph">✅</div>
              <b>${esc(t('task.nothingOpen'))}</b><br>
              <span class="dim">${esc(t('task.nothingOpenBody', { ex: `“${t('today.nlEg2')}”` }))}</span>
            </div>`}
      ` : `<div class="list">${done.length ? done.map(row).join('') : `<div class="empty-state">${esc(t('task.empty'))}</div>`}</div>`}
    </div>`;
  },
  onMount(root) {
    installRowSwipes(root);
    // Arriving from search: put the row it found on screen, and let the
    // mark clear itself even when reduced motion means it cannot fade.
    revealFound(root);
  }
};

registerActions({
  taskFilter: d => { S.taskFilter = d.f; window.cadenceRerender(); },
  editTask: d => openTaskSheet(d.id),
  toggleTask: (d, node, ev) => {
    ev.stopPropagation();
    const task = S.tasks.find(x => x.id === d.id);
    if (!task) return;
    haptic('success');
    save('tasks', { id: task.id, done_at: task.done_at ? null : new Date().toISOString() });
  },
  taskComplete: d => {
    const task = S.tasks.find(x => x.id === d.id);
    if (task && !task.done_at) save('tasks', { id: task.id, done_at: new Date().toISOString() });
  },
  taskSchedule: d => openTaskSheet(d.id),
  autoSchedule: () => {
    const n = placeTasksInGaps();
    haptic(n ? 'success' : 'warn');
    toast(n ? t('task.placed', { n }) : t(n === null ? 'task.allPlaced' : 'task.noSlotToday'), n ? 'good' : 'warn');
    window.cadenceRerender();
  }
});
