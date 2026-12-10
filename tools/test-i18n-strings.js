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
  // Pass 12: the screens (Ideal-self editor, onboarding chrome, block sheet,
  // empty states, quick-add, Review's ideal card).
  NEW.push('ideal.titleNew', 'ideal.titleEdit', 'ideal.intro', 'ideal.who', 'ideal.whoPlaceholder',
    'ideal.hoursHead', 'ideal.blankHint', 'ideal.perWeek', 'ideal.identity',
    'ideal.part.morning', 'ideal.part.afternoon', 'ideal.part.evening', 'ideal.part.any',
    'ideal.needCategory', 'ideal.needHours', 'ideal.saved',
    'rev.idealIntro', 'rev.defineIdeal', 'rev.reviseIdeal', 'rev.idealPct', 'rev.idealWhen', 'rev.logged',
    'onb.titleFirst', 'onb.ideas', 'onb.pick', 'onb.skip', 'onb.show', 'onb.pickOne', 'onb.tapAny', 'onb.ready',
    'block.goal', 'block.goalHint', 'block.protect', 'block.protectHint', 'task.noSlotToday',
    'goal.emptyBody', 'goal.showIdeas', 'goal.milestoneHint',
    'task.nothingOpen', 'task.nothingOpenBody', 'today.nlLabel', 'today.nlHint');
  // Pass 13: Settings, the customer's side of a support ticket, the nav label.
  NEW.push('nav.main', 'set.focusStart', 'set.focusEnd', 'set.suggestions', 'set.alertsHead',
    'set.leadTime', 'set.leadMin', 'set.onTime', 'set.tone', 'set.tonePreview', 'set.enableNotifs',
    'set.shade', 'set.notifsOn', 'set.permDenied', 'set.calShare', 'set.calHint', 'set.gcalSync',
    'set.icsImport', 'set.icsExport', 'set.icsDownloaded', 'set.progressHead', 'set.noStatement',
    'set.boardGuest', 'set.nickname', 'set.nicknameHint', 'set.showOnBoard', 'set.nickSaved', 'set.offBoard',
    'ics.imported', 'ics.importedSkipped', 'ics.allDayOnly', 'ics.nothing',
    'gsync.grant', 'gsync.expired', 'gsync.synced', 'gsync.upToDate', 'gsync.apiDisabled',
    'upd.available', 'upd.download', 'upd.soon', 'upd.openWith',
    'sup.kindHelp', 'sup.kindIdea', 'sup.kindBug', 'sup.noSubject', 'sup.answered', 'sup.noneYet',
    'sup.conversation', 'sup.reply');
  // Every slot a key has in English must survive translation, or the value
  // silently vanishes from the sentence (or the raw "{cat}" shows).
  const slotsOf = s => (s.match(/\{\w+\}/g) || []).sort().join(' ');
  for (const code of i18n.LANGS.map(l => l.code).filter(c => c !== 'en')) {
    const pack = (await import(pathToFileURL(path.join(JS, 'lang', code + '.js')).href)).default;
    const gaps = NEW.filter(k => !pack[k]);
    const slotsLost = NEW.filter(k => pack[k] && slotsOf(pack[k]) !== slotsOf(EN[k]));
    check(`${code}: new keys translated, slots kept`, !gaps.length && !slotsLost.length,
      [...gaps, ...slotsLost.map(k => k + ' lost its slot')].join(', '));
  }

  // --- no key is defined twice in one file ---
  // An object literal keeps the LAST value, silently. Pass 10 re-declared
  // 'sup.sent' as 'Sent', which replaced the support form's
  // "Sent. We read every one of these." in English and in all nine packs.
  const dupesIn = text => {
    const seen = new Set(), dupes = new Set();
    for (const m of text.matchAll(/^\s*'([a-z]+\.[\w.]+)':|,\s*'([a-z]+\.[\w.]+)':/gm)) {
      const k = m[1] || m[2];
      (seen.has(k) ? dupes : seen).add(k);
    }
    return [...dupes];
  };
  for (const f of ['i18n.js', ...fs.readdirSync(path.join(JS, 'lang')).map(f => 'lang/' + f)]) {
    const d = dupesIn(read(f));
    check(`${f}: no key defined twice`, !d.length, d.join(', '));
  }
  check('sup.sent is the full support toast', EN['sup.sent'] === 'Sent. We read every one of these.', EN['sup.sent']);

  // --- the pass-12 strings, rendered the way the screens render them ---
  // The category is a slot, not lower-cased into the sentence.
  check('rev.idealPct keeps the category as written',
    t('rev.idealPct', { pct: 73, cat: 'Deep work' }) === '73% of the hours you wanted for Deep work');
  const ideal = await import(pathToFileURL(path.join(JS, 'ideal.js')).href);
  check('every part of the day has a label',
    ideal.PARTS.every(k => t('ideal.part.' + k) !== 'ideal.part.' + k), ideal.PARTS.join(','));
  await setLang('de');
  check('de: part labels follow the language', t('ideal.part.morning') === 'Morgens');
  check('de: quick-add hint keeps the English examples',
    t('today.nlHint', { a: '“Gym 6–7am”', b: '“x”' }).includes('“Gym 6–7am”'));
  await setLang('en');

  // --- pass 13: counts read correctly at 1, and slots are filled ---
  // The old toast pluralised by hand in English ("1 event" / "2 events"),
  // which no other language can share. A label before the number works at
  // any count.
  check('ics.imported reads right at 1', t('ics.imported', { n: 1 }) === 'Events imported: 1');
  check('ics.importedSkipped fills both counts',
    t('ics.importedSkipped', { n: 3, s: 2 }) === 'Events imported: 3 · all-day events skipped: 2');
  check('gsync.synced fills the count', t('gsync.synced', { n: 12 }).endsWith(': 12'));
  check('upd.download carries the version', t('upd.download', { v: '1.4.0' }) === 'Download v1.4.0');
  // Week start uses Intl day names (the shown labels), not a 'Sun'/'Mon' table.
  check('week-start labels are Sunday then Monday', i18n.dayNames(false).slice(0, 2).join() === 'Sunday,Monday',
    i18n.dayNames(false).slice(0, 2).join());
  await setLang('fr');
  check('fr: week-start label is French', i18n.dayNames(false)[1] === 'lundi', i18n.dayNames(false)[1]);
  check('fr: settings heading follows the language', t('set.alertsHead') === 'Rappels et alertes');
  await setLang('en');

  // --- pass 13: a customer's own ticket hides the operator's tools ---
  const settingsSrc = read('view.settings.js');
  check('customer ticket view gates the who-grid on admin', /\$\{admin \? `<div class="ticket-who">/.test(settingsSrc));
  check('customer ticket view has no Mark handled footer', /footer: admin \?/.test(settingsSrc));

  // --- the old literals are gone from the code ---
  const LITERALS = [
    ['app.js', '>or<'], ['app.js', 'Continue with Google'], ['app.js', "'Check your email"],
    ['app.js', 'Skip to content'], ['app.js', 'aria-label="Search"'], ['app.js', 'day streak'],
    ['search.js', "'Today'"], ['search.js', 'placeholder="Find'], ['search.js', 'Nothing matches'],
    ['search.js', "'No due date'"], ['search.js', "'Sun'"],
    ['view.settings.js', "'Support' : 'Customer'"], ['view.settings.js', "toast('Sent'"],
    ['view.calendar.js', 'Nothing scheduled in the next three weeks'],
    ['ideal.js', "'Add a category first'"], ['ideal.js', 'Hours each area deserves'],
    ['ideal.js', "'Ideal self saved'"], ['ideal.js', 'h / week'], ['ideal.js', "'Any time'"],
    ['ideal.js', 'Who do you want to be?'], ['ideal.js', '>Cancel<'],
    ['onboarding.js', 'Show ideas<'], ['onboarding.js', "'Pick at least one'"],
    ['onboarding.js', "'Goal ideas'"], ['onboarding.js', 'add your first block on Today'],
    ['sheets.js', 'Protect this time'], ['sheets.js', "'Serves which goal?'"],
    ['sheets.js', "'No free slot long enough today'"],
    ['view.calendar.js', 'aria-label="Previous month"'], ['view.calendar.js', 'aria-label="Next month"'],
    ['view.goals.js', '<b>No goals yet</b>'], ['view.goals.js', 'Show me ideas'],
    ['view.goals.js', 'Small enough to finish'],
    ['view.tasks.js', '<b>Nothing open</b>'], ['view.tasks.js', 'and it lands here'],
    ['view.today.js', 'aria-label="Add an event'], ['view.today.js', "toast('Try"],
    ['view.review.js', 'ideal self</button>'], ['view.review.js', 'you said you wanted'],
    ['view.review.js', "'Review logged"],
    ['app.js', 'aria-label="Main"'],
    ['view.settings.js', '>Suggestions<'], ['view.settings.js', 'Reminders &amp; alerts'],
    ['view.settings.js', "'On time'"], ['view.settings.js', "[0, 'Sun']"],
    ['view.settings.js', '>Turn on notifications<'], ['view.settings.js', 'notification shade</span>'],
    ['view.settings.js', 'import &amp; share'], ['view.settings.js', '>Sync Google Calendar now<'],
    ['view.settings.js', '>Import a calendar'], ['view.settings.js', 'Progress &amp; the weekly board'],
    ['view.settings.js', "'Edit my ideal self'"], ['view.settings.js', "'Leaderboard nickname'"],
    ['view.settings.js', '>Show me on the weekly board<'], ['view.settings.js', "'Nickname saved'"],
    ['view.settings.js', "'Permission denied'"], ['view.settings.js', "'Calendar file downloaded'"],
    ['view.settings.js', 'all-day skipped'], ['view.settings.js', 'events synced from Google'],
    ['view.settings.js', "'Grant calendar access"], ['view.settings.js', 'Download link coming soon'],
    ['view.settings.js', ">My messages<"], ['view.settings.js', 'You have not written to us yet'],
    ['view.settings.js', '>Conversation<'], ['view.settings.js', 'placeholder="Write a reply'],
    ['view.settings.js', "'Open with…'"], ['view.settings.js', "'(no subject)'"],
    ['view.settings.js', 'marc_h'],
  ];
  for (const [f, s] of LITERALS) check(`${f} no longer hardcodes ${s}`, !read(f).includes(s));

  console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
