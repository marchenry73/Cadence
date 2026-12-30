// Goal ideas — a light onboarding pass (interests/hobbies -> suggested
// goals) shown once on first sign-in, and reachable any time from the Goals
// screen via "Ideas". Nothing here calls out to a network; it's a static
// starter set meant to unblock "what should I even set as a goal".
import { S, save, savePrefs, mine } from './state.js';
import { CATEGORY_COLORS } from './config.js';
import { t, EN } from './i18n.js';
import { esc, hasGoalTitled } from './util.js';
import { openSheet, closeSheet, haptic, registerActions, toast, $, setOn } from './ui.js';

// Interest areas. The key is stored on each goal as `area`, so it must not be
// translated or renamed; its label is `onb.i.<area>`, and its suggested goals
// are `onb.g.<area>.0` to `.<GOALS_PER_AREA - 1>` (all in i18n.js).
const AREAS = ['fitness', 'career', 'learning', 'finance', 'relationships',
  'creativity', 'spirituality', 'travel', 'sideproject'];
const GOALS_PER_AREA = 3;

let picked = new Set();

// `prefsKnown` is false while S.prefs are still the defaults: a new device, or
// a cleared cache, whose first sync has not come through. The default says
// onboarded: false for everyone, and both ways out of this sheet save prefs,
// stamped newer than the account's real row, so the defaults then won over it
// and a second set of starter categories was made. Returns whether it is owed.
export function maybeShowOnboarding({ prefsKnown = true } = {}) {
  if (S.prefs.onboarded) return false;
  if (!prefsKnown) return true;
  openInterestSheet(true);
  return false;
}

export function openInterestSheet(firstRun = false) {
  picked = new Set();
  openSheet({
    title: t(firstRun ? 'onb.titleFirst' : 'onb.ideas'),
    dismissable: !firstRun,
    body: `<p class="sheet-msg">${esc(t('onb.pick'))}</p>
      <div class="chip-row">${AREAS.map(k =>
        `<button type="button" class="chip tap" aria-pressed="false" data-act="toggleInterest" data-k="${k}">${esc(t('onb.i.' + k))}</button>`).join('')}</div>`,
    footer: `<button class="btn ghost" data-act="skipOnboarding" data-first="${firstRun ? 1 : 0}">${esc(t(firstRun ? 'onb.skip' : 'common.cancel'))}</button>
             <button class="btn primary" data-act="showSuggestions" data-first="${firstRun ? 1 : 0}">${esc(t('onb.show'))}</button>`
  });
}

function showSuggestions(firstRun) {
  const areas = [...picked];
  if (!areas.length) { toast(t('onb.pickOne'), 'warn'); return; }
  const goals = mine('goals');
  const items = areas.flatMap(k => Array.from({ length: GOALS_PER_AREA }, (_, i) => {
    const key = `onb.g.${k}.${i}`;
    return { area: k, key, title: t(key), added: hasGoalTitled(goals, t(key), EN[key]) };
  }));
  openSheet({
    title: t('onb.ideas'),
    body: `<p class="sheet-msg">${esc(t('onb.tapAny'))}</p>
      <div class="list">${items.map(it => `
      <button class="rail-goal tap goal-idea" data-act="addSuggested" data-key="${it.key}" data-area="${it.area}"${it.added ? ' aria-disabled="true"' : ''}>
        <span style="flex:1">${esc(it.title)}</span>${ideaMark(it.added)}
      </button>`).join('')}</div>`,
    footer: `<button class="btn primary" data-act="finishOnboarding" data-first="${firstRun ? 1 : 0}">${esc(t('common.done'))}</button>`
  });
}

// The trailing mark on a suggestion: ＋ to add, ✓ once it is a goal. The ✓ is
// decorative, so the state is also spoken.
const ideaMark = added => added
  ? `<span class="dim" aria-hidden="true">✓</span><span class="sr-only">${esc(t('onb.added'))}</span>`
  : `<span class="dim" aria-hidden="true">＋</span>`;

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
    if (picked.has(d.k)) picked.delete(d.k); else picked.add(d.k);
    setOn(node, picked.has(d.k));
    haptic('light');
  },
  showSuggestions: d => showSuggestions(d.first === '1'),
  // aria-disabled rather than disabled: a disabled button drops keyboard focus
  // to <body>, so the next Tab would start again from the top of the page.
  // The click handler skips only `disabled`, hence the check here, which also
  // catches a goal that arrived from another device while the sheet was open.
  addSuggested: (d, node) => {
    if (node.getAttribute('aria-disabled') === 'true') return;
    const title = t(d.key);
    if (!hasGoalTitled(mine('goals'), title, EN[d.key])) {
      save('goals', { title, area: d.area, horizon: 'year' });
      haptic('success'); toast(t('msg.saved'), 'good');
    }
    node.setAttribute('aria-disabled', 'true');
    node.querySelectorAll('[aria-hidden], .sr-only').forEach(n => n.remove());
    node.insertAdjacentHTML('beforeend', ideaMark(true));
  },
  finishOnboarding: d => { if (d.first === '1') finishFirstRun(); else closeSheet(); },
  // Nobody gets trapped in first run: skipping still marks the account
  // onboarded, so it does not reappear on every launch.
  skipOnboarding: d => { if (d.first === '1') finishFirstRun(); else closeSheet(); }
});
