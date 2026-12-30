// Google Calendar, read-only — kept live in the background.
//
// Sign-in deliberately does NOT ask for calendar access (that is a
// sensitive scope; see auth.js), so the first sync asks for it separately.
// Once granted, syncGoogleCalendar() runs on launch and on a timer, so
// Google events simply appear rather than waiting for anyone to press an
// import button. Password accounts fall back to the .ics import.
import { S, save, remove, mine, setLocalDeleteHook, setLocalSaveHook } from './state.js';
import { providerToken, googleRefreshFailureReason, isGoogleAccount } from './auth.js';
import { sb } from './net.js';
import { todayISO, addDays, fromISO, localDay, pad } from './util.js';
import { metaGet, metaSet } from './idb.js';

const API = 'https://www.googleapis.com/calendar/v3';

export async function googleConnected() {
  return !!(await providerToken());
}

export async function googleCalendars() {
  const token = await providerToken();
  if (!token) return [];
  const res = await fetch(`${API}/users/me/calendarList?minAccessRole=reader`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) return [];
  const json = await res.json();
  return (json.items || []).map(c => ({ id: c.id, name: c.summary, primary: !!c.primary }));
}

async function fetchEventsPage(url, token) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    // A 403 here has two very different causes needing different fixes, so
    // read the body rather than guessing:
    //   missing scope       -> the user never granted calendar access
    //   accessNotConfigured -> the Calendar API is off in Google Cloud
    // Treating the second as the first would send someone into a re-consent
    // loop that can never succeed.
    if (res.status === 403) {
      let detail = '';
      try {
        const body = await res.json();
        detail = [body?.error?.errors?.[0]?.reason, body?.error?.status, body?.error?.message]
          .filter(Boolean).join(' ');
      } catch { /* non-JSON body — fall through to the consent case */ }

      if (/accessNotConfigured|SERVICE_DISABLED|has not been used in project/i.test(detail)) {
        const e = new Error('Turn on the Google Calendar API in Google Cloud, then try again');
        e.code = 'calendar-api-disabled';
        throw e;
      }
      // Too many requests is also a 403. It passes by itself, and asking for
      // permission again would not help.
      if (/rateLimit|quota|RESOURCE_EXHAUSTED/i.test(detail)) throw new Error('Google is busy');
      const e = new Error('needs-calendar-consent');
      e.code = 'needs-calendar-consent';
      throw e;
    }
    throw new Error(res.status === 401 ? 'Google session expired — sign in again' : 'Google refused the request');
  }
  return res.json();
}

// ---------------------------------------------- one event, one id, everywhere
//
// Two devices syncing the same calendar cannot see each other's work until it
// has been through the Cadence server, and a phone waking up asks Google
// first. With random ids each of them created its own copy. So both ids are
// worked out from the other one, and every device arrives at the same answer.

// The Google id for a row made in Cadence. Google takes 0-9 and a-v, which a
// uuid without its dashes is. Anything else is left for Google to choose.
function googleIdFor(rowId) {
  const id = String(rowId || '').replace(/-/g, '').toLowerCase();
  return /^[0-9a-v]{5,1024}$/.test(id) ? id : undefined;
}

