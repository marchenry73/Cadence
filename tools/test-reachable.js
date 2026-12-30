#!/usr/bin/env node
// Every screen the app has must have a button that opens it.
//
// The Team tab was lost on 2026-08-10 when a merge conflict was resolved. The
// screen, its actions and its tests all stayed, so everything passed while
// nobody could create, join or leave a workspace for four months.
//
//   node tools/test-reachable.js
//
// Boots the real app.js as a guest on a stand-in page, collects the buttons it
// draws, and presses them the way the click delegation does.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const mod = f => pathToFileURL(path.join(JS, f)).href;

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

// ---- a page with just enough in it: one stand-in node per selector
const nodes = new Map();
const docOn = {};
function node(name = '') {
  const classes = new Set(), attrs = {}, on = {};
  return {
    name, on, attrs, dataset: {}, children: [], innerHTML: '', textContent: '', value: '', isConnected: true,
    style: { setProperty() {} },
    classList: {
      add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
      toggle: (c, want) => { if (want ?? !classes.has(c)) classes.add(c); else classes.delete(c); }
    },
    getAttribute: k => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: k => { delete attrs[k]; },
    hasAttribute: k => k in attrs,
    addEventListener: (type, fn) => { (on[type] ||= []).push(fn); },
    removeEventListener() {}, appendChild() {}, append() {}, remove() {}, scrollIntoView() {}, setPointerCapture() {},
    focus() { document.activeElement = this; }, blur() {},
    contains: () => false, closest: () => null, matches: () => false,
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 }),
    querySelector: () => null, querySelectorAll: () => []
  };
}
const PAGE = ['app', 'authWrap', 'authError', 'authFlip', 'authForgot', 'authGuest', 'authGoogle', 'authForm',
  'routeHost', 'routeTitle', 'scroller', 'ptr', 'toast', 'scrim', 'sheet', 'sheet2', 'syncPill', 'syncLabel', 'srStatus'];
for (const id of PAGE) nodes.set('#' + id, node('#' + id));
const $ = sel => nodes.get(sel) || null;
$('#authWrap').querySelector = $;

// Tabs and side links are read back from the markup the shell really drew.
let navButtons = [];
function readNav() {
  navButtons = [...$('#app').innerHTML.matchAll(/<button class="(tab|side-link)[^"]*"[^>]*data-act="goTab" data-route="(\w+)"/g)]
    .map(([, kind, route]) => {
      const b = Object.assign(node(kind), { kind, dataset: { act: 'goTab', route } });
      b.classList.add(kind);
      return b;
    });
}

const noop = () => {};
const mem = {};
globalThis.localStorage = {
  getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; }
};
globalThis.location = { href: 'http://localhost/', pathname: '/', search: '', hash: '', origin: 'http://localhost', hostname: 'localhost', reload: noop };
globalThis.history = { replaceState: noop };
globalThis.addEventListener = noop;
globalThis.innerHeight = 800;
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
globalThis.matchMedia = q => ({ matches: /reduce/.test(q), addEventListener: noop });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.document = {
  documentElement: node('html'), body: node('body'), activeElement: null, visibilityState: 'visible',
  getElementById: id => $('#' + id),
  querySelector: $,
  querySelectorAll: sel => (sel === '.tab, .side-link' ? navButtons : []),
  addEventListener: (type, fn) => { (docOn[type] ||= []).push(fn); },
  createElement: () => node()
};
globalThis.window = globalThis;
globalThis.supabase = {
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: noop } } }) }
  })
};

const wait = ms => new Promise(r => setTimeout(r, ms));
const links = html => [...html.matchAll(/<button\b[^>]*data-act="goTab"[^>]*data-route="(\w+)"/g)].map(m => m[1]);

