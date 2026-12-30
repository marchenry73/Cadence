// The store. One in-memory copy of every row the user can see, plus the
// selectors the views read. Mutations are optimistic: local state changes and
// the UI repaints in the same frame, then the write goes out. Nothing in the
// interface ever waits for the network.
import { uid, todayISO, iso, fromISO, addDays, startOfWeek, DAY_MINUTES, by, localDay } from './util.js';
import { TABLES, pull, pullPrefs, enqueue, flush, watch, sb, setAccount, pendingOps } from './net.js';
import { cacheGet, cacheSet, metaGet, metaSet } from './idb.js';
import { claimDevice } from './device.js';

export const DEFAULT_PREFS = {
  lang: 'en', theme: 'system', accent: '#E8604A', density: 'comfortable',
  focus_start: 540, focus_end: 1020, week_starts: 0, slot_min: 15, buffer_min: 0,
  clock24: false, reminders: true, haptics: true, tone: 'chime', remind_lead: 5,
  tabs: ['today', 'calendar', 'tasks', 'goals', 'settings'], onboarded: false,
  nickname: null, leaderboard_opt_in: true,
  ideal_statement: '', ideal_areas: [], ideal_set_at: null
};

export const S = {
  user: null,
  profile: null,
  org: null,
  role: null,
  members: [],
  // True for a "Continue as guest" session: no account, no network, and —
  // the whole point — nothing written to IndexedDB or Supabase. See the
  // guards in save()/remove()/savePrefs() below.
  guest: false,
  prefs: { ...DEFAULT_PREFS },
  categories: [], routines: [], events: [], tasks: [],
  goals: [], milestones: [], checkins: [], activity: [],
  // view state (never synced)
  route: 'today',
  day: todayISO(),
  weekOffset: 0,
  // The calendar's own week cursor, deliberately separate from weekOffset.
  // Review clamps that one at 0 (you cannot review an unlived week); a
  // planner has to go forward, and sharing one would make stepping the
  // calendar silently rescore the Review screen.
  calWeekOffset: 0,
  calMode: 'week',          // week | month | agenda
  goalArea: 'all',
  taskFilter: 'open',
  online: navigator.onLine,
  sync: 'idle',
  pending: 0,
  ready: false
};

const subs = new Set();
export function onChange(fn) { subs.add(fn); return () => subs.delete(fn); }
export function notify(reason = '') { subs.forEach(fn => { try { fn(reason); } catch (e) { console.error(e); } }); }

// ------------------------------------------------------------------ merge

const alive = r => !r.deleted_at;

// Whose rows belong here: mine and my teammates'. Null until the team is known,
// so an offline launch still shows what it had. See setTeam().
let team = null;
const outsider = r => !!team && !!r.user_id && !team.has(r.user_id);

function mergeRows(table, rows) {
  // A pull or a realtime change can arrive just after someone left.
  rows = rows?.filter(r => !outsider(r));
  if (!rows?.length) return;
  const list = S[table];
  const index = new Map(list.map((r, i) => [r.id, i]));
  for (const row of rows) {
    const at = index.get(row.id);
    if (at == null) { index.set(row.id, list.push(row) - 1); continue; }
    const local = list[at];
    // Last writer wins per row. A local row still sitting in the outbox has no
    // server updated_at yet and is kept.
    if (!local.updated_at || !row.updated_at || row.updated_at >= local.updated_at) list[at] = row;
  }
  S[table] = list.filter(alive);
}

// Keep a changed table on the device. Written once when the current code has
// finished, however many of its rows were saved: each write is the whole table.
const changed = new Set();
function cacheTable(table) {
  if (!changed.size) {
    queueMicrotask(() => {
      const tables = [...changed];
      changed.clear();
      tables.forEach(t => cacheSet(t, S[t]));
    });
  }
  changed.add(table);
}

// The server's settings, unless newer ones were just chosen here: the echo of
// one change can arrive after the next has been made.
function takePrefs(row) {
  if (Date.parse(row.updated_at) < Date.parse(S.prefs.updated_at)) return;
  S.prefs = { ...DEFAULT_PREFS, ...row };
}

async function persistCache() {
  await Promise.all(TABLES.map(t => cacheSet(t, S[t])));
  await cacheSet('prefs', S.prefs);
}

