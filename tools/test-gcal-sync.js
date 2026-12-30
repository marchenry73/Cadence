#!/usr/bin/env node
// Google sync must never delete or resurrect a block the user did not touch.
//
// Every pull ends by removing linked blocks "Google no longer returns". That
// is only safe if the list really covers the days being cleaned up, and it
// did not: the request stopped at midnight BEFORE the last day while the
// cleanup included it, and only the first 250 events were ever read. Each
// block planned more than a month ahead was deleted on the day it became 30
// days away, then re-imported without its category, goal, image or lock.
//
// Runs the real syncGoogleCalendar(), the call app.js makes, against an
// in-memory IndexedDB and a small fake of the Calendar API that honours
// timeMin, timeMax, maxResults and pageToken.
//
//   node tools/test-gcal-sync.js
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

// ---- clock: noon on 2026-10-20, so the 30 days ahead cross the Nov 1 DST
// change. tick() moves it on, so no two edits ever share a timestamp.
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
            getAllKeys: () => done([...m.keys()]),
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

// ---- browser and Supabase
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const session = { user: { id: 'u1' }, access_token: 'jwt', provider_token: 'gtoken' };
globalThis.window = { supabase: { createClient: () => ({
  auth: { getSession: async () => ({ data: { session } }) },
  from: () => ({
    upsert: async () => ({ error: null }),
    // routines.external_id "missing": the routine half is not under test.
    select: () => ({ limit: async () => ({ error: { code: '42703', message: 'external_id' } }) })
  })
}) } };

