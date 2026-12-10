#!/usr/bin/env node
// pull() must return every row, however many there are.
//
// PostgREST caps each response at max_rows (1000 on Supabase) without saying
// so. Only activity used to be paged; events and tasks came back as the first
// 1000 rows, and because syncNow() then moved lastPull forward, the rest were
// never asked for again.
//
// This runs the real net.js against a fake Supabase client that behaves like
// PostgREST where it matters: filters, ordering, limit, and a silent
// max_rows cap.
//
//   node tools/test-pull-paging.js
const path = require('path');
const { pathToFileURL } = require('url');

const MAX_ROWS = 1000;
const iso = n => new Date(Date.UTC(2026, 0, 1) + n * 60000).toISOString();
// Zero-padded so string order is numeric order, the way uuids compare in SQL.
const id = n => 'r' + String(n).padStart(6, '0');
const rows = (n, start = 0) => Array.from({ length: n }, (_, i) => ({ id: id(start + i), updated_at: iso(start + i) }));

// ------------------------------------------------------------- fake client
let db = {};          // table -> rows
let requests = [];    // one entry per query that was awaited
let beforeQuery = null; // hook: (table, nth) => void, lets a test write mid-pull
let failTable = null;

function query(table) {
  const filters = [];
  let order = null, limit = null, range = null;
  const q = {
    select() { return q; },
    gt(col, v) { filters.push(r => r[col] > v); return q; },
    order(col, { ascending = true } = {}) { order = { col, ascending }; return q; },
    limit(n) { limit = n; return q; },
    range(a, b) { range = [a, b]; return q; },
    then(resolve, reject) {
      const nth = requests.filter(r => r === table).length;
      requests.push(table);
      if (beforeQuery) beforeQuery(table, nth);
      if (table === failTable) return Promise.resolve({ data: null, error: new Error('boom') }).then(resolve, reject);
      let out = (db[table] || []).filter(r => filters.every(f => f(r)));
      if (order) out.sort((a, b) => (a[order.col] < b[order.col] ? -1 : a[order.col] > b[order.col] ? 1 : 0) * (order.ascending ? 1 : -1));
      if (range) out = out.slice(range[0], range[1] + 1);
      if (limit != null) out = out.slice(0, limit);
      out = out.slice(0, MAX_ROWS); // the silent server cap
      return Promise.resolve({ data: out.map(r => ({ ...r })), error: null }).then(resolve, reject);
    }
  };
  return q;
}

globalThis.window = { supabase: { createClient: () => ({ from: query }) } };
if (!globalThis.navigator) globalThis.navigator = { onLine: true };

function reset(tables) {
  db = tables; requests = []; beforeQuery = null; failTable = null;
}

const ids = list => list.map(r => r.id);
const unique = list => new Set(ids(list)).size === list.length;

// ------------------------------------------------------------------ cases
const CASES = [];
const test = (name, fn) => CASES.push([name, fn]);

test('2500 tasks on a full pull: all 2500 come back', async ({ pull }) => {
  reset({ tasks: rows(2500) });
  const { rows: out } = await pull(null);
  if (out.tasks.length !== 2500) throw new Error(`got ${out.tasks.length}`);
  if (!unique(out.tasks)) throw new Error('duplicates');
});

test('every table is paged, not only activity', async ({ pull, TABLES }) => {
  const big = {};
  TABLES.forEach((t, i) => { big[t] = rows(1200 + i); });
  reset(big);
  const { rows: out } = await pull(null);
  for (const [i, t] of TABLES.entries()) {
    if (out[t].length !== 1200 + i) throw new Error(`${t}: got ${out[t].length} of ${1200 + i}`);
  }
});

test('incremental pull pages too, and only returns rows newer than since minus the overlap', async ({ pull, OVERLAP_MS }) => {
  // rows() spaces updated_at one minute apart, so the overlap reaches back
  // exactly OVERLAP_MS / 60000 rows before since.
  const back = OVERLAP_MS / 60000;
  reset({ events: rows(3000) });
  const since = iso(499 + back); // rows 500..2999 are inside the window
  const { rows: out } = await pull(since);
  if (out.events.length !== 2500) throw new Error(`got ${out.events.length}, wanted 2500`);
  if (out.events.some(r => r.updated_at <= iso(499))) throw new Error('a row older than the window came back');
});

// ------------------------------------------------------------- clock skew
// updated_at comes from the writer's clock, since from the reader's. These
// are the rows a strict `> since` lost for good.

test('a row saved by a device running 3 minutes slow is still pulled', async ({ pull }) => {
  const lastPull = '2026-12-10T20:00:00.000Z';
  // Saved at 20:01 real time, after the peer's pull, but the writer's clock
  // said 19:58, so the row looks older than lastPull.
  reset({ tasks: [{ id: id(1), updated_at: '2026-12-10T19:58:00.000Z' }] });
  const { rows: out } = await pull(lastPull);
  if (out.tasks.length !== 1) throw new Error('the skewed row was skipped');
});

test('the overlap is bounded: a row well before the window is not re-pulled', async ({ pull, OVERLAP_MS }) => {
  const lastPull = '2026-12-10T20:00:00.000Z';
  const old = new Date(Date.parse(lastPull) - OVERLAP_MS - 60000).toISOString();
  reset({ tasks: [{ id: id(1), updated_at: old }] });
  const { rows: out } = await pull(lastPull);
  if (out.tasks.length) throw new Error('an old row came back; the overlap is not bounded');
});