// ------------------------------------------------------------------ boot

// S.user must be set: the cache is only read if it is this account's. Returns
// true when it was not, so the caller can drop other leftovers on the device.
export async function loadFromCache() {
  setAccount(S.user?.id);
  const claim = await claimDevice(S.user?.id);
  if (claim !== 'failed') {
    const cached = await Promise.all(TABLES.map(t => cacheGet(t, [])));
    TABLES.forEach((t, i) => { S[t] = (Array.isArray(cached[i]) ? cached[i] : []).filter(alive); });
    S.prefs = { ...DEFAULT_PREFS, ...(await cacheGet('prefs', {})) };
  }
  applyPending(await pendingOps());
  return claim !== 'same';
}

// Lay edits the server does not have yet over what came from the cache or a
// pull. After signing out and back in the queue is the only place they exist,
// and a pull brings a block deleted offline back until its delete is sent.
function applyPending(ops) {
  for (const { table, row } of ops) {
    if (table !== 'prefs') { if (S[table]) mergeRows(table, [row]); continue; }
    if (!S.prefs.updated_at || row.updated_at >= S.prefs.updated_at) S.prefs = { ...DEFAULT_PREFS, ...row };
  }
}

let fullAt = 0;                // when the last complete pull started

// Returns true once the server has answered.
export async function syncNow({ full = false } = {}) {
  if (!navigator.onLine) return false;
  const started = Date.now();
  const since = full ? null : await metaGet('lastPull', null);
  const { rows, at } = await pull(since);
  TABLES.forEach(t => mergeRows(t, rows[t]));
  const p = await pullPrefs(S.user.id);
  if (p) takePrefs(p);
  applyPending(await pendingOps());
  await metaSet('lastPull', at);
  await persistCache();
  if (!since) fullAt = started;
  notify('sync');
  return true;
}

// The server shows a member their teammates' rows and stops when either leaves,
// but a pull cannot say so: it only asks for recent changes, and rows it no
// longer returns look the same as rows that did not change. So when the team
// changes, rows of people who left are dropped here, and someone new is fetched
// with one complete pull. Until that has worked, teamBehind() is true and the
// next call tries again.
let covered = new Set();       // people whose older rows have been fetched
let catchingUp = null;
export const teamBehind = () => !!team && [...team].some(id => !covered.has(id));

export function setTeam(userIds) {
  const first = !team;
  team = new Set([S.user.id, ...userIds]);
  covered = new Set([...covered, S.user.id].filter(id => team.has(id)));
  for (const t of TABLES) {
    const kept = S[t].filter(r => !outsider(r));
    if (kept.length !== S[t].length) { S[t] = kept; cacheTable(t); }
  }
  // At launch the complete pull has only just run, so it saw all of them.
  if (first && Date.now() - fullAt < 60000) covered = new Set(team);
  if (!teamBehind() || catchingUp) return;
  const wanted = team;
  catchingUp = syncNow({ full: true })
    .then(done => { if (done) covered = new Set([...wanted].filter(id => team.has(id))); })
    .catch(e => console.warn('[team] rows not fetched yet', e))
    .finally(() => { catchingUp = null; });
}

export function startRealtime() {
  watch((table, row) => {
    if (table === 'prefs') {
      if (row.user_id === S.user?.id) { takePrefs(row); notify('prefs'); }
      return;
    }
    mergeRows(table, [row]);
    notify('realtime');
    cacheTable(table);
  });
}

// ------------------------------------------------------------------ writes

const now = () => new Date().toISOString();

// Upsert one row. Pass { id } to update, omit it to create.
export function save(table, patch, { silent = false } = {}) {
  const list = S[table];
  const existing = patch.id ? list.find(r => r.id === patch.id) : null;
  const row = {
    ...(existing || {}),
    ...patch,
    id: patch.id || existing?.id || uid(),
    user_id: S.user?.id,
    updated_at: now()
  };
  delete row._local;
  if (existing) list[list.indexOf(existing)] = row; else list.push(row);
  // Guest sessions live in memory only — never queued for Supabase, never
  // written to IndexedDB, gone the moment the tab closes.
  if (!S.guest) { enqueue(table, row); cacheTable(table); }
  if (existing) changedHere(table, row, existing);
  // Which row changed last, so a view can point at it for a moment. The
  // alternative is a toast saying "saved", which tells you it happened but
  // not where it landed — the actual question after scheduling something.
  S.lastTouched = { table, id: row.id, at: Date.now() };
  if (!silent) notify('save:' + table);
  return row;
}

