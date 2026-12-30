// Whose data is on this device.
//
// IndexedDB holds one account's cached rows at a time, and `meta.owner` says
// whose. Nothing used to: a session that ended by itself (expired, revoked)
// left its cache behind, and whoever signed in next opened it.
//
// Unsent work is kept apart from the cache, because signing out must not
// destroy it. The outbox stays where it is, since every entry carries its
// account and net.js only sends the signed-in one's. The small queues in
// `meta` carry no account, so they are parked under the account's id when it
// leaves and put back when it returns.
import { idb, metaGet, metaSet } from './idb.js';

const CARRY = ['rejected', 'imageDeletes', 'google.pendingDeletes', 'google.movedHere'];
const PARKED = 'parked:';

// The focus timer (timer.js) keeps its state in localStorage. It is the
// account's too, and goes when the account leaves the device.
export const TIMER_KEY = 'cadence.timer';

// Queue entries written before `uid` existed fall back to the row's own user.
export const opOwner = op => op.uid || op.row?.user_id || null;

// Clear everything cached here. With a uid, that account's small queues are
// kept for when it comes back.
export async function releaseDevice(uid) {
  // First, so a storage failure below cannot leave a timer for the next account.
  try { localStorage.removeItem(TIMER_KEY); } catch { /* storage off */ }
  if (uid) {
    const held = (await metaGet(PARKED + uid, null)) || {};
    for (const key of CARRY) {
      const list = await metaGet(key, []);
      if (Array.isArray(list) && list.length) held[key] = [...(held[key] || []), ...list];
    }
    if (Object.keys(held).length) await idb.set('meta', PARKED + uid, held);
  }
  await idb.clear('cache');
  for (const key of await idb.keys('meta')) {
    if (!String(key).startsWith(PARKED)) await idb.del('meta', key);
  }
}

// Make the cache safe for `uid` to read. Resolves to:
//   'same'    the cache is this account's
//   'fresh'   it was someone else's, or nobody's, and is now empty
//   'failed'  storage did not answer: do not read the cache at all
export async function claimDevice(uid) {
  if (!uid) return 'failed';
  try {
    const owner = await idb.get('meta', 'owner');
    if (owner === uid) return 'same';
    // No owner recorded: a device last used before this existed. The cached
    // prefs row carries its account, so it can still be recognised.
    const was = owner || (await idb.get('cache', 'prefs'))?.user_id || null;
    if (was === uid) { await metaSet('owner', uid); return 'same'; }
    await releaseDevice(was);
    const held = await idb.get('meta', PARKED + uid);
    for (const key of Object.keys(held || {})) await idb.set('meta', key, held[key]);
    await idb.del('meta', PARKED + uid);
    await idb.set('meta', 'owner', uid);
    return 'fresh';
  } catch { return 'failed'; }
}

// The account itself is gone, so its unsent work has nowhere to go either.
// Anyone else's stays.
export async function eraseAccount(uid) {
  for (const op of await idb.all('outbox')) {
    if (!opOwner(op) || opOwner(op) === uid) await idb.delKey('outbox', op.seq);
  }
  await releaseDevice(null);
  await idb.del('meta', PARKED + uid);
}
