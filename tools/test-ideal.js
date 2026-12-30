#!/usr/bin/env node
// The "current self vs ideal self" score (ideal.js efficiency / coachLine).
//
// It is a number the owner asked for and looks at every week, and nothing
// tested it. Run against the real state module and a guest store, called the
// way the Review screen calls it: a list of ISO days.
//
// Found while writing it: someone who sets their ideal areas but leaves every
// "when in the day" on Any got a Shape score of 0 forever. Shape is 20% of
// the score and Any means "no preference", so the best they could ever reach
// was 80, and the coach line told them their week was rough for a choice they
// had not made.
//
//   node tools/test-ideal.js
process.env.TZ = 'America/Toronto';
const path = require('path');
const { pathToFileURL } = require('url');
const mod = f => import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

globalThis.document = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.window = globalThis;

(async () => {
  const { setLang } = await mod('i18n.js');
  const { S } = await mod('state.js');
  const { addDays, todayISO } = await mod('util.js');
  const { efficiency, coachLine, idealIsSet, ideal } = await mod('ideal.js');
  await setLang('en');

  const ME = 'me';
  const today = todayISO();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const monday = days[0];
  const dow = d => new Date(d + 'T12:00:00').getDay();

  let n = 0;
  function reset({ areas = [], routines = [], done = [], focus = [] } = {}) {
    S.guest = true; S.user = { id: ME };
    S.prefs = { ...S.prefs, ideal_areas: areas, ideal_set_at: areas.length ? '2026-01-01' : null };
    S.categories = [{ id: 'c1', name: 'Health', color: '#0a0', user_id: ME }, { id: 'c2', name: 'Work', color: '#00a', user_id: ME }];
    S.events = [];
    S.routines = routines.map((r, i) => ({ id: 'r' + i, user_id: ME, days: [0, 1, 2, 3, 4, 5, 6], ...r }));
    S.activity = [
      ...done.map(d => ({
        id: 'a' + (++n), user_id: ME, kind: 'block-done', minutes: d.minutes,
        detail: `${d.day}|r:r${d.r}:${d.day}|${d.cat || 'none'}`, at: d.at || (d.day + 'T15:00:00') })),
      ...focus.map(f => ({ id: 'f' + (++n), user_id: ME, kind: 'focus', minutes: f.minutes, at: f.day + 'T15:00:00' }))
    ];
  }

  // ---- nothing planned
  reset();
  let e = efficiency(days);
  check('empty week: score is a number in 0..100', Number.isFinite(e.score) && e.score >= 0 && e.score <= 100, String(e.score));
  check('empty week: coach says to plan something', coachLine(e) === (await mod('i18n.js')).t('eff.coachNone'));
  check('empty week: no ideal set', !idealIsSet());

  // ---- plan met exactly
  const routine = { title: 'Run', category_id: 'c1', start_min: 480, end_min: 540, goal_id: null };
  reset({ routines: [routine], done: days.map(d => ({ day: d, r: 0, cat: 'c1', minutes: 60 })) });
  e = efficiency(days);
  check('every block confirmed: kept = 100', e.parts.kept === 100, JSON.stringify(e.parts));
  check('confirmed on the day it happened: ontime = 100', e.parts.ontime === 100, JSON.stringify(e.parts));
  check('planned/actual totals add up', e.totalPlanned === 7 * 60 && e.totalActual === 7 * 60);

  // ---- confirmed days later does not count as on time
  reset({ routines: [routine], done: days.map(d => ({ day: d, r: 0, cat: 'c1', minutes: 60, at: addDays(d, 2) + 'T15:00:00' })) });
  e = efficiency(days);
  check('confirmed two days late: kept 100 but ontime 0', e.parts.kept === 100 && e.parts.ontime === 0, JSON.stringify(e.parts));

  // ---- another person's rows never count
  reset({ routines: [routine], done: days.map(d => ({ day: d, r: 0, cat: 'c1', minutes: 60 })) });
  S.activity.forEach(a => { a.user_id = 'someone-else'; });
  e = efficiency(days);
  check('a teammate\'s confirmations are not mine', e.totalActual === 0 && e.parts.kept === 0);

  // ---- more done than planned clamps
  reset({ routines: [routine], done: [{ day: days[0], r: 0, cat: 'c1', minutes: 600 }] });
  e = efficiency(days);
  check('over-delivery clamps at 100', e.parts.kept === 100 && e.score <= 100, JSON.stringify(e.parts));

  // ---- areas
  const areaHealth = (extra = {}) => ({ category_id: 'c1', hours: 7, part: 'any', identity: '', ...extra });
  reset({ areas: [areaHealth()], routines: [routine], done: days.map(d => ({ day: d, r: 0, cat: 'c1', minutes: 60 })) });
  e = efficiency(days);
  check('area progress: 7h done of 7h = 100%', e.areas[0].pct === 100 && e.areas[0].target === 420 && e.areas[0].actual === 420);
  check('area carries the category name and colour', e.areas[0].name === 'Health' && e.areas[0].color === '#0a0');
  check('idealIsSet needs a date and an area', idealIsSet() && ideal().areas.length === 1);

  // The bug: "Any" is no preference, so it must not score as a miss.
  check('areas left on Any: shape is neutral, not 0', e.parts.shape === 50, 'shape=' + e.parts.shape);

  // A preference that is met / missed still scores.
  reset({ areas: [areaHealth({ part: 'morning' })], routines: [routine], done: days.map(d => ({ day: d, r: 0, cat: 'c1', minutes: 60 })) });
  check('morning wanted, morning done (08:00): shape 100', efficiency(days).parts.shape === 100);
  reset({ areas: [areaHealth({ part: 'evening' })], routines: [routine], done: days.map(d => ({ day: d, r: 0, cat: 'c1', minutes: 60 })) });
  check('evening wanted, morning done: shape 0', efficiency(days).parts.shape === 0);
  reset({ areas: [areaHealth({ part: 'evening' })], routines: [routine] });
  check('a stated preference with nothing done yet is 0, not neutral', efficiency(days).parts.shape === 0);

  // Boundaries of the day parts: 12:00 is afternoon, 17:00 is evening.
  const at = (start) => ({ title: 'x', category_id: 'c1', start_min: start, end_min: start + 30 });
  const shapeFor = (start, part) => {
    reset({ areas: [areaHealth({ part })], routines: [at(start)], done: [{ day: days[0], r: 0, cat: 'c1', minutes: 30 }] });
    return efficiency(days).parts.shape;
  };
  check('11:59 is morning', shapeFor(719, 'morning') === 100);
  check('12:00 is afternoon', shapeFor(720, 'afternoon') === 100 && shapeFor(720, 'morning') === 0);
  check('17:00 is evening', shapeFor(1020, 'evening') === 100 && shapeFor(1020, 'afternoon') === 0);

  // ---- goal time and focus
  reset({ routines: [{ ...routine, goal_id: 'g1' }], done: [{ day: days[0], r: 0, cat: 'c1', minutes: 60 }] });
  check('time on a goal counts toward goal share', efficiency(days).parts.goal === 100 && efficiency(days).goalMin === 60);
  reset({ focus: days.slice(0, 5).map(d => ({ day: d, minutes: 25 })) });
  e = efficiency(days);
  check('five 25-minute sessions in a week = deep 100', e.parts.deep === 100 && e.focusMin === 125, JSON.stringify(e.parts));
  reset({ focus: [{ day: addDays(today, -30), minutes: 250 }] });
  check('focus outside the window does not count', efficiency(days).focusMin === 0);

  // ---- score and coach
  reset({ areas: [areaHealth()], routines: [routine], done: days.map(d => ({ day: d, r: 0, cat: 'c1', minutes: 60 })) });
  e = efficiency(days);
  check('labels are resolved text, one per weight', e.labels.length === 6 && e.labels.every(([, label]) => label && !label.includes('.')), JSON.stringify(e.labels));
  check('weights sum to 1',
    Math.abs(e.labels.reduce((a, [, , w]) => a + w, 0) - 1) < 1e-9);

  const base = { areas: [], totalPlanned: 100 };
  check('coach: name is escaped (it lands in innerHTML)',
    coachLine({ ...base, score: 90, areas: [{ target: 60, pct: 95, name: '<img onerror=x>' }] }).includes('&lt;img'));
  check('coach: low score is the gentle one',
    coachLine({ ...base, score: 10 }) === (await mod('i18n.js')).t('eff.coachRough'));
  check('coach: names the weakest area in the middle band',
    coachLine({ ...base, score: 70, areas: [{ target: 60, pct: 50, name: 'A' }, { target: 60, pct: 20, name: 'B' }] }).includes('B'));

  void monday; void dow;
  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