// Drag one block (an occurrence from occurrencesOn) to a day and start time,
// keeping its length. Today and Week both come through here. A routine is
// changed on that one day only.
export function moveBlock(occ, fromDay, toDay, start) {
  // A block without a day is on no screen at all, so never save one.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(toDay || '')) throw new Error('moveBlock needs a day');
  const times = { day: toDay, start_min: start, end_min: start + occ.end - occ.start };
  const left = toDay !== fromDay;
  const routine = occ.routine_id && S.routines.find(r => r.id === occ.routine_id);
  // The routine must not fill the day the block was dragged away from.
  if (left && routine && !(routine.skip_dates || []).includes(fromDay)) {
    save('routines', { id: routine.id, skip_dates: [...(routine.skip_dates || []), fromDay] }, { silent: true });
  }
  // On the same day the block stands in for the routine, which is what
  // routine_id says. On another day it must not: it would hide that day's own.
  if (occ.kind === 'event') return save('events', { id: occ.id, ...times, ...(left && { routine_id: null }) });
  return save('events', {
    ...times, title: occ.title, category_id: occ.category_id, goal_id: occ.goal_id,
    protected: occ.protected, notes: occ.notes, routine_id: left ? null : occ.routine_id
  });
}

// Soft delete: the row stays on the server with deleted_at set so other
// devices can learn about it, and disappears from every selector here.
export function remove(table, id) {
  const list = S[table];
  const row = list.find(r => r.id === id);
  if (!row) return;
  const tomb = { ...row, deleted_at: now(), updated_at: now() };
  S[table] = list.filter(r => r.id !== id);
  if (!S.guest) { enqueue(table, tomb); cacheTable(table); }
  // A row linked to a Google event has to be deleted THERE too, but the
  // row is gone from memory the moment this returns — so the intent is
  // recorded now and drained by the next Google sync. Without this, a
  // deletion in Cadence would simply be re-imported on the next pull.
  if (!S.guest && row.external_id && onLocalDelete) {
    try { onLocalDelete(table, row); } catch (e) { console.warn(e); }
  }
  notify('remove:' + table);
}

// Put a row back as it was: the other half of an Undo. Unlike save() it
// keeps the row's own user_id rather than stamping the current user's, and
// it clears deleted_at so the upsert un-deletes it on the server and every
// other device (a newer updated_at wins over the tombstone). A row that is
// still here (a routine whose skip_dates an Undo rolls back) is patched,
// not replaced, so an edit made meanwhile to another field survives.
export function restore(table, row) {
  if (!row?.id || !S[table]) return null;
  const list = S[table];
  const existing = list.find(r => r.id === row.id);
  const out = { ...(existing || {}), ...row, deleted_at: null, updated_at: now() };
  delete out._local;
  if (existing) list[list.indexOf(existing)] = out; else list.push(out);
  if (!S.guest) { enqueue(table, out); cacheTable(table); }
  if (existing) changedHere(table, out, existing);
  notify('save:' + table);
  return out;
}

// google.js registers here rather than state.js importing it, which would
// make the store depend on a sync backend it should know nothing about.
let onLocalDelete = null;
export function setLocalDeleteHook(fn) { onLocalDelete = fn; }

// The same for edits to a linked row. Once it is stored, nothing in the row
// says whether this device changed it or only received it.
let onLocalSave = null;
export function setLocalSaveHook(fn) { onLocalSave = fn; }
function changedHere(table, row, was) {
  if (S.guest || !row.external_id || !onLocalSave) return;
  try { onLocalSave(table, row, was); } catch (e) { console.warn(e); }
}

export function savePrefs(patch) {
  S.prefs = { ...S.prefs, ...patch };
  if (!S.guest) {
    S.prefs.updated_at = now();
    const row = { ...S.prefs, user_id: S.user?.id };
    delete row.id;
    enqueue('prefs', row);
    cacheSet('prefs', S.prefs);
  }
  notify('prefs');
}

