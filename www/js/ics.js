// Calendar interchange via .ics — the universal file format Google, Outlook
// and Apple Calendar all read and write. Needs no account; google.js is the
// live sync.
import { occurrencesOn, save, mine, notify } from './state.js';
import { todayISO, addDays, fromISO, iso, pad } from './util.js';

// ------------------------------------------------------------------ export

// min may be 1440: a block that ends at midnight ends on the next day.
const toICSDate = (day, min) =>
  `${addDays(day, Math.floor(min / 1440)).replace(/-/g, '')}T${pad(Math.floor(min % 1440 / 60))}${pad(min % 60)}00`;

const escapeText = s => String(s || '').replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const unescapeText = s => String(s || '').replace(/\\([\\;,nN])/g, (_, c) => /n/i.test(c) ? '\n' : c);

export function buildICS(daysBack = 7, daysAhead = 120) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cadence//EN', 'CALSCALE:GREGORIAN'];
  for (let i = -daysBack; i < daysAhead; i++) {
    const day = addDays(todayISO(), i);
    occurrencesOn(day).forEach(o => {
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + o.key.replace(/[^a-z0-9]/gi, '') + '-' + day + '@cadence');
      lines.push('DTSTAMP:' + toICSDate(todayISO(), 0) + 'Z');
      lines.push('DTSTART:' + toICSDate(day, o.start));
      lines.push('DTEND:' + toICSDate(day, o.end));
      lines.push('SUMMARY:' + escapeText(o.title));
      if (o.notes) lines.push('DESCRIPTION:' + escapeText(o.notes));
      lines.push('END:VEVENT');
    });
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadICS() {
  const blob = new Blob([buildICS()], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'cadence-calendar.ics';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ------------------------------------------------------------------ times

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const formats = new Map();   // zone -> formatter, or null if there is no such zone
function zoneFormat(zone) {
  if (!formats.has(zone)) {
    let f = null;
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric',
        day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    } catch { /* Outlook writes names like "Eastern Standard Time" */ }
    formats.set(zone, f);
  }
  return formats.get(zone);
}

// How far ahead of UTC a zone is at an instant, in ms.
function zoneOffset(zone, at) {
  const p = Object.fromEntries(zoneFormat(zone).formatToParts(new Date(at)).map(x => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - at;
}

const asUTC = (day, min) => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y, m - 1, d, 0, min); };

// The instant a zone's clock shows this day and time. Asked twice, because
// the first answer may come from the other side of a clock change.
function instantOf({ day, min, zone }) {
  if (!zone) return new Date(fromISO(day).getFullYear(), fromISO(day).getMonth(), fromISO(day).getDate(), 0, min).getTime();
  const guess = asUTC(day, min);
  return guess - zoneOffset(zone, guess - zoneOffset(zone, guess));
}

function toLocal(when) {
  if (!when.zone) return { day: when.day, min: when.min };
  const d = new Date(instantOf(when));
  return { day: iso(d), min: d.getHours() * 60 + d.getMinutes() };
}

// A time comes in three shapes and they mean different things:
//   20260908T140000Z  an instant in UTC
//   20260908T140000   a wall-clock time, in TZID's zone if there is one and
//                     it is known, and otherwise taken as written
//   20260908          a date with no time at all - an all-day event
function parseTime(prop) {
  const m = String(prop?.value || '').trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(?:\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, zulu] = m;
  const day = `${y}-${mo}-${d}`;
  if (h === undefined) return { day, min: 0, zone: null, allDay: true };
  const named = /TZID=("[^"]*"|[^;]*)/i.exec(prop.params)?.[1].replace(/"/g, '');
  const zone = zulu ? 'UTC' : named && zoneFormat(named) ? named : null;
  return { day, min: Number(h) * 60 + Number(mi), zone: zone === localZone() ? null : zone };
}

