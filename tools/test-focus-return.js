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
    route.indexOf('restoreFocus(host, refocus, neighbours)') > route.indexOf('view.onMount')
    && /if \(refocus && focusLost\(\)\)/.test(route));
  check('only a same-route repaint does this (navigation focuses the heading)', /const active = sameRoute \?/.test(route));
  check('neighbours are read before the markup is replaced (the deleted row is still in the list)',
    route.indexOf('siblingKeys(active') > -1 && route.indexOf('siblingKeys(active') < route.indexOf('host.innerHTML = html'));
  const restore = app.slice(app.indexOf('function restoreFocus'), app.indexOf('function $$tabsSync'));
  const at = s => restore.indexOf(s);
  check('restoreFocus tries the twin, then checks the row is gone, then neighbours, then the heading',
    at('refocusByKey(key, host)') > -1
    && at('refocusByKey(key, host)') < at('matchesKey(key, el)')
    && at('matchesKey(key, el)') < at('neighbours.some')
    && at('neighbours.some') < at("moveFocus($('#routeTitle'))"));

  // ---- after a delete: the neighbours
  {
    const { siblingKeys, matchesKey, focusLost } = await import(pathToFileURL(path.join(root, 'js', 'util.js')).href);
    const t = id => el('BUTTON', { act: 'editTask', id });
    const tick = id => el('BUTTON', { act: 'toggleTask', id });
    // The tick buttons sit between the rows, as they do on screen.
    const list = [el('BUTTON', {}, 'routeSearch'), tick('a'), t('a'), tick('b'), t('b'), tick('c'), t('c')];
    const keys = k => JSON.stringify(k.map(x => x.data.id));
    check('a middle row hands over to the next row, then the previous', keys(siblingKeys(list[4], list)) === '["c","a"]');
    check('the last row has only the previous', keys(siblingKeys(list[6], list)) === '["b"]');
    check('the first row has only the next', keys(siblingKeys(list[2], list)) === '["b"]');
    check('neighbours are the same kind of control (an open button never hands over to a tick)',
      siblingKeys(list[4], list).every(k => k.data.act === 'editTask'));
    check('the only row has no neighbours', siblingKeys(list[2], [list[1], list[2]]).length === 0);
    check('a control with an id is not a row', siblingKeys(list[0], list).length === 0);
    check('an element not in the list has no neighbours', siblingKeys(t('z'), list).length === 0);
    check('no element, no neighbours', siblingKeys(null, list).length === 0);
    // A duplicate of the focused row (same key) would hand focus to... itself,
    // which no longer exists after the delete. Skip past it.
    const dup = [t('a'), t('b'), t('b'), t('c')];
    check('a duplicate of the deleted row is skipped', keys(siblingKeys(dup[1], dup)) === '["c","a"]');
    // The tag is part of "same kind", as it is part of the key.
    const mixed = [el('DIV', { act: 'openBlock', key: 'k1' }), el('BUTTON', { act: 'openBlock', key: 'k2' }),
      el('DIV', { act: 'openBlock', key: 'k3' })];
    check('a different tag is not a sibling', JSON.stringify(siblingKeys(mixed[0], mixed).map(k => k.data.key)) === '["k3"]');
    // Drag stamps do not count toward identity here either.
    const dragged = [el('DIV', { act: 'openBlock', key: 'k1', justDragged: '1' }), el('DIV', { act: 'openBlock', key: 'k2' })];
    check('a drag-stamped row still finds its neighbour', JSON.stringify(siblingKeys(dragged[0], dragged)) === '[{"tag":"DIV","data":{"act":"openBlock","key":"k2"}}]');

    // What the repaint does with them, end to end on the pure parts: the
    // deleted row is gone from the rebuilt list, its next neighbour is there.
    const before = [t('a'), t('b'), t('c')];
    const nb = siblingKeys(before[1], before);
    const after = [t('a'), t('c')];
    check('after the delete, the row is gone', !after.some(x => matchesKey(focusKey(before[1]), x)));
    check('...and focus goes to the row that took its place', findByKey(nb[0], after) === after[1]);
    const afterLast = [t('a')];
    check('...or, if it was last, the one before it',
      findByKey(nb[0], afterLast) === null && findByKey(nb[1], afterLast) === afterLast[0]);

    check('matchesKey: no key, no match', matchesKey(null, t('a')) === false);
    check('matchesKey: no element, no match', matchesKey(focusKey(t('a')), null) === false);

    const body = {};
    check('focus on <body> is lost', focusLost({ activeElement: body, body }) === true);
    check('focus on a detached node is lost', focusLost({ activeElement: { isConnected: false }, body }) === true);
    check('no active element is lost', focusLost({ activeElement: null, body }) === true);
    check('focus on a live control is not lost (a sheet opened meanwhile keeps it)',
      focusLost({ activeElement: { isConnected: true }, body }) === false);
  }

  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  console.log('\nall focus-return checks passed');
})().catch(e => { console.error(e); process.exit(1); });