// The row id for an event found in Google: the original row's, if it was made
// in Cadence by this account, or else a name-based uuid (RFC 9562, version 5).
// The account is part of the name because two people invited to one meeting
// see the same event id.
async function rowIdFor(ev) {
  const hex = h => `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  if (ev.extendedProperties?.private?.cadenceBlockOf === S.user?.id && /^[0-9a-f]{32}$/.test(ev.id)) return hex(ev.id);
  if (!globalThis.crypto?.subtle) return undefined;      // save() picks a random one
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-1',
    new TextEncoder().encode(`cadence|${S.user?.id}|${ev.id}`))).slice(0, 16);
  bytes[6] = bytes[6] & 0x0f | 0x50;
  bytes[8] = bytes[8] & 0x3f | 0x80;
  return hex([...bytes].map(b => b.toString(16).padStart(2, '0')).join(''));
}

// ----------------------------------------------------- what the two sides say
//
// The part of a block Google also holds, in a form that can be compared and
// stored. `updated_at` alone cannot say whether there is anything to send: a
// category, another device's copy or the server's way of writing the same
// time all change it.
const contentOf = e => [e.title || 'Busy', e.day, e.start_min, e.end_min, e.notes || ''];
const same = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

const localClock = iso => {
  const d = new Date(iso);
  return { day: localDay(iso), min: d.getHours() * 60 + d.getMinutes() };
};

// The clock of a named time zone, or null if this device does not know it.
const zoneClocks = new Map();
function clockIn(timeZone) {
  if (!timeZone) return null;
  if (!zoneClocks.has(timeZone)) {
    let clock = null;
    try {
      const format = new Intl.DateTimeFormat('en-US', {
        timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
      });
      clock = iso => {
        const p = Object.fromEntries(format.formatToParts(new Date(iso)).map(x => [x.type, x.value]));
        return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
      };
    } catch { /* unknown here */ }
    zoneClocks.set(timeZone, clock);
  }
  return zoneClocks.get(timeZone);
}

// The calendar's own time zone, which Google names with every list of events.
let calendarZone = null;      // { timeZone, clock }
function setCalendarZone(timeZone) {
  const clock = clockIn(timeZone);
  calendarZone = clock ? { timeZone, clock } : null;
}
// The clock time in that zone. Google also writes times in it, which will do
// until the zone is known.
const calendarClock = iso => calendarZone ? calendarZone.clock(iso)
  : { day: String(iso).slice(0, 10), min: +String(iso).slice(11, 13) * 60 + +String(iso).slice(14, 16) };

// When an event really is, as kept in a mark.
const instantsOf = ev => ev?.start?.dateTime && ev?.end?.dateTime ? [ev.start.dateTime, ev.end.dateTime] : undefined;
const sameInstants = (a, b) => a.every((iso, i) => Date.parse(iso) === Date.parse(b[i]));

// Those instants as a block shows them by the given clock. A block ends by
// midnight, so `x` keeps the minutes that had to be left off, to put them back
// when sending.
function timesBy(clock, [start, end]) {
  const s = clock(start), e = clock(end);
  const days = Math.round((Date.parse(e.day) - Date.parse(s.day)) / 864e5);
  const realEnd = e.min + days * 1440;
  const end_min = Math.min(1440, Math.max(s.min + 5, realEnd));
  return { day: s.day, start_min: s.min, end_min, x: realEnd - end_min };
}
const heldTimes = mark => ({ day: mark.c[1], start_min: mark.c[2], end_min: mark.c[3], x: mark.x || 0 });
const sameTimes = (a, b) => a.day === b.day && a.start_min === b.start_min && a.end_min === b.end_min;

// A row says "noon" but not whose noon. It keeps the clock of the device that
// wrote it, so on a device in another time zone it can be in the calendar's
// clock instead of this one's. The mark tells: it has both what the row said
// and when the event really was.
const onCalendarClock = mark => !!mark?.t && !!mark.c
  && sameTimes(heldTimes(mark), timesBy(calendarClock, mark.t))
  && !sameTimes(heldTimes(mark), timesBy(localClock, mark.t));

// The times a block should show for an event.
function timesFor(ev, prev, mark) {
  const t = instantsOf(ev), here = timesBy(localClock, t);
  if (!prev) return here;
  const there = timesBy(calendarClock, t);
  if (mark?.t && mark.c) {
    const held = heldTimes(mark);
    // Not moved in Google, so whatever the row says now was decided here.
    if (sameInstants(t, mark.t)) return held;
    // Moved, and the row is as it was: it moves too, on the clock it is on.
    // Noon in Toronto moved to three reads as noon in Vancouver, so finding
    // the row's own time again does not mean nothing happened.
    if (sameTimes(prev, held)) return onCalendarClock(mark) ? there : here;
    // Another device may have brought the move in already.
    if (sameTimes(prev, there)) return there;
    if (sameTimes(prev, here)) return here;
    return onCalendarClock(mark) ? there : here;
  }
  // No record of it. The same meeting seen from another time zone has not
  // moved. Rewriting the block would look like an edit to the device at home,
  // which would then move the real meeting.
  return sameTimes(prev, there) ? there : here;
}

// A block nobody moved can still show the wrong time: it was written by a
// device on another clock. Sending that to Google would move the real meeting.
// Returns the times it should have, or null if it is fine or was really moved.
// Not to be asked about a block moved on this device (`movedHere`).
function wrongClock(prev, t, mark) {
  const here = timesBy(localClock, t), there = timesBy(calendarClock, t);
  if (!calendarZone || sameTimes(prev, here)) return null;
  if (mark?.g && mark.t && mark.c) {
    if (!sameInstants(t, mark.t)) return null;           // moved in Google: timesFor() decides
    if (sameTimes(prev, there)) return there;            // another device corrected it
    // As it was left, on the clock of somewhere this device no longer is.
    return sameTimes(prev, heldTimes(mark)) ? here : null;
  }
  if (sameTimes(prev, there)) return null;
  // No record of it, and it is off by what a time zone could explain. The
  // calendar's clock is the one every device can agree on.
  const off = (Date.parse(prev.day) - Date.parse(there.day)) / 6e4 + prev.start_min - there.start_min;
  const sameLength = prev.end_min - prev.start_min === there.end_min - there.start_min
    || prev.end_min === 1440 || there.end_min === 1440;
  return sameLength && off % 15 === 0 && Math.abs(off) < 1440 ? there : null;
}
// A difference this recent may be a move another device is about to send.
const SETTLE_MS = 10 * 60 * 1000;

// A Google event as a block shows it, or with the times given.
function readEvent(ev, prev, mark, given) {
  const { x, ...times } = given || timesFor(ev, prev, mark);
  // description is Google's notes field. location is a place, and reading
  // it here is what replaced typed notes with a street address - or with
  // null, which is what most events carry. The address is still worth
  // keeping when there is no description, so it becomes the fallback
  // rather than the source.
  return { fields: { title: ev.summary || 'Busy', ...times, notes: ev.description || ev.location || null }, x };
}

// Has the block changed in a way Google has not been told about?
const unsent = (row, mark) => (row.updated_at || '') !== mark.l && !same(contentOf(row), mark.c);

// Copies made before ids were worked out this way. The lowest id stays, which
// is the same choice on every device. Only one copy was kept up to date with
// Google, so the title and time come from the newest, and anything else the
// kept row lacks from whichever copy has it.
function mergeTwins(marks) {
  const byLink = new Map();
  for (const e of mine('events')) {
    if (!String(e.external_id || '').startsWith('g:')) continue;
    byLink.set(e.external_id, [...(byLink.get(e.external_id) || []), e]);
  }
  for (const twins of byLink.values()) {
    if (twins.length < 2) continue;
    const [keep, ...extra] = twins.sort((a, b) => a.id < b.id ? -1 : 1);
    const newest = twins.reduce((a, b) => (b.updated_at || '') > (a.updated_at || '') ? b : a);
    const { title, day, start_min, end_min } = newest;
    const patch = { title, day, start_min, end_min };
    for (const field of ['category_id', 'goal_id', 'routine_id', 'image_path', 'notes', 'protected']) {
      const from = !keep[field] && extra.find(e => e[field]);
      if (from) patch[field] = from[field];
    }
    const row = put({ id: keep.id, ...patch });
    // Merging is not an edit: if the newest copy was settled, so is this one.
    const mark = marks[keep.external_id];
    if (mark && mark.l === (newest.updated_at || '')) mark.l = row.updated_at;
    // The event itself is still wanted in Google.
    suppressDeleteQueue = true;
    try { extra.forEach(e => remove('events', e.id)); } finally { suppressDeleteQueue = false; }
  }
}

// Pulls timed events from a calendar into Cadence blocks. All-day events are
// skipped: a 24-hour block would swamp the day's spine and say nothing.
// Re-importing is safe — an event already imported is updated, not duplicated.
// `series` is filled with the ids of the recurring events that were seen.
export async function importGoogle({ calendarId = 'primary', days = 30, marks = {}, token = null, series = new Set() } = {}) {
  // The caller passes a token when it is retrying with a freshly refreshed
  // one; on its own it just asks for the current one.
  if (!token) token = await providerToken();
  if (!token) throw new Error('Sign in with Google first');
  // The request and the cleanup at the bottom must cover the SAME days: a
  // day that is cleaned up but was not fetched loses every linked block on
  // it. So the request runs to the END of the last day cleaned up, and is
  // counted in calendar days, because days * 24h is an hour short of
  // midnight in the month the clocks go back.
  const fromDay = todayISO();
  const toDay = addDays(fromDay, days);
  const url = `${API}/calendars/${encodeURIComponent(calendarId)}/events`
    + `?timeMin=${fromISO(fromDay).toISOString()}&timeMax=${fromISO(addDays(toDay, 1)).toISOString()}`
    + `&singleEvents=true&orderBy=startTime&maxResults=250`;

  // Every page, and all of them before anything is written: a failure half
  // way throws with nothing changed. Reading only the first page made the
  // cleanup delete whatever came after event 250.
  const items = [];
  let pageToken = null;
  do {
    const page = await fetchEventsPage(url + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''), token);
    items.push(...(page.items || []));
    setCalendarZone(page.timeZone);
    pageToken = page.nextPageToken || null;
  } while (pageToken);

  // A block on one of these days that Google did not list is usually deleted
  // there. But if this device has never seen Google's copy (a new phone, or
  // signed out and in), it may just have been moved here from a later month by
  // a device that has not told Google yet. So ask about it by name. A live one
  // joins the list, where the newest side wins; no answer means no deletion.
  const listed = new Set(items.map(ev => 'g:' + ev.id));
  const answered = new Set();
  for (const e of mine('events')) {
    const ext = String(e.external_id || '');
    if (!ext.startsWith('g:') || listed.has(ext) || answered.has(ext)) continue;
    if (e.day < fromDay || e.day > toDay || marks[ext]?.g) continue;
    let res, found = null;
    try {
      res = await gfetch(token, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(gid(ext))}`);
      if (res.ok) found = await res.json();
    } catch { continue; }                 // offline: the next sync asks again
    if (res.status === 401) throw new Error('Google session expired — sign in again');
    if (found) items.push(found);
    if (found || res.status === 404 || res.status === 410) answered.add(ext);
  }

  const rowIds = new Map();
  for (const ev of items) if (!skipGoogleEvent(ev)) rowIds.set(ev.id, await rowIdFor(ev));

  // Deleted here, but Google has not been told yet (the push half does that
  // next). Google still returns these, and importing them would bring the
  // block back. The last await: from here on nothing can change underneath.
  const [deleting, movedHere] = (await Promise.all([pendingDeletes(), changeMoved(q => q)])).map(q => new Set(q));

  // Routines we pushed up live in Google as recurring events, and the pull
  // asks for singleEvents=true — so Google expands each one into dozens of
  // individual instances. Importing those would duplicate every routine as
  // a pile of one-off blocks sitting on top of the routine itself, so any
  // instance belonging to a routine we own is skipped here.
  const ownRoutineGoogleIds = new Set(mine('routines')
    .map(r => String(r.external_id || ''))
    .filter(x => x.startsWith('g:'))
    .map(x => x.slice(2)));
  const ownFamilies = new Set([...ownRoutineGoogleIds].map(familyOf));
  for (const ev of items) if (ev.recurringEventId) series.add(ev.recurringEventId);

  mergeTwins(marks);
  // Uploaded, but the link has not reached this device (or was never stored).
  // The push half links it; importing it here would show it twice.
  const unlinked = new Set(mine('events').filter(e => !e.external_id).map(e => googleIdFor(e.id)));
  const existing = new Map(mine('events').filter(e => e.external_id).map(e => [e.external_id, e]));
  const seen = new Set();
  let n = 0;
  items.forEach(ev => {
    if (deleting.has('g:' + ev.id)) return;
    // Returns BEFORE seen.add below, so anything imported earlier and since
    // declined or marked free is cleaned up by the reconciliation pass
    // rather than stranded on the day forever.
    if (skipGoogleEvent(ev)) return;
    if (ev.recurringEventId && ownFamilies.has(familyOf(ev.recurringEventId))) return;
    // The same, when this device does not have the routine: it was made on
    // another one a moment ago, or deleted here and Google is still to be told.
    if (ev.recurringEventId && deleting.has('g:' + ev.recurringEventId)) return;
    if (ev.extendedProperties?.private?.cadenceRoutineOf === S.user?.id) return;
    // A master recurring event is the routine itself, not a block on a day.
    // Importing it as a one-off would collide with the routine that owns it
    // and leave both halves fighting over the same external_id forever.
    // (singleEvents=true usually means Google returns only instances, but
    // relying on that is how the fight starts again if it ever changes.)
    if (Array.isArray(ev.recurrence) && ev.recurrence.length) return;
    if (ownRoutineGoogleIds.has(ev.id)) return;
    if (unlinked.has(ev.id)) return;
    const key = 'g:' + ev.id;
    seen.add(key);
    let prev = existing.get(key);
    const mark = marks[key], t = instantsOf(ev);
    let right = prev && !movedHere.has(prev.id) ? wrongClock(prev, t, mark) : null;
    if (right && mark?.g) {
      const told = !unsent(prev, mark);
      const { x, ...times } = right;
      if (!sameTimes(prev, right)) { prev = put({ id: prev.id, ...times }); n++; }
      Object.assign(mark, { c: contentOf({ title: mark.c[0], ...times, notes: mark.c[4] }), x });
      if (told) mark.l = prev.updated_at || '';
      right = null;                                      // settled; the rest as usual
    } else if (right && Date.now() - (Date.parse(prev.updated_at) || 0) < SETTLE_MS) return;
    const { fields, x } = readEvent(ev, prev, mark, right);
    const c = contentOf(fields), g = ev.updated || '';
    // Never trade a note the user wrote for an empty remote field.
    fields.notes = fields.notes ?? prev?.notes ?? null;
    let oursToSend = false;

    if (prev) {
      // Google has not moved since the last sync. Nothing to bring down, and
      // anything edited here is for the push half to carry up: overwriting it
      // with Google's older copy would silently revert the edit.
      if (mark?.g && mark.g === g) {
        if (!mark.c) Object.assign(mark, { c, x });      // a mark from before `c` was kept
        if (!mark.t) mark.t = t;                         // ...or from before `t` was
        return;
      }
      // Both already say the same. Writing it again would only change
      // updated_at, which every other device would take for an edit.
      if (same(contentOf(prev), contentOf(fields))) {
        marks[key] = { g, l: prev.updated_at || '', c, x, t };
        return;
      }
      // Both sides moved. A part only one side changed keeps that change; the
      // most recent edit wins a part they both changed. With no record of what
      // Google last held (a new phone, or signed out and in) there is no
      // telling who changed what, so the most recent edit wins all of it.
      if (!mark?.g || unsent(prev, mark)) {
        const base = mark?.g && mark.c, ours = contentOf(prev);
        const localNewer = (Date.parse(prev.updated_at || 0) || 0) >= (Date.parse(ev.updated || 0) || 0);
        const changed = (side, part) => part.some(i => side[i] !== base[i]);
        const keepOurs = part => base && !changed(ours, part) ? false : base && !changed(c, part) ? true : localNewer;
        // Positions in contentOf(). Day, start and end are one part: half of
        // each move would be a time nobody chose.
        const title = keepOurs([0]), time = !right && keepOurs([1, 2, 3]), notes = keepOurs([4]);
        if (title) fields.title = prev.title;
        if (time) Object.assign(fields, { day: prev.day, start_min: prev.start_min, end_min: prev.end_min });
        if (notes) fields.notes = prev.notes;
        // With `l` empty the push half sends Google our parts on this pass.
        oursToSend = title || time || notes;
        if (same(contentOf(fields), ours)) { marks[key] = { g, l: '', c, x, t }; return; }
      }
    }

    const row = put({
      id: prev?.id || rowIds.get(ev.id),
      // The id is the same every time this event is imported, so the server
      // may still hold it as deleted from last time.
      deleted_at: null,
      ...fields,
      external_id: key
    });
    // Record what was just accepted from Google so neither half mistakes it
    // for a fresh local edit and pushes it straight back.
    marks[key] = { g, l: oursToSend ? '' : row.updated_at || '', c, x, t };
    n++;
  });

  // Anything we previously pulled in that Google no longer returns has been
  // deleted or moved out of range on their side, so it should disappear here
  // too. Scoped to the window we just fetched, so events outside it are never
  // touched. Without this, a cancelled meeting would haunt the calendar
  // forever — the whole point of a live sync is that it reflects reality.
  mine('events')
    .filter(e => String(e.external_id || '').startsWith('g:'))
    .filter(e => e.day >= fromDay && e.day <= toDay)
    .filter(e => !seen.has(e.external_id))
    // Edited here since the last sync, and the push has not run yet. A block
    // dragged from next month to this week is still next month in Google, so
    // "not returned" does not mean deleted. The push below settles it: a
    // moved event comes back on the next pull, a deleted one does not.
    .filter(e => marks[e.external_id]?.g ? !unsent(e, marks[e.external_id]) : answered.has(e.external_id))
    .forEach(e => {
      // Remote deletion: drop it locally WITHOUT queueing a Google delete,
      // since Google is where it already went away.
      const ext = e.external_id;
      suppressDeleteQueue = true;
      try { remove('events', e.id); } finally { suppressDeleteQueue = false; }
      delete marks[ext];
    });

  // Said in Settings, so a holiday or a trip missing from the day is explained
  // rather than looking like a sync that lost it. Counted only once the pass
  // got this far: a pull that failed half way says nothing new. A routine of
  // ours made all-day in Google is not counted: it is still shown, as the routine.
  allDaySkipped = items.filter(ev => isSkippedAllDay(ev)
    && !(ev.recurringEventId && ownFamilies.has(familyOf(ev.recurringEventId)))
    && ev.extendedProperties?.private?.cadenceRoutineOf !== S.user?.id).length;
  return n;
}

