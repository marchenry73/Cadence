// Network layer: Supabase client, incremental pull, offline outbox, realtime.
//
// Every mutation is a full-row upsert. Deletes are soft (deleted_at), which is
// what lets a device that was offline learn about a deletion when it syncs by
// "updated_at > last pull". Conflicts resolve last-writer-wins per row, which
// is the point of the table split: two devices editing different blocks no
// longer overwrite each other.
import { CONFIG } from './config.js';
import { idb, metaGet, metaSet } from './idb.js';
import { opOwner } from './device.js';

export const TABLES = [
  'categories', 'routines', 'events', 'tasks', 'goals', 'milestones', 'checkins', 'activity'
];

export let sb = null;

export function initNet() {
  if (sb) return sb;
  if (!window.supabase?.createClient) throw new Error('Supabase SDK failed to load');
  sb = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    realtime: { params: { eventsPerSecond: 8 } }
  });
  window.cadenceDB = sb; // console access, e.g. await window.cadenceDB.rpc('migrate_state_blob')
  return sb;
}

export const isNetworkError = e => {
  const m = String(e?.message || e || '').toLowerCase();
  return !navigator.onLine || m.includes('failed to fetch') || m.includes('network')
    || m.includes('timeout') || m.includes('load failed');
};

// What went wrong, as a translation key. The server writes English whatever
// language the app is in, so its message is matched, never shown.
const PROBLEMS = [
  [/invalid_credentials|invalid login/i, 'auth.badLogin'],
  [/email_not_confirmed|email not confirmed/i, 'auth.confirmEmail'],
  [/user_already_exists|email_exists|already registered/i, 'auth.emailTaken'],
  [/same_password|different from the old/i, 'auth.samePassword'],
  [/requires a valid password/i, 'auth.passwordShort'],
  [/weak_password|password should/i, 'auth.weakPassword'],
  [/rate_limit|rate limit|only request this after/i, 'auth.tooMany'],
  [/email_address_invalid|validate email|missing email|anonymous sign-ins/i, 'auth.badEmail']
];

export function problemKey(e) {
  if (e?.key) return e.key;
  const text = `${e?.code || ''} ${e?.message || e || ''}`;
  const known = PROBLEMS.find(([re]) => re.test(text));
  if (known) return known[1];
  if (isNetworkError(e)) return 'msg.noConnection';
  console.error(e);              // kept for a bug report
  return 'msg.somethingWrong';
}

// An error this app raises itself, already naming its translation.
export const problem = key => Object.assign(new Error(key), { key });

// ---------------------------------------------------------------- pull

// EVERY table is paged. PostgREST caps a response at the project's max_rows
// (1000 by default on Supabase) and says nothing when it does: the client
// just gets the first 1000 rows. Only activity used to be paged. events and
// tasks, which RLS fills with org-mates' rows too, were one bare select, and
// the cut was permanent, not cosmetic. syncNow() moves lastPull forward after
// every pull, so a row dropped from one pull is older than `since` on the
// next and is never asked for again. Absent reads as never existed.
//
// Keyset, not offset: `id > last id seen`, ordered by id. With .range()
// offsets, a row that leaves the visible set mid-pull (a hard delete, or an
// org membership ending under RLS) pulls every later row one place up, and
// the row straddling the page boundary is never returned. lastPull then moves
// past it and it is gone for good. A row joining mid-pull does the reverse and
// repeats one. Keyset has nothing to shift: a row's position is its own id.
//
// PAGE must not exceed the server's max_rows. If it did, every page would come
// back short and the loop would stop after the first one. 1000 is Supabase's
// default.
export const PAGE = 1000;
export const CEILING = 25000;