(async () => {
  let S, EN, runAction;
  try {
    ({ S } = await import(mod('state.js')));
    ({ EN } = await import(mod('i18n.js')));
    ({ runAction } = await import(mod('ui.js')));
    await import(mod('app.js'));
    for (let i = 0; i < 50 && !$('#authGuest').on.click; i++) await wait(20);
    $('#authGuest').on.click[0]({ preventDefault: noop });
  } catch (e) {
    console.error('Could not start the app as a guest: ' + e.stack);
    process.exit(1);
  }
  const press = route => { runAction('goTab', { dataset: { route } }); };
  const title = () => $('#routeTitle').textContent;
  const screen = () => $('#routeHost').innerHTML;
  readNav();

  // Every screen file, so a new one is covered without editing this test.
  const screens = fs.readdirSync(JS).map(f => /^view\.(\w+)\.js$/.exec(f)?.[1]).filter(Boolean);
  check(`found the screens (${screens.length})`, screens.length >= 7, screens.join());

  const tabs = navButtons.filter(b => b.kind === 'tab').map(b => b.dataset.route);
  const side = navButtons.filter(b => b.kind === 'side-link').map(b => b.dataset.route);
  check('the shell drew tabs and side links', tabs.length >= 6 && side.length >= 6, `${tabs} / ${side}`);

  // A phone has the tab bar and whatever the screens behind it link to.
  const reach = new Set(tabs);
  for (const route of reach) { press(route); links(screen()).forEach(r => reach.add(r)); }
  const missing = screens.filter(s => !reach.has(s));
  check('phone: every screen can be reached by pressing buttons', !missing.length, 'no way to: ' + missing);
  const noSide = screens.filter(s => !side.includes(s));
  check('computer: every screen is in the sidebar', !noSide.length, 'not there: ' + noSide);

  for (const s of screens) {
    press(s === 'today' ? 'tasks' : 'today');
    press(s);
    check(`${s}: opens with its own title`, S.route === s && title() === EN['nav.' + s] && screen().length > 0, `"${title()}"`);
    const lit = kind => navButtons.filter(b => b.kind === kind && b.classList.contains('on')).map(b => b.dataset.route);
    check(`${s}: one tab and one side link are lit`, lit('tab').length === 1 && lit('side-link').length === 1,
      `tabs: ${lit('tab')}, side: ${lit('side-link')}`);
  }

  // ---- Team sits behind Settings on a phone
  press('settings');
  check('Settings links to Team', links(screen()).includes('team'));
  press('team');
  check('Team: offers to create and to join', /data-act="teamCreate"/.test(screen()) && /data-act="teamJoin"/.test(screen()));
  const tab = r => navButtons.find(b => b.kind === 'tab' && b.dataset.route === r);
  check('Team: the Settings tab is lit, but is not called the current page',
    !!tab('settings')?.classList.contains('on') && tab('settings').attrs['aria-current'] === 'true');
  const swipe = () => {
    for (const fn of docOn.pointerdown) fn({ clientX: 5, clientY: 300, target: node() });
    for (const fn of docOn.pointerup) fn({ clientX: 200, clientY: 300, target: node() });
  };
  swipe();
  check('Team: swiping back returns to Settings', S.route === 'settings', S.route);
  swipe();
  check('and from Settings to Today', S.route === 'today', S.route);

  S.org = { id: 'o1', name: 'Acme <Inc>', join_code: 'ABC123' };
  S.role = 'owner';
  S.members = [{ user_id: 'guest', role: 'owner', profile: { username: 'me' } }, { user_id: 'u2', role: 'member', profile: { full_name: 'Sam "R"' } }];
  press('settings');
  check('Settings names the workspace, escaped', screen().includes('Acme &lt;Inc&gt;') && !screen().includes('<Inc>'));
  press('team');
  check('Team: the member menu button says what it is and whose',
    /<button[^>]*aria-label="Role: Sam &quot;R&quot;"[^>]*data-act="memberMenu"/.test(screen()));

  console.log(`\n${total - failed}/${total} checks passed.`);
  process.exit(failed ? 1 : 0);
})();