// All-day events the last pull saw and left out, or null before one has run.
// Cadence has no all-day row (see skipGoogleEvent).
let allDaySkipped = null;
export const googleAllDaySkipped = () => allDaySkipped;

// An all-day event the user would expect to see. "Free" ones count: Google
// marks a new all-day event Free by default, so leaving those out would leave
// out nearly all of them. Cancelled and declined ones are not on the day at all.
export function isSkippedAllDay(ev) {
  if (!ev?.start?.date || ev.start.dateTime) return false;
  if (ev.status === 'cancelled') return false;
  return !(ev.attendees || []).some(a => a.self && a.responseStatus === 'declined');
}

// ------------------------------------------------------------- writing back
//
// One-off events sync both ways here. Routines do too, further down, except
// that a single day changed or deleted in Google is not brought back.
//
// The two things that make this hard, and how they are handled:
//
// LOOPS. Pushing a change to Google makes Google's copy look "newly
// updated", so the next pull would treat it as a remote change and write it
// straight back. After every push the resulting Google timestamp is recorded
// in `marks`, and the pull ignores anything whose timestamp still matches.
//
// CONFLICTS. If a block changed on BOTH sides since the last sync, changes to
// different parts (title, time, notes) are all kept. For the same part the more
// recent edit wins — compared on real timestamps, not on which side we
// happened to look at first.
//
// `marks` is deliberately device-local (IndexedDB, not a synced table): it
// records what THIS device last saw, and adding columns to the shared
// schema for it would be a migration for no benefit.
//
// externalId -> { g, l, c, x, t }: Google's `updated` ('' = not known), our
// `updated_at`, the content Google held then, the minutes past midnight left
// off it, and when it really starts and ends. A routine has { s, g } instead,
// described with the routines.
const MARKS_KEY = 'google.syncMarks';
const DELETES_KEY = 'google.pendingDeletes';

