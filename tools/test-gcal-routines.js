#!/usr/bin/env node
// A routine must reach Google as ONE recurring event, look the same there as
// it does here, and leave Google when it is deleted.
//
// None of that happened. Google refuses a recurring event that names no time
// zone, and the refusal was skipped in silence. Sending the zone alone would
// have been worse: days skipped here still showed there, a day moved here
// showed twice, and deleting the routine left the series behind, to be
// imported back as dozens of loose blocks.
//
// Runs the real syncGoogleCalendar() against a fake Calendar API that expands
// recurring events into instances, applies EXDATE, and refuses what Google
// refuses.
//
//   node tools/test-gcal-routines.js
process.env.TZ = 'America/Toronto';
const path = require('path');
const { pathToFileURL } = require('url');
const mod = f => pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href;

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

// ---- clock: noon on Tuesday 2026-10-20. The clocks go back on Nov 1.
const RealDate = Date;
let clock = new RealDate(2026, 9, 20, 12).getTime();
const tick = (ms = 1000) => { clock += ms; };
globalThis.Date = class extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(clock); }
  static now() { return clock; }
};

// ---- IndexedDB, as much as idb.js uses
const stores = new Map();
let seq = 0;
globalThis.indexedDB = {
  open() {
    const req = {};
    setTimeout(() => {
      req.result = {
        objectStoreNames: { contains: n => stores.has(n) },
        createObjectStore: n => { stores.set(n, new Map()); },
        transaction(name) {
          const t = {}, m = stores.get(name);
          const done = result => { setTimeout(() => t.oncomplete && t.oncomplete()); return { result }; };
          t.objectStore = () => ({
            get: k => done(structuredClone(m.get(k))),
            put: (v, k) => { m.set(k, structuredClone(v)); return done(k); },
            delete: k => { m.delete(k); return done(undefined); },
            getAll: () => done([...m.values()].map(v => structuredClone(v))),
            clear: () => { m.clear(); return done(undefined); },
            add: v => { const k = ++seq; m.set(k, { ...structuredClone(v), seq: k }); return done(k); }
          });
          return t;
        }
      };
      req.onupgradeneeded();
      req.onsuccess();
    });
    return req;
  }
};

// ---- browser and Supabase (routines.external_id exists here)
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const session = { user: { id: 'u1' }, access_token: 'jwt', provider_token: 'gtoken' };
globalThis.window = { supabase: { createClient: () => ({
  auth: { getSession: async () => ({ data: { session } }) },
  from: () => ({
    upsert: async () => ({ error: null }),
    select: () => ({ limit: async () => ({ data: [], error: null }) })
  })
}) } };

// ---- Google Calendar
const G = new Map();
let gid = 0, onPost = null, refuse = null, refuseSeries = null;
const calls = [];
const DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const p2 = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

