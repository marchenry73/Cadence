#!/usr/bin/env node
// Protected time: nothing else may be booked over it, by any route.
//
// "Protect this time — nothing else can be booked over it" was enforced by
// the block sheet only. Quick-add (the sheet and Today's line) and dragging a
// block on Today or Week saved straight away, so the two fastest ways to add
// or move a block walked through the promise. Every route now asks one
// helper, refuseProtected() in sheets.js.
//
//   node tools/test-protected.js
//
// The rule is called directly; both quick-add routes run through their real
// actions (runAction) against a guest store, so nothing is queued or cached.
// The drags need a real pointer, so their wiring is checked in the source.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const read = f => fs.readFileSync(path.join(JS, f), 'utf8');
const mod = f => pathToFileURL(path.join(JS, f)).href;

// Inputs the actions read, and the toast host, by selector.
const nodes = {
  '#toast': { className: '', textContent: '', classList: { remove() {}, contains: () => false },
    setAttribute() {}, removeAttribute() {} },
  '#nlInput': { value: '' },
  'input[name=phrase]': { value: '' }
};
globalThis.document = {
  documentElement: {},
  querySelector: sel => nodes[sel] || null,
  querySelectorAll: () => [],
  getElementById: () => null,
  addEventListener() {}
};
globalThis.window = globalThis.window || { addEventListener() {}, cadenceRerender() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

(async () => {
  let refuseProtected, setLang, S, remove, runAction;
  try {
    ({ setLang } = await import(mod('i18n.js')));
    ({ S, remove } = await import(mod('state.js')));
    ({ runAction } = await import(mod('ui.js')));
    ({ refuseProtected } = await import(mod('sheets.js')));   // registers quickAddCommit
    await import(mod('view.today.js'));                        // registers nlCommit
  } catch (e) {
    console.error('Could not import sheets.js / view.today.js: ' + e.message);
    console.error('Protected time is untested. That is a failure, not a skip.');
    process.exit(1);
  }

  const D = '2026-12-14', OTHER = '2026-12-15';
  const reset = () => {
    S.guest = true;
    S.user = { id: 'u1' };
    S.prefs = { ...S.prefs, haptics: false, clock24: true };
    S.day = D;
    S.routines = [];
    S.events = [
      { id: 'p1', user_id: 'u1', title: 'Deep work', day: D, start_min: 360, end_min: 420, protected: true },
      { id: 'n1', user_id: 'u1', title: 'Lunch', day: D, start_min: 720, end_min: 780, protected: false }
    ];
    nodes['#toast'].textContent = '';
  };
  const said = () => nodes['#toast'].textContent;

  await setLang('en');
  reset();

  // --- the rule ---
  check('overlapping protected time is refused', refuseProtected(D, 390, 450) === true);
  check('and says which block, and when',
    /^Deep work is protected time \(.*6:00.*7:00.*\)$/.test(said()), said());
  nodes['#toast'].textContent = '';
  check('a block inside protected time is refused', refuseProtected(D, 370, 380) === true);
  check('a block covering protected time is refused', refuseProtected(D, 300, 480) === true);
  nodes['#toast'].textContent = '';
  check('ending exactly as it starts is allowed', refuseProtected(D, 300, 360) === false);
  check('starting exactly as it ends is allowed', refuseProtected(D, 420, 480) === false);
  check('an allowed booking says nothing', said() === '', said());
  check('overlapping an unprotected block is allowed', refuseProtected(D, 730, 760) === false);
  check('the same time on another day is allowed', refuseProtected(OTHER, 390, 450) === false);
  check('the protected block itself may move within its own time',
    refuseProtected(D, 380, 440, 'e:p1') === false);
  check('a block that is itself protected may overlap (as the sheet always allowed)',
    refuseProtected(D, 390, 450, null, true) === false);
  remove('events', 'p1');
  check('a deleted protected block guards nothing', refuseProtected(D, 390, 450) === false);
  reset();

  await setLang('fr');
  nodes['#toast'].textContent = '';
  refuseProtected(D, 390, 450);
  check('fr: the refusal is in French, with the title', /Deep work/.test(said()) && !/is protected/.test(said()), said());
  await setLang('en');

  // --- Today's quick-add line (nlCommit), the way the app calls it ---
  reset();
  nodes['#nlInput'].value = 'Gym 6-7am';
  runAction('nlCommit', {});
  check('Today line: a phrase over protected time saves nothing', S.events.length === 2,
    S.events.map(e => e.title + '@' + e.start_min).join(', '));
  check('Today line: and keeps the text so the time can be fixed', nodes['#nlInput'].value === 'Gym 6-7am');
  check('Today line: and says why', /Deep work/.test(said()), said());
  nodes['#nlInput'].value = 'Gym 8-9am';
  runAction('nlCommit', {});
  const gym = S.events.find(e => e.title === 'Gym');
  check('Today line: a free time is still booked', !!gym && gym.start_min === 480 && gym.day === D,
    gym ? `${gym.day} ${gym.start_min}` : 'nothing saved');
  check('Today line: and the line is cleared', nodes['#nlInput'].value === '');

  // --- the quick-add sheet (quickAddCommit) ---
  reset();
  nodes['input[name=phrase]'].value = 'Swim 6:30-7:30am';
  runAction('quickAddCommit', {});
  check('quick-add sheet: a phrase over protected time saves nothing', S.events.length === 2,
    S.events.map(e => e.title + '@' + e.start_min).join(', '));
  check('quick-add sheet: and says why', /Deep work/.test(said()), said());
  nodes['input[name=phrase]'].value = 'Swim 8-9am';
  runAction('quickAddCommit', {});
  check('quick-add sheet: a free time is still booked', S.events.some(e => e.title === 'Swim' && e.start_min === 480));
  nodes['input[name=phrase]'].value = 'Call mum 30m';
  runAction('quickAddCommit', {});
  check('quick-add sheet: a task is never refused (it has no time)', (S.tasks || []).some(x => x.title === 'Call mum'));

  // --- wiring of every route ---
  const sheets = read('sheets.js');
  const today = read('view.today.js');
  const week = read('view.calendar.js');
  check('block sheet asks the helper, honouring its own protect switch',
    /refuseProtected\(draft\.day, start, end, ignore, !!draft\.protectedTime\)\) return;/.test(sheets));
  check('only the helper calls protectedClash in sheets.js',
    (sheets.match(/protectedClash\(/g) || []).length === 1);
  check('Today drag asks the helper with the block itself ignored',
    /refuseProtected\(targetDay, newStart, newStart \+ dur, occ\.key, !!occ\.protected\)/.test(today));
  // \s*, not \n: a Windows checkout has CRLF endings (core.autocrlf), and a
  // bare \n here made this check impossible to pass on the machine that ships.
  check('Today drag puts a refused block back where it was',
    /refuseProtected\(targetDay[^\n]*\{\s*el\.style\.top = origTop \+ 'px';\s*return;/.test(today));
  check('Today drag refuses before it saves',
    today.indexOf('refuseProtected(targetDay') > 0 && today.indexOf('refuseProtected(targetDay') < today.indexOf('moveBlock(occ, S.day, targetDay'));
  check('Week drag asks the helper with the block itself ignored',
    /refuseProtected\(toDay, newStart, newStart \+ dur, occ\.key, !!occ\.protected\)\) return;/.test(week));
  check('Week drag refuses before it saves',
    week.indexOf('refuseProtected(toDay') > 0 && week.indexOf('refuseProtected(toDay') < week.indexOf('moveBlock(occ, fromDay, toDay'));
  check('Week drag clears the transform before it can refuse',
    week.indexOf("node.style.transform = ''") < week.indexOf('refuseProtected(toDay'));

  console.log(failed ? `\n${failed} of ${total} check(s) failed.` : `\nAll ${total} checks passed.`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
