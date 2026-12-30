#!/usr/bin/env node
// The Calendar screen (week, month, agenda), rendered and pressed the way a
// person uses it.
//
// Until now nothing ran view.calendar.js. This renders the real screen from
// real state, presses its real actions, and drags a block across the week
// grid through the same pointer handlers the browser calls.
//
//   node tools/test-calendar-view.js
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
  querySelector: () => null, querySelectorAll: () => [], innerHTML: '', textContent: '', className: '', inert: false, isConnected: true });
const sheet = { ...plain(), html: '' };
Object.defineProperty(sheet, 'innerHTML', { get: () => sheet.html, set(v) { sheet.html = v; } });
const nodes = { '#sheet': sheet, '#sheet2': plain(), '#scrim': plain(), '#toast': { ...plain(), querySelector: plain } };
let rerenders = 0;
const mm = () => ({ matches: false, addEventListener() {} });
globalThis.document = { documentElement: plain(), body: plain(), activeElement: null, addEventListener() {},
  querySelector: s => nodes[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: plain };
globalThis.window = { addEventListener() {}, cadenceRerender() { rerenders++; }, matchMedia: mm };
globalThis.matchMedia = mm;
globalThis.getComputedStyle = () => ({ fontSize: '16px' });
globalThis.requestAnimationFrame = f => f();

(async () => {
  const { setLang, t } = await mod('i18n.js');
  const { S, occurrencesOn } = await mod('state.js');
  const { runAction } = await mod('ui.js');
  const { todayISO, addDays, fromISO, startOfWeek } = await mod('util.js');
  const view = (await mod('view.calendar.js')).default;
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, haptics: false, week_starts: 0 };
  const press = (act, data = {}, node = { ...plain(), dataset: data }) => runAction(act, node);

  const today = todayISO();
  const wk0 = startOfWeek(today, 0);
  const tue = addDays(wk0, 2);
  S.categories = [{ id: 'c1', user_id: 'u1', name: 'Deep work', color: '#3366cc', sort: 0 }];
  S.events = [
    { id: 'e1', user_id: 'u1', title: 'Planning', day: tue, start_min: 600, end_min: 660, category_id: 'c1' },
    { id: 'e2', user_id: 'sam', title: 'Teammate thing', day: tue, start_min: 600, end_min: 660 }
  ];
  S.routines = []; S.activity = []; S.tasks = []; S.goals = [];

  // ---- week
  S.calMode = 'week'; S.calWeekOffset = 0; S.day = today;
  let html = view.render();
  check('week shows my block', html.includes('Planning'));
  check('...not a teammate\'s', !html.includes('Teammate thing'));
  check('...seven day columns', (html.match(/class="wk-col[ "]/g) || []).length === 7);
  check('...starting on the week-start day', html.includes(`class="wk-col${wk0 === today ? ' is-today' : ''}${[0, 6].includes(fromISO(wk0).getDay()) ? ' is-weekend' : ''}" data-day="${wk0}"`));
  check('...this week\'s Today button is disabled', /data-act="calToday" disabled/.test(html));
  check('the week summary counts my hour only', html.includes('Deep work') && /1h/.test(html));

  const openWord = ` ${t('today.open').toLowerCase()}<`;
  check('...and says what is still open', html.includes(openWord));
  S.events.push({ id: 'e0', user_id: 'u1', title: 'Before', day: addDays(tue, -7), start_min: 600, end_min: 660 });
  press('calStep', { dir: '-1' });
  html = view.render();
  check('a week that is over shows its hours but nothing open', html.includes(`1h ${t('today.committed').toLowerCase()}<`) && !html.includes(openWord));
  S.events.pop();
  press('calToday');

  press('calStep', { dir: '1' });
  check('next week steps the week', S.calWeekOffset === 1);
  check('...and Today is enabled again', !/data-act="calToday" disabled/.test(view.render()));
  press('calToday');
  check('Today returns to this week', S.calWeekOffset === 0);

  // An empty slot opens a new block there; a block's own tap does not.
  const body = { ...plain(), dataset: { day: tue, pph: '56' }, getBoundingClientRect: () => ({ top: 100 }) };
  sheet.html = '';
  runAction('wkBodyTap', body, { target: body, clientY: 100 + 56 * 14 + 2 });
  check('tapping 2pm on the week grid opens a block at 2pm', /value="14:00"/.test(sheet.html), (/type="time"[^>]*/.exec(sheet.html) || [''])[0]);
  sheet.html = '';
  runAction('wkBodyTap', body, { target: plain(), clientY: 300 });
  check('a tap on a block is not a request for a new one', sheet.html === '');

  // ---- dragging a block to another day, through the real pointer handlers
  const pph = 56, colW = 100, bodyTop = 50;
  const handlers = {};
  const colEls = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(wk0, i);
    const b = { ...plain(), getBoundingClientRect: () => ({ top: bodyTop }) };
    return { ...plain(), dataset: { day: d }, getBoundingClientRect: () => ({ left: i * colW, right: (i + 1) * colW - 1 }),
      querySelector: s => s === '.wk-body' ? b : null };
  });
  const grid = { ...plain(), addEventListener: (k, f) => { handlers[k] = f; }, querySelectorAll: () => colEls };
  const root = { ...plain(), querySelector: s => s === '.wk-grid' ? grid : null };
  view.onMount(root, { reveal: false });
  const blockTop = bodyTop + (600 / 60) * pph;
  const block = { ...plain(), dataset: { day: tue, key: 'e:e1' }, getBoundingClientRect: () => ({ top: blockTop }) };
  const at = (x, y) => ({ target: { closest: () => block }, clientX: x, clientY: y, pointerId: 1, type: 'pointermove' });
  const drag = (fromX, fromY, toX, toY) => {
    handlers.pointerdown(at(fromX, fromY));
    handlers.pointermove(at(toX, toY));
    handlers.pointerup({ ...at(toX, toY), type: 'pointerup' });
  };
  // Grab it 10px below its top, drop one column right and one hour down.
  drag(2.5 * colW, blockTop + 10, 3.5 * colW, blockTop + 10 + pph);
  const e1 = S.events.find(e => e.id === 'e1');
  check('dragging a block to Wednesday moves it there', e1.day === addDays(wk0, 3), e1.day);
  check('...one hour later', e1.start_min === 660 && e1.end_min === 720, `${e1.start_min}-${e1.end_min}`);
  check('...and the click after the drag does not open it', block.dataset.justDragged === '1');
  sheet.html = '';
  press('openBlockOn', { ...block.dataset, day: e1.day }, block);
  check('...that click is swallowed once', sheet.html === '' && !block.dataset.justDragged);

  // ---- month
  S.calMode = 'month'; S.day = today;
  html = view.render();
  check('month shows 42 cells', (html.match(/class="month-cell/g) || []).length === 42);
  check('...my block is named in its cell', html.includes('mc-chip-t">Planning'));
  check('...the selected day is spelled out below', html.includes('month-detail'));
  S.prefs.week_starts = 1;
  html = view.render();
  const firstCell = /data-act="pickDayInMonth" data-day="([\d-]+)"/.exec(html)[1];
  check('a Monday week starts the month grid on a Monday', fromISO(firstCell).getDay() === 1, firstCell);
  check('...and the weekday header starts with Monday too', /class="month-dow"><span>Mon<\/span>/.test(html), /class="month-dow">.{0,40}/.exec(html)?.[0]);
  S.prefs.week_starts = 0;

  S.day = `${today.slice(0, 4)}-01-31`;
  press('monthShift', { dir: '1' });
  check('stepping on from 31 January lands in February', S.day.slice(5, 7) === '02', S.day);
  press('calStep', { dir: '-1' });
  check('...and back lands in January', S.day.slice(5, 7) === '01', S.day);
  press('pickDayInMonth', { day: e1.day });
  check('picking a day stays in the month', S.calMode === 'month' && S.day === e1.day);
  check('...and lists that day\'s block', view.render().includes('agenda-title">Planning'));

  // ---- agenda
  S.calMode = 'agenda';
  S.events.push({ id: 'e3', user_id: 'u1', title: 'Dentist', day: addDays(today, 1), start_min: 540, end_min: 600 });
  html = view.render();
  check('agenda lists tomorrow by name', html.includes(t('app.tomorrow')) && html.includes('Dentist'));
  check('...and no teammate rows', !html.includes('Teammate thing'));
  S.events = S.events.filter(e => e.user_id !== 'u1');
  check('an empty agenda says so', view.render().includes(t('cal.agendaEmpty')));

  // ---- the "+N" pile opens what it stands for
  S.events = [0, 1, 2, 3].map(i => ({ id: 'p' + i, user_id: 'u1', title: 'Pile ' + i, day: tue, start_min: 600, end_min: 660 }));
  sheet.html = '';
  press('showPile', { day: tue, start: '600', end: '660' });
  check('the pile sheet lists every block at that time', [0, 1, 2, 3].every(i => sheet.html.includes('Pile ' + i)));
  check('occurrences stay in sync with what was drawn', occurrencesOn(tue).length === 4);

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