// Set while the pull half removes an event that Google already deleted.
// Without it, cleaning up after a remote deletion would queue a delete
// back TO Google for an event that is already gone.
let suppressDeleteQueue = false;

async function loadMarks() { return (await metaGet(MARKS_KEY, {})) || {}; }
async function saveMarks(m) { await metaSet(MARKS_KEY, m); }

// Every change to a stored list goes through here, one at a time. Deleting a
// series drops several events in one go, and each used to read the stored list
// before any other had written it back, so only the last survived and the rest
// were re-imported from Google.
function storedList(key) {
  let queue = Promise.resolve();
  return change => {
    const run = queue.then(async () => {
      const q = (await metaGet(key, [])) || [];
      const next = change(q);
      if (next !== q) await metaSet(key, next);
      return next;
    });
    queue = run.catch(() => {});
    return run;
  };
}
const changeDeletes = storedList(DELETES_KEY);

// Ids of linked blocks moved on this device that Google has not been told
// about. device.js keeps the list across signing out.
const changeMoved = storedList('google.movedHere');
let ownSave = false;          // this file writing, not the user
function put(row, opts) {
  ownSave = true;
  try { return save('events', row, opts); } finally { ownSave = false; }
}
function noteMove(table, row, was) {
  if (ownSave || table !== 'events' || !String(row.external_id).startsWith('g:') || sameTimes(row, was)) return;
  changeMoved(q => q.includes(row.id) ? q : [...q, row.id]).catch(() => {});
}
function forgetSentMoves(marks) {
  const rows = new Map(mine('events').map(e => [e.id, e]));
  const waiting = id => {
    const row = rows.get(id), mark = marks[row?.external_id];
    return row && !(mark?.g && !unsent(row, mark));
  };
  return changeMoved(q => q.every(waiting) ? q : q.filter(waiting));
}

const pendingDeletes = () => changeDeletes(q => q);
const addPendingDelete = id => changeDeletes(q => q.includes(id) ? q : [...q, id]);
const dropPendingDelete = id => changeDeletes(q => q.filter(x => x !== id));

// state.js calls this when a Google-linked row is deleted locally. The row is
// about to vanish from memory, so the intent is parked here and drained on
// the next sync.
export async function queueGoogleDelete(table, row) {
  if (suppressDeleteQueue) return;
  if (table !== 'events' && table !== 'routines') return;
  const id = String(row.external_id || '');
  if (!id.startsWith('g:')) return;
  await addPendingDelete(id);
}

const gid = externalId => String(externalId || '').replace(/^g:/, '');

// Cadence stores local calendar days plus minutes-from-midnight; Google wants
// real timestamps with an offset. Building a Date in local time and letting
// toISOString convert is what keeps a 9am block 9am in the user's zone.
function toGoogleTimes(ev, extra = 0) {
  const [y, m, d] = String(ev.day).split('-').map(Number);
  const start = new Date(y, m - 1, d, Math.floor(ev.start_min / 60), ev.start_min % 60);
  const endMin = Math.max(ev.start_min + 5, ev.end_min) + extra;
  const end = new Date(y, m - 1, d, Math.floor(endMin / 60), endMin % 60);
  return {
    start: { dateTime: start.toISOString() },
    end: { dateTime: end.toISOString() }
  };
}

// The same for a block on the calendar's clock: the clock time, and whose it is.
function toCalendarTimes(ev, extra = 0) {
  const { timeZone } = calendarZone;
  const endMin = Math.max(ev.start_min + 5, ev.end_min) + extra;
  return {
    start: { dateTime: wallClock(ev.day, ev.start_min), timeZone },
    end: { dateTime: wallClock(ev.day, endMin), timeZone }
  };
}

function toGoogleBody(ev) {
  // Empty, not absent: a PATCH leaves a missing field as it was, so a note
  // cleared here stayed in Google and came back with the next change there.
  return { summary: ev.title || 'Busy', description: ev.notes || '', ...toGoogleTimes(ev) };
}

// Only what differs from what Google holds. A block knows less than the event
// (no end after midnight, a place shown as a note), so sending all of it for
// any change cut overnight events short.
function changesFor(ev, mark) {
  if (!mark.c) return { body: toGoogleBody(ev), x: 0 };
  const [title, day, start, end, notes] = mark.c;
  const now = contentOf(ev), body = {};
  let x = mark.x || 0;
  if (now[0] !== title) body.summary = now[0];
  if (now[4] !== notes) body.description = now[4];
  if (now[1] !== day || now[2] !== start || now[3] !== end) {
    // Moved, or still running into the night: the rest of it comes along.
    // Given a new end of its own: that end is the real one.
    if (ev.end_min !== 1440 && ev.end_min - ev.start_min !== end - start) x = 0;
    // Sent on the clock the block is on. A block showing a Toronto noon, moved
    // an hour on a phone in Vancouver, moves one hour and not four.
    Object.assign(body, calendarZone && onCalendarClock(mark) ? toCalendarTimes(ev, x) : toGoogleTimes(ev, x));
  }
  return { body, x };
}

