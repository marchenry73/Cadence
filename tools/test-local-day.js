#!/usr/bin/env node
// Which calendar day a stored timestamp belongs to.
//
// Every `at` and `done_at` is written with toISOString(), so it is UTC. For a
// long time the day was taken by slicing the first ten characters, which is
// the UTC date. West of Greenwich that rolls over in the evening: a task
// ticked off at 9pm in Toronto counted towards tomorrow, the streak broke,
// and the week under Review lost its Sunday nights. Nothing looked wrong
// during the day, which is when anyone would test it.
//
//   node tools/test-local-day.js
//
// TZ is pinned before anything reads the clock, so the result does not depend
// on where the machine running it happens to be.
process.env.TZ = 'America/Toronto';

const path = require('path');
const { pathToFileURL } = require('url');

const CASES = [
  // [name, input, expected local day]
  ['9pm Toronto, stored as UTC next day', '2026-12-11T02:00:00.000Z', '2026-12-10'],
  ['same instant in Postgres +00:00 form', '2026-12-11T02:00:00+00:00', '2026-12-10'],
  ['an afternoon is unaffected', '2026-12-10T18:30:00.000Z', '2026-12-10'],
  ['just after local midnight', '2026-12-11T05:01:00.000Z', '2026-12-11'],
  ['summer (EDT, UTC-4) evening', '2026-07-01T03:30:00Z', '2026-06-30'],
  ['a bare date is already a day, not UTC midnight', '2026-12-10', '2026-12-10'],
  ['empty', '', ''],
  ['null', null, ''],
  ['undefined', undefined, ''],
  ['unparseable keeps the old behaviour', '2026-12-10Tgarbage', '2026-12-10'],
];

(async () => {
  const util = await import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', 'util.js')).href);
  let failed = 0;
  for (const [name, input, want] of CASES) {
    const got = util.localDay(input);
    const ok = got === want;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  }
  if (failed) {
    console.error(`\n${failed} of ${CASES.length} failed.`);
    process.exit(1);
  }
  console.log(`\nAll ${CASES.length} passed.`);
})().catch(e => { console.error(e); process.exit(1); });
