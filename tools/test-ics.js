#!/usr/bin/env node
// Calendar files (.ics), in and out, the way Settings calls them.
//
// A repeating event used to import as its first day only, usually years ago,
// and the toast said it had worked. Long titles were cut where the file wraps
// them, a time in another time zone was taken as local, notes were dropped,
// and importing a file twice doubled the calendar.
//
//   node tools/test-ics.js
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

// Noon on Monday 2026-12-14.
const RealDate = Date;
const NOW = new RealDate(2026, 11, 14, 12).getTime();
globalThis.Date = class extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
};

(async () => {
  const { S, occurrencesOn } = await mod('state.js');
  const { parseICS, importICSEvents, buildICS } = await mod('ics.js');
  S.guest = true;
  S.user = { id: 'u1' };

  const wipe = () => { S.events = []; S.routines = []; };
  const file = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0',
    ...events.flatMap(e => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
  const load = (...events) => importICSEvents(parseICS(file(...events)));
  const fresh = (...events) => { wipe(); return load(...events); };
  const days = title => S.events.filter(e => e.title === title).map(e => e.day).sort();
  const on = day => occurrencesOn(day).map(o => `${o.title}@${o.start}-${o.end}`).join(' ');
  const T = 'DTSTART:20261215T090000', E = 'DTEND:20261215T093000';

  // ------------------------------------------------- one event
  let r = fresh(['UID:1', T, E, 'SUMMARY:Dentist\\, then lunch', 'DESCRIPTION:Bring card\\nFloor 2',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER:-PT10M', 'END:VALARM']);
  check('a plain event imports', r.imported === 1 && on('2026-12-15') === 'Dentist, then lunch@540-570', on('2026-12-15'));
  check('...with its notes, not its alarm text', S.events[0].notes === 'Bring card\nFloor 2', JSON.stringify(S.events[0].notes));
  r = load(['UID:1', T, E, 'SUMMARY:Dentist\\, then lunch']);
  check('importing it again adds nothing, and says so', S.events.length === 1 && r.imported === 0 && r.already === 1, JSON.stringify(r));
  fresh(['UID:1', T, E, 'SUMMARY:A title long enough for the file to wr', ' ap it onto a second line']);
  check('a wrapped title is put back together', S.events[0].title === 'A title long enough for the file to wrap it onto a second line', S.events[0].title);
  fresh(['UID:1', 'DTSTART;TZID=America/Los_Angeles:20261215T090000', 'DTEND;TZID=America/Los_Angeles:20261215T100000', 'SUMMARY:West']);
  check('a time in another zone becomes local time', on('2026-12-15') === 'West@720-780', on('2026-12-15'));
  fresh(['UID:1', 'DTSTART:20261216T020000Z', 'DTEND:20261216T030000Z', 'SUMMARY:Utc']);
  check('so does a UTC one, on the right day', on('2026-12-15') === 'Utc@1260-1320', on('2026-12-15'));
  fresh(['UID:1', 'DTSTART;TZID="Made Up/Zone":20261215T090000', 'DURATION:PT1H30M', 'SUMMARY:Odd']);
  check('an unknown zone is taken as written, and DURATION is read', on('2026-12-15') === 'Odd@540-630', on('2026-12-15'));
  r = fresh(['UID:1', 'DTSTART;VALUE=DATE:20261215', 'RRULE:FREQ=YEARLY', 'SUMMARY:Birthday']);
  check('an all-day event is counted, not imported', r.skippedAllDay === 1 && r.imported === 0 && !S.events.length);
  r = fresh(['UID:1', T, E, 'SUMMARY:Off', 'STATUS:CANCELLED']);
  check('a cancelled event is not imported', !S.events.length);

  // ------------------------------------------------- repeats with no end
  r = fresh(['UID:1', 'DTSTART;TZID=America/Toronto:20240102T090000', 'DTEND;TZID=America/Toronto:20240102T091500',
    'RRULE:FREQ=WEEKLY;WKST=SU;BYDAY=TU,TH', 'EXDATE;TZID=America/Toronto:20261217T090000', 'SUMMARY:Standup']);
  check('an endless weekly event becomes one routine', r.imported === 1 && S.routines.length === 1 && !S.events.length,
    `${S.routines.length} routines, ${S.events.length} events`);
  check('...on its days', on('2026-12-15') === 'Standup@540-555' && on('2026-12-16') === '' && on('2027-06-03') === 'Standup@540-555');
  check('...without the one called off', on('2026-12-17') === '', on('2026-12-17'));
  r = load(['UID:1', 'DTSTART:20240102T090000', 'DTEND:20240102T091500', 'RRULE:FREQ=WEEKLY;BYDAY=TH,TU', 'SUMMARY:Standup']);
  check('...and importing it again adds nothing', S.routines.length === 1 && r.already === 1);
  fresh(['UID:1', 'DTSTART:20261222T090000', 'DTEND:20261222T100000', 'RRULE:FREQ=WEEKLY', 'SUMMARY:Later']);
  check('one that starts next week does not show this week', on('2026-12-15') === '' && on('2026-12-22') === 'Later@540-600');
  fresh(['UID:1', 'DTSTART:20261201T090000', 'DTEND:20261201T091000', 'RRULE:FREQ=DAILY', 'SUMMARY:Pills']);
  check('an endless daily event is a routine on all seven days', S.routines[0]?.days.length === 7);

  fresh(['UID:1', 'DTSTART:20261201T090000', 'DTEND:20261201T100000', 'RRULE:FREQ=WEEKLY;BYDAY=TU', 'SUMMARY:Sync'],
    ['UID:1', 'RECURRENCE-ID:20261215T090000', 'DTSTART:20261216T110000', 'DTEND:20261216T120000', 'SUMMARY:Sync'],
    ['UID:1', 'RECURRENCE-ID:20261222T090000', 'DTSTART:20261222T090000', 'STATUS:CANCELLED', 'SUMMARY:Sync']);
  check('one day moved in the series is moved here', on('2026-12-15') === '' && on('2026-12-16') === 'Sync@660-720', `${on('2026-12-15')} / ${on('2026-12-16')}`);
  check('...and one cancelled is gone', on('2026-12-22') === '' && on('2026-12-29') === 'Sync@540-600');

  // ------------------------------------------------- repeats that end, or skip
  fresh(['UID:1', T, E, 'RRULE:FREQ=WEEKLY;COUNT=3', 'SUMMARY:Course']);
  check('a course of three is three blocks', days('Course').join() === '2026-12-15,2026-12-22,2026-12-29', days('Course').join());
  fresh(['UID:1', T, E, 'RRULE:FREQ=DAILY;UNTIL=20261218T140000Z', 'SUMMARY:Until']);
  check('UNTIL includes its own day', days('Until').length === 4, days('Until').join());
  fresh(['UID:1', T, E, 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU;COUNT=4', 'SUMMARY:Alt']);
  check('every other week', days('Alt').join() === '2026-12-15,2026-12-28,2026-12-29,2027-01-11', days('Alt').join());
  fresh(['UID:1', 'DTSTART:20261231T090000', 'DTEND:20261231T100000', 'RRULE:FREQ=MONTHLY;COUNT=3', 'SUMMARY:Rent']);
  check('monthly on the 31st skips short months', days('Rent').join() === '2026-12-31,2027-01-31,2027-03-31', days('Rent').join());
  fresh(['UID:1', 'DTSTART:20261218T090000', 'DTEND:20261218T100000', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3', 'SUMMARY:Last']);
  check('the last Friday of the month', days('Last').slice(1).join() === '2026-12-25,2027-01-29', days('Last').join());
  fresh(['UID:1', 'DTSTART:20261207T090000', 'DTEND:20261207T100000', 'RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1;COUNT=2', 'SUMMARY:First']);
  check('the first Monday, the way Outlook writes it', days('First').join() === '2026-12-07,2027-01-04', days('First').join());
  fresh(['UID:1', 'DTSTART;TZID=Europe/London:20270316T130000', 'DTEND;TZID=Europe/London:20270316T140000',
    'RRULE:FREQ=WEEKLY;COUNT=3', 'SUMMARY:London']);
  check('a series in another zone follows that zone’s clock change',
    S.events.map(e => e.start_min).join() === '540,540,480', S.events.map(e => `${e.day}@${e.start_min}`).join());

  r = fresh(['UID:1', 'DTSTART:20200115T090000', 'DTEND:20200115T100000', 'RRULE:FREQ=MONTHLY', 'SUMMARY:Review']);
  check('an endless monthly event covers the last month and the next year', days('Review').length === 13
    && days('Review')[0] === '2026-11-15' && days('Review')[12] === '2027-11-15', days('Review').join());
  check('...and that limit is reported', r.imported === 1 && r.cut === 1, JSON.stringify(r));
  r = fresh(['UID:1', T, E, 'RRULE:FREQ=YEARLY;BYWEEKNO=20', 'SUMMARY:Strange']);
  check('a rule it cannot follow imports the first day and says so', days('Strange').join() === '2026-12-15' && r.firstOnly === 1, JSON.stringify(r));

  // ------------------------------------------------- what Cadence writes
  wipe();
  S.events = [{ id: 'e1', user_id: 'u1', title: 'Tea, cake; and\\or', day: '2026-12-15', start_min: 1380, end_min: 1440, notes: 'a\nb, c' }];
  S.routines = [{ id: 'r1', user_id: 'u1', title: 'Walk', days: [0, 1, 2, 3, 4, 5, 6], start_min: 420, end_min: 450, skip_dates: [] }];
  const out = buildICS();
  check('a block ending at midnight ends the next day', /DTSTART:20261215T230000\r\nDTEND:20261216T000000/.test(out));
  const r2 = importICSEvents(parseICS(out));
  check('importing your own export changes nothing', r2.imported === 0 && S.events.length === 1 && S.routines.length === 1,
    `${r2.imported} imported, ${S.events.length} events`);
  wipe();
  importICSEvents(parseICS(out));
  const tea = S.events.find(e => e.day === '2026-12-15' && e.start_min === 1380);
  check('...and on an empty calendar it comes back as it was',
    tea?.title === 'Tea, cake; and\\or' && tea.notes === 'a\nb, c' && tea.end_min === 1440, JSON.stringify(tea));
  check('nonsense imports nothing and does not throw', importICSEvents(parseICS('hello')).imported === 0);

  // ------------------------------------------------- what the user is told
  globalThis.document = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {} };
  globalThis.window = { addEventListener() {} };
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
  const { setLang } = await mod('i18n.js');
  const { icsImportMessage } = await mod('view.settings.js');
  await setLang('en');
  const say = o => icsImportMessage({ imported: 0, already: 0, skippedAllDay: 0, cut: 0, firstOnly: 0, ...o });
  check('the message names each thing that did not come through in full',
    /Already here: 2/.test(say({ imported: 1, already: 2 })) && /first day only: 1/.test(say({ imported: 1, firstOnly: 1 }))
    && /next year: 3/.test(say({ imported: 3, cut: 3 })), say({ imported: 1, already: 2, cut: 3, firstOnly: 1 }));
  check('only known events: does not claim the file was empty', say({ already: 4 }) === 'Already here: 4', say({ already: 4 }));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