// Create an event under the id worked out from its row. A 409 means it is
// already there: another device sent it first, or this one did and closed
// before storing the link. Either way it is the event to link to.
async function createInGoogle(token, calendarId, rowId, body) {
  const id = googleIdFor(rowId);
  const res = await gfetch(token, `/calendars/${encodeURIComponent(calendarId)}/events`, {
    method: 'POST', body: JSON.stringify({ ...body, id })
  });
  if (res.status === 409 && id) return { res, ext: 'g:' + id, created: null };
  const created = res.ok ? await res.json() : null;
  return { res, ext: created && 'g:' + created.id, created };
}

async function gfetch(token, path, init = {}) {
  return fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {})
    }
  });
}

// Push local creates, edits and deletes up to Google. Returns how many rows
// were written, so a sync that only pushed still counts as having done work.
async function pushLocalChanges(token, calendarId, marks) {
  let pushed = 0;

  // --- deletes first, so a delete-then-recreate cannot resurrect a row ---
  // Each id leaves the list only once Google confirms. The list used to be
  // rewritten at the end, which lost anything deleted during the loop and,
  // after a 401/403, everything behind the one that failed.
  for (const extId of await pendingDeletes()) {
    try {
      const res = await gfetch(token, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(gid(extId))}`, { method: 'DELETE' });
      // 410 Gone / 404 mean it is already not there, which is the goal.
      if (res.ok || res.status === 410 || res.status === 404) {
        await dropPendingDelete(extId);
        // A routine split in Google goes on as a second series.
        if (marks[extId]?.next) await addPendingDelete('g:' + marks[extId].next);
        delete marks[extId];
        pushed++;
      }
      // 401 ends every request; a 403 is about this one event.
      else if (res.status === 401) break;
    } catch { /* stays queued for the next sync */ }
  }

  // --- creates and updates ---
  for (const ev of mine('events')) {
    const ext = String(ev.external_id || '');
    const localStamp = ev.updated_at || '';
    const c = contentOf(ev);

    if (!ext) {
      // Born in Cadence — create it in Google and remember the link.
      try {
        const { ext: newExt, created } = await createInGoogle(token, calendarId, ev.id, {
          ...toGoogleBody(ev), extendedProperties: { private: { cadenceBlockOf: S.user.id } }
        });
        if (!newExt) continue;
        // The user may have acted while the request was out. Saving onto a
        // deleted id would create a blank row, so delete Google's copy too.
        const live = mine('events').find(e => e.id === ev.id);
        if (!live) { await addPendingDelete(newExt); continue; }
        // Already there (no `created`): what it holds is unknown, so the
        // same: the next sync compares the two and sends ours if it is newer.
        const edited = !created || (live.updated_at || '') !== localStamp;
        const row = put({ id: ev.id, external_id: newExt }, { silent: true });
        // save() bumps updated_at, so mark against the POST-save stamp or the
        // next sync sees a phantom local change and PATCHes for nothing. An
        // edit made meanwhile IS a local change: leave it looking like one.
        marks[newExt] = { g: created?.updated || '', l: edited ? '' : row.updated_at || '', ...(created && { c, x: 0, t: instantsOf(created) }) };
        pushed++;
      } catch { /* offline or refused — next sync retries */ }
      continue;
    }

    if (!ext.startsWith('g:')) continue;
    const mark = marks[ext];
    // Linked by another device (or before signing out), and not among the days
    // just fetched. It is not an edit: a new phone used to send Google every
    // old block there was. If it does differ, the pull settles it, newest
    // first, once its day is fetched.
    if (!mark) { marks[ext] = { g: '', l: localStamp, c, x: 0 }; continue; }
    // Nothing Google needs to hear since the last sync.
    if (!unsent(ev, mark)) { mark.l = localStamp; continue; }

    try {
      const { body, x } = changesFor(ev, mark);
      const res = await gfetch(token, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(gid(ext))}`, {
        method: 'PATCH', body: JSON.stringify(body)
      });
      // Deleted in Google while it was edited here. Nothing left to push, so
      // call it settled and let the next pull's cleanup remove it; otherwise
      // the edit would keep the block here, and retrying, forever.
      if (res.status === 404 || res.status === 410) {
        marks[ext] = { g: '', l: localStamp, c, x };
        continue;
      }
      if (!res.ok) continue;
      const updated = await res.json();
      // `t` goes with the times in `c`. If none were sent, Google's answer may
      // hold a move made since the pull, which is still to be noticed.
      marks[ext] = { g: updated.updated || '', l: localStamp, c, x, t: body.start ? instantsOf(updated) : mark.t };
      pushed++;
    } catch { /* retry next sync */ }
  }

  return pushed;
}


// ------------------------------------------------------ routines <-> Google
//
// A Cadence routine ("gym, weekdays, 6-6:45") maps onto a single recurring
// Google event with an RRULE, not 250 copies. pullRoutines() brings changes to
// that series down, pushRoutines() sends ours up.
//
// A routine's mark is { s, g, next, tag, gone }: what Google held (see
// routineParts) and its `updated` then; the series that takes over later; that
// the series still needs our label; that it was deleted there.
//
// This half stays dormant until routines.external_id exists in the database
// (supabase-schema-v7-two-way-sync.sql). Without that column there is nowhere
// to persist which Google event a routine maps to, and every sync would
// create a fresh duplicate. Rather than fail loudly or corrupt the calendar,
// it probes once and switches itself on when the column appears.
const DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

let routineColumn = null;   // null = unknown, true/false once probed

async function routinesSupportSync() {
  if (routineColumn !== null) return routineColumn;
  try {
    const { error } = await sb.from('routines').select('external_id').limit(1);
    // 42703 = undefined_column. Anything else (including RLS returning no
    // rows) means the column is there.
    routineColumn = !(error && (error.code === '42703' || /external_id/.test(error.message || '')));
  } catch {
    routineColumn = false;
  }
  return routineColumn;
}

// Lets the app re-probe after the migration is applied without a reinstall.
export function resetRoutineSyncProbe() { routineColumn = null; }

const runsOn = (routine, day) => (routine.days || []).includes(fromISO(day).getDay());

// The days this routine would run on but does not: skipped ones, and ones
// replaced by a block of their own (an event carrying routine_id, which is
// pushed separately). Must agree with occurrencesOn() in state.js, or Google
// shows a routine on a day Cadence does not.
function daysOff(routine) {
  const replaced = mine('events').filter(e => e.routine_id === routine.id).map(e => e.day);
  return [...new Set([...(routine.skip_dates || []), ...replaced])]
    .filter(day => day && runsOn(routine, day)).sort();
}

// A recurring event needs a concrete first occurrence, on a day the routine
// really runs: Google shows the start date whether or not it fits the rule.
function firstRun(routine, from, off = []) {
  for (let i = 0; i < 366; i++) {
    const day = addDays(from, i);
    if (runsOn(routine, day) && !off.includes(day)) return day;
  }
  return null;
}

