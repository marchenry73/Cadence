// Goals — quarter/year/life horizons, milestone progress, and check-ins that
// keep a goal from going stale and silently dying.
import { S, mine, goalMilestones, goalCheckins, goalProgress, goalStale, goalHours, weekDays, save, remove, justTouched } from './state.js';
import { t, EN, dateLabel } from './i18n.js';
import { esc, fmtDur } from './util.js';
import { openGoalSheet, openCheckinSheet } from './sheets.js';
import { openInterestSheet } from './onboarding.js';
import { openSheet, closeSheet, registerActions, haptic, toast, confirmSheet, readForm, field, $, revealFound } from './ui.js';

const HORIZONS = ['quarter', 'year', 'life'];

// A goal from the suggestions stores its interest's code; a typed one, text.
const areaLabel = area => EN['onb.i.' + area] ? t('onb.i.' + area) : area;

function goalCard(g) {
  const pct = goalProgress(g);
  const ms = goalMilestones(g.id);
  const stale = goalStale(g);
  const next = ms.find(m => !m.done_at);
  return `<div class="goal-card${justTouched('goals', g.id) ? ' is-found' : ''}">
    <button class="goal-card-head tap" data-act="editGoal" data-id="${g.id}">
      <div class="goal-title">${esc(g.title)}</div>
      <div class="goal-area">${esc(areaLabel(g.area))}${g.target_date ? ' · ' + esc(dateLabel(g.target_date, { month: 'short', day: 'numeric', year: 'numeric' })) : ''}</div>
    </button>
    <div class="goal-bar"><div class="goal-bar-fill" style="width:${pct}%"></div></div>
    <div class="goal-row">
      <span class="mono">${pct}%</span>
      <span class="mono dim">${esc(t('goal.thisWeek', { t: fmtDur(goalHours(g.id, weekDays(0))) }))}</span>
      ${stale ? `<span class="warn-text">${esc(t('goal.stale'))}</span>` : ''}
    </div>
    ${next ? `<button class="goal-next tap" data-act="toggleMilestone" data-id="${next.id}">
      <span class="ms-check"></span>${esc(t('goal.nextStep'))}: ${esc(next.title)}</button>` : ''}
    ${ms.length ? `<div class="ms-list">${ms.map(m => `
      <button class="ms-row tap" aria-pressed="${!!m.done_at}" data-act="toggleMilestone" data-id="${m.id}">
        <span class="ms-check${m.done_at ? ' on' : ''}" aria-hidden="true"></span>
        <span class="${m.done_at ? 'strike' : ''}">${esc(m.title)}</span>
      </button>`).join('')}</div>` : ''}
    <div class="btn-row">
      <button class="btn ghost sm" data-act="addMilestone" data-id="${g.id}">${esc(t('goal.addMilestone'))}</button>
      <button class="btn ghost sm" data-act="addCheckin" data-id="${g.id}">${esc(t('goal.addCheckin'))}</button>
    </div>
  </div>`;
}

export default {
  id: 'goals',
  render() {
    const goals = mine('goals');
    return `<div class="pad">
      <div class="btn-row" style="margin-bottom:12px">
        <button class="btn ghost sm" data-act="openIdeas">💡 ${esc(t('goal.showIdeas'))}</button>
      </div>
      <div class="segmented">
        <button class="seg-item${S.goalArea === 'all' ? ' on' : ''}" aria-pressed="${S.goalArea === 'all'}" data-act="goalArea" data-a="all">${esc(t('common.all'))}</button>
        ${HORIZONS.map(h => `<button class="seg-item${S.goalArea === h ? ' on' : ''}" aria-pressed="${S.goalArea === h}" data-act="goalArea" data-a="${h}">${esc(t('goal.h.' + h))}</button>`).join('')}
      </div>
      ${goals.filter(g => S.goalArea === 'all' || g.horizon === S.goalArea).length
        ? `<div class="goal-grid">${goals.filter(g => S.goalArea === 'all' || g.horizon === S.goalArea).map(goalCard).join('')}</div>`
        : `<div class="empty-state big">
            <div class="empty-glyph">🎯</div>
            <b>${esc(t('goal.empty'))}</b><br>
            <span class="dim">${esc(t('goal.emptyBody'))}</span>
            <div class="btn-row" style="justify-content:center;margin-top:16px">
              <button class="btn primary sm" data-act="openIdeas">💡 ${esc(t('goal.showIdeas'))}</button>
            </div>
          </div>`}
    </div>`;
  },

  // Arriving from search, put the card it found on screen. The Tasks view
  // got this when the highlight was added and Goals did not, so a found
  // goal could be marked while sitting below the fold - highlighted where
  // nobody could see it.
  onMount(root) {
    revealFound(root);
  }
};

registerActions({
  goalArea: d => { S.goalArea = d.a; window.cadenceRerender(); },
  openIdeas: () => openInterestSheet(false),
  editGoal: d => openGoalSheet(d.id),
  addCheckin: d => openCheckinSheet(d.id),
  addMilestone: d => {
    openSheet({
      title: t('goal.addMilestone'),
      body: `${field(t('block.title'), `<input class="input" name="title" autocomplete="off" placeholder="${esc(t('goal.nextStep'))}">`)}
        <p class="dim small">${esc(t('goal.milestoneHint'))}</p>`,
      footer: `<button class="btn ghost" data-act="sheetClose">${esc(t('common.cancel'))}</button>
               <button class="btn primary" data-act="milestoneSave" data-goal="${d.id}">${esc(t('common.save'))}</button>`,
      onMount: root => { setTimeout(() => $('input[name=title]', root)?.focus(), 120); }
    });
  },
  milestoneSave: d => {
    const title = (readForm().title || '').trim();
    if (!title) { toast(t('block.title'), 'warn'); return; }
    // Next after the goal's last step. This was Date.now() (about 1.7e12),
    // which a 32-bit integer column cannot hold.
    const sort = Math.max(-1, ...goalMilestones(d.goal).map(m => m.sort ?? -1)) + 1;
    save('milestones', { goal_id: d.goal, title, sort });
    haptic('success');
    closeSheet();
    toast(t('msg.saved'), 'good');
  },
  toggleMilestone: d => {
    const m = S.milestones.find(x => x.id === d.id);
    if (!m) return;
    save('milestones', { id: m.id, done_at: m.done_at ? null : new Date().toISOString() });
    haptic(m.done_at ? 'light' : 'success');
  }
});
