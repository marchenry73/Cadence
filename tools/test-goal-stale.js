#!/usr/bin/env node
// "No check-in in two weeks" on a goal card (state.js goalStale).
//
// The bug: a goal with no check-in was stale the moment it was made, so the
// warning sat on every new goal and taught people to ignore it. A goal with no
// check-in is stale only once it is older than the window. Its age comes from
// created_at when the server sent one, else updated_at, which save() stamps on
// every write (the client never sets created_at, and the goals schema is not in
// this repo, so created_at cannot be relied on).
//
//   node tools/test-goal-stale.js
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

globalThis.document = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.window = globalThis;

(async () => {
  const { S, save, goalStale } = await mod('state.js');
  const ME = 'me';
  const ago = d => new Date(Date.now() - d * 86400000).toISOString();

  function reset(checkins = []) {
    S.guest = true; S.user = { id: ME };
    S.goals = []; S.milestones = [];
    S.checkins = checkins.map((c, i) => ({ id: 'c' + i, user_id: ME, goal_id: 'g1', value: 5, ...c }));
  }

  // Made the way the Goals sheet makes one.
  reset();
  const fresh = save('goals', { title: 'Run a 10k', horizon: 'quarter', area: 'fitness' }, { silent: true });
  check('a goal made just now is not stale', goalStale(fresh) === false);

  reset();
  check('no check-in and untouched for 20 days: stale',
    goalStale({ id: 'g1', user_id: ME, updated_at: ago(20) }) === true);
  check('no check-in, 10 days old: not stale yet',
    goalStale({ id: 'g1', user_id: ME, updated_at: ago(10) }) === false);
  check('created_at wins over a recent edit',
    goalStale({ id: 'g1', user_id: ME, created_at: ago(20), updated_at: ago(0) }) === true);
  check('no timestamps at all: still reported stale',
    goalStale({ id: 'g1', user_id: ME }) === true);

  reset([{ at: ago(3) }]);
  check('a check-in 3 days ago: not stale',
    goalStale({ id: 'g1', user_id: ME, updated_at: ago(60) }) === false);

  reset([{ at: ago(20) }]);
  check('last check-in 20 days ago: stale, even if the goal was just edited',
    goalStale({ id: 'g1', user_id: ME, updated_at: ago(0) }) === true);

  reset([{ at: ago(1), user_id: 'teammate' }]);
  check('a teammate\'s check-in does not count',
    goalStale({ id: 'g1', user_id: ME, updated_at: ago(30) }) === true);

  reset();
  check('a custom window is honoured',
    goalStale({ id: 'g1', user_id: ME, updated_at: ago(10) }, 7) === true);

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
