#!/usr/bin/env node
// Someone removed from a team stays out, and the screen never claims a change
// the server refused.
//
// Row level security refuses an update or delete without an error: the request
// succeeds and touches no rows. This runs the real org.js against a fake that
// behaves the same way. The live policies are not in the repo.
//
//   node tools/test-team.js
const path = require('path');
const { pathToFileURL } = require('url');
const mod = f => import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

let db, refuse;
const reset = () => {
  refuse = new Set();           // 'orgs.update', 'org_members.delete', ...
  db = {
    orgs: [{ id: 'o1', name: 'Crew', join_code: 'OLD234', owner_id: 'boss' }],
    org_members: ['boss', 'pat', 'sam'].map(u => ({ org_id: 'o1', user_id: u, role: u === 'boss' ? 'owner' : 'member' })),
    profiles: []
  };
};
const from = table => {
  const where = [];
  let op = 'select', patch = null;
  const run = () => {
    const hit = db[table].filter(r => where.every(f => f(r)));
    if (op === 'select') return hit;
    if (refuse.has(`${table}.${op}`)) return [];
    if (op === 'insert') { const r = { id: 'o2', ...patch }; db[table].push(r); return [r]; }
    if (op === 'update') hit.forEach(r => Object.assign(r, patch));
    if (op === 'delete') db[table] = db[table].filter(r => !hit.includes(r));
    return hit;
  };
  const q = {
    select: () => q,
    insert: r => { op = 'insert'; patch = r; return q; },
    update: r => { op = 'update'; patch = r; return q; },
    delete: () => { op = 'delete'; return q; },
    eq: (k, v) => { where.push(r => r[k] === v); return q; },
    in: (k, v) => { where.push(r => v.includes(r[k])); return q; },
    maybeSingle: async () => ({ data: structuredClone(run()[0] || null), error: null }),
    then: (ok, no) => Promise.resolve({ data: structuredClone(run()), error: null }).then(ok, no)
  };
  return q;
};
globalThis.window = { supabase: { createClient: () => ({ from, rpc: async () => ({ data: null, error: null }) }) } };

(async () => {
  const N = await mod('net.js'), { S } = await mod('state.js'), O = await mod('org.js');
  N.initNet();
  const start = async () => { reset(); S.user = { id: 'boss' }; await O.loadWorkspace(); };
  const tryIt = async p => { try { return { value: await p }; } catch (e) { return { key: N.problemKey(e) }; } };
  const error = console.error; console.error = () => {};

  // ------------------------------------------------- removing someone
  await start();
  let r = await tryIt(O.removeMember('pat'));
  check('a removed member is gone', !S.members.some(m => m.user_id === 'pat') && db.org_members.length === 2);
  check('...and the code they know stops working', db.orgs[0].join_code !== 'OLD234', db.orgs[0].join_code);
  check('...the screen shows the new one', S.org.join_code === db.orgs[0].join_code);
  check('...and the caller is told it changed', r.value === true, JSON.stringify(r));

  await start();
  refuse.add('org_members.delete');
  r = await tryIt(O.removeMember('pat'));
  check('a refused removal is an error, not "Deleted"', !!r.key && S.members.length === 3, JSON.stringify(r));
  check('...and leaves the code alone', db.orgs[0].join_code === 'OLD234');

  await start();
  refuse.add('orgs.update');
  r = await tryIt(O.removeMember('pat'));
  check('removed, but the code could not change: says so', r.value === false && S.members.length === 2, JSON.stringify(r));
  check('...and the screen still shows the code that works', S.org.join_code === 'OLD234', S.org.join_code);

  // ------------------------------------------------- leaving
  reset(); S.user = { id: 'pat' }; await O.loadWorkspace();
  r = await tryIt(O.leaveWorkspace());
  check('leaving takes you out of the team', !r.key && !S.org && !db.org_members.some(m => m.user_id === 'pat'), JSON.stringify(r));
  check('...and stops keeping teammates\' rows here', S.members.length === 0);

  reset(); S.user = { id: 'pat' }; await O.loadWorkspace();
  refuse.add('org_members.delete');
  r = await tryIt(O.leaveWorkspace());
  check('a refused leave is an error, not "Saved"', !!r.key, JSON.stringify(r));
  check('...and the screen still shows the team you are in', S.org?.id === 'o1' && S.members.length === 3, JSON.stringify(S.org));

  // ------------------------------------------------- roles and codes
  await start();
  r = await tryIt(O.setRole('sam', 'admin'));
  check('a role change goes through', !r.key && S.members.find(m => m.user_id === 'sam').role === 'admin');
  refuse.add('org_members.update');
  r = await tryIt(O.setRole('sam', 'viewer'));
  check('a refused role change is an error', !!r.key, JSON.stringify(r));
  refuse.clear();

  refuse.add('orgs.update');
  r = await tryIt(O.rotateJoinCode());
  check('a refused new code is an error, and is not shown', !!r.key && S.org.join_code === 'OLD234', JSON.stringify([r, S.org.join_code]));
  refuse.clear();

  const random = Math.random; Math.random = () => 0;
  const codes = [];
  for (let i = 0; i < 50; i++) codes.push(await O.rotateJoinCode());
  Math.random = random;
  check('codes do not come from Math.random, which can be predicted', new Set(codes).size > 45, codes.slice(0, 3).join());
  check('...and stay six easy-to-read characters', codes.every(c => /^[A-HJKMNP-Z2-9]{6}$/.test(c)), codes[0]);

  console.error = error;
  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