// What Google does with a series: one instance per matching weekday from the
// start on, minus the EXDATEs whose date AND time match. The fake only knows
// the zone this test runs in.
function instances(ev) {
  if (!ev.recurrence) return [ev];
  const rule = ev.recurrence.find(x => x.startsWith('RRULE:'));
  const start = new Date(ev.start.dateTime);
  const days = /BYDAY=([A-Z,]+)/.exec(rule)?.[1].split(',') || (/FREQ=DAILY/.test(rule) ? DOW : [DOW[start.getDay()]]);
  const everyOther = /INTERVAL=2/.test(rule);
  const u = /UNTIL=(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/.exec(rule);
  const until = u ? Date.UTC(u[1], u[2] - 1, u[3], u[4], u[5], u[6]) : Infinity;
  const ex = new Set(ev.recurrence.filter(x => x.startsWith('EXDATE')).flatMap(x => {
    const m = /^EXDATE;TZID=America\/Toronto:(\d{8}T\d{6}(?:,\d{8}T\d{6})*)$/.exec(x);
    if (!m) throw new Error('bad EXDATE: ' + x);
    return m[1].split(',');
  }));
  const s = new Date(ev.start.dateTime), e = new Date(ev.end.dateTime), out = [];
  for (let i = 0; i < 120; i++) {
    const a = new Date(s.getFullYear(), s.getMonth(), s.getDate() + i, s.getHours(), s.getMinutes());
    const b = new Date(e.getFullYear(), e.getMonth(), e.getDate() + i, e.getHours(), e.getMinutes());
    if (!days.includes(DOW[a.getDay()]) || +a > until) continue;
    if (everyOther && Math.floor((start.getDay() + i) / 7) % 2) continue;
    const stamp = `${isoDay(a).replace(/-/g, '')}T${p2(a.getHours())}${p2(a.getMinutes())}00`;
    if (ex.has(stamp)) continue;
    const { recurrence, ...rest } = ev;
    out.push({ ...rest, id: `${ev.id}_${stamp}`, recurringEventId: ev.id,
      start: { dateTime: a.toISOString() }, end: { dateTime: b.toISOString() } });
  }
  return out;
}
const live = () => [...G.values()].filter(e => e.status !== 'cancelled');
// The days a title shows on in Google, in one fortnight from today.
const googleDays = title => live().filter(e => e.summary === title).flatMap(instances)
  .map(e => isoDay(new Date(e.start.dateTime))).filter(d => d < '2026-11-03').sort().join(' ');

const reply = (status, body = {}) => ({ ok: status < 300, status, json: async () => structuredClone(body) });
// A whole day needs none.
const noZone = b => b.recurrence && [b.start, b.end].some(x => !x?.timeZone && !x?.date);
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), id = decodeURIComponent(u.pathname.split('/events')[1] || '').slice(1);
  const method = init.method || 'GET', body = init.body ? JSON.parse(init.body) : null;
  tick(10);
  calls.push(method);
  if (method === 'GET' && !id) {
    const q = u.searchParams;
    if (q.get('singleEvents') === 'false') {
      if (refuseSeries) return reply(refuseSeries);
      const [name, value] = (q.get('privateExtendedProperty') || '').split('=');
      return reply(200, { items: live().filter(e => !name || e.extendedProperties?.private?.[name] === value) });
    }
    return reply(200, { items: live().flatMap(instances)
      .filter(e => Date.parse(e.end.dateTime) > Date.parse(q.get('timeMin'))
        && Date.parse(e.start.dateTime) < Date.parse(q.get('timeMax'))) });
  }
  if (method !== 'GET' && refuse) return reply(refuse);
  if (method === 'POST') {
    if (noZone(body)) return reply(400, { error: { message: 'Missing time zone definition for start time.' } });
    if (body.id && G.has(body.id)) return reply(409);
    const ev = { id: 'new' + (++gid), ...body, updated: new Date(clock).toISOString() };
    G.set(ev.id, ev);
    if (onPost) { const f = onPost; onPost = null; f(ev); }
    return reply(200, ev);
  }
  if (!G.has(id)) return reply(404);
  const ev = G.get(id);
  if (method === 'GET') return reply(200, ev);
  if (method === 'DELETE') {
    if (ev.status === 'cancelled') return reply(410);
    ev.status = 'cancelled';       // Google keeps a deleted event under its id
    return reply(204);
  }
  if (noZone({ ...ev, ...body })) return reply(400);
  Object.assign(ev, body, { updated: new Date(clock).toISOString() });
  return reply(200, ev);
};

