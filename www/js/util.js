// Small, dependency-free helpers. Dates are handled as local-time
// calendar days ("YYYY-MM-DD") and minutes-from-midnight integers, so no
// timezone maths ever touches the calendar grid.

export const pad = n => String(n).padStart(2, '0');

export function uid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  // RFC4122-shaped fallback for old WebViews
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => iso(new Date());

// The LOCAL calendar day a stored timestamp falls on. `at` and `done_at` are
// written as toISOString() and come back from Postgres as UTC, so slicing the
// first ten characters gives the UTC date - which, compared against
// todayISO(), filed everything done after 7pm in Toronto under tomorrow. An
// evening's work broke the streak, scored on the wrong day and dropped out of
// the week being reviewed. A bare "YYYY-MM-DD" is already a calendar day and
// is returned untouched: new Date() would read it as UTC midnight and shift
// it back a day west of Greenwich.
//
// Memoised: totalPoints() walks every activity row once per active day, so
// the same few thousand timestamps are asked about millions of times, and a
// Date parse each time is far dearer than the slice it replaced.
const localDayMemo = new Map();
export function localDay(ts) {
  if (!ts) return '';
  const s = String(ts);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  let day = localDayMemo.get(s);
  if (day === undefined) {
    const d = new Date(s);
    day = isNaN(d) ? s.slice(0, 10) : iso(d);
    if (localDayMemo.size > 50000) localDayMemo.clear();
    localDayMemo.set(s, day);
  }
  return day;
}

