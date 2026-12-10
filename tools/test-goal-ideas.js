#!/usr/bin/env node
// Goal ideas must not offer, or add again, a goal the user already has.
//
// Goals -> Ideas showed the same suggestions every time with nothing to say
// one was already taken, so a second tap made a duplicate goal. The decision
// lives in hasGoalTitled() (util.js, DOM-free) and is called here exactly the
// way onboarding.js calls it: with the live goals, the suggestion in the
// current language, and its English original from EN.
//
//   node tools/test-goal-ideas.js
//
// The tap itself is run through the real action (runAction('addSuggested'))
// against a guest store, so nothing is queued or cached, and a stand-in for
// the button.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const read = f => fs.readFileSync(path.join(JS, f), 'utf8');
const mod = f => pathToFileURL(path.join(JS, f)).href;

// setLang writes lang/dir on <html>; ui.js reads prefers-reduced-motion at
// load; toast() looks for #toast and does nothing without one.
globalThis.document = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });

// Just enough of a <button> for the handler: attributes, and the trailing
// mark it swaps.
function fakeButton(dataset) {
  const attrs = {};
  return {
    dataset, html: '',
    getAttribute: k => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = String(v); },
    hasAttribute: k => k in attrs,
    querySelectorAll() { return []; },
    insertAdjacentHTML(_, h) { this.html += h; }
  };
}

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

(async () => {
  let hasGoalTitled, t, setLang, EN, S, runAction;
  try {
    ({ hasGoalTitled } = await import(mod('util.js')));
    ({ t, setLang, EN } = await import(mod('i18n.js')));
    ({ S } = await import(mod('state.js')));
    ({ runAction } = await import(mod('ui.js')));
    await import(mod('onboarding.js'));   // registers addSuggested
  } catch (e) {
    console.error('Could not import onboarding.js and its modules: ' + e.message);
    console.error('Goal ideas are untested. That is a failure, not a skip.');
    process.exit(1);
  }
  const KEY = 'onb.g.finance.0';
  const taken = (goals) => hasGoalTitled(goals, t(KEY), EN[KEY]);

  await setLang('en');
  check('no goals: nothing is taken', taken([]) === false);
  check('undefined goal list is treated as empty', hasGoalTitled(undefined, 'x') === false);
  check('the exact title is taken', taken([{ title: EN[KEY] }]));
  check('case and spacing are ignored',
    taken([{ title: '  build a 3-month   EMERGENCY fund ' }]));
  check('a different goal does not count', !taken([{ title: 'Build a 6-month emergency fund' }]));
  check('a soft-deleted goal does not count', !taken([{ title: EN[KEY], deleted_at: '2026-12-01T00:00:00Z' }]));
  check('a goal with no title does not match an empty suggestion', !hasGoalTitled([{ title: null }], '', '  '));

  // The case the English fallback exists for: tapped in English, viewed later in German.
  await setLang('de');
  check('de: the pack really translates the suggestion', t(KEY) !== EN[KEY]);
  check('de: a goal saved in English still counts', taken([{ title: EN[KEY] }]));
  check('de: a goal saved in German counts', taken([{ title: t(KEY) }]));
  await setLang('en');

  // Every pack carries the new label, and says something other than English.
  const LANGS = fs.readdirSync(path.join(JS, 'lang')).map(f => f.replace(/\.js$/, ''));
  check('EN defines onb.added', typeof EN['onb.added'] === 'string' && EN['onb.added'].length > 0);
  for (const code of LANGS) {
    await setLang(code);
    check(`${code}: onb.added is translated`, t('onb.added') !== EN['onb.added'], t('onb.added'));
  }
  await setLang('en');

  // The tap, through the real action.
  S.guest = true;
  S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, haptics: false };
  S.goals = [];
  const goalsTitled = s => S.goals.filter(g => g.title === s).length;
  const tap = (key, area = 'finance', node = fakeButton({ key, area })) => {
    runAction('addSuggested', node); return node;
  };

  const b1 = tap(KEY);
  check('a tap adds the goal, titled from the key, with its area',
    goalsTitled(EN[KEY]) === 1 && S.goals[0].area === 'finance' && S.goals[0].horizon === 'year'
    && S.goals[0].user_id === 'u1');
  check('the tapped row is now aria-disabled', b1.getAttribute('aria-disabled') === 'true');
  check('and says so to a screen reader', b1.html.includes(EN['onb.added']) && b1.html.includes('sr-only'));
  check('and it is not `disabled`, which would drop focus', !b1.hasAttribute('disabled'));
  tap(KEY, 'finance', b1);
  check('a second tap on the same row adds nothing', goalsTitled(EN[KEY]) === 1);
  tap(KEY);
  check('a fresh row for the same idea (sheet reopened) adds nothing', goalsTitled(EN[KEY]) === 1);
  await setLang('de');
  const bDe = tap(KEY);
  check('in German, an idea first taken in English is not added again',
    S.goals.length === 1 && bDe.getAttribute('aria-disabled') === 'true');
  tap('onb.g.finance.1');
  check('a German tap saves the German title (the user\'s own text from then on)',
    goalsTitled(t('onb.g.finance.1')) === 1 && t('onb.g.finance.1') !== EN['onb.g.finance.1']);
  await setLang('en');
  // Known limit (NIGHT_SHIFT backlog): only the current language and English
  // are compared, so an idea saved in German is offered again in English.
  // Pinned here so a change to it is deliberate.
  check('known limit: the German-saved idea is offered again in English',
    hasGoalTitled(S.goals, t('onb.g.finance.1'), EN['onb.g.finance.1']) === false);
  S.goals = [];

  // Wiring in onboarding.js.
  const src = read('onboarding.js');
  check('the sheet asks hasGoalTitled with the current and English title',
    /hasGoalTitled\(goals, t\(key\), EN\[key\]\)/.test(src));
  check('a tap re-checks before saving',
    /if \(!hasGoalTitled\(mine\('goals'\), title, EN\[d\.key\]\)\)/.test(src));
  check('a taken suggestion is aria-disabled, not disabled (disabled drops focus)',
    /aria-disabled="true"/.test(src) && !/setAttribute\('disabled'/.test(src));
  check('the handler honours aria-disabled (the click layer skips only disabled)',
    /getAttribute\('aria-disabled'\) === 'true'\) return/.test(src));
  check('the title saved comes from the key, not from a data attribute',
    /data-key="\$\{it\.key\}"/.test(src) && !/data-title=/.test(src));
  check('the taken state is spoken, not only a ✓', /sr-only">\$\{esc\(t\('onb\.added'\)\)\}/.test(src));
  const css = fs.readFileSync(path.join(__dirname, '..', 'www', 'css', 'app.css'), 'utf8');
  check('css styles a taken suggestion', /\.goal-idea\[aria-disabled="true"\]/.test(css));

  console.log(failed ? `\n${failed} of ${total} check(s) failed.` : `\nAll ${total} checks passed.`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