// Google refuses a recurring event that names no time zone: "every Tuesday at
// 9" is a different instant either side of a clock change. So unlike a one-off
// block these are wall-clock times plus the zone they are meant in.
const wallClock = (day, min) =>
  `${addDays(day, Math.floor(min / 1440))}T${pad(Math.floor(min % 1440 / 60))}:${pad(min % 60)}:00`;

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const ruleFor = routine => `RRULE:FREQ=WEEKLY;BYDAY=${routine.days.map(d => DOW[d]).filter(Boolean).join(',')}`;
const exdate = (day, min) => wallClock(day, min).replace(/[-:]/g, '');

// When a series runs, from `day` on. `extra` is the part of each occurrence
// after midnight, which a routine cannot hold.
function seriesTimes(routine, day, off, { timeZone = deviceZone(), rule = ruleFor(routine), extra = 0 } = {}) {
  if (!timeZone) return null;
  const recurrence = [rule];
  // An EXDATE only matches with the occurrence's exact time, not just its day.
  const skipped = off.filter(x => x > day).map(x => exdate(x, routine.start_min));
  if (skipped.length) recurrence.push(`EXDATE;TZID=${timeZone}:${skipped.join(',')}`);
  return {
    start: { dateTime: wallClock(day, routine.start_min), timeZone },
    end: { dateTime: wallClock(day, Math.max(routine.start_min + 5, routine.end_min) + extra), timeZone },
    recurrence
  };
}

// Google copies this onto every instance, which is how a device that has not
// heard of the routine yet knows not to import it as loose blocks.
const routineLabel = () => ({ extendedProperties: { private: { cadenceRoutineOf: S.user.id } } });

function routineBody(routine, from, off) {
  const day = firstRun(routine, from, off), times = day && seriesTimes(routine, day, off);
  return times ? { summary: routine.title || 'Routine', description: routine.notes || '', ...times, ...routineLabel() } : null;
}

// Everything Google is told about a routine: title, notes, start, end, days,
// and the days it is off. Compared instead of updated_at, because replacing one
// day changes what Google must show without touching the routine's own row.
const routineParts = (r, off) => [r.title || 'Routine', r.notes || '', r.start_min, r.end_min, [...(r.days || [])].sort(), off];
function heldParts(mark) {
  if (!mark?.s) return null;
  const held = JSON.parse(mark.s);
  held[0] = held[0] || 'Routine';
  return held;
}

// "This and all following events" in Google ends the series and starts another,
// whose id is the old one plus _R and the date.
const familyOf = id => String(id).split('_R')[0];

const weekday = day => fromISO(day).getDay();

// A series as a routine would hold it. Its times are read on the series' own
// clock, so the answer is the same on a device in another time zone. `days` is
// null for a rhythm a routine does not have, like every other week, and `times`
// for an all-day series.
function readSeries(ev) {
  const clock = clockIn(ev.start?.timeZone) || calendarClock;
  const t = instantsOf(ev), times = t ? timesBy(clock, t) : null;
  const lines = ev.recurrence || [], rules = lines.filter(x => x.startsWith('RRULE:'));
  const rule = Object.fromEntries((rules[0] || '').slice(6).split(';').map(x => x.split('=')));
  const named = (rule.BYDAY || '').split(',').filter(Boolean).map(d => DOW.indexOf(d));
  const plain = rules.length === 1 && !lines.some(x => x.startsWith('RDATE')) && +(rule.INTERVAL || 1) === 1
    && Object.keys(rule).every(k => ['FREQ', 'BYDAY', 'INTERVAL', 'WKST', 'UNTIL', 'COUNT'].includes(k));
  let days = null;
  if (plain && rule.FREQ === 'DAILY') days = named.length ? named : [0, 1, 2, 3, 4, 5, 6];
  else if (plain && rule.FREQ === 'WEEKLY' && times) days = named.length ? named : [weekday(times.day)];
  if (days?.includes(-1)) days = null;

  // UNTIL is 20261026T035959Z, or only a date.
  const u = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d))?/.exec(rule.UNTIL || '');
  const until = !u ? null
    : u[4] ? clock(`${u[1]}-${u[2]}-${u[3]}T${u[4]}:${u[5]}:${u[6]}Z`)
    : { day: `${u[1]}-${u[2]}-${u[3]}`, min: 1440 };
  return { clock, times, days: days && [...new Set(days)].sort(), until, rule: rules[0] };
}

// Has it run for the last time? Not the same as UNTIL being past: Google puts
// that just before the occurrence where the series was split.
function isOver({ clock, times, days, until }) {
  if (!until || !times) return false;
  const now = clock(new Date().toISOString());
  if (until.day < now.day) return true;
  if (!days) return false;
  for (let day = now.day; day <= until.day; day = addDays(day, 1)) {
    if (!days.includes(weekday(day))) continue;
    if (day === now.day && times.end_min <= now.min) continue;
    if (day === until.day && times.start_min > until.min) continue;
    return false;
  }
  return true;
}

// Are the days off still off there? An EXDATE names a time as well, so moving
// the series can leave it matching nothing, and the skipped days return.
const daysOffHeld = (ev, off, start) =>
  off.filter(day => day > localDay(ev.start?.dateTime) && day >= todayISO())
    .every(day => (ev.recurrence || []).some(x => x.startsWith('EXDATE') && x.includes(exdate(day, start))));

