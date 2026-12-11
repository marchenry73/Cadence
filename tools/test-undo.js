#!/usr/bin/env node
// Undo after delete.
//
// Deleting a block, task, goal or category was instant and permanent. Now
// the toast that says "Deleted" carries an Undo button for a few seconds,
// and Undo writes the dropped rows back through restore() in state.js.
//
//   node tools/test-undo.js
//
// undo.js, ui.js's toast and state.js run for real against a guest store
// and a stubbed toast host. Image deletes are watched through undo.js's
// `deps` seam. The four delete actions need a confirm sheet, so their
// wiring is checked in the source.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const read = f => fs.readFileSync(path.join(JS, f), 'utf8').replace(/\r/g, '');
const mod = f => pathToFileURL(path.join(JS, f)).href;

// ---- a toast host just real enough for toast(): attributes, classes,
// one button whose click handler the test can fire, and listeners.
const listeners = {};          // document-level, by event name
function makeHost() {
  const attrs = { 'aria-hidden': 'true' };
  const cls = new Set();
  const host = {
    dataset: {}, inert: false, _html: '', _text: '', button: null, hostListeners: {},
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: k => { delete attrs[k]; },
    getAttribute: k => (k in attrs ? attrs[k] : null),
    addEventListener: (ev, fn) => { (host.hostListeners[ev] ||= []).push(fn); },
    matches: () => false,
    contains: n => !!n && n === host.button,
    querySelector: sel => (sel === '.toast-act' ? host.button : null),
    classList: {
      add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c),
      toggle: (c, on) => (on ? cls.add(c) : cls.delete(c))
    },
    get className() { return [...cls].join(' '); },
    set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => cls.add(c)); },
    get textContent() { return host._text; },
    set textContent(v) { host._text = String(v); host._html = ''; host.button = null; },
    get innerHTML() { return host._html; },
    set innerHTML(v) {
      host._html = String(v);
      host._text = host._html.replace(/<[^>]+>/g, '');
      const handlers = [];
      host.button = /<button/.test(v)
        ? { addEventListener: (ev, fn) => { if (ev === 'click') handlers.push(fn); }, click: () => handlers.forEach(f => f()) }
        : null;
    }
  };
  return host;
}
let host = makeHost();
const bodyCls = new Set();
globalThis.document = {
  documentElement: {},
  body: { classList: { contains: c => bodyCls.has(c) } },
  activeElement: null,
  visibilityState: 'visible',
  querySelector: sel => (sel === '#toast' ? host : null),
  querySelectorAll: () => [],
  getElementById: () => null,
  addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); }
};
globalThis.window = globalThis.window || { addEventListener() {}, cadenceRerender() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const fire = (ev, e = {}) => (listeners[ev] || []).forEach(fn => fn({ preventDefault() {}, ...e }));

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

(async () => {
  let S, remove, restore, undo, ui, setLang;
  try {
    ({ setLang } = await import(mod('i18n.js')));
    ({ S, remove, restore } = await import(mod('state.js')));
    ui = await import(mod('ui.js'));
    undo = await import(mod('undo.js'));
  } catch (e) {
    console.error('Could not import undo.js: ' + e.message);
    console.error('Undo is untested. That is a failure, not a skip.');
    process.exit(1);
  }
  const deleted = [];
  undo.deps.deleteImage = p => { deleted.push(p); return Promise.resolve(); };

  const reset = () => {
    undo.commitUndo();
    ui.hideToast();
    deleted.length = 0;
    host = makeHost();
    bodyCls.clear();
    document.activeElement = null;
    S.guest = true;
    S.user = { id: 'u1' };
    S.prefs = { ...S.prefs, haptics: false };
    S.tasks = [
      { id: 't1', user_id: 'u1', title: 'Call the bank', est_min: 30, updated_at: '2026-12-01T00:00:00.000Z' },
      { id: 't2', user_id: 'u1', title: 'Water plants' }
    ];
    S.goals = [{ id: 'g1', user_id: 'u1', title: 'Run 10k' }];
    S.events = [{ id: 'e1', user_id: 'u1', title: 'Gym', day: '2026-12-14', start_min: 420, end_min: 480, image_path: 'u1/gym.jpg' }];
    S.routines = [{ id: 'r1', user_id: 'u1', title: 'Standup', days: [1, 2], skip_dates: ['2026-12-01'] }];
  };
  const deleteTask = id => {
    const rows = undo.snapshot('tasks', [S.tasks.find(x => x.id === id)]);
    remove('tasks', id);
    undo.offerUndo({ rows });
  };

  // ---- the toast offers Undo, and Undo puts the row back as it was
  reset();
  deleteTask('t1');
  check('the task is gone after delete', !S.tasks.some(x => x.id === 't1'));
  check('the toast says Deleted', host.textContent.includes('Deleted'), host.textContent);
  check('the toast has an Undo button', !!host.button && /Undo/.test(host.innerHTML), host.innerHTML);
  check('a toast with a button is not aria-hidden (a button cannot be)', host.getAttribute('aria-hidden') === null);
  check('its words are aria-hidden, so announce() speaks them once', /class="toast-msg" aria-hidden="true"/.test(host.innerHTML));
  check('it can be clicked (has-action turns pointer events on)', host.classList.contains('has-action') && host.classList.contains('on'));
  host.button.click();
  const t1 = S.tasks.find(x => x.id === 't1');
  check('Undo puts the task back', !!t1);
  check('with every field it had', t1 && t1.title === 'Call the bank' && t1.est_min === 30);
  check('un-deleted: deleted_at is null, so the server row comes back too', t1 && t1.deleted_at === null);
  check('with a newer updated_at than it had, so it beats the tombstone', t1 && t1.updated_at > '2026-12-01T00:00:00.000Z');
  check('the toast now says Restored, with no button', host.textContent.includes('Restored') && !host.button, host.textContent);
  check('nothing is left to undo', !undo.undoPending());
  check('a second Undo does nothing', undo.runUndo() === false && S.tasks.filter(x => x.id === 't1').length === 1);

  // ---- images wait for the window to close
  reset();
  {
    const rows = undo.snapshot('events', [S.events[0]]);
    remove('events', 'e1');
    undo.offerUndo({ rows, images: ['u1/gym.jpg'] });
    check('a deleted block\'s image is NOT deleted while Undo is offered', deleted.length === 0, deleted.join());
    undo.runUndo();
    check('undone: the block is back pointing at its image', S.events.find(e => e.id === 'e1')?.image_path === 'u1/gym.jpg');
    check('undone: the image was never deleted', deleted.length === 0, deleted.join());
  }
  reset();
  {
    const rows = undo.snapshot('events', [S.events[0]]);
    remove('events', 'e1');
    undo.offerUndo({ rows, images: ['u1/gym.jpg', 'u1/gym.jpg', null] });
    ui.hideToast();   // what the timer does
    check('when the toast goes, the image is deleted (once, nulls dropped)', deleted.length === 1 && deleted[0] === 'u1/gym.jpg', deleted.join());
    check('and Undo is no longer possible', !undo.undoPending() && undo.runUndo() === false);
    check('and the block stays deleted', !S.events.some(e => e.id === 'e1'));
  }

  // ---- one window at a time: the next delete or toast closes the last
  reset();
  {
    const rows = undo.snapshot('events', [S.events[0]]);
    remove('events', 'e1');
    undo.offerUndo({ rows, images: ['u1/gym.jpg'] });
    deleteTask('t2');
    check('a second delete commits the first (its image goes)', deleted.join() === 'u1/gym.jpg', deleted.join());
    undo.runUndo();
    check('Undo then restores only the newest delete', S.tasks.some(x => x.id === 't2') && !S.events.some(e => e.id === 'e1'));
  }
  reset();
  deleteTask('t1');
  ui.toast('Saved', 'good');
  check('any other toast closes the window', !undo.undoPending());
  check('and puts the host back to aria-hidden text', host.getAttribute('aria-hidden') === 'true' && !host.button);

  // ---- nothing to undo: a plain toast, images go at once
  reset();
  undo.offerUndo({ rows: [], images: ['u1/x.jpg'] });
  check('no rows (a Google-linked delete): plain Deleted, no button', host.textContent === 'Deleted' && !host.button, host.innerHTML);
  check('no rows: images are deleted straight away', deleted.join() === 'u1/x.jpg', deleted.join());

  // ---- leaving the app closes the window, so files are not orphaned
  reset();
  {
    const rows = undo.snapshot('events', [S.events[0]]);
    remove('events', 'e1');
    undo.offerUndo({ rows, images: ['u1/gym.jpg'] });
    document.visibilityState = 'hidden';
    fire('visibilitychange');
    document.visibilityState = 'visible';
    check('going to the background deletes the deferred image', deleted.join() === 'u1/gym.jpg', deleted.join());
    check('and hides the toast, whose Undo would now do nothing', !host.classList.contains('on'));
    check('and makes the hidden button unreachable (inert)', host.inert === true);
  }

  // ---- Ctrl/Cmd+Z
  reset();
  deleteTask('t1');
  document.activeElement = { tagName: 'INPUT' };
  fire('keydown', { key: 'z', ctrlKey: true });
  check('Ctrl+Z while typing is left to the field', undo.undoPending() && !S.tasks.some(x => x.id === 't1'));
  document.activeElement = null;
  bodyCls.add('sheet-open');
  fire('keydown', { key: 'z', ctrlKey: true });
  check('Ctrl+Z with a sheet open does nothing', undo.undoPending());
  bodyCls.clear();
  fire('keydown', { key: 'z', ctrlKey: true, shiftKey: true });
  check('Ctrl+Shift+Z (redo) is not undo', undo.undoPending());
  fire('keydown', { key: 'Z', metaKey: true });
  check('Cmd+Z undoes the delete', S.tasks.some(x => x.id === 't1') && !undo.undoPending());

  // ---- restore() itself
  reset();
  restore('routines', { id: 'r1', skip_dates: [] });
  const r1 = S.routines.find(r => r.id === 'r1');
  check('restoring a row still present patches it (a skip rolled back)', r1.skip_dates.length === 0 && r1.title === 'Standup');
  S.tasks.push({ id: 'shared', user_id: 'u2', title: 'Theirs' });
  const theirs = { ...S.tasks.find(x => x.id === 'shared') };
  remove('tasks', 'shared');
  restore('tasks', theirs);
  check('restore keeps the row\'s own user_id (save() would stamp ours)', S.tasks.find(x => x.id === 'shared')?.user_id === 'u2');
  check('restore of an unknown table or no id is a no-op', restore('nope', { id: 'x' }) === null && restore('tasks', {}) === null);

  // ---- snapshot copies, so later mutation cannot change what comes back
  reset();
  {
    const live = S.routines[0];
    const snap = undo.snapshot('routines', [live, undefined]);
    live.skip_dates.push('2026-12-02');
    check('snapshot drops missing rows', snap.length === 1);
    check('snapshot is a deep copy', snap[0].row.skip_dates.length === 1);
  }

  // ---- French
  reset();
  await setLang('fr');
  deleteTask('t1');
  check('French: Supprimé · Annuler', host.textContent.includes('Supprimé') && /Annuler/.test(host.innerHTML), host.innerHTML);
  host.button.click();
  check('French: Restauré', host.textContent.includes('Restauré'), host.textContent);
  await setLang('en');

  // ---- the delete actions are wired to it (they need a confirm sheet)
  const sheets = read('sheets.js');
  const body = name => {
    const at = sheets.indexOf(`  ${name}: async () => {`);
    return at < 0 ? '' : sheets.slice(at, sheets.indexOf('\n  },', at));
  };
  for (const [act, table] of [['taskDelete', 'tasks'], ['goalDelete', 'goals'], ['catDelete', 'categories'], ['blockDelete', 'events']]) {
    const b = body(act);
    check(`${act} snapshots ${table} before removing`, b.indexOf(`snapshot('${table}'`) > -1
      && b.indexOf(`snapshot('${table}'`) < b.indexOf(`remove('${table}'`) || (act === 'blockDelete' && /snapshot\('events'/.test(b)), act);
    check(`${act} offers Undo instead of a bare Deleted`, /offerUndo\(/.test(b) && !/toast\(t\('msg\.deleted'\)\)/.test(b), act);
    check(`${act} refuses Undo for a Google-linked row`, /undoable\(rows\)/.test(b), act);
  }
  const bd = body('blockDelete');
  check('blockDelete: a series snapshot takes its overrides too', /snapshot\('events', mine\('events'\)\.filter\(e => e\.routine_id === routine\.id\)\)/.test(bd));
  check('blockDelete: overrides\' images are deferred', /removeRoutineAndOverrides\(routine\.id, \{ deferImages: true \}\)/.test(bd));
  check('blockDelete: the event\'s own image is kept by the sheet while undoable', /draft\.kept = ownImage/.test(bd));
  check('undoable() rejects rows with an external_id', /const undoable = entries => [^\n]*!row\.external_id/.test(sheets));
  check('blockSave\'s clear-all-days delete still removes images at once',
    /else removeRoutineAndOverrides\(draft\.routine_id\);/.test(sheets) && /if \(!deferImages\) images\.forEach\(p => deleteImage\(p\)\)/.test(sheets));

  const sw = fs.readFileSync(path.join(JS, '..', 'sw.js'), 'utf8');
  check('undo.js is in the service worker shell (offline boot)', /'\.\/js\/undo\.js'/.test(sw));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
