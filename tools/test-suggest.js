#!/usr/bin/env node
// "When should I do this?" must only offer time that is actually free.
//
// suggestTimes() rounded the start of each free gap to the NEAREST quarter
// hour. A gap that opened at 10:05 (after a 9:20-10:05 meeting, say) was
// offered at 10:00, five minutes inside the meeting, and tapping it booked
// the block straight onto the calendar with no overlap check. Most meetings
// imported from Google do not end on a quarter hour.
//
// Called the way the task sheet calls it, and every pick checked against the
// day it lands on.
//
//   node tools/test-suggest.js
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

// i18n writes lang/dir on <html>; ui.js reads prefers-reduced-motion at load.
globalThis.document = { documentElement: {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });

(async () => {
  const { setLang } = await mod('i18n.js');
  const { S, overlapsOn } = await mod('state.js');
  const { todayISO, addDays } = await mod('util.js');
  const { suggestTimes, firstSlot } = await mod('suggest.js');
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, focus_start: 540, focus_end: 1020 };
  S.routines = []; S.tasks = []; S.categories = [];

  const today = todayISO();
  const days = Array.from({ length: 8 }, (_, i) => addDays(today, i));
  let n = 0;
  const block = (day, start, end, extra = {}) =>
    ({ id: 'e' + (++n), user_id: 'u1', title: 'Busy', day, start_min: start, end_min: end, ...extra });
  const clashes = picks => picks.filter(p => overlapsOn(p.day, p.start, p.end).length)
    .map(p => `${p.day} ${p.start}-${p.end}`);

  // ---- a gap that opens five minutes past the quarter hour
  // Every day: busy until 10:05, free until 11:00, busy after.
  S.events = days.flatMap(d => [block(d, 0, 605), block(d, 660, 1440)]);
  let picks = suggestTimes({ title: 'Write report', estMin: 45 });
  check('a 45-minute task fits the 10:05-11:00 gap', picks.length > 0, 'no suggestions');
  check('no suggestion overlaps the meeting before the gap', clashes(picks).length === 0, clashes(picks).join(', '));
  check('the slot offered is 10:15-11:00', picks.every(p => p.start === 615 && p.end === 660),
    picks.map(p => `${p.start}-${p.end}`).join(' '));

  // ---- the gap is too small once its start is rounded up
  // 10:05-10:50 holds 45 minutes, but not from a quarter hour. Offering
  // 10:00 was the bug; offering nothing is right.
  S.events = days.flatMap(d => [block(d, 0, 605), block(d, 650, 1440)]);
  picks = suggestTimes({ title: 'Write report', estMin: 45 });
  check('a gap that only fits off the quarter hour offers nothing', clashes(picks).length === 0 && picks.length === 0,
    picks.map(p => `${p.day} ${p.start}-${p.end}`).join(' '));

  // ---- the focus window's own start, when it is not on a quarter hour
  S.prefs.focus_start = 610;
  S.events = days.flatMap(d => [block(d, 0, 607), block(d, 720, 1440)]);
  picks = suggestTimes({ title: 'Deep work', estMin: 60 });
  check('a focus start just after the gap opens does not round into the meeting', clashes(picks).length === 0,
    clashes(picks).join(', '));
  check('...and still finds the slot', picks.length > 0, 'no suggestions');
  S.prefs.focus_start = 540;

  // ---- a free day: suggestions stay in waking hours and on the quarter hour
  S.events = [];
  picks = suggestTimes({ title: 'Call the bank', estMin: 20 });
  check('a free week still gets three suggestions', picks.length === 3, String(picks.length));
  check('every start is on a quarter hour', picks.every(p => p.start % 15 === 0), picks.map(p => p.start).join(' '));
  check('nothing before 06:00 or after 22:00', picks.every(p => p.start >= 360 && p.end <= 1320),
    picks.map(p => `${p.start}-${p.end}`).join(' '));

  // ---- protected time is never offered, even when it is the only gap left
  const tomorrow = days[1];
  S.events = days.filter(d => d !== tomorrow).map(d => block(d, 0, 1440))
    .concat([block(tomorrow, 0, 600), block(tomorrow, 600, 660, { protected: true }), block(tomorrow, 660, 1440)]);
  picks = suggestTimes({ title: 'Anything', estMin: 30 });
  check('a full week with only protected time offers nothing', picks.length === 0,
    picks.map(p => `${p.day} ${p.start}`).join(' '));

  // ---- firstSlot (Tasks' "do it now", the editor's "fill free time") agrees
  S.events = days.flatMap(d => [block(d, 0, 605), block(d, 660, 1440)]);
  const first = firstSlot(tomorrow, 45);
  check('firstSlot finds the same gap without overlapping it',
    first != null && overlapsOn(tomorrow, first, first + 45).length === 0, String(first));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
