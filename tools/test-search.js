#!/usr/bin/env node
// Tapping a routine found by search opens it (search.js searchAll / searchGo).
//
// The bug: search sent a routine to the next day of the week it runs on,
// without asking whether that day had been skipped ("just today") or replaced
// by an edited copy. The key it then looked for on that day did not exist, so
// the tap landed on Today and opened nothing. A result is only useful if
// occurrencesOn(day) really holds the block it points at.
//
//   node tools/test-search.js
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

const el = () => ({ classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, addEventListener() {}, style: {} });
globalThis.document = {
  documentElement: el(), body: el(), querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, getElementById: () => null, createElement: el
};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.window = globalThis;
globalThis.addEventListener = () => {};

(async () => {
  const { S, occurrencesOn } = await mod('state.js');
  const { searchAll } = await mod('search.js');
  const { todayISO, addDays, fromISO } = await mod('util.js');
  const ME = 'me';
  const today = todayISO();
  const dow = d => fromISO(d).getDay();

  function reset(routines, events = []) {
    S.guest = true; S.user = { id: ME };
    S.categories = []; S.tasks = []; S.goals = [];
    S.routines = routines.map(r => ({ user_id: ME, start_min: 420, end_min: 450, ...r }));
    S.events = events.map(e => ({ user_id: ME, start_min: 480, end_min: 510, ...e }));
  }
  const found = () => searchAll('stretch').find(r => r.kind === 'routine');
  const opens = r => !!r && !!r.key && occurrencesOn(r.day).some(o => o.key === r.key);

  reset([{ id: 'r1', title: 'Stretch', days: [0, 1, 2, 3, 4, 5, 6] }]);
  let r = found();
  check('an ordinary daily routine points at today', r?.day === today, r?.day);
  check('...and that block is there to open', opens(r));

  reset([{ id: 'r1', title: 'Stretch', days: [0, 1, 2, 3, 4, 5, 6], skip_dates: [today] }]);
  r = found();
  check('today skipped: points at tomorrow', r?.day === addDays(today, 1), r?.day);
  check('...and that block is there to open', opens(r));

  reset([{ id: 'r1', title: 'Stretch', days: [dow(today)], skip_dates: [today, addDays(today, 7)] }]);
  r = found();
  check('a weekly routine skipped two weeks running: points at the third week',
    r?.day === addDays(today, 14), r?.day);
  check('...and that block is there to open', opens(r));

  // An edited "just today" copy is an event carrying the routine's id.
  reset([{ id: 'r1', title: 'Stretch', days: [dow(today)] }],
    [{ id: 'e1', title: 'Long stretch', day: today, routine_id: 'r1' }]);
  r = found();
  check('today replaced by an edited copy: the routine points at next week',
    r?.day === addDays(today, 7), r?.day);
  check('...and that block is there to open', opens(r));
  const copy = searchAll('stretch').find(x => x.kind === 'event');
  check('...while the edited copy is found on today', copy?.day === today && copy?.key === 'e:e1');

  // A teammate's copy of the same routine id does not hide mine.
  reset([{ id: 'r1', title: 'Stretch', days: [dow(today)] }],
    [{ id: 'e2', title: 'x', day: today, routine_id: 'r1', user_id: 'teammate' }]);
  r = found();
  check('a teammate\'s row does not count as my edited copy', r?.day === today && opens(r), r?.day);

  reset([{ id: 'r1', title: 'Stretch', days: [] }]);
  r = found();
  check('a routine with no days is still found', !!r);
  check('...but does not promise a block to open', r && !r.key, r?.key);

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
