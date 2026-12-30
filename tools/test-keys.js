#!/usr/bin/env node
// Desktop keyboard shortcuts.
//
// Only Escape and Ctrl/Cmd+Z did anything, so on a laptop every move took the
// mouse. keys.js decides which key presses are shortcuts; app.js runs them.
//
//   node tools/test-keys.js
//
// shortcutFor() runs for real. The half that matters most is when a key is
// NOT a shortcut: typing in a field, a sheet open, a browser combination.
// app.js cannot be imported off a browser, so its wiring is checked in source.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const WWW = path.join(__dirname, '..', 'www');
const JS = path.join(WWW, 'js');
const read = f => fs.readFileSync(path.join(WWW, f), 'utf8').replace(/\r/g, '');

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

const body = { tagName: 'BODY' };
const key = (k, more = {}) => ({ key: k, target: body, ...more });
const ctx = (more = {}) => ({ route: 'today', shell: true, sheetOpen: false, rtl: false, ...more });
const show = v => JSON.stringify(v);

(async () => {
  let keys;
  try {
    keys = await import(pathToFileURL(path.join(JS, 'keys.js')).href);
  } catch (e) {
    console.error('Could not import keys.js: ' + e.message);
    process.exit(1);
  }
  const { shortcutFor, SHORTCUTS, ROUTES } = keys;
  const hit = (k, c, more) => shortcutFor(key(k, more), ctx(c));

  // ---- the keys
  check('c adds', hit('c')?.act === 'add');
  check('/ searches', hit('/')?.act === 'search');
  check('Ctrl+K searches', hit('k', {}, { ctrlKey: true })?.act === 'search');
  check('Cmd+K searches', hit('K', {}, { metaKey: true })?.act === 'search');
  check('? opens the list', hit('?', {}, { shiftKey: true })?.act === 'help');
  check('t goes to today', hit('t')?.act === 'today');
  check('j and n step forward', hit('j')?.dir === 1 && hit('n')?.dir === 1);
  check('k and p step back', hit('k')?.dir === -1 && hit('p')?.dir === -1);
  check('→ steps forward, ← back', hit('ArrowRight')?.dir === 1 && hit('ArrowLeft')?.dir === -1);
  check('in a right-to-left language the arrows swap',
    hit('ArrowRight', { rtl: true })?.dir === -1 && hit('ArrowLeft', { rtl: true })?.dir === 1);
  check('j/k do not swap in right-to-left', hit('j', { rtl: true })?.dir === 1);
  check('stepping works on Calendar', hit('j', { route: 'calendar' })?.act === 'step');
  check('stepping does nothing where there is no period', hit('j', { route: 'tasks' }) === null);
  check('1-7 open the screens in sidebar order',
    ROUTES.every((r, i) => hit(String(i + 1))?.route === r), show(ROUTES));
  check('8 is nothing', hit('8') === null);
  check('w/m/a switch the calendar view on Calendar',
    hit('w', { route: 'calendar' })?.mode === 'week' && hit('m', { route: 'calendar' })?.mode === 'month'
    && hit('a', { route: 'calendar' })?.mode === 'agenda');
  check('w/m/a do nothing elsewhere', hit('w') === null && hit('m', { route: 'goals' }) === null);
  check('unbound letters are left alone', hit('x') === null && hit('Enter') === null);

  // ---- when a key is NOT a shortcut
  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
    check(`typing in ${tag} owns every key`,
      ['c', '/', 't', 'j', '1', '?'].every(k => shortcutFor(key(k, { target: { tagName: tag } }), ctx()) === null)
      && shortcutFor(key('k', { ctrlKey: true, target: { tagName: tag } }), ctx()) === null);
  }
  check('so does a contenteditable',
    shortcutFor(key('c', { target: { tagName: 'DIV', isContentEditable: true } }), ctx()) === null);
  check('nothing fires with a sheet open',
    ['c', '/', 't', 'j', '1', '?'].every(k => hit(k, { sheetOpen: true }) === null)
    && hit('k', { sheetOpen: true }, { ctrlKey: true }) === null);
  check('nothing fires before the app shell exists (sign-in screen)',
    hit('c', { shell: false }) === null && hit('1', { shell: false }) === null);
  check('browser combinations are left to the browser',
    hit('t', {}, { ctrlKey: true }) === null && hit('1', {}, { ctrlKey: true }) === null
    && hit('1', {}, { metaKey: true }) === null && hit('c', {}, { altKey: true }) === null
    && hit('k', {}, { ctrlKey: true, shiftKey: true }) === null);
  check('a key something else already handled is skipped', hit('c', {}, { defaultPrevented: true }) === null);
  check('held keys do not repeat actions', hit('c', {}, { repeat: true }) === null
    && hit('1', {}, { repeat: true }) === null);
  check('held j keeps stepping', hit('j', {}, { repeat: true })?.dir === 1);
  check('arrows on a focused control belong to that control',
    shortcutFor(key('ArrowRight', { target: { tagName: 'BUTTON' } }), ctx()) === null
    && shortcutFor(key('ArrowLeft', { target: { tagName: 'BUTTON' } }), ctx({ route: 'calendar' })) === null);
  check('arrows work from the screen and its heading',
    shortcutFor(key('ArrowRight', { target: { tagName: 'MAIN' } }), ctx())?.dir === 1
    && shortcutFor(key('ArrowRight', { target: { tagName: 'H1' } }), ctx())?.dir === 1);
  check('no event, no shortcut', shortcutFor(null, ctx()) === null && shortcutFor(key('c'), null) === null);

  // ---- the list behind "?" says what the keys do
  const listed = SHORTCUTS.flatMap(s => s.keys);
  for (const k of ['c', '/', 't', 'j', 'k', 'n', 'p', 'w', 'm', 'a', '?']) {
    check(`the list shows ${k}`, listed.includes(k));
  }
  for (const s of SHORTCUTS.filter(s => s.keys.length === 1 && s.keys[0].length === 1)) {
    check(`listed key ${s.keys[0]} really does something`, !!(hit(s.keys[0]) || hit(s.keys[0], { route: 'calendar' })));
  }
  const i18n = read('js/i18n.js');
  const app = read('js/app.js');
  for (const s of SHORTCUTS) {
    const named = new RegExp(`'${s.label.replace('.', '\\.')}':`).test(app);
    check(`${s.label} has English text or is built from existing names`,
      new RegExp(`'${s.label.replace('.', '\\.')}':`).test(i18n) || named);
  }
  for (const f of fs.readdirSync(path.join(JS, 'lang'))) {
    const pack = fs.readFileSync(path.join(JS, 'lang', f), 'utf8');
    const missing = ['keys.title', ...SHORTCUTS.map(s => s.label)]
      .filter(l => !/keys\.(screens|views)/.test(l) && !pack.includes(`'${l}':`));
    check(`${f} translates the shortcuts`, !missing.length, missing.join(', '));
  }

  // ---- app.js runs every act shortcutFor can return
  const run = app.slice(app.indexOf('const runShortcut'), app.indexOf('installShortcuts(runShortcut'));
  for (const act of ['help', 'search', 'add', 'route', 'calMode', 'step', 'today']) {
    check(`app.js runs '${act}'`, run.includes(`case '${act}'`));
  }
  check('app.js installs the shortcuts with live context',
    /installShortcuts\(runShortcut, \(\) => \(\{[\s\S]*sheetOpen: document\.body\.classList\.contains\('sheet-open'\)[\s\S]*rtl:/.test(app));
  check('agenda has no period, so it is not stepped', /S\.calMode === 'agenda'\) return/.test(run));
  check('the sidebar offers the list to people who do not know about ?',
    /data-act="showShortcuts"/.test(app) && /showShortcuts: \(\) => openShortcuts\(\)/.test(app));

  // ---- offline boot: every module must be in the service worker shell.
  // keys.js is imported by app.js, so missing it would make an offline
  // launch fail to load the app at all.
  const sw = read('sw.js');
  const modules = fs.readdirSync(JS).filter(f => f.endsWith('.js'));
  const notCached = modules.filter(f => !sw.includes(`'./js/${f}'`));
  check('every www/js module is in the service worker shell', !notCached.length, notCached.join(', '));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