async function pullTable(table, since) {
  const all = [];
  let after = null;
  while (all.length < CEILING) {
    let q = sb.from(table).select('*').order('id', { ascending: true }).limit(PAGE);
    if (since) q = q.gt('updated_at', since);
    if (after !== null) q = q.gt('id', after);
    const { data, error } = await q;
    if (error) throw error;
    const rows = data || [];
    all.push(...rows);
    // A short page is the end of the table; a full one means keep going.
    if (rows.length < PAGE) return all;
    after = rows[rows.length - 1].id;
  }
  // If this ever fires, rows really are being left out. Say so rather than
  // let the cap pass for an empty past: for activity that means streaks,
  // badges and past Reviews undercount.
  console.warn(`[sync] ${table} reached the ${CEILING}-row ceiling; the rest was not pulled`);
  return all;
}

// CLOCK SKEW. `updated_at` is stamped by the WRITING device's clock (save()
// in state.js), but `since` is the READING device's clock at its last pull.
// Nothing on the server overrides updated_at (no trigger in any schema file),
// so the two clocks are compared directly. A writer running three minutes
// slow saves a row stamped three minutes in the past. If a peer pulled in
// between, the row is already older than that peer's lastPull, and the next
// incremental pull skips it. Realtime delivers it only if the peer happened
// to be connected at that moment; otherwise it is missing until a full pull.
//
// So every incremental pull reaches back OVERLAP_MS before `since`. Re-pulled
// rows are harmless: mergeRows() is keyed by id and last-writer-wins, so a
// row seen twice lands once and an unchanged row changes nothing. It costs
// re-reading whatever changed in the last few minutes, a handful of rows.
// It covers skew up to OVERLAP_MS in either direction (a reader running fast
// stamps lastPull late, which is the same gap). Phones sync their clocks over
// the network and are normally within seconds; ten minutes is generous.
export const OVERLAP_MS = 10 * 60 * 1000;

export function pullFrom(since) {
  if (!since) return null;
  const t = Date.parse(since);
  // An unreadable stamp cannot be trusted to bound anything: pull everything.
  if (!Number.isFinite(t)) return null;
  return new Date(t - OVERLAP_MS).toISOString();
}

// Rows changed since `since` (ISO string, or null for everything).
// RLS returns the user's own rows plus org-mates' rows for the Team view.
export async function pull(since) {
  const out = {};
  const stamp = new Date().toISOString();
  const from = pullFrom(since);
  await Promise.all(TABLES.map(async table => { out[table] = await pullTable(table, from); }));
  return { rows: out, at: stamp };
}

export async function pullPrefs(userId) {
  const { data, error } = await sb.from('prefs').select('*').eq('user_id', userId).maybeSingle();
  if (error && error.code !== 'PGRST116') throw error;
  return data || null;
}

export async function savePrefs(row) {
  const { error } = await sb.from('prefs').upsert(row, { onConflict: 'user_id' });
  if (error) throw error;
}

// ---------------------------------------------------------------- outbox

let running = null;      // the upload in progress, if any
let again = false;       // asked to flush while one was running
let flushTimer = null;
const STARTED = Date.now();

// The account this session is for. The outbox can also hold edits another
// account made here and has not sent yet. They are invisible to this one:
// not counted, not sent, not collapsed into its own.
let account = null;
export function setAccount(uid) { account = uid || null; }

async function ownOps(uid) {
  const ops = (await idb.all('outbox')).filter(op => !uid || !opOwner(op) || opOwner(op) === uid);
  return ops.sort((a, b) => a.seq - b.seq);
}

// Edits made here that the server does not have yet, oldest first.
export async function pendingOps() {
  try { return await ownOps(account); } catch { return []; }
}
const listeners = new Set();

