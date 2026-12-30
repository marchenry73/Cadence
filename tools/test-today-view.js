#!/usr/bin/env node
// The Today screen, rendered from real state, and every fast way to put
// something on a later day.
//
// Planning ahead earned its points only through the block sheet: the add bar,
// the quick-add sheet and "best time" saved the same block and gave nothing.
// And a day already over still advertised its unbooked hours as open.
//
//   node tools/test-today-view.js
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
  setAttribute() {}, removeAttribute() {}, getAttribute: () => null, addEventListener() {}, focus() {}, contains: () => false,
  querySelector: () => null, querySelectorAll: () => [], innerHTML: '', textContent: '', className: '', value: '', inert: false, isConnected: true });
const fields = [];
const nodes = { '#sheet': { ...plain(), querySelectorAll: () => fields, querySelector: s => /phrase|qaPreview/.test(s) ? plain() : null }, '#sheet2': plain(), '#scrim': plain(),
  '#toast': { ...plain(), querySelector: plain }, '#nlInput': plain(), 'input[name=phrase]': plain() };
const mm = () => ({ matches: false, addEventListener() {} });
globalThis.document = { documentElement: plain(), body: plain(), activeElement: null, addEventListener() {},
  querySelector: s => nodes[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: plain };
globalThis.window = { addEventListener() {}, cadenceRerender() {}, matchMedia: mm };
globalThis.matchMedia = mm;
globalThis.getComputedStyle = () => ({ fontSize: '16px' });
globalThis.requestAnimationFrame = f => f();

// Ten in the morning, so the day has both a past and a future.
const RealDate = Date;
const now = new RealDate(2026, 11, 14, 10, 0).getTime();
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };

