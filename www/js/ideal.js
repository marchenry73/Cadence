// Current self vs ideal self.
// The ideal self is defined once: who you want to be, how many hours a week
// each area deserves, and when in the day it belongs. Everything after that
// is measured against it — the app never guesses what "better" means for you.
import { S, savePrefs, categories, catById, categoryTotals, occurrencesOn, isBlockDone, mine } from './state.js';
import { esc, fmtDur, todayISO, localDay } from './util.js';
import { t } from './i18n.js';
import { openSheet, closeSheet, readForm, toast, haptic, field, $, pickOne } from './ui.js';

// Labels come from t('ideal.part.' + key).
export const PARTS = ['morning', 'afternoon', 'evening', 'any'];
const partOf = min => min < 12 * 60 ? 'morning' : min < 17 * 60 ? 'afternoon' : 'evening';

export function ideal() {
  return {
    statement: S.prefs.ideal_statement || '',
    areas: Array.isArray(S.prefs.ideal_areas) ? S.prefs.ideal_areas : [],
    setAt: S.prefs.ideal_set_at || null
  };
}

export const idealIsSet = () => !!ideal().setAt && ideal().areas.length > 0;

export function saveIdeal({ statement, areas }) {
  savePrefs({
    ideal_statement: statement ?? S.prefs.ideal_statement ?? '',
    ideal_areas: areas ?? S.prefs.ideal_areas ?? [],
    ideal_set_at: S.prefs.ideal_set_at || new Date().toISOString()
  });
}

// ------------------------------------------------------------- measurement

const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);

// Six honest measures, each 0–100, blended into one score. The weights say
// what this app believes: keeping your word matters most, then whether the
// time went to what you said you cared about.
// Translation KEYS, not labels. Resolving t() in a module-level const runs
// it before any pack has loaded and freezes all six at English for every
// language - the same way the tab bar was frozen. efficiency() resolves
// them instead, and that runs per render.
const WEIGHTS = [
  ['kept', 'rev.planKept', .25],
  ['goal', 'eff.goalTime', .20],
  ['shape', 'eff.shape', .20],
  ['deep', 'eff.deep', .15],
  ['ontime', 'eff.ontime', .10],
  ['accounted', 'eff.accounted', .10]
];

export function efficiency(days) {
  const { planned, actual } = categoryTotals(days);
  const totalPlanned = Object.values(planned).reduce((a, b) => a + b, 0);
  const totalActual = Object.values(actual).reduce((a, b) => a + b, 0);

  let goalMin = 0, doneMin = 0, inPlace = 0, placed = 0, onDay = 0, confirmed = 0;
  const areaMap = new Map(ideal().areas.map(a => [a.category_id, a]));
  const wantsPart = ideal().areas.some(a => a.part && a.part !== 'any');

  days.forEach(day => occurrencesOn(day).forEach(o => {
    if (!isBlockDone(o, day)) return;
    const mins = o.end - o.start;
    doneMin += mins;
    if (o.goal_id) goalMin += mins;
    const want = areaMap.get(o.category_id);
    if (want && want.part && want.part !== 'any') {
      placed += mins;
      if (partOf(o.start) === want.part) inPlace += mins;
    }
    confirmed++;
    const row = S.activity.find(a => a.user_id === S.user?.id && a.kind === 'block-done'
      && String(a.detail || '').startsWith(`${day}|${o.key}|`));
    if (row && localDay(row.at) === day) onDay++;
  }));

  const focusMin = S.activity
    .filter(a => a.user_id === S.user?.id && a.kind === 'focus' && days.includes(localDay(a.at)))
    .reduce((a, b) => a + (b.minutes || 0), 0);

  const targetWeek = ideal().areas.reduce((a, b) => a + (Number(b.hours) || 0), 0) * 60;
  const wakingWeek = 16 * 60 * days.length;

  const parts = {
    kept: pct(totalActual, totalPlanned),
    goal: pct(goalMin, doneMin),
    // "Any" is no preference, so it cannot be missed: neutral unless some area
    // actually names a part of the day. A stated preference with nothing done
    // in it yet is a genuine 0.
    shape: placed ? pct(inPlace, placed) : (wantsPart ? 0 : 50),
    deep: pct(focusMin, 5 * 25 * (days.length / 7)),
    ontime: confirmed ? pct(onDay, confirmed) : 0,
    accounted: pct(totalPlanned, Math.max(targetWeek || 0, wakingWeek * 0.35))
  };

  const score = Math.round(WEIGHTS.reduce((a, [k, , w]) => a + parts[k] * w, 0));

  // Where you are against who you said you want to be.
  const areas = ideal().areas.map(a => {
    const target = (Number(a.hours) || 0) * 60;
    const got = actual[a.category_id] || 0;
    return {
      category_id: a.category_id,
      name: catById(a.category_id)?.name || t('eff.area'),
      color: catById(a.category_id)?.color || 'var(--accent)',
      identity: a.identity || '',
      part: a.part || 'any',
      target, actual: got, pct: pct(got, target)
    };
  }).sort((x, y) => y.target - x.target);

  // Resolved here, at render, rather than at import.
  const labels = WEIGHTS.map(([k, key, w]) => [k, t(key), w]);
  return { score, parts, labels, areas, totalPlanned, totalActual, goalMin, focusMin };
}

