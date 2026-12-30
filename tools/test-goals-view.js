#!/usr/bin/env node
// The Goals screen, rendered and pressed the way a person uses it.
//
// Until now nothing ran view.goals.js. This renders the real screen from real
// state and presses its real actions: the horizon filter, the next step, adding
// and ticking a milestone. A new milestone was given Date.now() as its sort
// (about 1.7e12), which no 32-bit integer column can hold; the live schema is
// not in the repo, so it now takes the next small number instead.
//
//   node tools/test-goals-view.js
process.env.TZ = 'America/Toronto';
const path = require('path');
const { pathToFileURL } = require('url');
const mod = f => import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

// ---- enough of a page: a sheet whose fields come from the markup it is given
const plain = () => ({ classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, dataset: {},
  setAttribute() {}, removeAttribute() {}, getAttribute: () => null, addEventListener() {}, focus() {}, contains: () => false,
  querySelector: () => null, querySelectorAll: () => [], innerHTML: '', textContent: '', className: '', inert: false, isConnected: true });
function makeSheet() {
  let html = '', fields = [];
  const el = { ...plain(), querySelectorAll: () => fields,
    querySelector: s => { const n = /name=(\w+)/.exec(s)?.[1]; return n ? fields.find(f => f.name === n) : plain(); } };
  Object.defineProperty(el, 'innerHTML', { get: () => html, set(v) {
    html = v;
    fields = [...v.matchAll(/<(input|textarea)\b([^>]*)>/g)].map(([, , attrs]) => {
      const at = k => new RegExp(`\\b${k}="([^"]*)"`).exec(attrs)?.[1];
      return { ...plain(), name: at('name'), value: at('value') ?? '', type: at('type') };
    });
  } });
  return el;
}
const nodes = { '#sheet': makeSheet(), '#sheet2': makeSheet(), '#scrim': plain(),
  '#toast': { ...plain(), querySelector: plain } };
globalThis.document = { documentElement: plain(), body: plain(), activeElement: null, addEventListener() {},
  querySelector: s => nodes[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: plain };
globalThis.window = { addEventListener() {}, cadenceRerender() {} };
globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
globalThis.requestAnimationFrame = f => f();

(async () => {
  const { setLang, t } = await mod('i18n.js');
  const { S, goalMilestones } = await mod('state.js');
  const { runAction } = await mod('ui.js');
  const { esc } = await mod('util.js');
  const view = (await mod('view.goals.js')).default;
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, haptics: false };
  const press = (act, data = {}) => runAction(act, { ...plain(), dataset: data });
  const form = n => nodes['#sheet'].querySelector(`input[name=${n}]`);
  const recent = new Date(Date.now() - 86400000).toISOString();
  const old = new Date(Date.now() - 30 * 86400000).toISOString();

  S.goals = [
    { id: 'g1', user_id: 'u1', title: 'Run a 10k', horizon: 'quarter', area: 'fitness', updated_at: recent },
    { id: 'g2', user_id: 'u1', title: 'Learn Spanish', horizon: 'year', area: 'My own area', updated_at: old },
    { id: 'g3', user_id: 'sam', title: 'Teammate goal', horizon: 'quarter', updated_at: recent }
  ];
  S.milestones = [
    { id: 'm2', user_id: 'u1', goal_id: 'g1', title: 'Run 5k', sort: 1, done_at: null },
    { id: 'm1', user_id: 'u1', goal_id: 'g1', title: 'Buy shoes', sort: 0, done_at: recent }
  ];
  S.checkins = []; S.events = []; S.routines = [];
  S.goalArea = 'all';

  let html = view.render();
  check('my goals are shown', html.includes('Run a 10k') && html.includes('Learn Spanish'));
  check('a teammate\'s goal is not', !html.includes('Teammate goal'));
  check('progress comes from milestones (1 of 2 done)', /goal-bar-fill" style="width:50%"/.test(html));
  check('the next step is the first open milestone in order', html.includes(`${t('goal.nextStep')}: Run 5k`));
  check('a suggested area is translated, not shown as its code',
    html.includes(esc(t('onb.i.fitness'))) && !/goal-area">fitness/.test(html), /goal-area">[^<]*/.exec(html)?.[0]);
  check('a typed area is shown as typed', html.includes('My own area'));
  check('a goal made yesterday is not stale', (html.match(new RegExp(t('goal.stale'), 'g')) || []).length === 1);

  press('goalArea', { a: 'year' });
  html = view.render();
  check('the Year filter shows only year goals', html.includes('Learn Spanish') && !html.includes('Run a 10k'));
  check('...and marks itself pressed', /aria-pressed="true" data-act="goalArea" data-a="year"/.test(html));
  press('goalArea', { a: 'life' });
  html = view.render();
  check('an empty horizon shows the empty state with ideas', html.includes(t('goal.empty')) && html.includes('openIdeas'));
  S.goalArea = 'all';

  // ---- milestones
  press('toggleMilestone', { id: 'm2' });
  check('ticking the next step marks it done', !!S.milestones.find(m => m.id === 'm2').done_at);
  check('...and the goal reaches 100%', /width:100%/.test(view.render()));
  press('toggleMilestone', { id: 'm2' });
  check('ticking it again un-does it', !S.milestones.find(m => m.id === 'm2').done_at);
  let threw = false;
  try { press('toggleMilestone', { id: 'gone' }); } catch { threw = true; }
  check('a milestone that no longer exists is ignored, not a crash', !threw);

  press('addMilestone', { id: 'g1' });
  form('title').value = '   ';
  press('milestoneSave', { goal: 'g1' });
  check('a blank milestone is refused', goalMilestones('g1').length === 2);
  form('title').value = 'Run 8k';
  press('milestoneSave', { goal: 'g1' });
  const added = goalMilestones('g1');
  const last = added[added.length - 1];
  check('a new milestone is saved to its goal', added.length === 3 && last.title === 'Run 8k', added.map(m => m.title).join());
  check('...after the existing ones', last.sort === 2, String(last.sort));
  check('...with a sort that fits an integer column', Number.isInteger(last.sort) && last.sort < 2 ** 31, String(last.sort));
  check('...and the next step is unchanged', view.render().includes(`${t('goal.nextStep')}: Run 5k`));

  press('addMilestone', { id: 'g2' });
  form('title').value = 'First lesson';
  press('milestoneSave', { goal: 'g2' });
  check('a goal\'s first milestone starts at 0', goalMilestones('g2')[0]?.sort === 0, String(goalMilestones('g2')[0]?.sort));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
