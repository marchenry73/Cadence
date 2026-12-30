#!/usr/bin/env node
// Copy a day or a week: the buttons that offer it, and the sheet, pressed
// through the real actions.
//
//   node tools/test-copyplan.js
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

const plain = () => ({ classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, dataset: {},
  setAttribute() {}, removeAttribute() {}, getAttribute: () => null, addEventListener() {}, contains: () => false, closest: () => null,
  matches: () => false, querySelector: () => null, querySelectorAll: () => [], innerHTML: '', textContent: '', className: '', value: '',
  inert: false, isConnected: true, focus() { document.activeElement = this; } });

// The part of the sheet that is drawn again, whose buttons are read back from
// the markup really drawn.
const copyBody = plain();
const buttons = html => [...html.matchAll(/<button\b([^>]*)>/g)].map(([, tag]) => {
  const b = { ...plain(), tagName: 'BUTTON', tag };
  for (const [, k, v] of tag.matchAll(/data-(\w+)="([^"]*)"/g)) b.dataset[k] = v;
  return b;
});
copyBody.querySelectorAll = () => buttons(copyBody.innerHTML);
const say = plain(), nextPage = { ...plain(), name: 'later' };
const toastBox = { ...plain(), querySelector: () => ({ addEventListener() {} }) };
const nodes = { '#sheet': plain(), '#sheet2': plain(), '#scrim': plain(), '#toast': toastBox, '#copyBody': copyBody, '#copySay': say,
  '#copyBody [data-act=copyPage][data-dir="1"]': nextPage };
const mm = () => ({ matches: false, addEventListener() {} });
globalThis.document = { documentElement: plain(), body: plain(), activeElement: null, addEventListener() {},
  querySelector: s => nodes[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: plain };
globalThis.window = { addEventListener() {}, cadenceRerender() {}, matchMedia: mm };
globalThis.matchMedia = mm;
globalThis.getComputedStyle = () => ({ fontSize: '16px' });
globalThis.requestAnimationFrame = f => f();

// Monday 14 December 2026.
const RealDate = Date;
let now = new RealDate(2026, 11, 14, 10).getTime();
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };

