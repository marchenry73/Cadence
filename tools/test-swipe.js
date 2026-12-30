#!/usr/bin/env node
// Swiping a task row must run the swipe's action and nothing else.
//
// A swipeable row is made of buttons, so releasing a swipe also makes the
// browser send a click to the button the pointer went down on. ui.js swallows
// that click by remembering WHICH row the gesture was on. end() cleared that
// row before remembering it, so the guard held null and never matched: with a
// mouse or trackpad, swiping a task's check circle completed it (taskComplete)
// and the trailing click un-completed it again (toggleTask). Swiping the title
// completed it and opened the editor on top.
//
//   node tools/test-swipe.js
//
// Runs the real installDelegation() and installRowSwipes() against stand-in
// elements, sending the events in the order a browser does.
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const mod = f => pathToFileURL(path.join(JS, f)).href;

// ---- a small DOM: enough for closest(), contains() and listeners
const camel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
function matches(node, sel) {
  return sel.split(',').map(s => s.trim()).some(s => {
    if (s.startsWith('[data-')) return camel(s.slice(6, -1)) in node.dataset;
    if (s.startsWith('.')) return node.classes.has(s.slice(1));
    return node.tagName === s.toUpperCase();
  });
}
function el(tag, { cls = [], data = {} } = {}, parent = null) {
  const listeners = {};
  const node = {
    tagName: tag.toUpperCase(), parent, dataset: { ...data }, style: {},
    classes: new Set(cls),
    classList: {
      add: c => node.classes.add(c), remove: c => node.classes.delete(c),
      toggle: (c, on) => { if (on) node.classes.add(c); else node.classes.delete(c); },
      contains: c => node.classes.has(c)
    },
    hasAttribute: () => false,
    closest(sel) { for (let n = node; n; n = n.parent) if (matches(n, sel)) return n; return null; },
    contains(other) { for (let n = other; n; n = n.parent) if (n === node) return true; return false; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    dispatch(type, ev) {
      for (let n = node; n; n = n.parent) for (const fn of n.listeners[type] || []) fn(ev);
      for (const fn of docListeners[type] || []) fn(ev);
    },
    listeners
  };
  return node;
}
const docListeners = {};
globalThis.document = {
  documentElement: {}, body: { classList: { contains: () => false } },
  querySelector: () => null, querySelectorAll: () => [],
  addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); }
};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const mem = {};
globalThis.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; }
};
globalThis.window = { cadenceRerender() {} };

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

(async () => {
  let ui, S;
  try {
    ui = await import(mod('ui.js'));
    ({ S } = await import(mod('state.js')));
  } catch (e) {
    console.error('Could not import ui.js: ' + e.message);
    console.error('Swipes are untested. That is a failure, not a skip.');
    process.exit(1);
  }
  S.prefs.haptics = false;

  // The Tasks list, as view.tasks.js draws it: a swipe row holding buttons.
  const list = el('div');
  const row = (id) => {
    const r = el('div', { cls: ['swipe-row'], data: { swipe: '', swipeRight: 'taskComplete', id } }, list);
    const tick = el('button', { cls: ['task-check'], data: { act: 'toggleTask', id } }, r);
    const title = el('button', { cls: ['task-main', 'tap'], data: { act: 'editTask', id } }, r);
    return { r, check: tick, title };
  };
  const a = row('a'), b = row('b');

  const ran = [];
  ui.registerActions({
    taskComplete: d => ran.push('taskComplete:' + d.id),
    toggleTask: d => ran.push('toggleTask:' + d.id),
    editTask: d => ran.push('editTask:' + d.id)
  });
  ui.installDelegation();
  ui.installRowSwipes(list);

  const ptr = (target, x, y = 0) => ({ target, clientX: x, clientY: y });
  const click = target => target.dispatch('click', { target, preventDefault() {} });
  // A browser sends pointerdown, moves, pointerup, then click on the button
  // the pointer went down on (the row moved with it).
  function swipe(target, dist) {
    target.dispatch('pointerdown', ptr(target, 100));
    for (let x = 110; x <= 100 + dist; x += 10) target.dispatch('pointermove', ptr(target, x));
    target.dispatch('pointerup', ptr(target, 100 + dist));
    click(target);
  }

  ran.length = 0;
  swipe(a.check, 120);
  check('swiping the check circle completes the task once',
    ran.join() === 'taskComplete:a', ran.join());

  ran.length = 0;
  swipe(a.title, 120);
  check('swiping the title completes it without opening the editor',
    ran.join() === 'taskComplete:a', ran.join());

  ran.length = 0;
  swipe(a.title, 40);
  check('a short drag that does not fire runs nothing',
    ran.join() === '', ran.join());

  ran.length = 0;
  click(b.check);
  check('right after a swipe, a tap on another row still works',
    ran.join() === 'toggleTask:b', ran.join());

  ran.length = 0;
  b.check.dispatch('pointerdown', ptr(b.check, 100));
  b.check.dispatch('pointerup', ptr(b.check, 100));
  click(b.check);
  check('a plain tap (no travel) reaches its button',
    ran.join() === 'toggleTask:b', ran.join());

  // The guard is a window, not a ban: the same row's next tap must work.
  const realNow = Date.now;
  Date.now = () => realNow() + 1000;
  ran.length = 0;
  click(a.check);
  Date.now = realNow;
  check('a later tap on the swiped row works again',
    ran.join() === 'toggleTask:a', ran.join());

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