test('pullFrom: Postgres offset format, empty, and junk', async ({ pullFrom, OVERLAP_MS }) => {
  if (pullFrom(null) !== null || pullFrom('') !== null) throw new Error('no stamp must mean a full pull');
  // An unreadable stamp must not turn into NaN or "Invalid Date" in a filter.
  if (pullFrom('not a date') !== null) throw new Error('junk stamp must mean a full pull');
  const got = pullFrom('2026-12-10 20:00:00+00:00');
  const want = new Date(Date.UTC(2026, 11, 10, 20, 0, 0) - OVERLAP_MS).toISOString();
  if (got !== want) throw new Error(`got ${got}, wanted ${want}`);
});

test('the stamp returned is "now", not moved back by the overlap', async ({ pull }) => {
  // Storing the reached-back value as lastPull would make every pull reach
  // back further than the one before it.
  reset({ tasks: [] });
  const before = Date.now();
  const { at } = await pull('2026-12-10T20:00:00.000Z');
  if (Date.parse(at) < before - 1000) throw new Error(`stamp ${at} was moved back`);
});

test('a row leaving the set mid-pull does not make another row skip (keyset, not offset)', async ({ pull }) => {
  // Before the second page is read, a row already returned on page one drops
  // out of view (hard delete, or an org-mate's row once you leave the org).
  // With offset paging every later row moves up one place, and the row that
  // was first on page two lands on page one, which has already been read.
  reset({ tasks: rows(1500) });
  beforeQuery = (table, nth) => {
    if (table === 'tasks' && nth === 1) db.tasks = db.tasks.filter(r => r.id !== id(3));
  };
  const { rows: out } = await pull(null);
  const got = new Set(ids(out.tasks));
  const missing = rows(1500).filter(r => r.id !== id(3) && !got.has(r.id));
  if (missing.length) throw new Error(`skipped ${missing.map(r => r.id).join(', ')}`);
});

test('a row joining the set mid-pull is not returned twice', async ({ pull }) => {
  reset({ tasks: rows(1500, 10) });
  beforeQuery = (table, nth) => {
    if (table === 'tasks' && nth === 1) db.tasks.push({ id: id(0), updated_at: iso(99999) });
  };
  const { rows: out } = await pull(null);
  if (!unique(out.tasks)) throw new Error('duplicates');
  const got = new Set(ids(out.tasks));
  if (rows(1500, 10).some(r => !got.has(r.id))) throw new Error('an existing row was missed');
});

test('exactly one full page: asks once more, finds nothing, returns 1000', async ({ pull }) => {
  reset({ goals: rows(1000) });
  const { rows: out } = await pull(null);
  if (out.goals.length !== 1000) throw new Error(`got ${out.goals.length}`);
  const n = requests.filter(r => r === 'goals').length;
  if (n !== 2) throw new Error(`${n} requests, wanted 2`);
});

test('a small table costs one request', async ({ pull }) => {
  reset({ categories: rows(12) });
  await pull(null);
  const n = requests.filter(r => r === 'categories').length;
  if (n !== 1) throw new Error(`${n} requests, wanted 1`);
});

test('an empty project returns an empty array for every table', async ({ pull, TABLES }) => {
  reset({});
  const { rows: out } = await pull(null);
  for (const t of TABLES) if (!Array.isArray(out[t]) || out[t].length) throw new Error(`${t}: ${JSON.stringify(out[t])}`);
});

test('an error on any table rejects the pull (lastPull must not advance)', async ({ pull }) => {
  reset({ tasks: rows(5) });
  failTable = 'milestones';
  let threw = false;
  try { await pull(null); } catch { threw = true; }
  if (!threw) throw new Error('pull resolved despite a failed table');
});

test('the stamp is taken before the queries run', async ({ pull }) => {
  // Rows saved while the pull is in flight must be newer than the stamp, so
  // the next incremental pull picks them up.
  reset({ tasks: rows(5) });
  let firstQueryAt = null;
  beforeQuery = () => { if (!firstQueryAt) firstQueryAt = new Date().toISOString(); };
  const { at } = await pull(null);
  if (!(at <= firstQueryAt)) throw new Error(`stamp ${at} is after the first query ${firstQueryAt}`);
});

test('the ceiling stops the loop and warns instead of truncating silently', async ({ pull, CEILING }) => {
  reset({ activity: rows(CEILING + 1500) });
  const warn = console.warn; let warned = '';
  console.warn = m => { warned += m; };
  try {
    const { rows: out } = await pull(null);
    if (out.activity.length !== CEILING) throw new Error(`got ${out.activity.length}`);
  } finally { console.warn = warn; }
  if (!/activity.*ceiling/.test(warned)) throw new Error('no warning');
});

(async () => {
  let net;
  try {
    net = await import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', 'net.js')).href);
    net.initNet();
  } catch (e) {
    console.error('Could not load net.js: ' + e.message);
    console.error('pull() is untested. That is a failure, not a skip.');
    process.exit(1);
  }
  if (net.PAGE > MAX_ROWS) {
    console.error(`PAGE (${net.PAGE}) is larger than max_rows (${MAX_ROWS}); paging would stop after one page.`);
    process.exit(1);
  }
  let failed = 0;
  for (const [name, fn] of CASES) {
    try { await fn(net); console.log('  ok  ' + name); }
    catch (e) { failed++; console.log('FAIL  ' + name + ' - ' + e.message); }
  }
  console.log(`\n${CASES.length - failed}/${CASES.length} passed`);
  process.exit(failed ? 1 : 0);
})();