export function fromISO(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(s, n) {
  const d = fromISO(s);
  d.setDate(d.getDate() + n);
  return iso(d);
}

export function startOfWeek(s, weekStarts = 0) {
  const d = fromISO(s);
  const shift = (d.getDay() - weekStarts + 7) % 7;
  d.setDate(d.getDate() - shift);
  return iso(d);
}

export const minutesNow = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

export const DAY_MINUTES = 1440;

// The app is 24-hour end to end: every grid runs 00:00 → 24:00.
export function fmtTime(min, clock24 = false) {
  const m = ((Math.round(min) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const h = Math.floor(m / 60), mm = m % 60;
  if (clock24) return `${pad(h)}:${pad(mm)}`;
  const ap = h < 12 ? 'am' : 'pm';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return mm ? `${hh}:${pad(mm)}${ap}` : `${hh}${ap}`;
}

// "9–10am", not "9am – 10am": the meridiem is said once when both ends
// share it, and the dash closes up. When it changes ("11am – 12pm") both
// stay and the dash breathes. Every calendar the research measured that
// reads as well-set does exactly this; it is the difference between a
// time range and two times with a line between them.
export function fmtRange(a, b, clock24) {
  const A = fmtTime(a, clock24), B = fmtTime(b, clock24);
  const range = !clock24 && A.slice(-2) === B.slice(-2) ? `${A.slice(0, -2)}–${B}` : `${A} – ${B}`;
  // In Arabic text the two ends changed places: "11am–10". The invisible marks
  // keep it one left-to-right piece, also in a tooltip or a message.
  return globalThis.document?.documentElement?.dir === 'rtl'
    ? String.fromCharCode(0x2066) + range + String.fromCharCode(0x2069) : range;
}

export function fmtDur(min) {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function parseTime(str, fallback = 540) {
  const s = String(str || '').trim();
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return fallback;
  let h = Number(m[1]);
  const mm = Number(m[2] || 0);
  const ap = (m[3] || '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return Math.min(DAY_MINUTES, h * 60 + mm);
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const snap = (v, step) => Math.round(v / step) * step;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Does any goal already carry one of these titles? Used by Goal ideas, which
// otherwise offers a suggestion the user already took and adds it a second
// time. Case, surrounding space and runs of space are ignored; `titles` is the
// suggestion in the current language and in English, because a goal tapped
// before a language switch was saved in the language active then.
export function hasGoalTitled(goals, ...titles) {
  const norm = s => String(s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  const want = new Set(titles.map(norm).filter(Boolean));
  return (goals || []).some(g => !g.deleted_at && want.has(norm(g.title)));
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map(p => p[0] || '').join('').toUpperCase() || '?';
}

export function hexA(hex, a) {
  const h = String(hex || '#E8604A').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function throttle(fn, ms = 60) {
  let last = 0, queued = null;
  return (...a) => {
    const now = Date.now();
    if (now - last >= ms) { last = now; fn(...a); }
    else { clearTimeout(queued); queued = setTimeout(() => { last = Date.now(); fn(...a); }, ms - (now - last)); }
  };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Run named async steps in order, and on each later call only the ones that
// have not worked yet. Resolves to the names still left. One failing does not
// stop the next, and calls made while it is running share that run.
export function untilDone(steps) {
  const left = new Set(Object.keys(steps));
  let running = null;
  const run = async () => {
    for (const name of [...left]) {
      try { await steps[name](); left.delete(name); }
      catch (e) { console.warn(`Not finished: ${name}`, e); }
    }
    return [...left];
  };
  return () => running ||= run().finally(() => { running = null; });
}

// Run `fn` now, or, while `busy()` says so, once `settle()` is called after it
// stops. However many runs were asked for meanwhile, it happens once.
export function whenIdle(fn, busy) {
  let owed = false;
  const run = () => {
    owed = busy();
    if (!owed) fn();
  };
  run.settle = () => { if (owed) run(); };
  return run;
}

// Sort helper that keeps undefined/null last.
export const by = (key, dir = 1) => (a, b) => {
  const x = a[key], y = b[key];
  if (x == null && y == null) return 0;
  if (x == null) return 1;
  if (y == null) return -1;
  return x < y ? -dir : x > y ? dir : 0;
};

// Screen-reader announcements through ONE polite live region (#srStatus in
// index.html, outside #app so a shell re-render never destroys it - a live
// region only speaks changes made after it exists).
//
// This replaced aria-live on #routeHost, which is re-rendered in full on every
// save: each tap had a screen reader read the whole screen back. Now only
// what deserves speech is spoken - the screen name on navigation, and toasts.
//
// The region is emptied first and filled on a later tick, because writing the
// same text twice is not a change and is not spoken: a second "Saved" would be
// silent. A newer message cancels a pending older one, so rapid navigation
// says where you ended up, not every screen you passed through.
export function makeAnnouncer(find, defer = fn => setTimeout(fn, 60)) {
  let latest = 0;
  return function announce(text) {
    const el = find();
    const msg = String(text ?? '').trim();
    if (!el || !msg) return;
    const ticket = ++latest;
    el.textContent = '';
    defer(() => { if (ticket === latest) el.textContent = msg; });
  };
}

export const announce = makeAnnouncer(() =>
  typeof document === 'undefined' ? null : document.getElementById('srStatus'));

// Move focus to `el` (the new screen's heading) and report whether it took.
// A screen reader speaks a focused heading itself, so the caller announces
// only when focus could NOT be moved - doing both says the title twice.
// preventScroll: the heading is in the fixed top bar, and a focus-driven
// scroll would fight the screen transition.
export function moveFocus(el, doc = typeof document === 'undefined' ? null : document) {
  if (!el || typeof el.focus !== 'function') return false;
  try { el.focus({ preventScroll: true }); } catch { return false; }
  return !doc || doc.activeElement === el;
}

// Finding a control again after its markup was rebuilt.
//
// Every save re-renders the screen with innerHTML, so the button a keyboard
// user was on - or the one a closing sheet should hand focus back to - is a
// detached node a moment later, and focus falls to <body>. Controls here are
// identified by what the delegation layer already relies on: an id, or the
// data-act plus the data-* that tell it which row. That is stable across a
// re-render, because it is literally what the click means.
//
// Drag gestures stamp a few attributes on the live node; they are not in the
// markup, so they must not stop the rebuilt node from matching.
const TRANSIENT_DATA = new Set(['justDragged', 'dayHint']);

function stableData(el) {
  const out = {};
  for (const k of Object.keys(el.dataset || {})) if (!TRANSIENT_DATA.has(k)) out[k] = el.dataset[k];
  return out;
}

export function focusKey(el) {
  if (!el || !el.tagName) return null;
  if (el.id) return { id: el.id };
  const data = stableData(el);
  if (!data.act) return null;
  return { tag: el.tagName, data };
}

// `candidates` is the caller's querySelectorAll('[id],[data-act]'), so this
// stays pure. Returns the single match, or null - when two controls fit
// equally well, guessing would put focus somewhere the user never was.
export function findByKey(key, candidates) {
  if (!key) return null;
  let hit = null;
  for (const el of candidates || []) {
    if (!matchesKey(key, el)) continue;
    if (hit) return null;
    hit = el;
  }
  return hit;
}

export function matchesKey(key, el) {
  if (!key || !el) return false;
  if (key.id) return el.id === key.id;
  if (el.id || el.tagName !== key.tag) return false;
  const d = stableData(el);
  const ks = Object.keys(d);
  return ks.length === Object.keys(key.data).length && ks.every(k => d[k] === key.data[k]);
}

// Where focus should go if the focused row disappears: the next row of the
// same kind, then the previous one. Read BEFORE the repaint, while the list
// order still includes the row being deleted - afterwards there is no way to
// tell where it was. "Same kind" is the same tag and data-act, so a deleted
// task's open button hands over to the next task's open button, never to a
// tick or a tab. Controls with an id are one-offs, not rows: no siblings.
export function siblingKeys(el, candidates) {
  const own = focusKey(el);
  if (!own || own.id) return [];
  const rows = [...(candidates || [])].filter(c =>
    !c.id && c.tagName === own.tag && stableData(c).act === own.data.act);
  const i = rows.indexOf(el);
  if (i < 0) return [];
  const pick = list => {
    const c = list.find(r => !matchesKey(own, r));
    return c ? focusKey(c) : null;
  };
  return [pick(rows.slice(i + 1)), pick(rows.slice(0, i).reverse())].filter(Boolean);
}

// True when nothing meaningful holds focus: it fell to <body> because the
// focused node was rebuilt or removed. Anything else was put there on purpose
// and must be left alone.
export function focusLost(doc = typeof document === 'undefined' ? null : document) {
  const a = doc?.activeElement;
  return !a || a === doc.body || a.isConnected === false;
}