// ---- Google Calendar
const G = new Map();
let gid = 0, onPost = null, deleteStatus = {};
let getStatus = 0;            // refuse single-event lookups with this
const asked = [];             // ids looked up one by one
const sent = [];              // the body of every PATCH
const gcal = (id, day, h, mi = 0, extra = {}) => {
  const [y, m, d] = day.split('-').map(Number);
  G.set(id, { id, summary: id, updated: new Date(clock).toISOString(),
    start: { dateTime: new Date(y, m - 1, d, h, mi).toISOString() },
    end: { dateTime: new Date(y, m - 1, d, h, mi + 20).toISOString() }, ...extra });
};
// With calZone set the fake does what Google does: it names the calendar's zone
// and writes every time in it, whatever form the time was sent in.
let calZone = null;
const inZone = (iso, timeZone) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: 'longOffset' })
    .formatToParts(new RealDate(iso)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00${p.timeZoneName.slice(3) || 'Z'}`;
};
// A time sent as clock time plus zone, as the instant it means.
const instant = ({ dateTime, timeZone }) => {
  if (!timeZone || /(Z|[+-]\d\d:\d\d)$/.test(dateTime)) return new RealDate(dateTime).toISOString();
  const offset = inZone(dateTime + 'Z', timeZone).slice(19);
  return new RealDate(dateTime + offset).toISOString();
};
const asGoogle = ev => !calZone || !ev.start ? ev
  : { ...ev, start: { dateTime: inZone(instant(ev.start), calZone) }, end: { dateTime: inZone(instant(ev.end), calZone) } };
const reply = (status, body = {}) => ({ ok: status < 300, status, json: async () => structuredClone(
  body.items ? { ...body, ...(calZone && { timeZone: calZone }), items: body.items.map(asGoogle) } : asGoogle(body)) });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), id = decodeURIComponent(u.pathname.split('/events')[1] || '').slice(1);
  const method = init.method || 'GET', body = init.body ? JSON.parse(init.body) : null;
  tick(10);
  if (method === 'GET' && id) {
    asked.push(id);
    if (getStatus) return reply(getStatus);
    return G.has(id) ? reply(200, G.get(id)) : reply(404);
  }
  if (method === 'GET') {
    const q = u.searchParams, max = Number(q.get('maxResults')), from = Number(q.get('pageToken') || 0);
    // An all-day event has a `date` and no `dateTime`.
    const when = x => Date.parse(x.dateTime || x.date);
    const all = [...G.values()]
      .filter(e => when(e.end) > Date.parse(q.get('timeMin'))
        && when(e.start) < Date.parse(q.get('timeMax')))
      .sort((a, b) => when(a.start) - when(b.start));
    const more = from + max < all.length;
    return reply(200, { items: all.slice(from, from + max), ...(more ? { nextPageToken: String(from + max) } : {}) });
  }
  if (method === 'POST') {
    if (body.id && G.has(body.id)) return reply(409);
    const ev = { id: 'new' + (++gid), ...body, updated: new Date(clock).toISOString() };
    G.set(ev.id, ev);
    if (onPost) { const f = onPost; onPost = null; f(); }
    return reply(200, ev);
  }
  if (method === 'DELETE') {
    if (deleteStatus[id]) return reply(deleteStatus[id]);
    return reply(G.delete(id) ? 204 : 404);
  }
  sent.push(body);
  if (!G.has(id)) return reply(404);
  Object.assign(G.get(id), body, { updated: new Date(clock).toISOString() });
  for (const end of ['start', 'end']) if (body[end]) G.get(id)[end] = { dateTime: instant(body[end]) };
  return reply(200, G.get(id));
};

(async () => {
  const { initNet } = await import(mod('net.js'));
  const { S, save, remove } = await import(mod('state.js'));
  const { syncGoogleCalendar, googleAllDaySkipped } = await import(mod('google.js'));
  const { metaGet } = await import(mod('idb.js'));
  initNet();
  S.user = { id: 'u1' };

  const sync = async () => { tick(); await syncGoogleCalendar({ force: true }); tick(); };
  const find = title => S.events.filter(e => e.title === title);
  const block = (title, day, start, extra = {}) =>
    save('events', { title, day, start_min: start, end_min: start + 20, ...extra });
  // Let queued IndexedDB writes land, as they do between user actions.
  const settle = () => new Promise(r => setTimeout(r, 60));
  const reset = async () => {
    await settle();
    S.events = []; G.clear(); deleteStatus = {};
    for (const m of stores.values()) m.clear();
  };

  // ------------------------------------------------- the edge of the window
  const DAY30 = '2026-11-19';
  const plan = block('Dentist', DAY30, 600, { category_id: 'health', goal_id: 'g1', protected: true });
  const late = block('Late call', '2026-11-18', 1410);   // 23:30, lost to the DST hour
  await sync();
  check('a block 30 days out is pushed to Google', G.size === 2 && !!find('Dentist')[0]?.external_id);
  await sync();
  check('a block exactly 30 days out survives the next sync', find('Dentist')[0]?.id === plan.id);
  check('a 23:30 block the day before survives a clock change', find('Late call')[0]?.id === late.id);
  tick(864e5);
  await sync();
  const d = find('Dentist');
  check('a day later it is the same row, category, goal and lock intact',
    d.length === 1 && d[0].id === plan.id && d[0].category_id === 'health' && d[0].goal_id === 'g1' && d[0].protected === true);
  tick(-864e5);

  // ------------------------------------------------- busy calendars
  await reset();
  for (let i = 0; i < 260; i++) gcal('m' + i, `2026-10-${21 + Math.floor(i / 26)}`, 8 + Math.floor((i % 26) / 2), (i % 2) * 30);
  const far = block('Trip', '2026-11-10', 600, { category_id: 'family' });
  await sync();
  check('every page is read, not just the first 250', S.events.length === 261, String(S.events.length));
  await sync();
  check('a block past the 250th event is not deleted', find('Trip')[0]?.id === far.id);

  // ------------------------------------------------- moved into the window
  await reset();
  const mv = block('Review', '2026-12-30', 600, { category_id: 'work' });
  await sync();
  tick();
  save('events', { id: mv.id, day: '2026-10-22' });
  await sync();
  check('a far-off block dragged to this week is kept', find('Review')[0]?.day === '2026-10-22');
  check('...and the move reaches Google', new Date([...G.values()][0].start.dateTime).getDate() === 22);
  await sync();
  check('...and it is still there after the next sync', find('Review').length === 1 && find('Review')[0].id === mv.id);

  // ------------------------------------------------- real remote deletions
  G.clear();
  await sync();
  check('an event deleted in Google still disappears here', find('Review').length === 0);

  await reset();
  const both = block('Lunch', '2026-10-22', 720);
  await sync();
  G.clear(); tick();
  save('events', { id: both.id, title: 'Lunch 2' });
  await sync(); await sync();
  check('edited here but deleted in Google: goes too, not stuck forever', find('Lunch 2').length === 0);

  await reset();
  gcal('mtg', '2026-10-22', 9);
  await sync();
  check('an ordinary Google event is imported', find('mtg').length === 1);
  G.get('mtg').transparency = 'transparent';
  await sync();
  check('...and removed once it is marked Free', find('mtg').length === 0);

  // ------------------------------------------------- all-day events
  // Still not imported (Cadence has no all-day row), but no longer in silence:
  // Settings says how many the last pull left out.
  await reset();
  check('before any pull there is nothing to say', googleAllDaySkipped() === null || googleAllDaySkipped() === 0);
  const allDay = (id, day, extra = {}) => G.set(id, { id, summary: id, updated: new Date(clock).toISOString(),
    start: { date: day }, end: { date: day.replace(/\d\d$/, d => String(Number(d) + 1).padStart(2, '0')) }, ...extra });
  gcal('standup', '2026-10-22', 9);
  allDay('Holiday', '2026-10-23');
  allDay('Trip', '2026-10-26', { transparency: 'transparent' });     // Google's default for all-day
  allDay('Gone', '2026-10-27', { status: 'cancelled' });
  allDay('Offsite', '2026-10-28', { attendees: [{ email: 'me@x', self: true, responseStatus: 'declined' }] });
  await sync();
  check('all-day events are still not made into blocks',
    find('Holiday').length === 0 && find('Trip').length === 0 && find('standup').length === 1);
  check('the pull counts the all-day events it left out, Free ones included',
    googleAllDaySkipped() === 2, String(googleAllDaySkipped()));
  G.delete('Holiday');
  await sync();
  check('...and the count follows Google', googleAllDaySkipped() === 1, String(googleAllDaySkipped()));
  // A pull that fails says nothing new rather than "0".
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await sync();
  globalThis.fetch = realFetch;
  check('a failed pull keeps the last count', googleAllDaySkipped() === 1, String(googleAllDaySkipped()));

  // ------------------------------------------------- deleting here
  await reset();
  gcal('a', '2026-10-22', 9); gcal('b', '2026-10-22', 10); gcal('c', '2026-10-22', 11);
  await sync();
  // Several at once, as deleting a series with overrides does.
  ['a', 'b', 'c'].forEach(x => remove('events', find(x)[0].id));
  await sync();
  check('deleted blocks do not pop back on the next sync', S.events.length === 0, S.events.map(e => e.title).join());
  check('all three deletes reach Google, not only the last', G.size === 0, [...G.keys()].join());

  await reset();
  gcal('shared', '2026-10-22', 9); gcal('own', '2026-10-22', 10);
  await sync();
  deleteStatus = { shared: 403 };
  remove('events', find('shared')[0].id); await settle();
  remove('events', find('own')[0].id);
  await sync();
  check('one refused delete does not hold up the others', !G.has('own'));
  check('the refused one stays queued and hidden',
    S.events.length === 0 && (await metaGet('google.pendingDeletes', [])).join() === 'g:shared');
  deleteStatus = { shared: 401 };
  await sync();
  check('an expired session keeps the queued delete',
    (await metaGet('google.pendingDeletes', [])).join() === 'g:shared');

  // ------------------------------------------------- deleted while uploading
  await reset();
  const gone = block('Oops', '2026-10-22', 600);
  onPost = () => remove('events', gone.id);
  await sync();
  check('a block deleted mid-upload does not come back blank', S.events.length === 0, JSON.stringify(S.events));
  await sync();
  check('...and its Google copy is deleted', G.size === 0 && S.events.length === 0);

  await reset();
  const ed = block('Draft', '2026-10-22', 600);
  onPost = () => { tick(); save('events', { id: ed.id, title: 'Final' }); };
  await sync(); await sync();
  check('an edit made mid-upload still reaches Google', [...G.values()][0]?.summary === 'Final');

  await reset();
  const note = block('Notes', '2026-10-22', 600, { notes: 'bring keys' });
  await sync(); tick();
  save('events', { id: note.id, notes: null });
  await sync();
  check('a note cleared here is cleared in Google', ![...G.values()][0].description, [...G.values()][0].description);

  // ------------------------------------------------- two devices, one account
  // Each device is its own rows plus its own IndexedDB. share() is what the
  // Cadence server does between them: newest row per id wins.
  const blank = () => ({ events: [], stores: {} });
  const load = async dev => {
    await settle();
    S.events = structuredClone(dev.events);
    for (const [n, m] of stores) { m.clear(); (dev.stores[n] || []).forEach(([k, v]) => m.set(k, v)); }
  };
  const store = async dev => {
    await settle();
    dev.events = structuredClone(S.events);
    dev.stores = {};
    for (const [n, m] of stores) dev.stores[n] = structuredClone([...m]);
  };
  const on = async (dev, fn) => { await load(dev); await fn(); await store(dev); };
  const share = (...devs) => {
    const by = new Map();
    devs.forEach(d => d.events.forEach(r => {
      const had = by.get(r.id);
      if (!had || r.updated_at > had.updated_at) by.set(r.id, { ...had, ...r });
    }));
    devs.forEach(d => { d.events = structuredClone([...by.values()]); });
  };

  await reset();
  gcal('standup', '2026-10-22', 9);
  let A = blank(), B = blank();
  await on(A, sync);
  await on(B, sync);          // woke up before hearing what A did
  share(A, B);
  check('two devices importing one meeting end up with one block', A.events.length === 1, String(A.events.length));
  check('...and its row id is a valid uuid', /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(A.events[0]?.id), A.events[0]?.id);

  await reset();
  A = blank(); B = blank();
  await on(A, async () => { block('Plan', '2026-10-22', 600, { category_id: 'work' }); });
  share(A, B);                // both have the block, neither has linked it
  await on(A, sync);
  await on(B, sync);
  check('a block both devices push becomes one Google event', G.size === 1, String(G.size));
  check('...and is not imported next to itself', B.events.length === 1, String(B.events.length));
  share(A, B);
  check('...and both hold the same link', A.events.length === 1 && A.events[0].external_id === 'g:' + [...G.keys()][0]);

  await reset();
  A = blank(); B = blank();
  await on(A, async () => { block('Solo', '2026-10-22', 600, { category_id: 'work' }); await sync(); });
  await on(B, sync);          // has never seen this block
  share(A, B);
  check('a block made on one device is recognised by the other', A.events.length === 1, String(A.events.length));
  check('...with its category', A.events[0]?.category_id === 'work');

  await reset();
  const lost = block('Crash', '2026-10-22', 600);
  await sync();
  save('events', { id: lost.id, external_id: null });   // closed before the link was stored
  await sync();
  check('an upload whose link was lost is linked again, not repeated',
    G.size === 1 && S.events.length === 1 && !!S.events[0].external_id, `${G.size} in Google, ${S.events.length} here`);

  // Rows already doubled by the old code
  await reset();
  gcal('retro', '2026-10-22', 9);
  await sync();
  const twin = S.events[0];
  save('events', { title: twin.title, day: twin.day, start_min: twin.start_min, end_min: twin.end_min,
    external_id: twin.external_id, category_id: 'team', protected: true });
  await sync();
  check('a meeting already doubled is merged into one', S.events.length === 1, String(S.events.length));
  check('...keeping the category and lock set on either copy',
    S.events[0].category_id === 'team' && S.events[0].protected === true);
  await sync();
  check('...and stays in Google', G.has('retro') && S.events.length === 1);

  await reset();
  save('events', { id: '00000000-0000-4000-8000-000000000000', title: 'old name', day: '2026-12-22',
    start_min: 480, end_min: 500, external_id: 'g:far', category_id: 'team' });
  tick();
  gcal('far', '2026-12-23', 9);                         // too far ahead to be pulled
  save('events', { title: 'far', day: '2026-12-23', start_min: 540, end_min: 560, external_id: 'g:far' });
  await sync();
  const merged = S.events[0];
  check('merging keeps the newest title and time, whichever row stays',
    S.events.length === 1 && merged.title === 'far' && merged.day === '2026-12-23' && merged.start_min === 540
    && merged.category_id === 'team', JSON.stringify(merged));
  check('...and Google is not given the old ones',
    G.get('far').summary === 'far' && new Date(G.get('far').start.dateTime).getHours() === 9);

  await reset();
  gcal('maybe', '2026-10-22', 9);
  await sync();
  G.get('maybe').transparency = 'transparent';
  await sync();
  delete G.get('maybe').transparency;
  await sync();
  check('an event that comes back is undeleted on the server too',
    S.events.length === 1 && S.events[0].deleted_at === null, JSON.stringify(S.events[0]));

  // ------------------------------------------------- only what changed goes up
  // A block cannot cross midnight, and a place is shown as a note, so a row
  // holds less than the event does. Sending the whole row back for any change,
  // even a category, cut overnight events short in Google.
  const local = (d, h) => new Date(2026, 9, d, h).toISOString();
  const overnight = async () => {
    await reset();
    gcal('shift', '2026-10-22', 22, 0, { end: { dateTime: local(23, 6) }, location: '12 Main St' });
    await sync();
    sent.length = 0; tick();
    return S.events[0].id;
  };
  let id = await overnight();
  check('an overnight event is shown up to midnight', S.events[0].start_min === 1320 && S.events[0].end_min === 1440);
  save('events', { id, category_id: 'work', protected: true });
  await sync(); await sync();
  check('setting a category sends nothing to Google', sent.length === 0, JSON.stringify(sent));
  save('events', { id, title: 'Night shift' });
  await sync(); await sync();
  check('a new title sends the title, not a shorter event or the address as a note',
    G.get('shift').summary === 'Night shift' && G.get('shift').end.dateTime === local(23, 6) && !G.get('shift').description,
    JSON.stringify(G.get('shift')));
  save('events', { id, start_min: 1260, end_min: 1380 });
  await sync();
  check('moving it an hour earlier moves both ends', G.get('shift').start.dateTime === local(22, 21) && G.get('shift').end.dateTime === local(23, 5),
    G.get('shift').start.dateTime + ' ' + G.get('shift').end.dateTime);
  id = await overnight();
  save('events', { id, end_min: 1380 });
  await sync();
  check('ending it earlier here does end it earlier there', G.get('shift').end.dateTime === local(22, 23), G.get('shift').end.dateTime);

  await reset();
  gcal('both', '2026-10-22', 9);
  await sync(); tick();
  save('events', { id: S.events[0].id, category_id: 'work' });
  tick(); G.get('both').summary = 'renamed there'; G.get('both').updated = new Date(clock - 1500).toISOString();
  await sync();
  check('a category set here does not hold back a rename made there',
    S.events[0].title === 'renamed there' && S.events[0].category_id === 'work', JSON.stringify(S.events[0]));

  // Changed on both sides between two syncs. `first` says which was earlier.
  const bothChange = async (first, here, there) => {
    await reset();
    gcal('meet', '2026-10-22', 9);
    await sync(); tick(60000);
    const local_ = () => { save('events', { id: S.events[0].id, ...here }); tick(60000); };
    const remote = () => { Object.assign(G.get('meet'), there, { updated: new Date(clock).toISOString() }); tick(60000); };
    if (first === 'here') { local_(); remote(); } else { remote(); local_(); }
    await sync(); await sync();
    return { row: S.events[0], ev: G.get('meet') };
  };
  const atEleven = { start: { dateTime: local(22, 11) }, end: { dateTime: local(22, 12) } };
  for (const first of ['here', 'there']) {
    let m = await bothChange(first, { title: 'renamed' }, atEleven);
    check(`renamed here, moved in Google (${first} first): both changes survive`,
      m.row.title === 'renamed' && m.row.start_min === 660 && m.row.end_min === 720
      && m.ev.summary === 'renamed' && m.ev.start.dateTime === local(22, 11), JSON.stringify(m));
    m = await bothChange(first, { start_min: 660, end_min: 720 }, { summary: 'renamed there', description: 'bring slides' });
    check(`moved here, renamed in Google (${first} first): both changes survive`,
      m.row.title === 'renamed there' && m.row.notes === 'bring slides' && m.row.start_min === 660
      && m.ev.summary === 'renamed there' && m.ev.start.dateTime === local(22, 11), JSON.stringify(m));
    m = await bothChange(first, { title: 'ours' }, { summary: 'theirs' });
    const want = first === 'here' ? 'theirs' : 'ours';
    check(`renamed on both sides (${first} first): the later name wins, on both`,
      m.row.title === want && m.ev.summary === want, JSON.stringify(m));
    // Half of one move and half of another is a time nobody chose.
    m = await bothChange(first, { start_min: 600, end_min: 620 }, { end: { dateTime: local(22, 12) } });
    const times = first === 'here' ? [540, 720] : [600, 620];
    check(`moved on both sides (${first} first): the later time wins whole`,
      m.row.start_min === times[0] && m.row.end_min === times[1], JSON.stringify(m));
  }

  // ------------------------------------------------- devices that agree stay quiet
  await reset();
  for (let i = 0; i < 5; i++) gcal('w' + i, '2026-10-22', 9 + i);
  A = blank(); B = blank();
  await on(A, sync); share(A, B);
  sent.length = 0;
  const before = JSON.stringify(A.events.map(e => e.updated_at).sort());
  for (let i = 0; i < 3; i++) { await on(B, sync); share(A, B); await on(A, sync); share(A, B); }
  check('two devices with the same meetings send Google nothing', sent.length === 0, `${sent.length} writes`);
  check('...and do not rewrite them for each other', JSON.stringify(A.events.map(e => e.updated_at).sort()) === before);

  await reset();
  A = blank(); B = blank();
  await on(A, async () => {
    for (let m = 1; m < 9; m++) save('events', { title: 'old' + m, day: `2026-0${m}-10`, start_min: 600, end_min: 660, external_id: 'g:old' + m });
  });
  for (let m = 1; m < 9; m++) gcal('old' + m, `2026-0${m}-10`, 10);
  share(A, B); sent.length = 0;
  await on(B, sync); await on(B, sync);
  check('a new phone does not send Google its whole history', sent.length === 0, `${sent.length} writes`);
  await on(B, async () => { tick(); save('events', { id: B.events[0].id, title: 'renamed' }); await sync(); });
  check('...but a later change to an old block still goes up', sent.length === 1 && sent[0].summary === 'renamed', JSON.stringify(sent));

  // ------------------------------------------------- signing out in between
  await reset();
  const { claimDevice, releaseDevice } = await import(mod('device.js'));
  await claimDevice('u1');
  gcal('keep', '2026-10-22', 9);
  await sync(); tick();
  save('events', { id: S.events[0].id, title: 'edited here' }); await settle();
  await releaseDevice('u1');                       // what sign-out does
  await claimDevice('u1');
  // Back from the server, which writes the same time another way.
  S.events[0].updated_at = S.events[0].updated_at.replace('Z', '+00:00');
  await sync();
  check('an edit Google had not heard of survives signing out and in',
    S.events[0].title === 'edited here' && G.get('keep').summary === 'edited here', `${S.events[0].title} / ${G.get('keep').summary}`);

  // A block moved here from beyond the 30 days, on a device with no record of
  // it. "Not in the list" is not "deleted": Google still has it on the old day.
  const movedUnknown = async () => {
    await reset();
    gcal('party', '2026-12-30', 10);
    tick();
    save('events', { title: 'party', day: '2026-10-22', start_min: 600, end_min: 620, external_id: 'g:party', category_id: 'fun' });
  };
  await movedUnknown();
  await sync();
  check('a block moved into this month is not deleted by a device that never synced it',
    S.events.length === 1 && S.events[0].day === '2026-10-22' && S.events[0].category_id === 'fun', JSON.stringify(S.events));
  check('...and the move reaches Google', G.get('party').start.dateTime === local(22, 10), G.get('party').start.dateTime);
  asked.length = 0;
  await sync(); await sync();
  check('...and it is looked up only once', S.events.length === 1 && asked.length === 0, asked.join());

  await movedUnknown();
  tick(); gcal('party', '2026-12-31', 10);              // moved again in Google, later
  await sync();
  check('if Google moved it more recently, that day wins',
    S.events[0]?.day === '2026-12-31' && S.events[0].category_id === 'fun', JSON.stringify(S.events));

  // The slow version: moved to a day still out of reach, which then comes near.
  await movedUnknown();
  save('events', { id: S.events[0].id, day: '2026-11-25' });
  await sync();
  tick(10 * 864e5);
  await sync();
  check('a block moved to a later day is still there when that day comes near',
    S.events[0]?.day === '2026-11-25' && G.get('party').start.dateTime.startsWith('2026-11-25'), JSON.stringify([S.events, G.get('party').start]));
  tick(-10 * 864e5);

  await movedUnknown();
  G.clear();
  await sync();
  check('one that really is gone from Google is still removed', S.events.length === 0);

  await movedUnknown();
  G.get('party').status = 'cancelled';
  await sync();
  check('...and so is a cancelled one', S.events.length === 0);

  for (const status of [403, 500]) {
    await movedUnknown();
    getStatus = status;
    await sync();
    check(`no answer about it (${status}) deletes nothing`, S.events.length === 1, JSON.stringify(S.events));
    getStatus = 0;
    await sync();
    check('...and the next sync settles it', S.events.length === 1 && G.get('party').start.dateTime === local(22, 10), G.get('party')?.start.dateTime);
  }

  // ------------------------------------------------- on a trip
  await reset();
  gcal('home', '2026-10-22', 9);
  await sync(); tick();
  const wasAt = G.get('home').start.dateTime;
  process.env.TZ = 'America/Vancouver';
  save('events', { id: S.events[0].id, title: 'still nine in Toronto' });
  await sync();
  check('renaming a block in another time zone does not move the meeting',
    G.get('home').summary === 'still nine in Toronto' && G.get('home').start.dateTime === wasAt, G.get('home').start.dateTime);
  process.env.TZ = 'America/Toronto';

  await reset();
  // Google writes times in the calendar's own zone, with its offset.
  gcal('trip', '2026-10-22', 9, 0, { start: { dateTime: '2026-10-22T09:00:00-04:00' }, end: { dateTime: '2026-10-22T10:00:00-04:00' } });
  A = blank(); B = blank();
  await on(A, sync); share(A, B);
  sent.length = 0;
  process.env.TZ = 'America/Vancouver';
  await on(B, sync); share(A, B);
  process.env.TZ = 'America/Toronto';
  await on(A, sync); share(A, B);
  check('signing in on a phone in another time zone does not move the meetings',
    sent.length === 0 && A.events[0].start_min === 540, JSON.stringify([sent, A.events[0].start_min]));

  // ------------------------------------------------- two time zones at once
  // One device at home in Toronto, where the calendar is, and one in Vancouver.
  // Three hours is the dangerous distance: noon here is the same clock time as
  // three o'clock there, so a real move can look like none.
  calZone = 'America/Toronto';
  const inTZ = (zone, dev, fn) => on(dev, async () => {
    process.env.TZ = zone;
    try { await fn(); } finally { process.env.TZ = 'America/Toronto'; }
  });
  const home = (dev, fn = sync) => inTZ('America/Toronto', dev, fn);
  const away = (dev, fn = sync) => inTZ('America/Vancouver', dev, fn);
  const moveInGoogle = hour => { tick(60000); gcal('lunch', '2026-10-22', hour); tick(60000); };
  const torontoTime = () => inZone(G.get('lunch').start.dateTime, calZone).slice(0, 16);
  const edit = patch => { tick(60000); save('events', { id: S.events[0].id, ...patch }); tick(60000); };
  const pair = async () => {
    await reset();
    gcal('lunch', '2026-10-22', 12);
    A = blank(); B = blank();
    await home(A); share(A, B);
    await away(B); share(A, B);
    sent.length = 0;
  };

  for (const hour of [15, 9, 14]) {
    await pair();
    moveInGoogle(hour);
    await away(B);
    check(`moved in Google from 12 to ${hour}: the device away from home sees it`,
      B.events[0].start_min === hour * 60, String(B.events[0].start_min));
    share(A, B);
    await home(A); share(A, B);
    await away(B); share(A, B);
    await home(A); share(A, B);
    check('...both devices agree', A.events[0].start_min === hour * 60 && B.events[0].start_min === hour * 60,
      `${A.events[0].start_min} / ${B.events[0].start_min}`);
    check('...and neither moves the meeting again', sent.length === 0 && torontoTime() === `2026-10-22T${String(hour).padStart(2, '0')}:00`,
      JSON.stringify([sent, torontoTime()]));
  }

  await pair();
  moveInGoogle(15);
  await home(A); share(A, B);                            // the home device hears first
  await away(B); share(A, B);
  check('moved in Google, home device first: nothing is sent back',
    sent.length === 0 && B.events[0].start_min === 900, JSON.stringify([sent, B.events[0].start_min]));

  await pair();
  await home(A, async () => edit({ start_min: 780, end_min: 800 }));
  share(A, B);
  await away(B);                                         // tells Google before A does
  check('moved an hour at home, sent by the device away: the meeting moves one hour, not four',
    torontoTime() === '2026-10-22T13:00', torontoTime());
  share(A, B); await home(A); share(A, B);
  check('...and stays there', torontoTime() === '2026-10-22T13:00' && A.events[0].start_min === 780, torontoTime());

  await pair();
  await away(B, async () => { edit({ start_min: 900, end_min: 920 }); });
  tick(60000); G.get('lunch').summary = 'renamed there'; G.get('lunch').updated = new Date(clock).toISOString(); tick(60000);
  await away(B); await away(B);
  check('moved away from home by exactly the difference, renamed in Google: both survive',
    B.events[0].start_min === 900 && B.events[0].title === 'renamed there' && torontoTime() === '2026-10-22T15:00',
    JSON.stringify([B.events[0], torontoTime()]));

  // Only the device away has the calendar, so its blocks are in its own time.
  const alone = async () => {
    await reset();
    gcal('lunch', '2026-10-22', 12);
    B = blank();
    await away(B);
    sent.length = 0;
  };
  await alone();
  check('a phone on its own shows meetings in its own time', B.events[0].start_min === 540, String(B.events[0].start_min));
  moveInGoogle(9);                                       // 6:00 there; 9:00 is what the block says
  await away(B); await away(B);
  check('...and sees a move to the clock time it was already showing',
    B.events[0].start_min === 360 && sent.length === 0, JSON.stringify([B.events[0].start_min, sent]));
  await away(B, async () => edit({ start_min: 420, end_min: 440 }));
  await away(B);
  check('...and a move made on it is sent in its own time', torontoTime() === '2026-10-22T10:00', torontoTime());

  // Records kept by the version before this one have no times in them.
  await pair();
  B.stores.meta = B.stores.meta.map(([k, v]) => {
    if (k === 'google.syncMarks') Object.values(v).forEach(m => { delete m.t; });
    return [k, v];
  });
  await away(B);                                         // first launch after updating
  moveInGoogle(15);
  await away(B);
  check('a device updated from the last version sees the move too', B.events[0].start_min === 900, String(B.events[0].start_min));

  // Late at night the two zones are not even on the same day.
  await pair();
  moveInGoogle(23);
  await away(B);
  await away(B, async () => edit({ day: '2026-10-23', start_min: 30, end_min: 50 }));
  await away(B);
  check('a move past midnight lands on the right day', torontoTime() === '2026-10-23T00:30', torontoTime());

  // A meeting this account first saw on the phone, away from home. Its block is
  // on Vancouver's clock, and the computer at home has no record of it.
  const firstSeenAway = async () => {
    await alone();
    A = blank(); share(A, B);
    tick(20 * 60000);
  };
  const settleBoth = async () => {
    for (let i = 0; i < 3; i++) { await home(A); share(A, B); await away(B); share(A, B); }
  };
  await firstSeenAway();
  await home(A);
  check('a meeting first seen away is not moved by the computer at home',
    sent.length === 0 && torontoTime() === '2026-10-22T12:00', JSON.stringify([sent, torontoTime()]));
  check('...which shows it at its time there', A.events[0].start_min === 720, String(A.events[0].start_min));
  share(A, B); await settleBoth();
  check('...and the phone agrees, without moving it either',
    sent.length === 0 && B.events[0].start_min === 720 && torontoTime() === '2026-10-22T12:00',
    JSON.stringify([sent, B.events[0].start_min, torontoTime()]));
  moveInGoogle(15);
  await away(B); share(A, B); await settleBoth();
  check('...and a later move in Google reaches both',
    sent.length === 0 && A.events[0].start_min === 900 && B.events[0].start_min === 900, JSON.stringify([sent, A.events[0], B.events[0]]));

  await alone();
  A = blank(); share(A, B);
  await home(A);                                         // seconds later
  check('a minutes-old difference is left alone: the device that made it may still be sending it',
    sent.length === 0 && A.events[0].start_min === 540, JSON.stringify([sent, A.events[0].start_min]));

  await firstSeenAway();
  await away(B, async () => edit({ title: 'renamed here' }));
  share(A, B); tick(20 * 60000);
  await home(A);
  check('...a rename on it is kept and sent, without the time',
    A.events[0].title === 'renamed here' && G.get('lunch').summary === 'renamed here' && torontoTime() === '2026-10-22T12:00',
    JSON.stringify([A.events[0], G.get('lunch')]));

  // The same phone, home again, with nobody else to correct it.
  await alone(); tick(20 * 60000);
  await home(B); await home(B);
  check('a phone back home shows a meeting first seen away at the right time',
    sent.length === 0 && B.events[0].start_min === 720, JSON.stringify([sent, B.events[0].start_min]));

  // None of which may swallow a real drag, even one by exactly three hours.
  await alone();
  await away(B, async () => edit({ start_min: 720, end_min: 740 }));
  tick(20 * 60000);
  await away(B);
  check('a drag by exactly the difference is still sent', torontoTime() === '2026-10-22T15:00' && B.events[0].start_min === 720,
    JSON.stringify([torontoTime(), B.events[0].start_min]));

  await pair();
  await home(A, async () => edit({ start_min: 780, end_min: 800 }));
  await home(A, async () => { await releaseDevice('u1'); await claimDevice('u1'); tick(20 * 60000); await sync(); });
  check('a drag made just before signing out is sent after signing in again',
    torontoTime() === '2026-10-22T13:00' && A.events[0].start_min === 780, JSON.stringify([torontoTime(), A.events[0].start_min]));
  calZone = null;

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
