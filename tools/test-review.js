#!/usr/bin/env node
// The weekly review's "Finish review" button belongs to the person looking at it.
//
// S.activity holds every org member's rows. Review checked for a finished
// review without asking whose it was, so once a teammate finished theirs your
// button showed "done", was disabled, and the action refused to log yours: you
// could not earn the review points or the reviews challenge at all.
//
//   node tools/test-review.js
//
// Runs the real view.review.js: render() for the button, and the real
// finishReview action against a guest store, so nothing is queued or cached.
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const mod = f => pathToFileURL(path.join(JS, f)).href;

// setLang writes lang/dir on <html>; ui.js reads prefers-reduced-motion at
// load; toast() looks for #toast and does nothing without one.
globalThis.document = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
let rerenders = 0;
globalThis.window = globalThis;
globalThis.cadenceRerender = () => { rerenders++; };

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

function fakeButton(dataset) {
  const attrs = {};
  return {
    dataset,
    getAttribute: k => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = String(v); },
    hasAttribute: k => k in attrs
  };
}

(async () => {
  let S, weekDays, runAction, review;
  try {
    ({ S, weekDays } = await import(mod('state.js')));
    ({ runAction } = await import(mod('ui.js')));
    review = (await import(mod('view.review.js'))).default;
  } catch (e) {
    console.error('Could not import view.review.js and its modules: ' + e.message);
    console.error('The review button is untested. That is a failure, not a skip.');
    process.exit(1);
  }

  const ME = 'me', THEM = 'them';
  let n = 0;
  const reviewRow = (week, user) =>
    ({ id: 'a' + (++n), user_id: user, kind: 'review-done', detail: week, at: new Date().toISOString(), minutes: 0 });

  function reset(activity) {
    S.guest = true;          // save() stays in memory
    S.user = { id: ME };
    S.weekOffset = 0;
    S.activity = activity;
    rerenders = 0;
  }
  // The button as render() writes it: its class and whether it is disabled.
  const button = () => {
    const m = review.render().match(/<button class="btn (\w+)" data-act="finishReview"[^>]*>/);
    return m ? { kind: m[1], disabled: /\sdisabled/.test(m[0]) } : null;
  };
  const mineFor = week => S.activity.filter(a => a.user_id === ME && a.kind === 'review-done' && a.detail === week);

  const week = weekDays(0)[0];

  reset([]);
  check('nobody has reviewed: the button is offered', button()?.kind === 'primary' && !button().disabled,
    JSON.stringify(button()));

  reset([reviewRow(week, THEM)]);
  check("a teammate's review does not mark mine done", button()?.kind === 'primary' && !button().disabled,
    JSON.stringify(button()));
  runAction('finishReview', fakeButton({ week }));
  check("…and I can still log mine", mineFor(week).length === 1, `${mineFor(week).length} rows`);
  check('…which repaints the screen', rerenders === 1);
  check("…and the teammate's row is untouched", S.activity.some(a => a.user_id === THEM));

  reset([reviewRow(week, ME)]);
  check('my own review marks it done', button()?.kind === 'ghost' && button().disabled, JSON.stringify(button()));
  runAction('finishReview', fakeButton({ week }));
  check('…and a second tap logs nothing', mineFor(week).length === 1, `${mineFor(week).length} rows`);

  reset([reviewRow(weekDays(-1)[0], ME)]);
  check("last week's review does not count for this one", button()?.kind === 'primary');

  if (failed) {
    console.error(`\n${failed} of ${total} failed.`);
    process.exit(1);
  }
  console.log(`\nAll ${total} passed.`);
})().catch(e => { console.error(e); process.exit(1); });