function parseDuration(v) {
  const m = /^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(v || '');
  return m ? (Number(m[1] || 0) * 7 + Number(m[2] || 0)) * 1440 + Number(m[3] || 0) * 60 + Number(m[4] || 0) : null;
}

// ------------------------------------------------------------------ repeats

const DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const dowOf = day => fromISO(day).getDay();
const KNOWN = ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'WKST', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS'];

// The parts of an RRULE, or null when it uses something not understood here.
// Guessing at a rule would fill the calendar with wrong days.
function parseRule(text) {
  const r = Object.fromEntries(text.toUpperCase().split(';').filter(Boolean).map(x => x.split('=')));
  if (Object.keys(r).some(k => !KNOWN.includes(k))) return null;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(r.FREQ)) return null;
  const numbers = v => (v || '').split(',').filter(Boolean).map(Number);
  const byDay = (r.BYDAY || '').split(',').filter(Boolean).map(x => /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x));
  if (byDay.includes(null)) return null;
  const rule = {
    freq: r.FREQ, interval: Math.max(1, Number(r.INTERVAL) || 1), count: Number(r.COUNT) || null,
    until: r.UNTIL ? parseTime({ value: r.UNTIL, params: '' }) : null, weekStart: Math.max(0, DOW.indexOf(r.WKST || 'MO')),
    byDay: byDay.map(m => ({ nth: Number(m[1] || 0), dow: DOW.indexOf(m[2]) })),
    byMonthDay: numbers(r.BYMONTHDAY), byMonth: numbers(r.BYMONTH), setPos: numbers(r.BYSETPOS)
  };
  const monthly = rule.freq === 'MONTHLY' || rule.freq === 'YEARLY';
  if (r.UNTIL && !rule.until) return null;
  if (!monthly && (rule.byMonthDay.length || rule.byMonth.length || rule.setPos.length || rule.byDay.some(d => d.nth))) return null;
  if (rule.freq === 'MONTHLY' && rule.byMonth.length) return null;
  // "The 20th Monday of the year", as opposed to of a month.
  if (rule.freq === 'YEARLY' && rule.byDay.length && !rule.byMonth.length) return null;
  return rule;
}

// The days of one month a monthly or yearly rule falls on, in order.
function daysInMonth(rule, year, month, startDay) {
  const last = new Date(year, month + 1, 0).getDate();
  const dow = n => new Date(year, month, n).getDay();
  let list = Array.from({ length: last }, (_, i) => i + 1);
  if (rule.byMonthDay.length) list = list.filter(n => rule.byMonthDay.some(x => (x < 0 ? last + 1 + x : x) === n));
  if (rule.byDay.length) {
    list = list.filter(n => rule.byDay.some(d => d.dow === dow(n)
      && (!d.nth || (d.nth > 0 ? Math.ceil(n / 7) === d.nth : Math.ceil((last + 1 - n) / 7) === -d.nth))));
  }
  if (!rule.byMonthDay.length && !rule.byDay.length) list = list.filter(n => n === Number(startDay.slice(8)));
  if (rule.setPos.length) {
    const all = list;
    list = all.filter((_, i) => rule.setPos.includes(i + 1) || rule.setPos.includes(i - all.length));
  }
  return list.map(n => iso(new Date(year, month, n)));
}