(async () => {
  const { initNet } = await import(mod('net.js'));
  const { S, save, remove, occurrencesOn } = await import(mod('state.js'));
  const { syncGoogleCalendar } = await import(mod('google.js'));
  const { metaGet } = await import(mod('idb.js'));
  initNet();
  S.user = { id: 'u1' };

  const settle = () => new Promise(r => setTimeout(r, 60));
  const sync = async () => { await settle(); tick(); await syncGoogleCalendar({ force: true }); tick(); };
  const reset = async () => {
    await settle();
    S.events = []; S.routines = []; G.clear(); refuse = refuseSeries = null; onPost = null;
    for (const m of stores.values()) m.clear();
  };
  const routine = (extra = {}) => save('routines',
    { title: 'Gym', days: [2, 4], start_min: 540, end_min: 585, skip_dates: [], ...extra });
  const row = id => S.routines.find(r => r.id === id);
  const writes = () => calls.filter(m => m !== 'GET').length;

  // ------------------------------------------------- creating
  const gym = routine();
  await sync();
  check('a routine reaches Google as one event', live().length === 1, `${live().length} events`);
  check('...on the right days, and only those',
    googleDays('Gym') === '2026-10-20 2026-10-22 2026-10-27 2026-10-29', googleDays('Gym'));
  check('...naming its time zone, at the local time',
    live()[0]?.start.timeZone === 'America/Toronto' && live()[0]?.start.dateTime === '2026-10-20T09:00:00',
    JSON.stringify(live()[0]?.start));
  check('...and is linked', row(gym.id)?.external_id === 'g:' + live()[0]?.id);
  let before = writes();
  await sync();
  check('it is not imported back as loose blocks', S.events.length === 0, String(S.events.length));
  check('a routine nobody touched is not sent again', writes() === before);

  // ------------------------------------------------- one day differs
  save('routines', { id: gym.id, skip_dates: ['2026-10-22'] });
  await sync();
  check('a skipped day is gone in Google', googleDays('Gym') === '2026-10-20 2026-10-27 2026-10-29', googleDays('Gym'));
  save('routines', { id: gym.id, skip_dates: [] });
  await sync();
  check('...and back once the skip is undone', googleDays('Gym').includes('2026-10-22'));

  const over = save('events', { title: 'Gym, late', day: '2026-10-27', start_min: 1080, end_min: 1125, routine_id: gym.id });
  await sync();
  check('a day edited on its own shows once, not twice',
    !googleDays('Gym').includes('2026-10-27') && googleDays('Gym, late') === '2026-10-27',
    `${googleDays('Gym')} / ${googleDays('Gym, late')}`);
  remove('events', over.id);
  await sync();
  check('...and the ordinary day returns when that edit is deleted',
    googleDays('Gym').includes('2026-10-27') && googleDays('Gym, late') === '');

  // ------------------------------------------------- editing the series
  save('routines', { id: gym.id, start_min: 600, end_min: 645, skip_dates: ['2026-10-29'] });
  await sync();
  check('a new time keeps the skipped day skipped', googleDays('Gym') === '2026-10-20 2026-10-22 2026-10-27', googleDays('Gym'));
  tick(8 * 864e5);
  save('routines', { id: gym.id, title: 'Gym B' });
  await sync();
  check('an edit a week later keeps the days already done',
    googleDays('Gym B') === '2026-10-20 2026-10-22 2026-10-27', googleDays('Gym B'));
  tick(-8 * 864e5);

  // ------------------------------------------------- deleting
  remove('routines', gym.id);
  await settle();
  refuse = 503;
  await sync();
  check('while Google has not been told, a deleted routine does not come back as blocks',
    S.events.length === 0, String(S.events.length));
  refuse = null;
  await sync();
  check('deleting a routine deletes it in Google', live().length === 0);
  check('...and nothing is left waiting', (await metaGet('google.pendingDeletes', [])).length === 0);

  await reset();
  const brief = routine();
  onPost = () => remove('routines', brief.id);
  await sync(); await sync();
  check('a routine deleted during its upload stays deleted, in both places',
    S.routines.length === 0 && live().length === 0, JSON.stringify(S.routines));

  await reset();
  const ed = routine();
  onPost = () => { tick(); save('routines', { id: ed.id, title: 'Swim' }); };
  await sync(); await sync();
  check('a routine edited during its upload still updates Google', live()[0]?.summary === 'Swim');

  // ------------------------------------------------- the other ends
  await reset();
  routine();
  await sync();
  S.routines = [];            // another device, which has not heard of it yet
  await sync();
  check('a device that does not know the routine yet does not import it as blocks',
    S.events.length === 0, String(S.events.length));

  await reset();
  const gone = routine();
  await sync();
  live()[0].status = 'cancelled';
  tick();
  save('routines', { id: gone.id, title: 'Gym again' });
  await sync();
  before = writes();
  await sync();
  check('deleted in Google: kept here, not put back there, not retried',
    S.routines.length === 1 && live().length === 0 && writes() === before);

  await reset();
  routine({ title: 'Night', days: [1], start_min: 1380, end_min: 1440 });
  await sync();
  check('a routine ending at midnight ends the next day', live()[0]?.end.dateTime === '2026-10-27T00:00:00',
    JSON.stringify(live()[0]?.end));

  await reset();
  routine({ days: [2], skip_dates: ['2026-10-20', '2026-10-27', '2026-11-03'] });
  await sync();
  check('a routine whose next weeks are all skipped still starts after them',
    live()[0]?.start.dateTime === '2026-11-10T09:00:00', JSON.stringify(live()[0]?.start));

  // ------------------------------------------------- changed in Google
  const series = () => live().find(e => e.recurrence);
  const inGoogle = (ev, change) => { tick(); Object.assign(ev, change, { updated: new Date(clock).toISOString() }); tick(); };
  const at = (day, h, m = 0) => ({ dateTime: `${day}T${p2(h)}:${p2(m)}:00`, timeZone: 'America/Toronto' });
  const rrule = (...x) => ({ recurrence: [`RRULE:${x[0]}`, ...x.slice(1)] });
  const times = r => `${r.start_min}-${r.end_min}`;
  const linked = async extra => { await reset(); const r = routine(extra); await sync(); return r.id; };
  const quiet = async () => { const b = writes(); await sync(); await sync(); return writes() === b; };

  let id = await linked();
  inGoogle(series(), { summary: 'Pool', description: 'Bring a towel', start: at('2026-10-20', 18), end: at('2026-10-20', 19, 30),
    ...rrule('FREQ=WEEKLY;BYDAY=MO,WE') });
  before = writes();
  await sync();
  check('a routine renamed and moved in Google changes here',
    row(id).title === 'Pool' && row(id).notes === 'Bring a towel' && times(row(id)) === '1080-1170', JSON.stringify(row(id)));
  check('...and runs on its new days', row(id).days.join() === '1,3', row(id).days.join());
  check('...and is not sent back', writes() === before && await quiet());

  id = await linked();
  inGoogle(series(), { start: at('2026-10-20', 18), end: at('2026-10-20', 19) });
  save('routines', { id, title: 'Gym B' });
  await sync();
  check('a new name here and a new time in Google are both kept',
    row(id).title === 'Gym B' && times(row(id)) === '1080-1140' && series().summary === 'Gym B'
      && series().start.dateTime === '2026-10-20T18:00:00', JSON.stringify([row(id), series().start]));

  id = await linked();
  inGoogle(series(), { summary: 'Older' });
  save('routines', { id, title: 'Newer' });
  await sync();
  check('the same part changed on both sides: the newer one wins', row(id).title === 'Newer' && series().summary === 'Newer');
  save('routines', { id, title: 'Older' });
  inGoogle(series(), { summary: 'Newer still' });
  await sync();
  check('...whichever side that is', row(id).title === 'Newer still' && series().summary === 'Newer still');

  id = await linked();
  inGoogle(series(), rrule('FREQ=DAILY'));
  await sync();
  check('every day in Google is every day here', row(id).days.join() === '0,1,2,3,4,5,6', row(id).days.join());

  id = await linked();
  inGoogle(series(), { summary: 'Gym!', ...rrule('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU') });
  await sync();
  check('a rhythm Cadence does not have leaves the days alone', row(id).title === 'Gym!' && row(id).days.join() === '2,4');
  save('routines', { id, title: 'Gym?' });
  await sync();
  check('...and a new name here does not replace it',
    series().summary === 'Gym?' && series().recurrence[0] === 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU', series().recurrence[0]);
  save('routines', { id, days: [5] });
  await sync();
  check('...but new days here do', series().recurrence[0] === 'RRULE:FREQ=WEEKLY;BYDAY=FR', series().recurrence[0]);

  id = await linked({ skip_dates: ['2026-10-22'] });
  inGoogle(series(), { start: at('2026-10-20', 18), end: at('2026-10-20', 19) });
  await sync();
  check('a skipped day stays skipped in Google after the series is moved there',
    googleDays('Gym') === '2026-10-20 2026-10-27 2026-10-29', googleDays('Gym'));
  check('...and that settles', await quiet());

  id = await linked();
  inGoogle(series(), { start: at('2026-10-20', 22), end: at('2026-10-21', 1) });
  await sync();
  save('routines', { id, skip_dates: ['2026-10-22'] });
  await sync();
  check('one running past midnight keeps its length there',
    times(row(id)) === '1320-1440' && series().end.dateTime === '2026-10-21T01:00:00', JSON.stringify([row(id), series().end]));

  // The fake zone here is the device's; this series is on another clock.
  id = await linked();
  inGoogle(series(), { start: { dateTime: '2026-10-20T12:00:00-04:00', timeZone: 'America/Vancouver' },
    end: { dateTime: '2026-10-20T13:00:00-04:00', timeZone: 'America/Vancouver' } });
  await sync();
  check('a series is read on its own clock', times(row(id)) === '540-600', times(row(id)));
  save('routines', { id, skip_dates: ['2026-10-29'] });
  await settle(); tick(); await syncGoogleCalendar({ force: true });
  check('...and a skipped day does not move it to this device\'s',
    series().start.timeZone === 'America/Vancouver' && series().start.dateTime === '2026-10-20T09:00:00', JSON.stringify(series().start));

  id = await linked();
  inGoogle(series(), { start: { date: '2026-10-20' }, end: { date: '2026-10-21' } });
  save('routines', { id, title: 'Gym day', start_min: 600, end_min: 645 });
  await sync();
  check('made all-day in Google: keeps its time here, and a new name still goes up',
    times(row(id)) === '600-645' && series().summary === 'Gym day' && !series().start.dateTime && await quiet());

  id = await linked();
  inGoogle(series(), { summary: 'Theirs' });
  save('routines', { id, notes: 'mine' });
  refuseSeries = 503;
  before = writes();
  await sync();
  check('if Google cannot say what changed, nothing is sent over it', writes() === before && series().summary === 'Theirs');
  refuseSeries = null;
  await sync();
  check('...and both changes survive', row(id).title === 'Theirs' && series().description === 'mine');

  id = await linked();
  inGoogle(series(), { summary: 'Theirs' });
  for (const m of stores.values()) m.clear();          // a new phone
  await sync();
  check('a new phone takes the newer version', row(id).title === 'Theirs' && series().summary === 'Theirs');

  // Records kept before changes came down from Google hold only what was sent.
  const { metaSet } = await import(mod('idb.js'));
  id = await linked();
  const old = await metaGet('google.syncMarks', {});
  for (const k of Object.keys(old)) old[k] = { s: old[k].s };
  await metaSet('google.syncMarks', old);
  before = writes();
  await sync();
  check('after updating the app, untouched routines are not sent again', writes() === before && row(id).title === 'Gym');
  await metaSet('google.syncMarks', old);
  inGoogle(series(), { start: at('2026-10-20', 18), end: at('2026-10-20', 19) });
  save('routines', { id, title: 'Gym B' });
  await sync();
  check('...and a change made in Google before that still comes down',
    times(row(id)) === '1080-1140' && series().summary === 'Gym B', JSON.stringify(row(id)));

  // ---- "this and all following events": the series ends, another begins
  const split = (from, until, change = {}, label = true) => {
    const old = series();
    inGoogle(old, rrule(`FREQ=WEEKLY;UNTIL=${until};BYDAY=TU,TH`));
    const nid = `${old.id}_R${from.replace(/-/g, '')}T130000`;
    G.set(nid, { ...structuredClone(old), id: nid, start: at(from, 18), end: at(from, 19), ...rrule('FREQ=WEEKLY;BYDAY=TU,TH'), ...change });
    if (!label) delete G.get(nid).extendedProperties;
    return nid;
  };
  for (const label of [true, false]) {
    const how = label ? '' : ' (and Google drops the label)';
    id = await linked();
    const nid = split('2026-10-27', '20261027T035959Z', {}, label);
    await sync();
    check(`split next week in Google: this week stays as it is${how}`,
      times(row(id)) === '540-585' && S.events.length === 0, `${times(row(id))}, ${S.events.length} blocks`);
    save('routines', { id, title: 'Gym B' });
    await sync();
    check(`...and a change made here waits${how}`, series().summary === 'Gym' && row(id).title === 'Gym B');
    tick(3 * 864e5);
    await sync();
    check(`...then the routine follows the new series${how}`,
      row(id).external_id === 'g:' + nid && times(row(id)) === '1080-1140' && S.events.length === 0,
      `${row(id).external_id} ${times(row(id))}, ${S.events.length} blocks`);
    check(`...taking that change along${how}`, row(id).title === 'Gym B' && G.get(nid).summary === 'Gym B');
    check(`...the weeks before stay in Google, and it settles${how}`,
      googleDays('Gym') === '2026-10-20 2026-10-22' && await quiet(), googleDays('Gym'));
    tick(-3 * 864e5);
  }

  id = await linked();
  split('2026-10-27', '20261027T035959Z');
  await sync();
  remove('routines', id);
  await sync(); await sync();
  check('deleting a split routine deletes both halves in Google', live().length === 0, String(live().length));

  id = await linked();
  inGoogle(series(), rrule('FREQ=WEEKLY;UNTIL=20261023T035959Z;BYDAY=TU,TH'));
  tick(3 * 864e5);
  save('routines', { id, title: 'Gym B' });
  await sync();
  check('ended in Google: kept here, and a new name does not start it again there',
    S.routines.length === 1 && /UNTIL=20261023/.test(series().recurrence[0]), series().recurrence[0]);
  tick(-3 * 864e5);

  await reset();
  const all = routine();
  check('the test and the app agree on which days it runs',
    occurrencesOn('2026-10-22').some(o => o.id === all.id) && !occurrencesOn('2026-10-21').length);

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