export function onSyncState(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function announce(detail) { listeners.forEach(fn => { try { fn(detail); } catch {} }); }

export async function outboxCount() {
  return (await pendingOps()).length;
}

// Writes the server refused and this app therefore threw away. Recorded
// since the outbox was written, but until now never read by anything -
// which is why a dropped write was indistinguishable from a saved one.
export async function droppedWrites() {
  try { return await metaGet('rejected', []); } catch { return []; }
}

// Acknowledging clears the warning but not the loss - the row is gone and
// only the user can retype it. Re-announces from the real outbox state so
// the pill does not just take our word for it.
export async function ackDropped() {
  try { await metaSet('rejected', []); } catch {}
  const left = await outboxCount();
  announce({ state: left ? 'pending' : 'synced', pending: left });
}

// Queue one row write. Ops for the same row collapse: the newest full row wins,
// so a burst of edits to one block does not become a burst of requests.
//
// Everything queued in one go is stored together. An imported calendar can be
// thousands of rows, and reading the whole queue for each one froze the app.
let batch = null;        // { ops, stored } until the current code has finished

export function enqueue(table, row) {
  if (!batch) {
    const b = batch = { ops: [] };
    b.stored = Promise.resolve().then(() => { batch = null; return store(b.ops); });
  }
  batch.ops.push({ uid: account || row.user_id, table, row, at: Date.now() });
  return batch.stored;
}

const rowKey = op => `${op.table}|${op.row?.id || op.row?.user_id}`;

async function store(ops) {
  try {
    const latest = new Map();
    for (const op of ops) {
      const key = `${op.uid}|${rowKey(op)}`;
      latest.delete(key);                     // the newest goes last
      latest.set(key, op);
    }
    const old = (await idb.all('outbox'))
      .filter(op => [...new Set(ops.map(o => o.uid))].some(uid => (!uid || !opOwner(op) || opOwner(op) === uid)
        && latest.has(`${uid}|${rowKey(op)}`)));
    // In one transaction: an app closed between taking the old edit out and
    // putting the new one in would lose both.
    await idb.swap('outbox', old.map(op => op.seq), [...latest.values()]);
  } catch { /* storage unavailable — the request below is the only chance */ }
  scheduleFlush(0);
}

export function scheduleFlush(delay = 400) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { flush(); }, delay);
}

// Upload everything queued. A call made while an upload is running waits for
// that one and makes it look at the queue again. It used to return at once,
// which left an edit made mid-upload sitting there until the next edit, and
// let sign-out carry on as if everything had been sent.
export function flush() {
  if (running) { again = true; return running; }
  running = (async () => {
    try { do { again = false; await drain(); } while (again); }
    finally { running = null; }
  })();
  return running;
}

// Has someone edited this row on another device since `op` was queued? Asked
// only of edits left over from an earlier launch, which may be days old. The
// server takes whichever write ARRIVES last, so without this an old edit
// would replace a newer one. The allowance is the same clock skew as pull().
async function superseded(op) {
  if (op.at >= STARTED) return false;
  const key = op.table === 'prefs' ? 'user_id' : 'id';
  const { data, error, status } = await sb.from(op.table).select('updated_at').eq(key, op.row[key]).maybeSingle();
  if (error && (isNetworkError(error) || passing({ status }))) throw withStatus(error, status);
  return Date.parse(data?.updated_at) > Date.parse(op.row.updated_at) + OVERLAP_MS;
}

// The server is having a bad minute, as opposed to refusing this row: down or
// overloaded, too many requests, or a session about to be renewed. The edit is
// fine and must be kept.
const passing = e => e?.status >= 500 || [401, 408, 429].includes(e?.status);
const withStatus = (error, status) => Object.assign(new Error(error.message || String(error)), { code: error.code, status });

const RETRY_MS = 30000;
const MOST_ROWS = 200;       // in one request
const alone = new Set();     // seqs to send one by one: their group met a server error