// Every day the rule falls on, first to last, up to `stop`. Days are in the
// event's own time zone.
function ruleDays(rule, start, stop) {
  const out = [start.day];        // the first day counts, whatever the rule says
  const [y, m] = start.day.split('-').map(Number);
  const weekOne = addDays(start.day, -((dowOf(start.day) - rule.weekStart + 7) % 7));
  for (let i = 0; ; i += rule.interval) {
    let from, list;
    if (rule.freq === 'DAILY') {
      from = addDays(start.day, i);
      list = !rule.byDay.length || rule.byDay.some(d => d.dow === dowOf(from)) ? [from] : [];
    } else if (rule.freq === 'WEEKLY') {
      from = addDays(weekOne, i * 7);
      const dows = rule.byDay.length ? rule.byDay.map(d => d.dow) : [dowOf(start.day)];
      list = Array.from({ length: 7 }, (_, n) => addDays(from, n)).filter(day => dows.includes(dowOf(day)));
    } else if (rule.freq === 'MONTHLY') {
      const first = new Date(y, m - 1 + i, 1);
      from = iso(first);
      list = daysInMonth(rule, first.getFullYear(), first.getMonth(), start.day);
    } else {
      from = `${y + i}-01-01`;
      const months = rule.byMonth.length ? [...rule.byMonth].sort((a, b) => a - b) : [m];
      list = months.flatMap(x => daysInMonth(rule, y + i, x - 1, start.day));
    }
    if (from > stop) return out;
    for (const day of list) {
      if (day <= start.day) continue;
      if (day > stop || (rule.count && out.length >= rule.count)) return out;
      if (rule.until && (rule.until.allDay ? day > rule.until.day
        : instantOf({ ...start, day }) > instantOf(rule.until))) return out;
      out.push(day);
    }
    if (rule.count && out.length >= rule.count) return out;
  }
}

// How far a repeating event is written out as blocks. One that repeats every
// week with no end needs no limit: it becomes a routine.
const BACK = 30, AHEAD = 365;

// The weekdays of a rule a routine can express, or null: every week, for
// ever, at the same local time all year.
function routineDays(rule, start) {
  if (rule.count || rule.until || rule.interval !== 1 || !/DAILY|WEEKLY/.test(rule.freq)) return null;
  const year = todayISO().slice(0, 4);
  const steady = [`${year}-01-15`, `${year}-07-15`].every(day => {
    const l = toLocal({ ...start, day });
    return l.day === day && l.min === start.min;
  });
  if (!steady) return null;
  if (rule.byDay.length) return [...new Set(rule.byDay.map(d => d.dow))].sort();
  return rule.freq === 'DAILY' ? [0, 1, 2, 3, 4, 5, 6] : [dowOf(start.day)];
}

// ------------------------------------------------------------------ import