export function logActivity(kind, detail, minutes = 0, at = now()) {
  save('activity', { kind, detail, minutes, at }, { silent: true });
}

// ------------------------------------------------------------------ selectors

// Was this row the last thing touched, recently enough to still be worth
// pointing at? Blocks have used S.lastTouched for this since it shipped;
// search now sets it too, so a found task or goal can say "here".
export const justTouched = (table, id) =>
  !!S.lastTouched && S.lastTouched.table === table && S.lastTouched.id === id
  && Date.now() - S.lastTouched.at < 2500;

export const mine = table => S[table].filter(r => r.user_id === S.user?.id);
export const catById = id => S.categories.find(c => c.id === id) || null;
export const catColor = id => catById(id)?.color || S.prefs.accent;

export function categories() {
  return mine('categories').sort(by('sort'));
}

// Does routine r have its own block on `day`? Not on a weekday it does not
// run, a day skipped "just today", or a day replaced by an edited copy (an
// event carrying its routine_id; `overridden` holds that day's routine ids).
// occurrencesOn and search both ask, so a search result is never sent to a
// day where the routine is not drawn.
export function routineRunsOn(r, day, overridden) {
  return (r.days || []).includes(fromISO(day).getDay())
    && !(r.skip_dates || []).includes(day)
    && !overridden?.has(r.id);
}

// Blocks on a given day: routine occurrences plus one-off events, with
// per-day overrides and skips resolved.
export function occurrencesOn(day, userId = S.user?.id) {
  const evts = S.events.filter(e => e.user_id === userId && e.day === day);
  const overridden = new Set(evts.map(e => e.routine_id).filter(Boolean));
  const out = evts.map(e => ({
    key: 'e:' + e.id, kind: 'event', id: e.id, title: e.title,
    category_id: e.category_id, start: e.start_min, end: e.end_min,
    notes: e.notes, image_path: e.image_path, routine_id: e.routine_id,
    protected: !!e.protected, goal_id: e.goal_id || null
  }));
  S.routines.filter(r => r.user_id === userId).forEach(r => {
    if (!routineRunsOn(r, day, overridden)) return;
    out.push({
      key: 'r:' + r.id + ':' + day, kind: 'routine', id: r.id, title: r.title,
      category_id: r.category_id, start: r.start_min, end: r.end_min,
      notes: r.notes, image_path: null, routine_id: r.id,
      protected: !!r.protected, goal_id: r.goal_id || null
    });
  });
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

export function dayLoad(day) {
  return occurrencesOn(day).reduce((a, b) => a + (b.end - b.start), 0);
}

// Free stretches across the whole 24-hour day.
export function freeGaps(day, minLen = 30) {
  const busy = occurrencesOn(day).map(o => [o.start, o.end]).sort((a, b) => a[0] - b[0]);
  const gaps = [];
  let cursor = 0;
  for (const [s, e] of busy) {
    if (s - cursor >= minLen) gaps.push([cursor, s]);
    cursor = Math.max(cursor, e);
  }
  if (DAY_MINUTES - cursor >= minLen) gaps.push([cursor, DAY_MINUTES]);
  return gaps;
}

export function overlapsOn(day, start, end, ignoreKey = null) {
  return occurrencesOn(day).filter(o => o.key !== ignoreKey && o.start < end && start < o.end);
}

export function nextUp(day = todayISO(), fromMin = null) {
  const m = fromMin ?? (day === todayISO() ? new Date().getHours() * 60 + new Date().getMinutes() : 0);
  const list = occurrencesOn(day);
  return list.find(o => o.end > m) || null;
}

export function openTasks() {
  return mine('tasks').filter(t => !t.done_at);
}

export function taskScore(t) {
  const dueBoost = t.due_date
    ? Math.max(0, 14 - Math.max(0, (fromISO(t.due_date) - fromISO(todayISO())) / 86400000)) : 0;
  return (t.importance || 5) * 2 + (t.urgency || 5) + dueBoost;
}

export function overdueTasks() {
  const today = todayISO();
  return openTasks().filter(t => t.due_date && t.due_date < today);
}

export function goalMilestones(goalId) {
  return S.milestones.filter(m => m.goal_id === goalId && m.user_id === S.user?.id).sort(by('sort'));
}

export function goalCheckins(goalId) {
  return S.checkins.filter(c => c.goal_id === goalId && c.user_id === S.user?.id)
    .sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}

export function goalProgress(g) {
  const ms = goalMilestones(g.id);
  if (!ms.length) return g.progress || 0;
  return Math.round(ms.filter(m => m.done_at).length / ms.length * 100);
}

// With no check-in yet, a goal goes stale only once it is older than the
// window; otherwise every new goal carries the warning from its first second.
// The client never sets created_at, so updated_at stands in for its age.
export function goalStale(g, days = 14) {
  const since = goalCheckins(g.id)[0]?.at || g.created_at || g.updated_at;
  if (!since) return true;
  return (Date.now() - new Date(since).getTime()) / 86400000 > days;
}

// Completion streak: a day counts if anything was finished on it.
export function streak(days = 14) {
  const done = new Set();
  mine('tasks').forEach(t => { if (t.done_at) done.add(localDay(t.done_at)); });
  S.activity.filter(a => a.user_id === S.user?.id && a.kind === 'focus')
    .forEach(a => done.add(localDay(a.at)));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(todayISO(), -i);
    out.push({ day: d, hit: done.has(d) });
  }
  return out;
}

