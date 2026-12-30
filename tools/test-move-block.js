#!/usr/bin/env node
// Dragging a block to another day moves it. Once, and whole.
//
// A routine's day dragged from Monday to Tuesday said "Moved to Tue" and left
// Monday where it was. If the routine also ran on Tuesday, Tuesday's own
// occurrence vanished instead, because the copy counted as its replacement.
// The copy also lost its goal and its lock.
//
// Also here: the Team screen's member menu, which never opened.
//
//   node tools/test-move-block.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const JS = path.join(__dirname, '..', 'www', 'js');
const mod = f => import(pathToFileURL(path.join(JS, f)).href);
const read = f => fs.readFileSync(path.join(JS, f), 'utf8');

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

const MON = '2026-12-14', TUE = '2026-12-15', WED = '2026-12-16';

(async () => {
  const { S, moveBlock, occurrencesOn } = await mod('state.js');
  S.guest = true;
  S.user = { id: 'u1' };
  const start = days => {
    S.events = [];
    S.routines = [{ id: 'r1', user_id: 'u1', title: 'Gym', days, start_min: 540, end_min: 600,
      category_id: 'health', goal_id: 'g1', protected: true, notes: 'towel', skip_dates: ['2026-11-02'] }];
  };
  const on = day => occurrencesOn(day).map(o => `${o.title}@${o.start}`).join(' ');

  start([1]);
  moveBlock(occurrencesOn(MON)[0], MON, TUE, 660);
  check('a routine day dragged to a free day leaves the old one', on(MON) === '', on(MON));
  check('...and lands on the new one', on(TUE) === 'Gym@660', on(TUE));
  const c = S.events[0];
  check('...with its length, category, goal, lock and notes', c.end_min === 720 && c.category_id === 'health'
    && c.goal_id === 'g1' && c.protected === true && c.notes === 'towel', JSON.stringify(c));
  check('...and the rest of the series stays', on('2026-12-21') === 'Gym@540');
  check('...and earlier skips are kept', S.routines[0].skip_dates.join() === `2026-11-02,${MON}`);

  start([1, 2]);
  moveBlock(occurrencesOn(MON)[0], MON, TUE, 660);
  check('dragged onto a day the routine also runs, both are there', on(MON) === '' && on(TUE) === 'Gym@540 Gym@660',
    `${on(MON)} / ${on(TUE)}`);

  start([1]);
  moveBlock(occurrencesOn(MON)[0], MON, MON, 660);
  check('a new time on the same day replaces only that day', on(MON) === 'Gym@660', on(MON));
  check('...without a skip', S.routines[0].skip_dates.length === 1);
  moveBlock(occurrencesOn(MON)[0], MON, WED, 660);
  check('a day already edited does not come back when it is dragged away', on(MON) === '' && on(WED) === 'Gym@660',
    `${on(MON)} / ${on(WED)}`);
  check('...and is still one row', S.events.length === 1);

  S.routines = [];
  S.events = [{ id: 'e1', user_id: 'u1', title: 'Call', day: MON, start_min: 600, end_min: 630, notes: 'x' }];
  moveBlock(occurrencesOn(MON)[0], MON, TUE, 700);
  check('an ordinary block just moves', on(MON) === '' && on(TUE) === 'Call@700' && S.events[0].id === 'e1' && S.events[0].notes === 'x');

  for (const f of ['view.today.js', 'view.calendar.js']) {
    check(`${f} drags through moveBlock`, /moveBlock\(occ, /.test(read(f)) && !/Moved to \$/.test(read(f)));
  }

  let refused = false;
  try { moveBlock(occurrencesOn(TUE)[0], TUE, undefined, 700); } catch { refused = true; }
  check('a block is never saved without a day', refused && on(TUE) === 'Call@700', JSON.stringify(S.events));

  // ------------------------------------------------- the team member menu
  // Enough of a page for a sheet to open in.
  const host = { innerHTML: '' };
  const node = () => ({ classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, dataset: {},
    setAttribute() {}, removeAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    appendChild() {}, append() {}, remove() {}, focus() {}, inert: false,
    set innerHTML(v) { host.innerHTML += v; }, get innerHTML() { return host.innerHTML; } });
  globalThis.document = { documentElement: node(), body: node(), activeElement: null, createElement: node,
    querySelector: () => node(), querySelectorAll: () => [], getElementById: node, addEventListener() {} };
  globalThis.window = globalThis.window || { addEventListener() {} };
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
  globalThis.requestAnimationFrame = f => f();
  const { setLang, t } = await mod('i18n.js');
  await setLang('fr');
  check('the "Moved" toast is translated', t('block.movedTo', { day: 'mar.' }) === 'Déplacé au mar.', t('block.movedTo', { day: 'mar.' }));
  await setLang('en');
  const { runAction } = await mod('ui.js');
  await mod('view.team.js');
  S.role = 'owner';
  S.members = [{ user_id: 'u2', role: 'member', profile: { full_name: 'Robin' } }];
  runAction('memberMenu', { dataset: { act: 'memberMenu', id: 'u2' } });
  check('a member’s menu opens, with roles and Remove',
    /Robin/.test(host.innerHTML) && /data-act="memberSetRole" data-id="u2"/.test(host.innerHTML)
    && /data-act="memberRemove" data-id="u2"/.test(host.innerHTML), host.innerHTML.slice(0, 200) || 'nothing opened');

  // ------------------------------------------------- the week grid's columns
  // The drag reads the day from the column under the pointer. The column had
  // none, so every block dragged in Week was saved with no day and vanished.
  // phone-check.js does the drag itself in a real browser.
  window.matchMedia = globalThis.matchMedia;
  globalThis.getComputedStyle = () => ({ fontSize: '16px' });
  S.calMode = 'week';
  const week = (await mod('view.calendar.js')).default.render();
  const { weekDays } = await mod('state.js');
  const cols = (week.match(/<div class="wk-col[ "][^>]*>/g) || []).map(c => /data-day="([^"]+)"/.exec(c)?.[1]);
  check('every week column names its day, for the drag to read', cols.join() === weekDays(0).join(), cols.join());
  for (const f of ['view.today.js', 'view.calendar.js']) {
    check(`${f}: an interrupted drag saves nothing`,
      read(f).indexOf("e.type === 'pointercancel'") > 0 && read(f).indexOf("e.type === 'pointercancel'") < read(f).indexOf('moveBlock(occ, '));
  }

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
