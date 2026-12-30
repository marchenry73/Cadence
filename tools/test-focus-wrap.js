#!/usr/bin/env node
// A focus window that wraps midnight (Settings allows 20:00 to 01:00).
//
// The Today band and its hour labels already honoured it (offHoursBand,
// inFocusMin in layout.js). Everything that acted on the window did not:
// "Best time" scored a slot at 20:00 as having no focus time at all, the
// task sheet's "put it on the calendar" ignored the window, and "Plan my
// day" on an empty day opened a 20:00-01:00 block that the sheet then
// refused to save ("end before start").
//
// Called the way the app calls them: suggestTimes and firstSlot as the task
// sheet does, Today's real render() and its real fillGap action.
//
//   node tools/test-focus-wrap.js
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

const toast = { className: '', textContent: '', classList: { remove() {}, add() {}, contains: () => false },
  setAttribute() {}, removeAttribute() {} };
globalThis.document = {
  documentElement: {},
  querySelector: sel => (sel === '#toast' ? toast : null),
  querySelectorAll: () => [],
  getElementById: () => null,
  addEventListener() {}
};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.getComputedStyle = () => ({ fontSize: '16px', getPropertyValue: () => '' });
globalThis.window = globalThis.window || { addEventListener() {}, cadenceRerender() {}, matchMedia: globalThis.matchMedia };
if (!globalThis.window.matchMedia) globalThis.window.matchMedia = globalThis.matchMedia;

(async () => {
  const { setLang } = await mod('i18n.js');
  const { S } = await mod('state.js');
  const { todayISO, addDays } = await mod('util.js');
  const { suggestTimes, firstSlot } = await mod('suggest.js');
  const { focusSpans } = await mod('layout.js');
  let today;
  try { today = (await mod('view.today.js')).default; }
  catch (e) { console.error('Could not import view.today.js: ' + e.message); process.exit(1); }
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.routines = []; S.tasks = []; S.categories = []; S.events = [];

  // ---- the spans themselves
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check('an ordinary window is one span', same(focusSpans(540, 1020), [[540, 1020]]));
  check('a wrapping window is the morning tail and the evening', same(focusSpans(1200, 60), [[0, 60], [1200, 1440]]),
    JSON.stringify(focusSpans(1200, 60)));
  check('a window ending at midnight has no empty morning span', same(focusSpans(1200, 0), [[1200, 1440]]),
    JSON.stringify(focusSpans(1200, 0)));
  check('a zero-length window is no focus time', same(focusSpans(600, 600), []));

  // ---- "Best time" credits the evening focus hours
  // The whole week is busy except 08:00-09:00 and 20:00-21:00. Both hold a
  // 60-minute task; only the evening one is inside the focus window.
  S.prefs = { ...S.prefs, focus_start: 1200, focus_end: 60, haptics: false, clock24: true };
  const tomorrow = addDays(todayISO(), 1);
  let n = 0;
  const block = (day, start, end) => ({ id: 'e' + (++n), user_id: 'u1', title: 'Busy', day, start_min: start, end_min: end });
  const days = Array.from({ length: 8 }, (_, i) => addDays(todayISO(), i));
  S.events = days.flatMap(d => [block(d, 0, 480), block(d, 540, 1200), block(d, 1260, 1440)]);
  const picks = suggestTimes({ title: 'Practise guitar', estMin: 60 });
  const evening = picks.filter(p => p.start === 1200);
  check('suggestions exist', picks.length > 0, 'none');
  check('a 20:00 slot counts as inside the 20:00-01:00 focus window',
    evening.length > 0 && evening.every(p => p.parts.focus === 1),
    picks.map(p => `${p.start}:${p.parts.focus}`).join(' '));
  check('...and so it wins over the 08:00 one', picks.every(p => p.start === 1200),
    picks.map(p => p.start).join(' '));

  // ---- the task sheet's "put it on the calendar" prefers the focus window
  check('firstSlot with focus picks 20:00, not the earlier non-focus gap',
    firstSlot(tomorrow, 60, { focus: true }) === 1200, String(firstSlot(tomorrow, 60, { focus: true })));
  check('without focus it still takes the earliest gap', firstSlot(tomorrow, 60) === 480,
    String(firstSlot(tomorrow, 60)));

  // ---- the ordinary window is unchanged
  S.prefs.focus_start = 480; S.prefs.focus_end = 1020;
  check('an ordinary window still prefers its own hours', firstSlot(tomorrow, 60, { focus: true }) === 480,
    String(firstSlot(tomorrow, 60, { focus: true })));

  // ---- "Plan my day" on an empty day
  S.events = [];
  S.day = tomorrow;
  S.prefs.focus_start = 1200; S.prefs.focus_end = 60;
  const html = today.render();
  const m = /data-act="fillGap" data-start="(\d+)" data-end="(\d+)"/.exec(html);
  check('the empty day offers Plan my day', !!m, 'no fillGap button');
  if (m) check('its range ends after it starts', Number(m[2]) > Number(m[1]), `${m[1]}-${m[2]}`);
  // fillGap opens start..min(start + 60, end); the sheet refuses end <= start.
  const planStart = Number(m && m[1]), planEnd = Math.min(planStart + 60, Number(m && m[2]));
  check('Plan my day opens a block that can be saved (20:00-21:00)', planStart === 1200 && planEnd === 1260,
    `${planStart}-${planEnd}`);

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
