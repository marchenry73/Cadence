#!/usr/bin/env node
// The editors, driven the way a person drives them: open the real sheet, read
// what its fields show, press its real buttons.
//
// A block ending at midnight shows "00:00", and saving it, even just to fix
// the title, cut it to five minutes. Deleting a routine's block that had been
// changed for one day brought the routine's own block back. Editing a category
// sent it to the end of the list. "Read pages 10-25" was booked at 25:00, which
// is on no screen and refused by the server.
//
//   node tools/test-editor.js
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
    fields = [...v.matchAll(/<(input|textarea|select)\b([^>]*)>([\s\S]*?)(?=<\/\1>|<|$)/g)].map(([, tag, attrs, inner]) => {
      const at = k => new RegExp(`\\b${k}="([^"]*)"`).exec(attrs)?.[1];
      let value = at('value') ?? (tag === 'textarea' ? inner : '');
      if (tag === 'select') {
        const body = v.slice(v.indexOf(attrs)).split('</select>')[0];
        value = /<option value="([^"]*)" selected/.exec(body)?.[1] ?? '';
      }
      return { ...plain(), name: at('name'), value, type: at('type') };
    });
  } });
  return el;
}
const nodes = { '#sheet': makeSheet(), '#sheet2': makeSheet(), '#scrim': plain(),
  '#toast': { ...plain(), querySelector: plain } };   // an Undo toast looks for its button
