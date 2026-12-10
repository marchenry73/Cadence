// Goal ideas — a light onboarding pass (interests/hobbies -> suggested
// goals) shown once on first sign-in, and reachable any time from the Goals
// screen via "Ideas". Nothing here calls out to a network; it's a static
// starter set meant to unblock "what should I even set as a goal".
import { S, save, savePrefs, mine } from './state.js';
import { CATEGORY_COLORS } from './config.js';
import { t } from './i18n.js';
import { esc } from './util.js';
import { openSheet, closeSheet, haptic, registerActions, toast, $ } from './ui.js';

// Interest areas. The key is stored on each goal as `area`, so it must not be
// translated or renamed; its label is `onb.i.<area>`, and its suggested goals
// are `onb.g.<area>.0` to `.<GOALS_PER_AREA - 1>` (all in i18n.js).
const AREAS = ['fitness', 'career', 'learning', 'finance', 'relationships',
  'creativity', 'spirituality', 'travel', 'sideproject'];
const GOALS_PER_AREA = 3;

let picked = new Set();

export function maybeShowOnboarding() {
  if (S.prefs.onboarded) return;
  openInterestSheet(true);
}

export function openInterestSheet(firstRun = false) {
  picked = new Set();
  openSheet({
    title: t(firstRun ? 'onb.titleFirst' : 'onb.ideas'),
    dismissable: !firstRun,
    body: `<p class="sheet-msg">${esc(t('onb.pick'))}</p>
      <div class="chip-row">${AREAS.map(k =>
        `<button type="button" class="chip tap" data-act="toggleInterest" data-k="${k}">${esc(t('onb.i.' + k))}</button>`).join('')}</div>`,
    footer: `<button class="btn ghost" data-act="skipOnboarding" data-first="${firstRun ? 1 : 0}">${esc(t(firstRun ? 'onb.skip' : 'common.cancel'))}</button>
             <button class="btn primary" data-act="showSuggestions" data-first="${firstRun ? 1 : 0}">${esc(t('onb.show'))}</button>`
  });
}

function showSuggestions(firstRun) {
  const areas = [...picked];
  if (!areas.length) { toast(t('onb.pickOne'), 'warn'); return; }
  const items = areas.flatMap(k => Array.from({ length: GOALS_PER_AREA },
    (_, i) => ({ area: k, title: t(`onb.g.${k}.${i}`) })));
  openSheet({
    title: t('onb.ideas'),
    body: `<p class="sheet-msg">${esc(t('onb.tapAny'))}</p>
      <div class="list">${items.map(it => `
      <button class="rail-goal tap" style="width:100%;text-align:left;background:var(--surface-2);border-radius:10px;padding:10px" data-act="addSuggested" data-title="${esc(it.title)}" data-area="${it.area}">
        <span style="flex:1">${esc(it.title)}</span><span class="dim">＋</span>
      </button>`).join('')}</div>`,
    footer: `<button class="btn primary" data-act="finishOnboarding" data-first="${firstRun ? 1 : 0}">${esc(t('common.done'))}</button>`
  });
}

// Starter categories, offered at the end of first run so a brand-new account
// has something to colour-code with instead of an empty picker. Names are
// created in the language active at first run.
const STARTER_CATS = [
  { key: 'cat.deepWork', color: CATEGORY_COLORS[0] },
  { key: 'cat.meetings', color: CATEGORY_COLORS[3] },
  { key: 'cat.health', color: CATEGORY_COLORS[1] },
  { key: 'cat.family', color: CATEGORY_COLORS[5] }
];

function finishFirstRun() {
  if (!mine('categories').length) {
    STARTER_CATS.forEach((c, i) => save('categories', { name: t(c.key), color: c.color, sort: i }));
  }
  savePrefs({ onboarded: true });
  closeSheet();
  toast(t('onb.ready'), 'good');
}

registerActions({
  toggleInterest: (d, node) => {
    if (picked.has(d.k)) { picked.delete(d.k); node.classList.remove('on'); }
    else { picked.add(d.k); node.classList.add('on'); }
    haptic('light');
  },
  showSuggestions: d => showSuggestions(d.first === '1'),
  addSuggested: (d, node) => {
    save('goals', { title: d.title, area: d.area, horizon: 'year' });
    haptic('success'); toast(t('msg.saved'), 'good');
    node.setAttribute('disabled', 'true'); node.querySelector('span:last-child').textContent = '✓';
  },
  finishOnboarding: d => { if (d.first === '1') finishFirstRun(); else closeSheet(); },
  // Nobody gets trapped in first run: skipping still marks the account
  // onboarded, so it does not reappear on every launch.
  skipOnboarding: d => { if (d.first === '1') finishFirstRun(); else closeSheet(); }
});
