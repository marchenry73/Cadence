// Workspaces (companies) and their members.
//
// An individual account owns its own data. Creating a workspace does not move
// that data anywhere: it grants co-members read access to schedule rows and
// nothing more. Roles are enforced by RLS in Postgres — the UI hiding a button
// is a courtesy, the database is the boundary.
import { sb, rpc, problem } from './net.js';
import { S, notify, setTeam } from './state.js';

export const ROLES = ['owner', 'admin', 'member', 'viewer'];
export const canManage = role => role === 'owner' || role === 'admin';
export const canWrite = role => role !== 'viewer';

// The code is all it takes to get in, so it must not be predictable.
function makeCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint32Array(6)), n => A[n % A.length]).join('');
}

// The database refuses a change by touching no rows, without an error, so
// each change below looks at what is really there afterwards.
const refused = () => problem('msg.somethingWrong');

// Counts the team changes made here. A read that began before one is out of
// date by the time it answers, and is thrown away.
let changes = 0;
let triedAt = 0, checking = false;

async function readWorkspace() {
  const { data: rows, error } = await sb.from('org_members')
    .select('org_id, role, user_id, joined_at').eq('user_id', S.user.id);
  if (error) throw error;
  const membership = rows?.[0];
  if (!membership) return { org: null, role: null, members: [] };

  const { data: org, error: orgError } = await sb.from('orgs').select('*').eq('id', membership.org_id).maybeSingle();
  // Ignored, a dropped connection looked like belonging to no team at all.
  if (orgError) throw orgError;
  if (!org) return { org: null, role: membership.role, members: [] };
  return { org, role: membership.role, members: await readMembers(org.id) };
}

async function readMembers(orgId) {
  const { data: members, error } = await sb.from('org_members')
    .select('user_id, role, joined_at').eq('org_id', orgId);
  if (error) throw error;
  const ids = (members || []).map(m => m.user_id);
  const { data: profiles, error: profileError } = ids.length
    ? await sb.from('profiles').select('user_id, username, full_name').in('user_id', ids)
    : { data: [] };
  // Names are read again and again now; a hiccup must not blank them.
  const known = id => S.members.find(m => m.user_id === id)?.profile || null;
  return (members || []).map(m => ({
    ...m,
    profile: (profileError ? known(m.user_id) : (profiles || []).find(p => p.user_id === m.user_id)) || null
  })).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role));
}

// Show the team, and keep exactly its members' rows on this device.
function showTeam({ org, role, members }) {
  S.org = org; S.role = role; S.members = members;
  setTeam(members.map(m => m.user_id));
  notify('org');
}

export async function loadWorkspace() {
  triedAt = Date.now();
  const found = await readWorkspace();
  showTeam(found);
  return found.org;
}

// Who is in the team can change on any member's device, so it is looked at
// again now and then. Does nothing if that was under `maxAge` ago. Failing is
// fine: what is on screen stays, and the next call tries again.
export async function refreshWorkspace(maxAge) {
  if (S.guest || !sb || !navigator.onLine || checking || Date.now() - triedAt < maxAge) return;
  checking = true;
  triedAt = Date.now();
  const before = changes;
  try {
    const found = await readWorkspace();
    if (before === changes) showTeam(found);
  } catch (e) { console.warn('[team] not refreshed', e); }
  finally { checking = false; }
}

export async function loadMembers() {
  if (!S.org) { S.members = []; return []; }
  showTeam({ org: S.org, role: S.role, members: await readMembers(S.org.id) });
  return S.members;
}

export async function createWorkspace(name) {
  const { data: org, error } = await sb.from('orgs')
    .insert({ name: name.trim(), join_code: makeCode(), owner_id: S.user.id, kind: 'company' })
    .select().maybeSingle();
  if (error) throw error;
  const { error: memberError } = await sb.from('org_members')
    .insert({ org_id: org.id, user_id: S.user.id, role: 'owner' });
  if (memberError) throw memberError;
  changes++;
  await loadWorkspace();
  return org;
}

export async function joinWorkspace(code) {
  try { await rpc('join_org_by_code', { code: String(code || '').trim().toUpperCase() }); }
  catch (e) { throw e.code === 'P0001' ? problem('team.badCode') : e; }   // raised by the function itself
  changes++;
  const org = await loadWorkspace();
  if (!org) throw problem('team.badCode');
  return org;
}

export async function setRole(userId, role) {
  if (!ROLES.includes(role)) throw new Error('Unknown role');
  if (userId === S.org?.owner_id) throw new Error('The owner’s role cannot change');
  const { error } = await sb.from('org_members')
    .update({ role }).eq('org_id', S.org.id).eq('user_id', userId);
  if (error) throw error;
  changes++;
  await loadMembers();
  if (S.members.find(m => m.user_id === userId)?.role !== role) throw refused();
}

// They know the join code, so it changes too, or they could walk straight back
// in. Returns false if they are out but the old code still works.
export async function removeMember(userId) {
  const { error } = await sb.from('org_members')
    .delete().eq('org_id', S.org.id).eq('user_id', userId);
  if (error) throw error;
  changes++;
  await loadMembers();
  if (S.members.some(m => m.user_id === userId)) throw refused();
  try { await rotateJoinCode(); return true; } catch { return false; }
}

export async function leaveWorkspace() {
  const { error } = await sb.from('org_members')
    .delete().eq('org_id', S.org.id).eq('user_id', S.user.id);
  if (error) throw error;
  changes++;
  // Clearing the screen without looking said "left" to a refused delete, and
  // the team came back at the next launch.
  const found = await readWorkspace();
  showTeam(found);
  if (found.org) throw refused();
}

export async function rotateJoinCode() {
  const code = makeCode();
  const { data, error } = await sb.from('orgs').update({ join_code: code }).eq('id', S.org.id)
    .select('join_code').maybeSingle();
  if (error) throw error;
  if (data?.join_code !== code) throw refused();
  changes++;
  S.org.join_code = code;
  notify('org');
  return code;
}