// Bring down what was changed in Google about a whole series. `series` is the
// ids seen in the calendar just now. `answered` is false if Google could not be
// asked: then nothing may be sent either, or it would undo changes nobody here
// has seen.
async function pullRoutines(token, calendarId, marks, series) {
  const linked = () => mine('routines').filter(r => String(r.external_id || '').startsWith('g:'));
  if (!linked().length) return { n: 0, answered: true };
  const base = `/calendars/${encodeURIComponent(calendarId)}/events`;
  const live = new Map(), gone = new Set();
  const keep = ev => { if (ev.status !== 'cancelled' && ev.recurrence?.length) live.set(ev.id, ev); };

  try {
    // All of them in one request, found by their label.
    let pageToken = null;
    do {
      const page = await fetchEventsPage(`${API}${base}?singleEvents=false&maxResults=250`
        + `&privateExtendedProperty=${encodeURIComponent('cadenceRoutineOf=' + S.user.id)}`
        + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''), token);
      (page.items || []).forEach(keep);
      pageToken = page.nextPageToken || null;
    } while (pageToken);

    // And by name what that did not return: deleted, or without the label.
    const families = new Set(linked().map(r => familyOf(gid(r.external_id))));
    const ask = new Set([
      ...linked().filter(r => !marks[r.external_id]?.gone).map(r => gid(r.external_id)),
      ...[...series].filter(id => families.has(familyOf(id)))
    ]);
    for (const id of ask) {
      if (live.has(id)) continue;
      const res = await gfetch(token, `${base}/${encodeURIComponent(id)}`);
      if (res.status === 404 || res.status === 410) { gone.add(id); continue; }
      if (!res.ok) return { n: 0, answered: false };
      const ev = await res.json();
      if (ev.status === 'cancelled') gone.add(id); else keep(ev);
    }
  } catch { return { n: 0, answered: false }; }

  // No await from here on, so nothing changes underneath.
  let n = 0;
  for (const r of linked()) {
    let ext = r.external_id, ev = live.get(gid(ext));
    // Before anything is saved below, which would make it look edited just now.
    const stamp = Date.parse(r.updated_at) || 0;
    if (gone.has(gid(ext))) marks[ext] = { ...marks[ext], gone: true };

    // Split in Google. The routine follows the new series once the old one has
    // run for the last time. Until then the old one is what today looks like.
    const startOf = x => Date.parse(x.start?.dateTime) || 0;
    const next = [...live.values()]
      .filter(x => x.id !== gid(ext) && x.id.startsWith(familyOf(gid(ext)) + '_R'))
      .filter(x => (!ev || startOf(x) > startOf(ev)) && !isOver(readSeries(x)))
      .sort((a, b) => startOf(a) - startOf(b))[0];
    let waitingFor;
    if (next && (ev ? isOver(readSeries(ev)) : marks[ext]?.gone)) {
      const s = marks[ext]?.s;
      delete marks[ext];
      ext = 'g:' + next.id;
      ev = next;
      save('routines', { id: r.id, external_id: ext }, { silent: true });
      marks[ext] = s ? { s } : {};
      n++;
    } else if (next && ev && readSeries(ev).until) waitingFor = next.id;
    if (marks[ext]) marks[ext].next = waitingFor;
    if (!ev) continue;

    const mark = marks[ext];
    if (mark?.g && mark.g === ev.updated) continue;
    const theirs = readSeries(ev), off = daysOff(r), ours = routineParts(r, off);
    // After a deletion that was taken back, what Google held is not known.
    const was = mark?.gone ? null : heldParts(mark);
    const held = [ev.summary || 'Routine', ev.description || '', theirs.times?.start_min, theirs.times?.end_min, theirs.days]
      .map((x, i) => x ?? (was || ours)[i]);

    // The same rule as for blocks: a part only one side changed keeps that
    // change, and the most recent edit wins a part both changed.
    const localNewer = stamp >= (Date.parse(ev.updated) || 0);
    const take = part => {
      const differs = (a, b) => part.some(i => !same([a[i]], [b[i]]));
      const changed = side => !was || differs(side, was);
      return differs(held, ours) && changed(held) && !(changed(ours) && localNewer);
    };
    const patch = {};
    if (take([0])) patch.title = held[0];
    if (take([1])) patch.notes = held[1] || null;
    if (take([2, 3])) Object.assign(patch, { start_min: held[2], end_min: held[3] });
    if (take([4])) patch.days = held[4];
    if (Object.keys(patch).length) { save('routines', { id: r.id, ...patch }); n++; }

    const offHeld = was && daysOffHeld(ev, off, held[2]) ? was[5] : null;
    const labelled = ev.extendedProperties?.private?.cadenceRoutineOf === S.user.id;
    marks[ext] = { s: JSON.stringify([...held, offHeld]), g: ev.updated, next: waitingFor, ...(!labelled && { tag: true }) };
  }
  return { n, answered: true };
}

// What to tell Google about a series it has. Only what differs, as for blocks:
// its rule can be one a routine cannot hold, or it can end on some day, and a
// new title must not replace that. Null for a routine that never runs.
function routineChanges(r, off, mark, current) {
  const held = heldParts(mark), now = routineParts(r, off);
  const changed = i => !held || !same([now[i]], [held[i]]);
  const body = !held || mark.tag ? routineLabel() : {};
  if (changed(0)) body.summary = now[0];
  // Empty, not absent: a PATCH leaves a missing field as it was, so a note
  // cleared here would stay in Google.
  if (changed(1)) body.description = now[1];
  const moved = changed(2) || changed(3), newDays = changed(4);
  // An all-day series has no time to change.
  if ((moved || newDays || changed(5)) && current.start?.dateTime) {
    const { times, rule, days } = readSeries(current);
    const keepRule = held && !newDays && rule;
    // Counted from the day the series started. Starting it again from today on
    // every edit would erase the weeks already done.
    const day = keepRule && !days ? times.day : firstRun(r, times.day, off);
    if (!day) return null;
    // Still running into the night, unless it was given an end of its own.
    const sameLength = held && r.end_min - r.start_min === held[3] - held[2];
    const extra = !moved || sameLength || r.end_min === 1440 ? times.x : 0;
    // A new time is meant on this device's clock. Any other change leaves the
    // series on the clock it is on.
    const timeZone = moved ? undefined : current.start.timeZone;
    Object.assign(body, seriesTimes(r, day, off, { extra, timeZone, ...(keepRule && { rule }) }));
  }
  return body;
}

async function pushRoutines(token, calendarId, marks, answered) {
  if (!(await routinesSupportSync())) return 0;
  const base = `/calendars/${encodeURIComponent(calendarId)}/events`;
  const refused = (r, res) => console.warn(`[google] routine ${r.id} not synced: ${res.status}`);
  let pushed = 0;

  for (const r of mine('routines')) {
    const ext = String(r.external_id || '');
    const off = daysOff(r);
    const sig = JSON.stringify(routineParts(r, off));

    try {
      if (!ext) {
        const body = routineBody(r, todayISO(), off);
        if (!body) continue;                  // never runs: nothing to express
        const { res, ext: newExt, created } = await createInGoogle(token, calendarId, r.id, body);
        if (res.status === 401) break;
        if (!newExt) { refused(r, res); continue; }
        // Deleted while the request was out: saving would bring back a blank
        // routine, so delete Google's copy instead.
        if (!mine('routines').some(x => x.id === r.id)) { await addPendingDelete(newExt); continue; }
        save('routines', { id: r.id, external_id: newExt }, { silent: true });
        // What was SENT, so an edit made meanwhile still counts as a change.
        // Nothing was sent if it was already there: the next sync updates it.
        if (created) marks[newExt] = { s: sig, g: created.updated };
        pushed++;
        continue;
      }

      const mark = marks[ext];
      // `next`: this series is ending, so the change is for the one after it.
      if (!answered || !ext.startsWith('g:') || mark?.next || (mark?.s === sig && !mark.tag)) continue;
      const path = `${base}/${encodeURIComponent(gid(ext))}`;
      const now = await gfetch(token, path);
      if (now.status === 401) break;
      const current = now.ok ? await now.json() : null;
      // Deleted in Google: respected, and settled, or it would be asked about
      // on every sync. The routine itself stays; Cadence is where it lives.
      if (now.status === 404 || now.status === 410 || current?.status === 'cancelled') {
        marks[ext] = { s: sig, gone: true };
        continue;
      }
      if (!current) { refused(r, now); continue; }
      // Changed there a moment ago. The next sync brings that down first.
      if (mark?.g && mark.g !== current.updated) continue;
      const body = routineChanges(r, off, mark, current);
      if (!body) continue;
      if (!Object.keys(body).length) { marks[ext] = { s: sig, g: current.updated }; continue; }
      const res = await gfetch(token, path, { method: 'PATCH', body: JSON.stringify(body) });
      if (res.status === 401) break;
      if (!res.ok) { refused(r, res); continue; }
      marks[ext] = { s: sig, g: (await res.json()).updated };
      pushed++;
    } catch { /* offline: the next sync tries again */ }
  }

  return pushed;
}