(async () => {
  const { setLang, LANGS } = await mod('i18n.js');
  const { S, occurrencesOn } = await mod('state.js');
  const { runAction, closeSheet } = await mod('ui.js');
  const { runUndo, commitUndo } = await mod('undo.js');
  const { copyButton, planCopy } = await mod('copyplan.js');
  const today = (await mod('view.today.js')).default, calendar = (await mod('view.calendar.js')).default;
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, haptics: false, clock24: true, week_starts: 1 };
  const d = n => `2026-12-${String(n).padStart(2, '0')}`;
  const E = (id, title, day, start_min, end_min, more) => ({ id, user_id: 'u1', title, day, start_min, end_min, ...more });
  const R = (id, title, days, start_min, end_min, more) => ({ id, user_id: 'u1', title, days, start_min, end_min, skip_dates: [], ...more });
  const reset = () => { commitUndo(); S.day = d(14); S.calWeekOffset = 0; S.calMode = 'week'; S.events = []; S.routines = []; S.tasks = []; S.goals = []; S.categories = []; S.activity = []; };
  const on = day => occurrencesOn(day).map(o => `${o.title} ${o.start}-${o.end}`).join(', ');

  const open = (kind, day) => {
    runAction('openCopy', { ...plain(), dataset: { kind, day } });
    const html = nodes['#sheet'].innerHTML;
    copyBody.innerHTML = /id="copyBody">([\s\S]*)<\/div><\/div>\s*<div class="sheet-foot/.exec(html)[1];
    say.textContent = /id="copySay"[^>]*>([^<]*)</.exec(html)[1];
  };
  const find = (act, data = {}) => buttons(copyBody.innerHTML).find(b => b.dataset.act === act && Object.keys(data).every(k => b.dataset[k] === data[k]));
  const press = (act, data) => { const b = find(act, data); if (!b) throw new Error(`no ${act} ${JSON.stringify(data)}`); runAction(act, b); };
  const go = () => runAction('copyGo', plain());
  const off = b => / disabled/.test(b.tag);

  // ------------------------------------------------- where it is offered
  reset();
  check('an empty day has nothing to copy', copyButton('day', d(14)) === '' && !today.render().includes('openCopy'));
  S.events = [E('a', 'Early shift', d(14), 360, 840)];
  check('Today offers it on a day with a block', today.render().includes('data-kind="day" data-day="2026-12-14"'));
  check('so does the week', calendar.render().includes('data-kind="week" data-day="2026-12-14"'));
  S.calMode = 'month';
  check('and the day under the month', calendar.render().includes('data-kind="day" data-day="2026-12-14"'));
  S.events = []; S.routines = [R('r', 'Gym', [1], 420, 480)];
  check('a week of nothing but routines is not offered', copyButton('week', d(14)) === '' && copyButton('day', d(14)) !== '');
  S.routines = []; S.events = [E('t', 'Theirs', d(14), 540, 600, { user_id: 'u2' })];
  check('a teammate\'s block is not mine to copy', copyButton('day', d(14)) === '');

  // ------------------------------------------------- a day
  reset();
  S.events = [E('a', 'Early shift <b>', d(14), 360, 840, { category_id: 'c', goal_id: 'g', notes: 'Gate 4', protected: true, external_id: 'g:1', image_path: 'u1/x.jpg' }),
    E('b', 'Dinner', d(14), 1140, 1200)];
  open('day', d(14));
  check('titles are escaped', copyBody.innerHTML.includes('Early shift &lt;b&gt;') && !copyBody.innerHTML.includes('shift <b>'));
  check('it asks for a day first', say.textContent === 'Choose where to copy to.');
  go();
  check('...and copies nothing without one', S.events.length === 2 && toastBox.textContent === 'Choose where to copy to.');
  check('the day itself cannot be chosen', off(find('copyPick', { day: d(14) })) && !off(find('copyPick', { day: d(15) })));
  press('copyBlock', { key: 'e:b' });
  press('copyPick', { day: d(15) }); press('copyPick', { day: d(17) }); press('copyPick', { day: d(18) }); press('copyPick', { day: d(18) });
  check('it says what will happen, and that images stay', say.textContent === 'Blocks to add: 2 · Images are not copied.', say.textContent);
  check('the pressed day keeps focus', document.activeElement?.dataset.day === d(18));
  go();
  const copy = S.events.find(e => e.day === d(15));
  check('the ticked block is on both days, the unticked one on neither', on(d(15)) === 'Early shift <b> 360-840' && on(d(17)) === on(d(15)) && !on(d(18)), on(d(15)));
  check('category, goal, notes and protection come along', copy.category_id === 'c' && copy.goal_id === 'g' && copy.notes === 'Gate 4' && copy.protected === true);
  check('its image and its link to Google do not', !copy.image_path && !copy.external_id && copy.id !== 'a');
  check('the original is untouched', S.events.find(e => e.id === 'a').day === d(14) && S.events.length === 4);
  check('both days count as planned ahead, once each', S.activity.filter(a => a.kind === 'plan-ahead').length === 2);
  check('it says how many, with Undo', /Blocks copied: 2/.test(toastBox.innerHTML) && /Undo/.test(toastBox.innerHTML));
  check('Undo takes exactly the copies back', runUndo() && S.events.map(e => e.id).join() === 'a,b' && toastBox.textContent === 'Copy undone');

  // ------------------------------------------------- what is there already
  reset();
  S.events = [E('a', 'Shift', d(14), 360, 840), E('b', 'Call', d(14), 900, 930), E('c', 'Shift', d(15), 360, 840),
    E('p', 'Family', d(15), 880, 960, { protected: true }), E('q', 'Dentist', d(16), 800, 860)];
  open('day', d(14));
  press('copyPick', { day: d(15) }); press('copyPick', { day: d(16) });
  check('already there, protected and overlapping are each counted',
    say.textContent === 'Blocks to add: 2 · Already there: 1 · Left out because of protected time: 1 · Overlapping another block: 1', say.textContent);
  go();
  check('no doubles, and protected time stays free', on(d(15)) === 'Shift 360-840, Family 880-960', on(d(15)));
  open('day', d(14)); press('copyPick', { day: d(16) }); go();
  check('copying again adds nothing, and says why', S.events.length === 7 && toastBox.textContent === 'Blocks to add: 0 · Already there: 2', toastBox.textContent);
  closeSheet();

  // ------------------------------------------------- routines
  reset();
  S.routines = [R('r', 'Gym', [1, 3], 420, 480)];
  const gym = occurrencesOn(d(14))[0];
  check('a routine is not added to a day it runs on', planCopy([{ occ: gym, day: d(16) }]).already === 1);
  let row = planCopy([{ occ: gym, day: d(15) }]).rows[0];
  check('...but is, once, on a day it does not', row.day === d(15) && row.routine_id === null);
  S.routines[0].skip_dates = [d(16)];
  check('...or on one it was skipped on', planCopy([{ occ: gym, day: d(16) }]).rows[0]?.routine_id === null);
  S.routines[0].skip_dates = [];
  S.routines[0].protected = true;
  S.events = [E('m', 'Gym', d(14), 450, 510, { routine_id: 'r' })];
  row = planCopy([{ occ: occurrencesOn(d(14))[0], day: d(21) }]).rows[0];
  check('a moved routine takes the place of its own block, protected or not', row?.routine_id === 'r');
  S.events.push(E('n', 'Gym', d(21), 600, 660, { routine_id: 'r' }));
  check('...unless that day was changed by hand too', planCopy([{ occ: occurrencesOn(d(14))[0], day: d(21) }]).already === 1);

  // ------------------------------------------------- a week
  reset();
  S.routines = [R('r', 'Gym', [1], 420, 480)];
  S.events = [E('a', 'Early', d(14), 360, 400), E('b', 'Late', d(20), 900, 1440), E('m', 'Gym', d(14), 450, 510, { routine_id: 'r' })];
  open('week', d(14));
  check('the week itself cannot be chosen, the next ones can', off(find('copyPick', { day: d(14) })) && !off(find('copyPick', { day: d(21) })));
  check('it says that routines are left alone', nodes['#sheet'].innerHTML.includes('Routines repeat by themselves'));
  press('copyPick', { day: d(21) }); press('copyPick', { day: '2027-01-04' }); go();
  check('each block lands on its own weekday, up to midnight', on(d(27)) === 'Late 900-1440' && on('2027-01-10') === 'Late 900-1440');
  check('the moved routine is there once, at its moved time', on(d(21)) === 'Early 360-400, Gym 450-510', on(d(21)));
  check('the week between is as it was', on(d(28)) === 'Gym 420-480');
  runUndo();
  check('Undo gives the routine its own time back', on(d(21)) === 'Gym 420-480' && S.events.length === 3);

  now = new RealDate(2026, 11, 16, 10).getTime();
  S.events = [E('a', 'Mon', d(7), 360, 400), E('b', 'Wed', d(9), 360, 400), E('c', 'Fri', d(11), 360, 400)]; S.routines = [];
  open('week', d(7)); press('copyPick', { day: d(14) }); go();
  check('last week onto this one: only the days still to come', !on(d(14)) && on(d(16)) === 'Wed 360-400' && on(d(18)) === 'Fri 360-400');

  // Clocks go forward on 14 March 2027 and back on 1 November 2026.
  now = new RealDate(2027, 2, 8, 10).getTime();
  S.events = [E('a', 'Sun', '2027-03-14', 360, 400)];
  open('week', '2027-03-08'); press('copyPick', { day: '2027-03-15' }); go();
  check('a clock change moves nothing', on('2027-03-21') === 'Sun 360-400');
  now = new RealDate(2026, 11, 14, 10).getTime();

  // ------------------------------------------------- further away
  reset();
  S.events = [E('a', 'Far', '2027-01-20', 360, 400)];
  open('day', '2027-01-20');
  check('it opens on the days after the one being copied', !!find('copyPick', { day: '2027-01-21' }));
  press('copyPick', { day: '2027-01-21' });
  press('copyPage', { dir: '1' });
  check('later days', !find('copyPick', { day: '2027-01-21' }) && !!find('copyPick', { day: '2027-01-26' }));
  press('copyPick', { day: '2027-01-26' });
  check('...and what was chosen before still counts', say.textContent === 'Blocks to add: 2');
  for (let i = 0; i < 3; i++) press('copyPage', { dir: '-1' });
  check('back to today and no further, with focus kept', !!find('copyPick', { day: d(14) }) && off(find('copyPage', { dir: '-1' })) && document.activeElement !== null);
  closeSheet();

  // ------------------------------------------------- every language
  for (const { code } of LANGS) {
    await setLang(code); reset();
    S.events = [E('a', 'A', d(14), 540, 600, { image_path: 'x' }), E('p', 'P', d(15), 540, 550, { protected: true }), E('b', 'B', d(14), 600, 660), E('q', 'Q', d(15), 600, 630)];
    let seen = copyButton('day', d(14));
    open('week', d(14)); seen += nodes['#sheet'].innerHTML; closeSheet();
    open('day', d(14)); press('copyPick', { day: d(15) }); seen += nodes['#sheet'].innerHTML + say.textContent; go(); seen += toastBox.innerHTML;
    runUndo(); seen += toastBox.textContent;
    check(`${code}: no slot left unfilled, no key shown raw`, !/\{\w+\}|copy\.\w+/.test(seen));
  }

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