(async () => {
  const { setLang, t } = await mod('i18n.js');
  const { S, occurrencesOn } = await mod('state.js');
  const { runAction } = await mod('ui.js');
  const { addDays } = await mod('util.js');
  const { openQuickAdd, openTaskSheet, previewPhrase } = await mod('sheets.js');
  const { pointsOn, POINTS } = await mod('gamify.js');
  const view = (await mod('view.today.js')).default;
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, haptics: false, clock24: true, focus_start: 540, focus_end: 1020 };
  const TODAY = '2026-12-14', TOMORROW = '2026-12-15', YESTERDAY = '2026-12-13';
  const reset = () => { S.day = TODAY; S.events = []; S.routines = []; S.tasks = []; S.goals = []; S.categories = []; S.activity = []; };
  const press = (act, data = {}) => runAction(act, { ...plain(), dataset: data });
  const planned = () => S.activity.filter(a => a.kind === 'plan-ahead').map(a => a.detail).join(' ');
  const bar = text => { nodes['#nlInput'].value = text; press('nlCommit'); };
  const sheet = text => { nodes['input[name=phrase]'].value = text; press('quickAddCommit'); };

  // ------------------------------------------------- planning ahead
  reset(); bar('Gym tomorrow 6-7am');
  check('the add bar: a block tomorrow counts as planning ahead', planned() === TOMORROW, planned());
  check('...and scores once', pointsOn(TODAY) === POINTS.plan, String(pointsOn(TODAY)));
  bar('Lunch tomorrow 12-1pm');
  check('...a second block on that day adds nothing', planned() === TOMORROW && S.events.length === 2, planned());
  reset(); bar('Gym today 6-7pm');
  check('...a block today is not planning ahead', S.events.length === 1 && planned() === '', planned());
  reset(); bar('Call mum tomorrow 30m');
  check('...and neither is a task, which books no time', S.tasks.length === 1 && planned() === '', planned());

  reset(); sheet('Gym tomorrow 6-7am');
  check('the quick-add sheet gives it too', planned() === TOMORROW, planned());
  reset();
  S.events = [{ id: 'p', user_id: 'u1', title: 'Deep', day: TOMORROW, start_min: 360, end_min: 420, protected: true }];
  sheet('Gym tomorrow 6-7am');
  check('...but not for a booking that was refused', planned() === '' && S.events.length === 1, planned());

  reset(); openTaskSheet();
  fields.push({ ...plain(), name: 'title', value: 'Brief' }, { ...plain(), name: 'est_min', value: '30' });
  press('suggestPick', { day: TOMORROW, start: '540', end: '570' });
  check('taking a suggested time tomorrow counts', S.events.length === 1 && planned() === TOMORROW, planned());
  reset(); S.route = 'today'; S.day = TOMORROW;
  S.tasks = [{ id: 't1', user_id: 'u1', title: 'Brief', est_min: 30 }];
  openTaskSheet('t1'); press('taskToCalendar');
  check('putting a task on tomorrow counts', S.events[0]?.day === TOMORROW && planned() === TOMORROW, planned());

  // ------------------------------------------------- repeating, from the bar
  reset(); bar('Football every Tuesday and Thursday 5pm');
  const r = S.routines[0];
  check('"every Tuesday and Thursday" makes a routine', S.events.length === 0 && S.routines.length === 1
    && r.title === 'Football' && r.days.join() === '2,4' && r.start_min === 1020, JSON.stringify(r));
  check('...which is on both days and no other', [15, 16, 17, 22].map(d => occurrencesOn(`2026-12-${d}`).length).join() === '1,0,1,1');
  reset();
  S.events = [{ id: 'p', user_id: 'u1', title: 'Deep', day: '2026-12-17', start_min: 1020, end_min: 1080, protected: true }];
  bar('Football every Tuesday and Thursday 5pm');
  check('...refused when its second day is protected, and the line is kept',
    S.routines.length === 0 && nodes['#nlInput'].value.startsWith('Football'), String(S.routines.length));
  check('the read-back names the days', /Repeats: Tue, Thu · 17:00/.test(previewPhrase('Football every Tuesday and Thursday 5pm')), previewPhrase('Football every Tuesday and Thursday 5pm'));

  // ------------------------------------------------- the user's own language
  await setLang('de'); reset();
  S.categories = [{ id: 'c1', user_id: 'u1', name: 'Übung', color: '#3366cc', sort: 0 }];
  bar('Zahnarzt morgen um 15 Uhr #übung');
  check('German: the bar books tomorrow at three', S.events[0]?.title === 'Zahnarzt' && S.events[0].day === TOMORROW
    && S.events[0].start_min === 900 && S.events[0].category_id === 'c1', JSON.stringify(S.events[0]));
  check('...and shows German examples', view.render().includes(`placeholder="${t('today.nlEg1')} · `) && !view.render().includes('Draft brief'));
  await setLang('en');

  // What is not a category's name belongs to the title, not to the bin.
  reset(); S.categories = [{ id: 'w', user_id: 'u1', name: 'Work', color: '#3366cc', sort: 0 }];
  bar('Pay invoice #2207 #work');
  check('"#2207" is kept when no category is called that', S.tasks[0]?.title === 'Pay invoice #2207' && S.tasks[0].category_id === 'w', JSON.stringify(S.tasks[0]));
  check('the read-back says which day a task is for', /Tasks · Tue, Dec 15 · 45/.test(previewPhrase('Draft brief tomorrow 45m')), previewPhrase('Draft brief tomorrow 45m'));

  reset(); bar('Dentist 14 Jan 3-4pm');
  check('a date books that day, next year if this one is over', S.events[0]?.day === '2027-01-14' && S.events[0].title === 'Dentist' && S.events[0].start_min === 900, JSON.stringify(S.events[0]));
  check('...the read-back shows the year only when it is another one', previewPhrase('Dentist 14 Jan 3pm').includes('Thu, Jan 14, 2027')
    && previewPhrase('Dentist 24 Dec 3pm').includes('Thu, Dec 24 ·'), previewPhrase('Dentist 14 Jan 3pm'));
  check('...and what was said after adding names the day', nodes['#toast'].textContent.includes('Jan 14'), nodes['#toast'].textContent);

  // Two quick clicks on Add: the sheet sliding away must not take the second.
  reset(); openQuickAdd(); sheet('Gym 6-7pm');
  check('a closing sheet no longer takes clicks or Enter', S.events.length === 1 && nodes['#sheet'].inert === true);
  openQuickAdd();
  check('...and takes them again when reopened', nodes['#sheet'].inert === false);
  press('sheetClose');

  // An IME's Enter picks a word; only the next one submits.
  const keys = {};
  const nl = { ...plain(), addEventListener: (k, f) => { keys[k] = f; } };
  view.onMount({ ...plain(), querySelector: s => s === '#nlInput' ? nl : null }, { reveal: false });
  reset(); nodes['#nlInput'].value = 'Gym 6-7pm';
  keys.keydown({ key: 'Enter', isComposing: true, preventDefault() {} });
  check('Enter while composing does not add', S.events.length === 0);
  keys.keydown({ key: 'Enter', isComposing: false, preventDefault() {} });
  check('...and a plain Enter does', S.events.length === 1);
  view.onUnmount();

  // ------------------------------------------------- the open figure
  const head = () => /eyebrow">Your day<\/span>(.*?)<\/div>/s.exec(view.render())?.[1] || '';
  const open = t('today.open').toLowerCase();
  reset();
  check('today shows the open time still ahead', head().includes(`13h ${open}`), head());
  S.day = TOMORROW;
  check('a later day shows all of its waking hours', head().includes(`17h ${open}`), head());
  S.day = YESTERDAY;
  check('a day that is over has nothing left open', !head().includes(open), head());
  S.events = [{ id: 'e', user_id: 'u1', title: 'Walk', day: YESTERDAY, start_min: 600, end_min: 690 }];
  check('...and shows what was booked instead', head().includes(`1h 30m ${t('today.committed').toLowerCase()}`), head());
  check('...with its blocks still there to tick off', view.render().includes('data-act="confirmBlock"'));
  check('the strip still offers the way back to today', view.render().includes(`data-day="${addDays(YESTERDAY, 1)}"`));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