// ---------------------------------------------------------------- live sync
//
// The quiet background version of importGoogle: safe to call as often as you
// like, never throws, never nags. app.js calls it on launch, on a timer, and
// whenever the device comes back online, so Google events show up on their
// own instead of waiting for someone to find an import button.
//
// Google's access token lasts about an hour and Supabase does not renew it.
// The google-token Edge Function does, from the refresh token stored by
// captureGoogleRefreshToken() in auth.js.
//
// Matches the interval in app.js. They used to disagree - a tick every five
// minutes against a ten-minute gate - so every other tick did nothing at
// all, which is not obvious from either file on its own.
const SYNC_EVERY_MS = 5 * 60 * 1000;

let lastSyncAt = 0;
let blocked = null;   // 'needs-calendar-consent' | 'calendar-api-disabled' | 'expired'
// Deliberately SEPARATE from `blocked`, because the sync gate reads that one.
// A missing refresh token means sync will stop in about an hour, not that it
// has stopped - putting it in `blocked` silenced every passive trigger
// immediately while the banner claimed everything was fine.
let softWarning = null;   // 'needs-refresh-token'
let inFlight = false;

// Why the background sync is currently not running, or null if it is fine.
// Settings uses this to explain itself instead of silently doing nothing.
// The banner shows either. Only `blocked` gates the sync itself.
export function googleSyncBlockedReason() { return blocked || softWarning; }

// True for the whole of a sync pass, including the imports inside it.
// app.js needs this: a pull calls save() for every event it brings down,
// and save() notifies, so a sync-after-edit trigger that did not check
// would be re-armed by its own import and never stop.
export function googleSyncInFlight() { return inFlight; }

// Is sync actually able to outlive Google's one-hour token expiry?
//
// Only if a refresh token was captured. Without one everything works for
// an hour and then stops, and the cause is by then an hour in the past.
// The Edge Function answers this definitively - 404 means nothing stored -
// so ask at launch and surface it while it is still fixable in one tap.
//
// Returns null when there is nothing to check: guests, offline, and
// password accounts, which have no refresh token by definition.
export async function verifyGoogleRefreshToken() {
  if (S.guest || !navigator.onLine) return null;
  if (!(await isGoogleAccount())) return null;
  const fresh = await providerToken({ forceRefresh: true });
  if (fresh) { softWarning = null; return 'ok'; }
  if (googleRefreshFailureReason() === 'needs_consent') {
    // A WARNING, not a block. Sync keeps running on the current token
    // until it expires; this only says it will not be renewed.
    softWarning = 'needs-refresh-token';
    return 'needs-consent';
  }
  // Transient: the function was down, or the network blinked. Latching on
  // that would show a banner demanding a tap that fixes nothing.
  return 'unknown';
}

// Called after the user grants calendar access, so the next tick tries again
// instead of staying latched off.
export function resetGoogleSyncBlock() { blocked = null; softWarning = null; lastSyncAt = 0; }

// Which Google events are NOT commitments on your day. Exported so the rule
// can be tested against real payload shapes without a Google account -
// this is the kind of thing that is wrong for months because nobody can
// easily run it.
export function skipGoogleEvent(ev) {
  // No clock times means an all-day event; Cadence has no all-day row.
  if (!ev.start?.dateTime || !ev.end?.dateTime) return true;
  if (ev.status === 'cancelled') return true;
  // "Free" in Google means exactly that. Importing it as a block asserts a
  // commitment the user explicitly said they had not made.
  if (ev.transparency === 'transparent') return true;
  // Likewise a meeting you declined. `self` is how Google marks which
  // attendee is you; matching on responseStatus alone would let a
  // colleague's decline remove your own meeting.
  const meAsGuest = (ev.attendees || []).find(a => a.self);
  if (meAsGuest && meAsGuest.responseStatus === 'declined') return true;
  return false;
}

export async function syncGoogleCalendar({ force = false } = {}) {
  // A guest has no account to sync into, and nothing is persisted anyway.
  if (S.guest) return 0;
  if (inFlight) return 0;
  if (!navigator.onLine) return 0;
  // Latched off after a failure that repeating cannot fix — the user has to
  // grant consent or enable the API first. force bypasses it after they do.
  if (blocked && !force) return 0;
  if (!force && Date.now() - lastSyncAt < SYNC_EVERY_MS) return 0;

  // Claimed BEFORE the first await. Checking the flag and then awaiting
  // let two calls in the same tick both pass the check - and the triggers
  // added for foregrounding mean online, visibilitychange and
  // appStateChange routinely fire together when a phone wakes on wifi.
  // Two concurrent passes can POST the same local event to Google twice.
  inFlight = true;
  try {
    // let, not const: the expired-token path below reassigns it.
    let token = await providerToken();
    if (!token) return 0;        // password account, or not signed in with Google
    const marks = await loadMarks();
    // A 401 means the hour is up. Mint a fresh token via the Edge Function
    // and retry once, so an expiry costs a round trip instead of stopping
    // sync until the user notices and reconnects by hand.
    const runPass = async (tk) => {
      const series = new Set();
      const pulled = await importGoogle({ days: 30, marks, token: tk, series });
      const pushed = await pushLocalChanges(tk, 'primary', marks);
      const routines = await pullRoutines(tk, 'primary', marks, series);
      const pushedRoutines = await pushRoutines(tk, 'primary', marks, routines.answered);
      return pulled + pushed + routines.n + pushedRoutines;
    };
    // Pull first so the push sees the freshest remote state, then push local
    // work up. Both directions share `marks`, which is what stops a change
    // that just came down from being sent straight back up again.
    let total;
    try {
      total = await runPass(token);
    } catch (err) {
      // No calendar permission on this token says nothing about the stored
      // key: right after a plain sign-in the token only knows the email.
      if (!/expired/i.test(err?.message || '') && err?.code !== 'needs-calendar-consent') throw err;
      const fresh = await providerToken({ forceRefresh: true });
      if (!fresh) {
        // A transient failure must not latch sync off — that would turn a
        // brief outage into a banner demanding a tap that fixes nothing.
        // Returning quietly lets the next tick retry on its own.
        if (googleRefreshFailureReason() === 'transient') return 0;
        throw err;                           // genuinely needs re-consent
      }
      token = fresh;
      total = await runPass(token);          // a second failure is real
    }
    await saveMarks(marks);
    await forgetSentMoves(marks);
    lastSyncAt = Date.now();
    blocked = null;
    return total;
  } catch (err) {
    if (err?.code === 'needs-calendar-consent') blocked = 'needs-calendar-consent';
    else if (err?.code === 'calendar-api-disabled') blocked = 'calendar-api-disabled';
    else if (/expired/i.test(err?.message || '')) blocked = 'expired';
    // Anything else (a flaky network, a 500 from Google) is not latched —
    // it just means this tick failed and the next one should try again.
    return 0;
  } finally {
    inFlight = false;
  }
}

// Deleting a Cadence block must delete it in Google too, not just locally.
setLocalDeleteHook(queueGoogleDelete);
setLocalSaveHook(noteMove);
