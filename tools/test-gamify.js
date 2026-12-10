#!/usr/bin/env node
// Points, streaks and the month challenge, called the way the app calls them.
//
// Pass 1 moved every one of these from the UTC date to the local day, and only
// localDay() itself was tested. These run the real gamify.js / state.js
// selectors against an in-memory store, with TZ pinned west of Greenwich so an
// evening completion lands on the next UTC date — the case that was broken.
//
//   node tools/test-gamify.js
//
// Fixtures are built relative to the real today (the selectors read the
// clock), always at local times, so the result does not depend on when or
// where this runs.
process.env.TZ = 'America/Toronto';

const path = require('path');
const { pathToFileURL } = require('url');

const mod = f => pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href;

let failed = 0, total = 0;
function check(name, got, want) {
  total++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
}

(async () => {
  let G, St, U;
  try {
    U = await import(mod('util.js'));
    St = await import(mod('state.js'));
    G = await import(mod('gamify.js'));
  } catch (e) {
    console.error('Could not import gamify.js/state.js: ' + e.message);
    console.error('The maths is untested. That is a failure, not a skip.');
    process.exit(1);
  }
  const { S } = St;
  const { POINTS } = G;
  const today = U.todayISO();
  const ago = n => U.addDays(today, -n);
  // An ISO timestamp (UTC, as the app stores it) for a LOCAL day and hour.
  const at = (day, hour) => { const d = U.fromISO(day); d.setHours(hour, 0, 0, 0); return d.toISOString(); };

  const ME = 'me', THEM = 'them';
  let n = 0;
  const act = (kind, ts, detail = '', user = ME) => ({ id: 'a' + (++n), user_id: user, kind, at: ts, detail, minutes: 0 });
  const blockDone = (day, confirmedAt, key = 'e:' + (++n), user = ME) =>
    act('block-done', confirmedAt, `${day}|${key}|cat`, user);
  const task = (doneAt, user = ME) => ({ id: 't' + (++n), user_id: user, title: 'x', done_at: doneAt });

  function reset({ activity = [], tasks = [] } = {}) {
    S.guest = true;              // save()/logActivity stay in memory
    S.user = { id: ME };
    S.activity = activity;
    S.tasks = tasks;
  }

  // ---------------------------------------------------------------- the bug class
  // 9pm local is already tomorrow in UTC. It must count for today.
  const ninePm = at(today, 21);
  check('fixture: 9pm today is tomorrow in UTC', ninePm.slice(0, 10) === U.addDays(today, 1), true);

  reset({ tasks: [task(ninePm)] });
  check('task finished at 9pm counts today', G.pointsOn(today), POINTS.task);
  check('…and not tomorrow', G.pointsOn(U.addDays(today, 1)), 0);
  check('…and keeps a streak alive today', G.streakNow(), 1);

  // ---------------------------------------------------------------- streaks
  reset({ tasks: [task(at(ago(1), 21)), task(at(ago(2), 9))], activity: [act('focus', at(ago(3), 22))] });
  check('nothing yet today does not break the streak', G.streakNow(), 3);

  reset({ tasks: [task(at(ago(2), 10))] });
  check('a missed yesterday breaks it', G.streakNow(), 0);

  reset({ activity: [act('login', at(today, 8)), act('login', at(ago(1), 8))] });
  check('logging in alone is not an active day', G.streakNow(), 0);

  // A block counts on the day it was scheduled, even if ticked off the next morning.
  reset({ activity: [blockDone(ago(1), at(today, 7))] });
  check('late-confirmed block counts for its own day', [...G.activeDays()], [ago(1)]);

  reset({ tasks: [task(at(ago(10), 21)), task(at(ago(9), 21)), task(at(ago(8), 21)), task(at(ago(1), 21))] });
  check('longest streak across evening completions', G.longestStreak(), 3);
  check('current streak is separate', G.streakNow(), 1);

  // Another org member's activity is in S.activity too, and must not count.
  reset({ tasks: [task(at(today, 9), THEM)], activity: [act('focus', at(today, 9), '', THEM)] });
  check("someone else's work is not my streak", G.streakNow(), 0);
  check("…or my points", G.totalPoints(), 0);

  // state.streak(): the 14-day strip.
  reset({ tasks: [task(at(today, 23))] });
  const strip = St.streak(3);
  check('14-day strip marks a late-evening task on today', strip.map(d => d.hit), [false, false, true]);
  check('…and ends on today', strip[2].day, today);

  // ---------------------------------------------------------------- points
  reset({
    tasks: [task(at(today, 21))],
    activity: [
      blockDone(today, at(today, 20)),
      act('focus', at(today, 22)),
      act('plan-ahead', at(today, 23)),
      act('review-done', at(today, 19)),
      act('goal-week', at(today, 18)),
      act('login', at(today, 8))
    ]
  });
  const all = POINTS.task + POINTS.block + POINTS.focus + POINTS.plan + POINTS.review + POINTS.goalWeek + POINTS.login;
  check('pointsOn sums every kind once', G.pointsOn(today), all);
  check('totalPoints equals the one day', G.totalPoints(), all);
  check('weekPoints over a range', G.weekPoints([ago(1), today]), all);

  // A block confirmed the morning after: pointsOn credits the block's day.
  // totalPoints used to collect days by the confirmation timestamp instead,
  // so it never asked about the block's day and the points vanished.
  reset({ activity: [blockDone(ago(1), at(today, 7))] });
  check('late-confirmed block scores on its own day', G.pointsOn(ago(1)), POINTS.block);
  check('late-confirmed block is in totalPoints', G.totalPoints(), POINTS.block);

  // ...and is not counted twice when the confirmation day has its own points.
  reset({ activity: [blockDone(ago(1), at(today, 7)), act('login', at(today, 8))] });
  check('late block plus a login today, counted once each', G.totalPoints(), POINTS.block + POINTS.login);

  // ---------------------------------------------------------------- level
  check('level 1 at 0 points', G.level(0), { level: 1, points: 0, nextAt: 100, pct: 0 });
  check('level 2 at exactly 100', G.level(100).level, 2);
  check('level 2 halfway', G.level(250).pct, 50);
  check('level 3 at 400', G.level(400).level, 3);

  // ---------------------------------------------------------------- badges
  reset({ activity: [blockDone(today, at(today, 21))] });
  const fresh = G.checkBadges();
  check('first confirmed block earns First step', fresh.map(b => b.code), ['first-block']);
  check('…and is recorded, so it is not awarded twice', G.checkBadges().map(b => b.code), []);

  // ---------------------------------------------------------------- unmark
  // Two members confirmed a block with the same key (a shared routine).
  // Unticking mine must remove mine, not theirs.
  const shared = 'r:routine1@' + today;
  const theirs = blockDone(today, at(today, 9), shared, THEM);
  const mineRow = blockDone(today, at(today, 10), shared, ME);
  reset({ activity: [theirs, mineRow] });
  St.unmarkBlockDone({ key: shared }, today);
  check('unmark removes my confirmation', S.activity.some(a => a.id === mineRow.id), false);
  check("…and leaves the other member's", S.activity.some(a => a.id === theirs.id), true);

  // ---------------------------------------------------------------- challenge
  // Whatever this month's challenge is, its counters must use local days.
  reset({ tasks: [task(at(today, 22))], activity: [act('focus', at(today, 22)), blockDone(today, at(today, 22))] });
  const c = G.monthChallenge(0);
  const expectHave = { 'blocks-60': 1, 'focus-20': 1, 'streak-20': 1, 'tasks-80': 1, 'goal-40h': 0, 'reviews-4': 0 }[c.code];
  check(`month challenge (${c.code}) counts tonight`, c.have, expectHave);

  if (failed) {
    console.error(`\n${failed} of ${total} failed.`);
    process.exit(1);
  }
  console.log(`\nAll ${total} passed.`);
})().catch(e => { console.error(e); process.exit(1); });
