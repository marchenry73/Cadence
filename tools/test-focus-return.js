#!/usr/bin/env node
// Where keyboard focus goes after a sheet closes or the screen repaints.
//
// closeSheet() empties the sheet, and every save re-renders the screen with
// innerHTML. Either way the focused node is gone and focus falls to <body>,
// so a keyboard user started again from the top of the page after every
// edit. The fix remembers the control (focusKey) and finds its rebuilt twin
// (findByKey); both live in util.js so they can be driven here. ui.js reads
// matchMedia at import time and cannot be loaded off-device, so its wiring is
// checked in the source, like test-announce.js does.
//
//   node tools/test-focus-return.js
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

// Just enough of an element: what markup would produce.
const el = (tag, data = {}, id = '') => ({ tagName: tag, id, dataset: { ...data } });

(async () => {
  const { focusKey, findByKey } = await import(pathToFileURL(path.join(root, 'js', 'util.js')).href);

  // ---- the key
  check('no element, no key', focusKey(null) === null);
  check('an id is the whole key', JSON.stringify(focusKey(el('BUTTON', { act: 'x' }, 'qaBtn'))) === '{"id":"qaBtn"}');
  check('a control without id or data-act cannot be found again', focusKey(el('BUTTON', { id: '1' })) === null);
  const row = el('BUTTON', { act: 'editTask', id: 't1' });
  check('data-act plus its data-* identify a row', JSON.stringify(focusKey(row)) === '{"tag":"BUTTON","data":{"act":"editTask","id":"t1"}}');

  // ---- finding the rebuilt twin
  {
    // What a re-render produces: the same markup, new nodes.
    const after = [el('BUTTON', { act: 'editTask', id: 't0' }), el('BUTTON', { act: 'editTask', id: 't1' }),
      el('BUTTON', { act: 'editTask', id: 't2' })];
    check('the rebuilt row is found by its data-id', findByKey(focusKey(row), after) === after[1]);
    check('...not a neighbour with the same action', findByKey(focusKey(el('BUTTON', { act: 'editTask', id: 't9' })), after) === null);
  }
  {
    const after = [el('BUTTON', { act: 'goTab', route: 'tasks' }), el('A', { act: 'goTab', route: 'today' }),
      el('BUTTON', { act: 'goTab', route: 'today' })];
    check('tag is part of the match', findByKey(focusKey(el('BUTTON', { act: 'goTab', route: 'today' })), after) === after[2]);
  }
  {
    // A row dragged a moment ago carries data-just-dragged on the live node.
    // The rebuilt one does not, and must still match.
    const live = el('DIV', { act: 'openBlock', key: 'k1', justDragged: '1', dayHint: '' });
    const after = [el('DIV', { act: 'openBlock', key: 'k1' })];
    check('drag-stamped attributes do not stop a match', findByKey(focusKey(live), after) === after[0]);
  }
  {
    // A key with fewer attributes must not match a richer control, or the
    // generic "add" button would steal focus from a specific row's button.
    const after = [el('BUTTON', { act: 'addTask', day: '2026-12-10' })];
    check('a subset of attributes is not a match', findByKey(focusKey(el('BUTTON', { act: 'addTask' })), after) === null);
  }
  {
    const after = [el('BUTTON', { act: 'more' }), el('BUTTON', { act: 'more' })];
    check('two equal candidates means no guess', findByKey(focusKey(el('BUTTON', { act: 'more' })), after) === null);
  }
  {
    const after = [el('BUTTON', { act: 'editTask', id: 't1' }, 'x'), el('INPUT', {}, 'qaTitle')];
    check('an id key matches by id', findByKey({ id: 'qaTitle' }, after) === after[1]);
    check('a node with an id is not matched by data alone', findByKey(focusKey(row), after) === null);
  }
  check('no key finds nothing', findByKey(null, [row]) === null);
  check('no candidates finds nothing', findByKey(focusKey(row), null) === null);

  // ---- wiring in ui.js
  const ui = read('js/ui.js');
  const open = ui.slice(ui.indexOf('export function openSheet'), ui.indexOf('export function closeSheet'));
  check('openSheet records the opener', /const opener = replacing \? below\.opener/.test(open));
  // inert on the layer underneath blurs whatever was focused in it, so
  // reading activeElement afterwards would always see <body>.
  check('...before the layer underneath goes inert',
    open.indexOf('document.activeElement') > -1 && open.indexOf('document.activeElement') < open.indexOf('below.wrap.inert = true'));
  check('...and before the sheet markup is replaced', open.indexOf('document.activeElement') < open.indexOf('wrap.innerHTML'));
  check('the stack entry keeps the opener and its key', /opener,\s*openerKey:/.test(open));

  const close = ui.slice(ui.indexOf('export function closeSheet'), ui.indexOf('// A sheet must always have a way out'));
  check('closeSheet returns focus', /returnFocus\(top\)/.test(close));
  // The layer underneath has to be reachable before anything in it can take focus.
  check('...after the layer underneath stops being inert',
    close.indexOf('below.wrap.inert = false') > -1 && close.indexOf('below.wrap.inert = false') < close.indexOf('returnFocus(top)'));
  const rf = close.slice(close.indexOf('function returnFocus'));
  check('focus moved elsewhere on purpose is left alone',
    /if \(active && active !== document\.body && !entry\.wrap\.contains\(active\)\) return;/.test(rf));
  check('a detached opener falls back to its rebuilt twin', /refocusByKey\(entry\.openerKey\)/.test(rf));
  check('a text field is never focused on touch (it raises the keyboard)',
    /pointer: coarse\)'\)\.matches && el\.matches\('input,textarea,select'\)/.test(rf));
  check('an inert control is never focused', /closest\('\[inert\]'\)/.test(rf));

  // ---- wiring in app.js
  const app = read('js/app.js');
  const route = app.slice(app.indexOf('function renderRoute'), app.indexOf('function $$tabsSync'));
  check('a same-route repaint remembers the focused control', /const refocus = active && host\.contains\(active\) \? focusKey\(active\)/.test(route));
  check('...read before the markup is replaced', route.indexOf('focusKey(active)') < route.indexOf('host.innerHTML = html'));
  check('...restored after onMount, unless onMount focused something',
    route.indexOf('refocusByKey(refocus, host)') > route.indexOf('view.onMount')
    && /if \(refocus && !host\.contains\(document\.activeElement\)\)/.test(route));
  check('only a same-route repaint does this (navigation focuses the heading)', /const active = sameRoute \?/.test(route));

  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  console.log('\nall focus-return checks passed');
})().catch(e => { console.error(e); process.exit(1); });