// Neighbouring rows of one table go up together: an import is thousands, and
// one request each took minutes. Only rows with the same columns, because a
// bulk upsert writes NULL wherever a row lacks a column another one has. Edits
// from an earlier launch stay single, since superseded() asks about each.
function inGroups(ops) {
  const groups = [];
  let kind = null, ids = new Set();
  for (const op of ops) {
    const single = op.table === 'prefs' || op.at < STARTED || alone.has(op.seq);
    const its = single ? null : op.table + '|' + Object.keys(op.row).sort().join();
    if (its && its === kind && ids.size < MOST_ROWS && !ids.has(op.row.id)) groups[groups.length - 1].push(op);
    else { groups.push([op]); ids = new Set(); kind = its; }
    ids.add(op.row.id);
  }
  return groups;
}

async function upload(group) {
  const { table } = group[0], rows = group.map(op => op.row);
  const { error, status } = await sb.from(table)
    .upsert(rows.length > 1 ? rows : rows[0], { onConflict: table === 'prefs' ? 'user_id' : 'id' });
  if (error) throw withStatus(error, status);
}

async function drain() {
  if (!sb) return;
  if (!navigator.onLine) { announce({ state: 'offline' }); return; }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  const uid = session.user?.id;

  announce({ state: 'syncing' });
  try {
    const groups = inGroups(await ownOps(uid));
    let kept = false, misses = 0;         // misses: server errors in a row
    while (groups.length) {
      const group = groups.shift(), [op] = group;
      try {
        if (!(await superseded(op))) await upload(group);
        await idb.swap('outbox', group.map(o => o.seq), []);
        misses = 0;
      } catch (e) {
        if (isNetworkError(e)) { kept = true; announce({ state: 'offline' }); break; }
        if (passing(e)) {
          // Kept, and the next one is tried: the server may only be choking
          // on this row. Three in a row is the server itself.
          kept = true;
          if (group.length > 1) group.forEach(o => alone.add(o.seq));
          if (++misses === 3) break;
          continue;
        }
        misses = 0;
        // One bad row fails its whole group, so halve it until it is found.
        if (group.length > 1) {
          const half = group.length >> 1;
          groups.unshift(group.slice(0, half), group.slice(half));
          continue;
        }
        // It may only be refused because a row it points to is still waiting.
        if (kept) continue;
        // Rejected by the server (RLS, constraint, bad shape). Dropping it is
        // correct: retrying forever would block every later write behind it.
        await idb.delKey('outbox', op.seq);
        const bad = await metaGet('rejected', []);
        bad.unshift({ at: new Date().toISOString(), table: op.table, id: op.row?.id, message: String(e.message || e) });
        await metaSet('rejected', bad.slice(0, 20));
        // No announce here: the loop continues and the summary below is the
        // last word. Announcing now only to be overwritten by "synced" two
        // lines later is how this became invisible.
      }
    }
    // Nothing else would: the other triggers are an edit, a reconnect, or
    // coming back to the app.
    if (kept) scheduleFlush(RETRY_MS);
    const left = (await ownOps(uid)).length;
    const dropped = (await metaGet('rejected', [])).length;
    // Dropped writes outrank an empty outbox. The outbox IS empty - we
    // emptied it by discarding the row - so reporting on its length alone
    // reports success for data we just lost. Stays until acknowledged.
    announce(dropped
      ? { state: 'rejected', dropped, pending: left }
      : { state: left ? 'pending' : 'synced', pending: left });
  } catch (e) {
    announce({ state: 'error', message: String(e.message || e) });
  }
}

// ---------------------------------------------------------------- realtime

let channel = null;

export function watch(onRow) {
  unwatch();
  channel = sb.channel('cadence-rows');
  [...TABLES, 'prefs'].forEach(table => {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, payload => {
      const row = payload.new && Object.keys(payload.new).length ? payload.new : payload.old;
      if (row) onRow(table, row, payload.eventType);
    });
  });
  channel.subscribe();
  return channel;
}

export function unwatch() {
  if (channel) { try { sb.removeChannel(channel); } catch {} channel = null; }
}

// ---------------------------------------------------------------- rpc

export async function rpc(name, args = {}) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
}
