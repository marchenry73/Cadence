#!/usr/bin/env node
// Strings that stayed English whatever language the app was set to.
//
// The search sheet never imported t(), and the sign-in screen, skip link,
// streak toast and support thread each had a few hardcoded labels. Nothing
// noticed: check-i18n.js only compares the language packs against EN, so a
// string that never became a key is invisible to it.
//
// This file drives whenLabel() the way the app does (after setLang), checks
// t() substitution with user text, and checks that every key the code asks
// for exists in English - a key missing there renders as the raw key.
//
//   node tools/test-i18n-strings.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

process.env.TZ = 'America/Toronto';

const JS = path.join(__dirname, '..', 'www', 'js');
const read = f => fs.readFileSync(path.join(JS, f), 'utf8');

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

// setLang writes lang/dir on <html>; that is all it needs from a document.
// ui.js (imported by search.js) reads prefers-reduced-motion at load.
globalThis.document = { documentElement: {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });

(async () => {
  const i18n = await import(pathToFileURL(path.join(JS, 'i18n.js')).href);
  const util = await import(pathToFileURL(path.join(JS, 'util.js')).href);
  let search;
  try {
    search = await import(pathToFileURL(path.join(JS, 'search.js')).href);
  } catch (e) {
    console.error('Could not import search.js: ' + e.message);
    console.error('whenLabel is untested. That is a failure, not a skip.');
    process.exit(1);
  }
  const { t, setLang, EN } = i18n;
  const { whenLabel } = search;
  const today = util.todayISO();
  const day = n => util.addDays(today, n);

  // --- t() substitution ---
  check('t() fills a slot', t('search.none', { q: 'gym' }) === 'Nothing matches “gym”.');
  // A string replacement would turn "$&" into the matched "{q}".
  check('t() inserts "$&" literally', t('search.none', { q: 'a$&b' }) === 'Nothing matches “a$&b”.',
    t('search.none', { q: 'a$&b' }));
  check("t() inserts \"$'\" literally", t('search.none', { q: "$'" }) === "Nothing matches “$'”.");
  check('t() stringifies numbers', t('app.streakToast', { n: 4 }) === 'Day streak: 4 — keep it alive');

  // --- whenLabel in English ---
  check('today', whenLabel(today) === 'Today', whenLabel(today));
  check('tomorrow', whenLabel(day(1)) === 'Tomorrow', whenLabel(day(1)));
  check('yesterday', whenLabel(day(-1)) === 'Yesterday', whenLabel(day(-1)));
  const in3 = whenLabel(day(3));
  check('3 days out says "in 3 days"', /· in 3 days$/.test(in3), in3);
  const ago3 = whenLabel(day(-3));
  check('3 days back says "3 days ago"', /· 3 days ago$/.test(ago3), ago3);
  const far = whenLabel(day(30));
  check('a month out has no distance', !far.includes('·'), far);
  // The month is a word: "10/12" means different days to different readers.
  const month = new Intl.DateTimeFormat('en', { month: 'short' }).format(util.fromISO(day(30)));
  check('the month is spelled, not numbered', far.includes(month) && !/\d+\/\d+/.test(far), far);
  check('8 days out has no distance', !whenLabel(day(8)).includes('·'));
  check('7 days out keeps it', whenLabel(day(7)).includes('·'));

  // --- whenLabel follows the language ---
  await setLang('fr');
  check('fr: tomorrow', whenLabel(day(1)) === 'Demain', whenLabel(day(1)));
  check('fr: yesterday', whenLabel(day(-1)) === 'Hier', whenLabel(day(-1)));
  const fr3 = whenLabel(day(3));
  check('fr: distance is French', /dans 3/.test(fr3) && !/in 3/.test(fr3), fr3);
  check('fr: search hint is French', t('search.hint') !== EN['search.hint']);
  await setLang('ru');
  const ru2 = whenLabel(day(2)), ru5 = whenLabel(day(5));
  // Intl carries the plural rules t() cannot: 2 дня, 5 дней. (Only in the
  // long style; the short one abbreviates both to "дн.".)
  check('ru: plural form changes between 2 and 5 days',
    ru2.split('· ')[1].replace('2', '') !== ru5.split('· ')[1].replace('5', ''), `${ru2} | ${ru5}`);
  await setLang('hi');
  check('hi: yesterday differs from tomorrow', whenLabel(day(-1)) !== whenLabel(day(1)));
  await setLang('en');

  // --- every t('key') the code asks for exists in English ---
  const files = fs.readdirSync(JS).filter(f => f.endsWith('.js'));
  const missing = [];
  for (const f of files) {
    // A key ending in "." is a prefix for a computed key (t('cal.' + x)).
    for (const m of read(f).matchAll(/\bt\(\s*'([a-zA-Z0-9_.]*[a-zA-Z0-9_])'/g)) {
      if (!(m[1] in EN)) missing.push(`${f}: ${m[1]}`);
    }
  }
  check('every t() key exists in EN', !missing.length, missing.join(', '));

  // --- every new key is translated in every pack ---
  const NEW = ['app.yesterday', 'app.skip', 'app.streakToast', 'auth.or', 'auth.google',
    'auth.checkEmail', 'auth.confirmEmail', 'search.hint', 'search.none', 'search.placeholder',
    'search.results', 'search.task', 'search.goal', 'search.noDue', 'search.noTarget',
    'sup.fromSupport', 'sup.fromCustomer', 'sup.sent', 'cal.agendaEmpty'];
  for (const code of i18n.LANGS.map(l => l.code).filter(c => c !== 'en')) {
    const pack = (await import(pathToFileURL(path.join(JS, 'lang', code + '.js')).href)).default;
    const gaps = NEW.filter(k => !pack[k]);
    const slotsLost = ['search.none', 'app.streakToast']
      .filter(k => pack[k] && !pack[k].includes(EN[k].match(/\{\w+\}/)[0]));
    check(`${code}: new keys translated, slots kept`, !gaps.length && !slotsLost.length,
      [...gaps, ...slotsLost.map(k => k + ' lost its slot')].join(', '));
  }

  // --- the old literals are gone from the code ---
  const LITERALS = [
    ['app.js', '>or<'], ['app.js', 'Continue with Google'], ['app.js', "'Check your email"],
    ['app.js', 'Skip to content'], ['app.js', 'aria-label="Search"'], ['app.js', 'day streak'],
    ['search.js', "'Today'"], ['search.js', 'placeholder="Find'], ['search.js', 'Nothing matches'],
    ['search.js', "'No due date'"], ['search.js', "'Sun'"],
    ['view.settings.js', "'Support' : 'Customer'"], ['view.settings.js', "toast('Sent'"],
    ['view.calendar.js', 'Nothing scheduled in the next three weeks'],
  ];
  for (const [f, s] of LITERALS) check(`${f} no longer hardcodes ${s}`, !read(f).includes(s));

  console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