export function weekDays(offset = S.weekOffset) {
  const start = addDays(startOfWeek(todayISO(), S.prefs.week_starts), offset * 7);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function monthGrid(anchorDay = S.day) {
  const a = fromISO(anchorDay);
  const first = new Date(a.getFullYear(), a.getMonth(), 1);
  const lead = (first.getDay() - S.prefs.week_starts + 7) % 7;
  const start = addDays(iso(first), -lead);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function workloadWarning() {
  const heavy = weekDays().filter(d => dayLoad(d) > 10 * 60);
  return heavy.length ? heavy : null;
}

// ------------------------------------------------------------------ review
//
// "Planned" is what the calendar says. "Actual" is what you confirmed
// happened — the difference is the whole point of the weekly review, and no
// calendar app shows it. Confirmations live in `activity` rows keyed
// day|occurrence|category so they survive timezones and block edits.

const doneDetail = (day, occ) => `${day}|${occ.key}|${occ.category_id || 'none'}`;

export function isBlockDone(occ, day) {
  const prefix = `${day}|${occ.key}|`;
  return S.activity.some(a => a.user_id === S.user?.id && a.kind === 'block-done'
    && String(a.detail || '').startsWith(prefix));
}

export function markBlockDone(occ, day) {
  if (isBlockDone(occ, day)) return;
  save('activity', {
    kind: 'block-done', detail: doneDetail(day, occ),
    minutes: occ.end - occ.start, at: new Date().toISOString()
  }, { silent: true });
  notify('review');
}

export function unmarkBlockDone(occ, day) {
  const prefix = `${day}|${occ.key}|`;
  // Mine only: S.activity holds the whole org's rows, and on a shared routine
  // another member's confirmation carries the same key.
  const row = S.activity.find(a => a.user_id === S.user?.id && a.kind === 'block-done'
    && String(a.detail || '').startsWith(prefix));
  if (row) remove('activity', row.id);
}

// Planned vs confirmed minutes per category across a list of days.
export function categoryTotals(days) {
  const planned = {}, actual = {};
  days.forEach(day => occurrencesOn(day).forEach(o => {
    const k = o.category_id || 'none';
    planned[k] = (planned[k] || 0) + (o.end - o.start);
  }));
  S.activity.filter(a => a.user_id === S.user?.id && a.kind === 'block-done').forEach(a => {
    const parts = String(a.detail || '').split('|');
    if (!days.includes(parts[0])) return;
    const k = parts[2] || 'none';
    actual[k] = (actual[k] || 0) + (a.minutes || 0);
  });
  return { planned, actual };
}

export function goalHours(goalId, days) {
  let mins = 0;
  days.forEach(day => occurrencesOn(day).forEach(o => { if (o.goal_id === goalId) mins += o.end - o.start; }));
  return mins;
}

// Anything already scheduled and marked protected blocks new overlaps.
export function protectedClash(day, start, end, ignoreKey = null) {
  return occurrencesOn(day).find(o =>
    o.protected && o.key !== ignoreKey && o.start < end && start < o.end) || null;
}
