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

  // --- every key is translated in every pack, slots intact ---
  // Passes 10-13 kept a hand-written list of "new" keys here, and 90 older
  // keys sat untranslated in all nine packs outside it. Since pass 16 every
  // pack is complete, so the check is simply every English key.
  // Every slot a key has in English must survive translation, or the value
  // silently vanishes from the sentence (or the raw "{cat}" shows).
  const slotsOf = s => (s.match(/\{\w+\}/g) || []).sort().join(' ');
  const ALL = Object.keys(EN);
  for (const code of i18n.LANGS.map(l => l.code).filter(c => c !== 'en')) {
    const pack = (await import(pathToFileURL(path.join(JS, 'lang', code + '.js')).href)).default;
    const gaps = ALL.filter(k => !pack[k]);
    const slotsLost = ALL.filter(k => pack[k] && slotsOf(pack[k]) !== slotsOf(EN[k]));
    const stray = Object.keys(pack).filter(k => !(k in EN));
    check(`${code}: every key translated, slots kept`, !gaps.length && !slotsLost.length && !stray.length,
      [...gaps, ...slotsLost.map(k => k + ' lost its slot'), ...stray.map(k => k + ' is not an English key')].join(', '));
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

  // --- pass 16: the duration fragments, filled the way the screens fill them ---
  check('today.left reads "25m left"', t('today.left', { t: '25m' }) === '25m left', t('today.left', { t: '25m' }));
  check('goal.thisWeek reads "3h this week"', t('goal.thisWeek', { t: '3h' }) === '3h this week');
  for (const code of ['de', 'ja', 'ar']) {
    await setLang(code);
    const left = t('today.left', { t: '25m' }), wk = t('goal.thisWeek', { t: '3h' });
    check(`${code}: duration fragments are translated and keep the duration`,
      left.includes('25m') && left !== '25m left' && wk.includes('3h') && wk !== '3h this week', `${left} | ${wk}`);
    check(`${code}: Review and guest banner are translated`,
      t('rev.timeWent') !== EN['rev.timeWent'] && t('guest.bannerTitle') !== EN['guest.bannerTitle']);
  }
  await setLang('en');

  // --- pass 13: a customer's own ticket hides the operator's tools ---
  const settingsSrc = read('view.settings.js');
  check('customer ticket view gates the who-grid on admin', /\$\{admin \? `<div class="ticket-who">/.test(settingsSrc));
  check('customer ticket view has no Mark handled footer', /footer: admin \?/.test(settingsSrc));

  // --- pass 22: onboarding content and suggested categories ---
  // These keys are computed (t('onb.i.' + k)), so the static t() check above
  // cannot see them. Read the area list and per-area count from the source,
  // the way the code builds them, and require every key in EN.
  const onbSrc = read('onboarding.js');
  const areasM = onbSrc.match(/const AREAS = \[([^\]]*)\]/);
  const perM = onbSrc.match(/const GOALS_PER_AREA = (\d+);/);
  const areas = areasM ? [...areasM[1].matchAll(/'([a-z]+)'/g)].map(m => m[1]) : [];
  const per = perM ? Number(perM[1]) : 0;
  check('onboarding: area list and goal count found in source', areas.length === 9 && per === 3,
    `${areas.length} areas, ${per} per area`);
  const onbKeys = areas.flatMap(a => [`onb.i.${a}`, ...Array.from({ length: per }, (_, i) => `onb.g.${a}.${i}`)]);
  const catKeys = ['onboarding.js', 'view.settings.js']
    .flatMap(f => [...read(f).matchAll(/key: '([a-zA-Z.]+)'/g)].map(m => m[1]));
  check('onboarding/settings: category keys found in source', catKeys.length === 12, String(catKeys.length));
  const contentKeys = [...onbKeys, ...catKeys];
  check('onboarding/settings: every computed key exists in EN',
    contentKeys.every(k => k in EN), contentKeys.filter(k => !(k in EN)).join(', '));
  check('onboarding: an area key has no goal past the count', !(`onb.g.${areas[0]}.${per}` in EN));
  check('onboarding: chips and suggestions go through t()',
    /t\('onb\.i\.' \+ k\)/.test(onbSrc) && /const key = `onb\.g\.\$\{k\}\.\$\{i\}`/.test(onbSrc)
    && /title: t\(key\)/.test(onbSrc));
  check('onboarding: starter categories are named through t()', /name: t\(c\.key\)/.test(onbSrc));
  check('settings: a suggestion is hidden by its English name too', /EN\[s\.key\]\.toLowerCase\(\)/.test(settingsSrc));
  // A suggested goal is saved as the user's own text, so the pack's version
  // is what lands in the database. Every goal and interest must really be
  // translated in every pack, not just present.
  for (const code of i18n.LANGS.map(l => l.code).filter(c => c !== 'en')) {
    await setLang(code);
    const same = onbKeys.filter(k => t(k) === EN[k]);
    check(`${code}: all ${onbKeys.length} interests and goals are translated`, !same.length, same.join(', '));
    const slotless = onbKeys.filter(k => /\d/.test(EN[k]) && !/[\d٠-٩]/.test(t(k)));
    check(`${code}: goals keep their numbers`, !slotless.length, slotless.join(', '));
  }
  await setLang('en');
  check('en: a goal reads as written', t('onb.g.finance.0') === 'Build a 3-month emergency fund');

  // --- badges and the monthly challenge ---
  // Their keys are computed from the code, so the scan above misses them.
  const game = await import(pathToFileURL(path.join(JS, 'gamify.js')).href);
  const gameKeys = [...game.BADGES.flatMap(b => [game.textKey('badge', b), game.textKey('badge', b) + '.hint']),
    ...game.CHALLENGES.map(c => game.textKey('chal', c))];
  check('every badge and challenge has its text', gameKeys.length === 28 && gameKeys.every(k => k in EN), gameKeys.filter(k => !(k in EN)).join(', '));
  for (const code of i18n.LANGS.map(l => l.code).filter(c => c !== 'en')) {
    await setLang(code);
    const same = gameKeys.filter(k => t(k) === EN[k]);
    const lost = gameKeys.filter(k => (EN[k].match(/\d+/g) || []).some(n => !(t(k).match(/\d+/g) || []).includes(n)));
    check(`${code}: badges and challenges are translated, numbers kept`, !same.length && !lost.length, [...same, ...lost].join(', '));
  }
  await setLang('en');

  // --- the old literals are gone from the code ---
  const LITERALS = [
    ['app.js', '>or<'], ['app.js', 'Continue with Google'], ['app.js', "'Check your email"],
    ['app.js', 'Skip to content'], ['app.js', 'aria-label="Search"'], ['app.js', 'day streak'],
    ['search.js', "'Today'"], ['search.js', 'placeholder="Find'], ['search.js', 'Nothing matches'],
    ['search.js', "'No due date'"], ['search.js', "'Sun'"],
    ['view.settings.js', "'Support' : 'Customer'"], ['view.settings.js', "toast('Sent'"],
    ['view.calendar.js', 'Nothing scheduled in the next three weeks'],
    ['view.review.js', '% of plan kept'], ['view.review.js', "'unplanned time'"],
    ['view.review.js', '(you)'], ['view.review.js', 'needs somewhere to save your score'],
    ['view.review.js', "|| 'anon'"],
    ['ideal.js', "'Add a category first'"], ['ideal.js', 'Hours each area deserves'],
    ['ideal.js', "'Ideal self saved'"], ['ideal.js', 'h / week'], ['ideal.js', "'Any time'"],
    ['ideal.js', 'Who do you want to be?'], ['ideal.js', '>Cancel<'],
    ['onboarding.js', 'Show ideas<'], ['onboarding.js', "'Pick at least one'"],
    ['onboarding.js', "'Goal ideas'"], ['onboarding.js', 'add your first block on Today'],
    ['onboarding.js', 'Fitness & health'], ['onboarding.js', 'Run a 5k'],
    ['onboarding.js', "name: 'Deep work'"], ['view.settings.js', "name: 'Deep work'"],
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
    // Pass 16: two literals glued after a duration, invisible to check-i18n.
    ['view.today.js', '))} left<'], ['view.goals.js', '))))} this week<'],
    // Pass 26: the task sheet's checklist.
    ['sheets.js', '>Steps<'], ['sheets.js', 'placeholder="Add a step"'],
    // Pass 29: "Find me a time" - the badge and every reason line.
    ['sheets.js', '>Best<'], ['suggest.js', "'inside your focus hours'"],
    ['view.review.js', '>efficiency<'], ['view.goals.js', '💡 Ideas'], ['view.goals.js', '>${h}<'], ['sheets.js', '>${h}<'],
    ['suggest.js', "'your next real opening'"], ['suggest.js', "before it’s due'"],
  ];
  for (const [f, s] of LITERALS) check(`${f} no longer hardcodes ${s}`, !read(f).includes(s));

  // --- pass 29: suggestions explain themselves in the user's language ---
  // Called the way sheets.js calls it, after setLang, and the answer read
  // back: a source scan alone cannot tell a translated reason from a key.
  let suggest = null;
  try {
    suggest = await import(pathToFileURL(path.join(JS, 'suggest.js')).href);
  } catch (e) {
    check('suggest.js imports off-device', false, e.message);
  }
  if (suggest) {
    const WHY = ['sug.whyDue', 'sug.whyFocus', 'sug.whyDaypart', 'sug.whyRoom', 'sug.whySoon', 'sug.whyMostlyFocus', 'sug.whyNext'];
    const tomorrow = util.addDays(today, 1);
    for (const code of ['es', 'fr']) {
      await setLang(code);
      const picks = suggest.suggestTimes({ title: 'Informe', estMin: 30, dueDate: tomorrow, categoryId: null });
      const allowed = WHY.map(k => t(k));
      check(`${code}: suggestions come back for an empty calendar`, picks.length > 0, String(picks.length));
      check(`${code}: every reason is the pack's text, not English or a key`,
        picks.length > 0 && picks.every(p => allowed.includes(p.why) && !WHY.some(k => EN[k] === p.why)),
        picks.map(p => p.why).join(' | '));
      check(`${code}: the "Best" badge is translated`, t('sug.best') !== EN['sug.best'] && t('sug.best') !== 'sug.best');
    }
    await setLang('en');
    const enPicks = suggest.suggestTimes({ title: 'Report', estMin: 30, dueDate: null, categoryId: null });
    check('en: reasons still read as before', enPicks.length > 0 && enPicks.every(p => WHY.some(k => EN[k] === p.why)),
      enPicks.map(p => p.why).join(' | '));
  }

  // --- Today's block flags (pass 30) ---
  // The lock and ↻ glyphs sit inside the block <button>, whose spoken name
  // is its content. Bare glyphs read as "locked, clockwise open circle
  // arrow", and their tooltips were English.
  const today_ = read('view.today.js');
  check('block flags: no hardcoded English title', !/title="(Protected|Routine)"/.test(today_));
  const flagDef = today_.match(/const flag = \([^)]*\) =>\s*`([^`]*)`/);
  check('block flags: one helper draws both', !!flagDef);
  check('block flags: helper is an image with a translated label',
    !!flagDef && /role="img"/.test(flagDef[1]) && /aria-label="\$\{esc\(t\(key\)\)\}"/.test(flagDef[1]),
    flagDef ? flagDef[1] : '');
  check('block flags: lock uses block.protected', /flag\('protect-flag', 'block\.protected'/.test(today_));
  check('block flags: routine uses block.routine', /flag\('block-flag', 'block\.routine'/.test(today_));
  for (const code of ['es', 'fr']) {
    await setLang(code);
    check(`${code}: block.protected is translated`, t('block.protected') !== EN['block.protected'] && t('block.protected') !== 'block.protected',
      t('block.protected'));
  }
  await setLang('en');
  check('en: block.protected reads "Protected"', t('block.protected') === 'Protected');

  // --- the protected-time clash toast (pass 31) ---
  // The line that explains why a save was refused was an English template.
  const sheets_ = read('sheets.js');
  check('clash toast: no hardcoded English', !/is protected \$\{/.test(sheets_));
  check('clash toast: uses block.clashProtected with title and time',
    /toast\(t\('block\.clashProtected', \{ title: clash\.title, time: fmtRange\(/.test(sheets_));
  // A title with replacement-pattern characters must come through verbatim.
  const slots = { title: 'Gym $& co', time: '6:00–7:00' };
  for (const code of ['es', 'fr']) {
    await setLang(code);
    const s = t('block.clashProtected', slots);
    check(`${code}: clash toast is translated and keeps both slots`,
      s !== EN['block.clashProtected'] && !s.includes('{') && s.includes('Gym $& co') && s.includes('6:00–7:00') && !/is protected/.test(s), s);
  }
  await setLang('en');
  check('en: clash toast reads naturally',
    t('block.clashProtected', slots) === 'Gym $& co is protected time (6:00–7:00)', t('block.clashProtected', slots));

  console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed.');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
