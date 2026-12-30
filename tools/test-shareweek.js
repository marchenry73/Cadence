#!/usr/bin/env node
// Share or print a week, pressed through the real actions.
//
//   node tools/test-shareweek.js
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
  matches: () => false, querySelector: () => null, querySelectorAll: () => [], innerHTML: '', textContent: '', className: '',
  inert: false, isConnected: true, focus() {}, remove() { if (nodes['#printPage'] === this) delete nodes['#printPage']; } });
const nodes = { '#sheet': plain(), '#sheet2': plain(), '#scrim': plain(), '#toast': plain() };
const mm = () => ({ matches: false, addEventListener() {} });
const heard = {};
globalThis.document = { documentElement: plain(), body: { ...plain(), appendChild(n) { nodes['#' + n.id] = n; } }, activeElement: null, addEventListener() {},
  querySelector: s => nodes[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: plain };
globalThis.window = { addEventListener: (e, fn) => { heard[e] = fn; }, cadenceRerender() {}, matchMedia: mm };
globalThis.matchMedia = mm;
globalThis.getComputedStyle = () => ({ fontSize: '16px' });
globalThis.requestAnimationFrame = f => f();
const nav = {};
Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });

const settle = () => new Promise(r => setTimeout(r, 5));

(async () => {
  const { setLang, LANGS } = await mod('i18n.js');
  const { S } = await mod('state.js');
  const { runAction, closeSheet } = await mod('ui.js');
  const { weekText } = await mod('shareweek.js');
  const calendar = (await mod('view.calendar.js')).default;
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, haptics: false, clock24: true, week_starts: 1 };
  const E = (id, title, day, start_min, end_min, more) => ({ id, user_id: 'u1', title, day, start_min, end_min, ...more });
  S.calMode = 'week';
  const first = '2026-12-14', sheet = () => nodes['#sheet'].innerHTML, toastText = () => nodes['#toast'].textContent;
  const open = () => runAction('openShareWeek', { ...plain(), dataset: { day: first } });
  const send = async () => { nodes['#toast'].textContent = ''; runAction('shareSend', plain()); await settle(); };

  S.events = []; S.routines = [];
  check('an empty week is not offered', !calendar.render().includes('openShareWeek'));
  const { weekDays } = await mod('state.js');
  S.events = [E('x', 'Now', weekDays(0)[2], 540, 600)];
  check('the week on screen is', calendar.render().includes(`data-act="openShareWeek" data-day="${weekDays(0)[0]}"`));

  S.events = [E('b', 'Late shift', '2026-12-18', 840, 1320), E('a', 'Dentist <Dr. B>', '2026-12-14', 540, 600, { notes: 'Ask about the crown', image_path: 'u1/x.jpg' }),
    E('t', 'Theirs', '2026-12-15', 540, 600, { user_id: 'u2' }), E('n', 'Next week', '2026-12-21', 540, 600)];
  S.routines = [{ id: 'r', user_id: 'u1', title: 'Gym', days: [1, 3], start_min: 420, end_min: 480, skip_dates: ['2026-12-16'] }];
  const text = weekText(first), lines = text.split('\n');
  check('the text has each day once, in order, with its times', lines.length === 8 && /14/.test(lines[2]) && /07:00.*08:00.*Gym/.test(lines[3])
    && /09:00.*10:00.*Dentist <Dr\. B>/.test(lines[4]) && /18/.test(lines[6]) && /14:00.*22:00.*Late shift/.test(lines[7]), text);
  check('...and nothing private, nobody else\'s, nothing skipped', !/crown|x\.jpg|Theirs|Next week/.test(text) && text.match(/Gym/g).length === 1, text);

  // ------------------------------------------------- in a browser
  let printed = null;
  window.print = () => { printed = nodes['#printPage']?.innerHTML; };
  open();
  check('the sheet shows what will go, escaped', sheet().includes('Dentist &lt;Dr. B&gt;') && !sheet().includes('<Dr.') && !sheet().includes('crown') && sheet().includes('Only titles and times'));
  runAction('sharePrint', plain());
  check('Print prints seven days, escaped', printed?.match(/<section>/g).length === 7 && printed.includes('Dentist &lt;Dr. B&gt;') && !/<Dr\.|crown/.test(printed), printed);
  heard.afterprint();
  check('...and the page is gone afterwards', !nodes['#printPage']);

  let copied = null;
  nav.clipboard = { writeText: async s => { copied = s; } };
  await send();
  check('without a share list it is copied, and says so', copied === text && toastText() === 'Copied', toastText());
  nav.clipboard = { writeText: async () => { throw new Error('denied'); } };
  open(); await send();
  check('a copy that is refused is said', toastText() === 'Something went wrong', toastText());
  delete nav.clipboard;
  await send();
  check('...also where there is no clipboard at all', toastText() === 'Something went wrong', toastText());
  let shared = null;
  nav.share = async x => { shared = x; };
  await send();
  check('with one, it goes there', shared?.text === text && !!shared.title && toastText() === '');
  nav.share = async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); };
  open(); await send();
  check('closing that list is not an error', toastText() === '', toastText());
  delete nav.share;

  // ------------------------------------------------- in the Android app
  window.Capacitor = { isNativePlatform: () => true, Plugins: { Share: { share: async x => { shared = x; } } } };
  open();
  check('the Android app has no Print button, since it cannot', !sheet().includes('sharePrint') && sheet().includes('shareSend'));
  shared = null; await send();
  check('...and sends through Android\'s own list', shared?.text === text, JSON.stringify(shared));
  window.Capacitor.Plugins.Share.share = async () => { throw new Error('Share canceled'); };
  open(); await send();
  check('...where changing your mind is no error either', toastText() === '', toastText());
  delete window.Capacitor;

  for (const { code } of LANGS) {
    await setLang(code);
    open();
    const range = '14:00 – 22:00';
    check(`${code}: a time range reads from start to end`, weekText(first).includes(code === 'ar' ? String.fromCharCode(0x2066) + range + String.fromCharCode(0x2069) : `\n${range}`));
    check(`${code}: no key shown raw`, !/share\.\w+/.test(sheet()) && weekText(first).includes('Late shift'));
    closeSheet();
  }

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