// An encouraging coach, not a scoreboard: one line, always with a next move.
export function coachLine(e) {
  const gap = e.areas.filter(a => a.target && a.pct < 60).sort((a, b) => a.pct - b.pct)[0];
  const win = e.areas.filter(a => a.target && a.pct >= 90)[0];
  // Whole sentences per branch, not fragments glued together. esc() stays
  // on every name: t() does not escape and these land in innerHTML.
  if (!e.totalPlanned) return t('eff.coachNone');
  if (e.score >= 85) return win ? t('eff.coachGreatWin', { cat: esc(win.name) }) : t('eff.coachGreat');
  if (e.score >= 65) return gap ? t('eff.coachSolidGap', { cat: esc(gap.name), pct: gap.pct }) : t('eff.coachSolid');
  if (e.score >= 40) return gap ? t('eff.coachProgressGap', { cat: esc(gap.name) }) : t('eff.coachProgress');
  return t('eff.coachRough');
}

// ------------------------------------------------------------------- setup

function areaRow(cat, existing) {
  const a = existing || {};
  return `<div class="ideal-row" data-cat="${cat.id}">
    <div class="ideal-row-head">
      <span class="rv-label"><i class="dot" style="background:${cat.color}"></i>${esc(cat.name)}</span>
      <span class="ideal-hours">
        <input class="input sm mono" type="number" min="0" max="60" step="1"
               name="h_${cat.id}" value="${a.hours ?? ''}" placeholder="0" inputmode="numeric">
        <span class="dim small">${esc(t('ideal.perWeek'))}</span>
      </span>
    </div>
    <div class="segmented sm">
      ${PARTS.map(k => `<button type="button" class="seg-item${(a.part || 'any') === k ? ' on' : ''}" aria-pressed="${(a.part || 'any') === k}"
        data-act="idealPart" data-cat="${cat.id}" data-value="${k}">${esc(t('ideal.part.' + k))}</button>`).join('')}
    </div>
    <input type="hidden" name="p_${cat.id}" value="${a.part || 'any'}">
    <input class="input" name="i_${cat.id}" placeholder="${esc(t('ideal.identity'))}" value="${esc(a.identity || '')}">
  </div>`;
}

export function openIdealSheet() {
  const cur = ideal();
  const existing = new Map(cur.areas.map(a => [a.category_id, a]));
  const cats = categories();
  if (!cats.length) { toast(t('ideal.needCategory'), 'warn'); return; }
  openSheet({
    title: t(cur.setAt ? 'ideal.titleEdit' : 'ideal.titleNew'),
    full: true,
    body: `
      <p class="sheet-msg">${esc(t('ideal.intro'))}</p>
      ${field(t('ideal.who'), `<textarea class="input" name="statement" rows="3"
        placeholder="${esc(t('ideal.whoPlaceholder'))}">${esc(cur.statement)}</textarea>`)}
      <div class="section-head"><span class="eyebrow">${esc(t('ideal.hoursHead'))}</span></div>
      <p class="dim small">${esc(t('ideal.blankHint'))}</p>
      ${cats.map(c => areaRow(c, existing.get(c.id))).join('')}`,
    footer: `<button class="btn ghost" data-act="sheetClose">${esc(t('common.cancel'))}</button>
             <button class="btn primary" data-act="idealSave">${esc(t('common.save'))}</button>`
  });
}

export const idealActions = {
  idealPart: (d, node) => {
    pickOne(node, '.seg-item');
    const hidden = node.closest('.ideal-row')?.querySelector(`input[name="p_${d.cat}"]`);
    if (hidden) hidden.value = d.value;
  },
  idealSave: (d, node) => {
    const sheet = node.closest('.sheet');
    const f = readForm(sheet);
    const areas = categories().map(c => ({
      category_id: c.id,
      hours: Number(f[`h_${c.id}`]) || 0,
      part: f[`p_${c.id}`] || 'any',
      identity: (f[`i_${c.id}`] || '').trim()
    })).filter(a => a.hours > 0 || a.identity);
    if (!areas.length) { toast(t('ideal.needHours'), 'warn'); return; }
    saveIdeal({ statement: (f.statement || '').trim(), areas });
    haptic('success');
    closeSheet();
    toast(t('ideal.saved'), 'good');
    window.cadenceRerender();
  }
};
