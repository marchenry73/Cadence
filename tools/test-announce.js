#!/usr/bin/env node
// What a screen reader hears.
//
// #routeHost carried aria-live="polite" and is re-rendered in full on every
// save (onChange -> renderRoute(0, true)), so each tap had the whole screen
// read back. Meanwhile the toast was not a live region at all, so "Saved",
// "Offline" and every other toast were never spoken. Both are absences or
// attributes in markup, invisible from a sighted run of the app.
//
// The fix is one polite region (#srStatus) written through announce() in
// util.js. This file drives makeAnnouncer the way the browser would, then
// checks the markup that decides what is live.
//
//   node tools/test-announce.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const root = path.join(__dirname, '..', 'www');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

(async () => {
  const { makeAnnouncer } = await import(pathToFileURL(path.join(root, 'js', 'util.js')).href);

  // A manual clock: defer() queues, tick() runs what is queued.
  function rig(present = true) {
    const el = { textContent: '' };
    const queue = [];
    const announce = makeAnnouncer(() => (present ? el : null), fn => queue.push(fn));
    const tick = () => { while (queue.length) queue.shift()(); };
    return { el, announce, tick, queue };
  }

  {
    const r = rig();
    r.announce('Tasks');
    check('the region is emptied before the message lands', r.el.textContent === '');
    r.tick();
    check('the message lands on the next tick', r.el.textContent === 'Tasks', JSON.stringify(r.el.textContent));
  }

  {
    // Writing "Saved" over "Saved" is no change, and is not spoken.
    const r = rig();
    r.announce('Saved'); r.tick();
    r.announce('Saved');
    check('a repeated message clears the region first, so it is spoken again', r.el.textContent === '');
    r.tick();
    check('...and then reappears', r.el.textContent === 'Saved');
  }

  {
    // Tapping through three tabs quickly should say where you ended up.
    const r = rig();
    r.announce('Calendar'); r.announce('Tasks'); r.announce('Goals');
    r.tick();
    check('rapid announcements speak only the newest', r.el.textContent === 'Goals', JSON.stringify(r.el.textContent));
  }

  {
    const r = rig();
    r.announce('Today'); r.tick();
    r.announce(''); r.announce('   '); r.announce(null); r.announce(undefined);
    check('empty input is ignored and does not wipe the last message',
      r.el.textContent === 'Today' && r.queue.length === 0, JSON.stringify(r.el.textContent));
  }

  {
    const r = rig();
    r.announce('  Settings \n'); r.tick();
    check('surrounding whitespace is trimmed', r.el.textContent === 'Settings');
  }

  {
    const r = rig(false);
    let threw = null;
    try { r.announce('Today'); r.tick(); } catch (e) { threw = e; }
    check('no region on the page is a no-op, not a crash', !threw && r.queue.length === 0, String(threw));
  }

  // ---- markup: what is live, and where it lives
  const html = read('index.html');
  const app = read('js/app.js');
  const ui = read('js/ui.js');
  const css = read('css/app.css');

  const region = html.match(/<div id="srStatus"[^>]*>/);
  check('index.html has the #srStatus region', !!region);
  check('#srStatus is polite and atomic',
    !!region && /aria-live="polite"/.test(region[0]) && /aria-atomic="true"/.test(region[0]), region && region[0]);
  // A live region only speaks changes made after it exists. Inside #app it
  // would be destroyed by every renderShell()/renderAuth().
  const appClose = html.indexOf('</div></div>', html.indexOf('<div id="app">'));
  check('#srStatus sits outside #app, so a shell re-render cannot remove it',
    !!region && appClose > -1 && html.indexOf(region[0]) > appClose);
  check('.sr-only hides visually without display:none or visibility:hidden',
    /\.sr-only\{[^}]*clip/.test(css) && !/\.sr-only\{[^}]*(display:\s*none|visibility:\s*hidden)/.test(css));

  const host = app.match(/<div[^>]*id="routeHost"[^>]*>/);
  check('#routeHost is no longer a live region', !!host && !/aria-live/.test(host[0]), host && host[0]);

  const toasts = app.match(/<div class="toast" id="toast"[^>]*>/g) || [];
  check('both toast hosts (auth screen and shell) exist', toasts.length === 2, String(toasts.length));
  check('the visible toast is aria-hidden so it is not read twice',
    toasts.length > 0 && toasts.every(t => /aria-hidden="true"/.test(t)), toasts.join(' '));
  const toastFn = ui.slice(ui.indexOf('export function toast'), ui.indexOf('// ---', ui.indexOf('export function toast')));
  check('toast() speaks through announce()', /announce\(msg\)/.test(toastFn));

  const route = app.slice(app.indexOf('function renderRoute'), app.indexOf('function $$tabsSync'));
  check('renderRoute announces only on navigation, never on a same-route repaint',
    /if \(!sameRoute\) announce\(/.test(route) && (route.match(/announce\(/g) || []).length === 1);

  // Nothing else in the shell markup may be a live region wrapped around
  // content that is re-rendered on save.
  const shell = app.slice(app.indexOf('function renderShell'), app.indexOf('let currentView'));
  check('the shell markup declares no live region of its own', !/aria-live/.test(shell));

  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  console.log('\nall announce checks passed');
})().catch(e => { console.error(e); process.exit(1); });
