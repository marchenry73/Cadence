// Network layer: Supabase client, incremental pull, offline outbox, realtime.
//
// Every mutation is a full-row upsert. Deletes are soft (deleted_at), which is
// what lets a device that was offline learn about a deletion when it syncs by
// "updated_at > last pull". Conflicts resolve last-writer-wins per row, which
// is the point of the table split: two devices editing different blocks no
// longer overwrite each other.
import { CONFIG } from './config.js';
import { idb, metaGet, metaSet } from './idb.js';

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

let flushing = false;
let flushTimer = null;
const listeners = new Set();

export function onSyncState(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function announce(detail) { listeners.forEach(fn => { try { fn(detail); } catch {} }); }

export async function outboxCount() {
  try { return (await idb.all('outbox')).length; } catch { return 0; }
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
  let left = 0;
  try { left = (await idb.all('outbox')).length; } catch {}
  announce({ state: left ? 'pending' : 'synced', pending: left });
}

// Queue one row write. Ops for the same row collapse: the newest full row wins,
// so a burst of edits to one block does not become a burst of requests.
export async function enqueue(table, row) {
  try {
    const key = row.id || row.user_id;
    const pending = await idb.all('outbox');
    const dupe = pending.find(op => op.table === table && (op.row?.id || op.row?.user_id) === key);
    if (dupe) await idb.delKey('outbox', dupe.seq);
    await idb.add('outbox', { table, row, at: Date.now() });
  } catch { /* storage unavailable — the request below is the only chance */ }
  scheduleFlush(0);
}

export function scheduleFlush(delay = 400) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { flush(); }, delay);
}

export async function flush() {
  if (flushing || !sb) return;
  if (!navigator.onLine) { announce({ state: 'offline' }); return; }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;

  flushing = true;
  announce({ state: 'syncing' });
  try {
    let ops = await idb.all('outbox');
    ops.sort((a, b) => a.seq - b.seq);
    for (const op of ops) {
      try {
        const conflict = op.table === 'prefs' ? 'user_id' : 'id';
        const { error } = await sb.from(op.table).upsert(op.row, { onConflict: conflict });
        if (error) throw error;
        await idb.delKey('outbox', op.seq);
      } catch (e) {
        if (isNetworkError(e)) { announce({ state: 'offline' }); break; }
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
    const left = (await idb.all('outbox')).length;
    const dropped = (await metaGet('rejected', [])).length;
    // Dropped writes outrank an empty outbox. The outbox IS empty - we
    // emptied it by discarding the row - so reporting on its length alone
    // reports success for data we just lost. Stays until acknowledged.
    announce(dropped
      ? { state: 'rejected', dropped, pending: left }
      : { state: left ? 'pending' : 'synced', pending: left });
  } catch (e) {
    announce({ state: 'error', message: String(e.message || e) });
  } finally {
    flushing = false;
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