globalThis.document = { documentElement: plain(), body: plain(), activeElement: null, addEventListener() {},
  querySelector: s => nodes[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: plain };
globalThis.window = { addEventListener() {}, cadenceRerender() {} };
globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
globalThis.requestAnimationFrame = f => f();

(async () => {
  const { setLang, t } = await mod('i18n.js');
  const { S, occurrencesOn } = await mod('state.js');
  const { runAction } = await mod('ui.js');
  const { openBlockSheet, openTaskSheet, openCategorySheet, parsePhrase } = await mod('sheets.js');
  const { runUndo } = await mod('undo.js');
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, haptics: false, clock24: true };
  const MON = '2026-12-14';
  S.day = MON;

  const reset = () => { S.events = []; S.routines = []; S.tasks = []; S.categories = []; nodes['#toast'].textContent = ''; };
  const form = n => nodes['#sheet'].querySelector(`input[name=${n}]`);
  const press = (act, data = {}) => runAction(act, { ...plain(), dataset: data });
  const on = day => occurrencesOn(day).map(o => `${o.title}@${o.start}-${o.end}`).join(' ');
  const edit = day => openBlockSheet({ occ: occurrencesOn(day)[0], day });
  const settle = () => new Promise(r => setTimeout(r, 5));
  const event = extra => ({ id: 'e1', user_id: 'u1', title: 'Film', day: MON, start_min: 1320, end_min: 1440, ...extra });

  // ------------------------------------------------- midnight
  reset(); S.events = [event()];
  edit(MON);
  form('title').value = 'Film night';
  press('blockSave');
  check('renaming a block that ends at midnight keeps its length', on(MON) === 'Film night@1320-1440', on(MON));
  reset();
  openBlockSheet({ day: MON, start: 1410 });
  form('title').value = 'Late';
  press('blockSave');
  check('a new block at 23:30 runs to midnight', on(MON) === 'Late@1410-1440', on(MON));
  reset();
  openBlockSheet({ day: MON, start: 540 });
  form('title').value = 'Backwards'; form('end').value = '08:00';
  press('blockSave');
  check('an end before the start is refused, not turned into five minutes', on(MON) === '', on(MON));
  check('...and says why', nodes['#toast'].textContent === t('block.endFirst') && t('block.endFirst') !== 'block.endFirst', nodes['#toast'].textContent);
  form('end').value = '10:00';
  press('blockSave');
  check('...and saves once it is fixed', on(MON) === 'Backwards@540-600', on(MON));

  // ------------------------------------------------- one day of a routine
  const gym = { id: 'r1', user_id: 'u1', title: 'Gym', days: [1], start_min: 540, end_min: 600, skip_dates: [] };
  reset(); S.routines = [{ ...gym }];
  S.events = [event({ title: 'Gym', start_min: 660, end_min: 720, routine_id: 'r1' })];
  edit(MON);
  press('blockDelete'); press('__confirmYes'); await settle();
  check('deleting a changed day does not bring the routine’s own block back', on(MON) === '', on(MON));
  check('...and the other weeks stay', on('2026-12-21') === 'Gym@540-600', on('2026-12-21'));
  runUndo();
  check('...and Undo puts the changed day back', on(MON) === 'Gym@660-720' && !S.routines[0].skip_dates.length, on(MON));

  // ------------------------------------------------- categories
  reset();
  S.categories = ['Work', 'Home', 'Rest'].map((name, sort) => ({ id: 'c' + sort, user_id: 'u1', name, sort, color: '#4F86C6' }));
  openCategorySheet('c0');
  form('name').value = 'Office';
  press('catSave');
  check('editing a category leaves it where it was', S.categories.find(c => c.id === 'c0').sort === 0 && S.categories.find(c => c.id === 'c0').name === 'Office');
  openCategorySheet();
  form('name').value = 'New';
  press('catSave');
  check('a new one still goes last', S.categories.find(c => c.name === 'New').sort === 3);

  // ------------------------------------------------- absurd numbers
  for (const [typed, want] of [['99999999999', 10080], ['-20', 5], ['', 30], ['45', 45], ['2400', 2400]]) {
    reset();
    openTaskSheet();
    form('title').value = 'Task'; form('est_min').value = typed;
    press('taskSave');
    check(`an estimate of "${typed}" is stored as ${want}`, S.tasks[0]?.est_min === want, String(S.tasks[0]?.est_min));
  }

  // ------------------------------------------------- quick add
  const says = s => { const p = parsePhrase(s); return p && (p.type === 'block' ? `${p.title}@${p.start}-${p.end}` : `task:${p.title}:${p.est_min}`); };
  for (const [typed, want] of [
    ['Gym 6-7am', 'Gym@360-420'],
    ['Lunch 12:30-1:15pm', 'Lunch@750-795'],
    ['Read pages 10-25', 'task:Read pages 10-25:30'],
    ['Chapters 30-40', 'task:Chapters 30-40:30'],
    ['Party 10pm-2am', 'Party@1320-1440'],
    ['Call 45pm', 'task:Call 45pm:30'],
    ['Project 900h', 'task:Project:10080'],
    // One am/pm covers both ends only while that keeps them in order. Copied
    // blindly, "11-1pm" became 23:00 and was booked from 11 at night.
    ['Lunch 11-1pm', 'Lunch@660-780'],
    ['Meeting 10-12pm', 'Meeting@600-720'],
    ['Class 11am-1', 'Class@660-780'],
    ['Shift 10-2am', 'Shift@1320-1440'],
    ['Film 10pm-12', 'Film@1320-1440'],
    ['Gym 6-7pm', 'Gym@1080-1140'],
    ['Walk 9-11am', 'Walk@540-660'],
    ['Nap 2-3', 'Nap@840-900']
  ]) check(`quick add: "${typed}"`, says(typed) === want, says(typed));

  // ------------------------------------------------- tasks onto the calendar
  // The first gap of the day is the one that starts at midnight.
  await mod('view.tasks.js');
  const RealDate = Date;
  const at = (h, m = 0) => { const now = new RealDate(2026, 11, 14, h, m).getTime();
    globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }; };
  const task = (n, est = 30, extra) => ({ id: 't' + n, user_id: 'u1', title: 'T' + n, est_min: est, importance: 9 - n, urgency: 5, ...extra });
  const place = (...tasks) => { reset(); S.tasks = tasks; };
  const schedule = () => { openTaskSheet('t1'); press('taskToCalendar'); };
  S.prefs = { ...S.prefs, focus_start: 540, focus_end: 1020 };

  at(7);
  place(task(1)); schedule();
  check('"put on the calendar" on an empty day picks focus hours, not midnight', on(MON) === 'T1@540-570', on(MON));
  at(14, 5);
  place(task(1)); schedule();
  check('...and never a time already gone', on(MON) === 'T1@855-885', on(MON));
  at(21, 50);
  place(task(1)); schedule();
  check('...and late at night says there is no room', on(MON) === '' && nodes['#toast'].textContent === t('task.noSlotToday'), on(MON));

  at(14, 5);
  place(task(1), task(2, 2000), task(3)); S.day = '2026-12-20';
  press('autoSchedule');
  check('"fill today" fills today, from now on, skipping what cannot fit', on(MON) === 'T1@855-885 T3@885-915' && on('2026-12-20') === '', `${on(MON)} / ${on('2026-12-20')}`);
  press('autoSchedule');
  check('...and a second tap does not add them again', on(MON) === 'T1@855-885 T3@885-915', on(MON));
  S.day = MON;
  globalThis.Date = RealDate;

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