// Each event's properties, by name: [{ params, value }]. Long lines are
// wrapped in the file and joined here first. Alarms sit inside an event and
// have a DESCRIPTION of their own, so they are dropped.
function readEvents(text) {
  const flat = String(text || '').replace(/\r?\n[ \t]/g, '');
  return flat.split('BEGIN:VEVENT').slice(1).map(raw => {
    const body = raw.split('END:VEVENT')[0].replace(/BEGIN:VALARM[\s\S]*?END:VALARM/g, '');
    const props = {};
    for (const line of body.split(/\r?\n/)) {
      const m = /^([A-Za-z-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:"]*))*):(.*)$/.exec(line);
      if (m) (props[m[1].toUpperCase()] ||= []).push({ params: m[2], value: m[3].trim() });
    }
    return props;
  });
}

// Returns { items, cut, firstOnly }. Each item is an all-day event, a block on
// a day, or a routine (`days`), and `of` says which event in the file it came
// from. `cut` counts repeating events written out for a limited time only,
// `firstOnly` those whose rule is not understood.
export function parseICS(text) {
  const events = readEvents(text);
  const items = [];
  let cut = 0, firstOnly = 0;
  const first = addDays(todayISO(), -BACK), stop = addDays(todayISO(), AHEAD);

  // A day changed on its own is a second event with the same UID, naming the
  // day it replaces. The series must leave that day out.
  const replaced = new Map();
  for (const p of events) {
    const when = parseTime(p['RECURRENCE-ID']?.[0]);
    const uid = p.UID?.[0].value;
    if (when && uid) replaced.set(uid, [...(replaced.get(uid) || []), toLocal(when).day]);
  }

  events.forEach((p, of) => {
    const start = parseTime(p.DTSTART?.[0]);
    if (!start || /^CANCELLED$/i.test(p.STATUS?.[0].value || '')) return;
    if (start.allDay) { items.push({ of, allDay: true }); return; }
    const title = unescapeText(p.SUMMARY?.[0].value).replace(/\s*\n\s*/g, ' ').trim() || 'Imported event';
    const notes = unescapeText(p.DESCRIPTION?.[0].value || p.LOCATION?.[0].value).trim() || null;
    const end = parseTime(p.DTEND?.[0]);
    const length = end ? Math.round((instantOf(end) - instantOf(start)) / 60000) : parseDuration(p.DURATION?.[0].value) ?? 60;
    // A block lives inside one day, so an event that runs past midnight keeps
    // the part on its first day.
    const times = min => ({ start: min, end: Math.min(1440, min + Math.max(5, length)) });
    const block = day => {
      const at = toLocal({ ...start, day });
      return { of, title, notes, day: at.day, ...times(at.min) };
    };

    const text = !p['RECURRENCE-ID'] && p.RRULE?.[0].value;
    const rule = text && parseRule(text);
    if (text && !rule) firstOnly++;
    if (!rule) { items.push(block(start.day)); return; }

    const off = [...(replaced.get(p.UID?.[0].value) || []),
      ...(p.EXDATE || []).flatMap(x => x.value.split(',').map(value => parseTime({ value, params: x.params })))
        .filter(Boolean).map(x => x.allDay ? x.day : toLocal(x).day)];

    const days = routineDays(rule, start);
    if (days && start.day <= stop) {
      const skip = off.filter(day => days.includes(dowOf(day)));
      // A routine has no first day, so until it starts each day is skipped.
      for (let day = todayISO(); day < start.day; day = addDays(day, 1)) if (days.includes(dowOf(day))) skip.push(day);
      items.push({ of, title, notes, days, skip: [...new Set(skip)].sort(), ...times(start.min) });
      return;
    }
    // A year past the limit, to know whether a series that ends was cut short.
    const all = ruleDays(rule, start, addDays(stop, 366)).map(block);
    const shown = all.filter(b => b.day >= first && b.day <= stop);
    if (shown.length < all.length || !(rule.count || rule.until)) cut++;
    items.push(...shown.filter(b => !off.includes(b.day)));
  });
  return { items, cut, firstOnly };
}

const sameDays = (a, b) => [...(a || [])].sort().join() === [...(b || [])].sort().join();

// Saves what parseICS() found and counts events in the file, not blocks, so
// the caller can say what did not come through. All-day events have nowhere
// to go: a 00:00-24:00 block would push everything else on the day into pile
// chips. What is already on the calendar is left alone, so importing the same
// file twice, or Cadence's own export, does not double it.
export function importICSEvents({ items, cut = 0, firstOnly = 0 }) {
  const added = new Set(), known = new Set();
  let skippedAllDay = 0;
  for (const e of items) {
    if (e.allDay) { skippedAllDay++; continue; }
    const times = { start_min: e.start, end_min: e.end };
    const here = e.days
      ? mine('routines').some(r => r.title === e.title && r.start_min === e.start && r.end_min === e.end && sameDays(r.days, e.days))
      : occurrencesOn(e.day).some(o => o.title === e.title && o.start === e.start && o.end === e.end);
    if (here) { known.add(e.of); continue; }
    if (e.days) save('routines', { title: e.title, ...times, notes: e.notes, days: e.days, skip_dates: e.skip }, { silent: true });
    else save('events', { title: e.title, day: e.day, ...times, notes: e.notes }, { silent: true });
    added.add(e.of);
  }
  if (added.size) notify('save:events');
  const already = [...known].filter(x => !added.has(x)).length;
  return { imported: added.size, already, skippedAllDay, cut, firstOnly };
}

export function pickICSFile() {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.ics,text/calendar';
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}
