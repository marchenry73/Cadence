// Updating: is there something newer than what this person has, and getting it.
// The rules and the state; updatecard.js draws them.
//
// There are three ways to have Cadence, and the page is the same in all three,
// because the Android app is a shell around the live site (capacitor.config.json
// server.url). So CONFIG.version says nothing about the installed app, and an
// old app runs this new page:
//
//   app   an Android app with the AppUpdate plugin (from 2.6.0). It downloads the
//         file, checks it and opens Android's installer. Judged by versionCode,
//         the only number Android itself goes by.
//   link  an older Android app, without the plugin. It gets the download link it
//         always got. Judged by the APK's own versionName, from the App plugin.
//   page  a browser. The page IS what is installed: reload. Never an app file.
//
// version.json is fetched fresh each time. A failed or offline look is not
// remembered: the next one tries again. A successful one is reused for
// RECHECK_MS, so a phone that stays open for days still finds a release.
import { CONFIG } from './config.js';

export const RECHECK_MS = 60 * 60 * 1000;
// The one folder app files are published in. UPDATE_FILES_URL in
// android/app/build.gradle says the same, and the plugin checks it again.
export const DOWNLOADS = 'https://marchenry73.github.io/Cadence/downloads/';
const MAX_BYTES = 200 * 1024 * 1024;   // UpdateRules.MAX_BYTES in the app
const LATER = 'cadence.updateLater';

function parts(v) { return String(v || '0').split('.').map(n => parseInt(n, 10) || 0); }

function isNewer(remote, local) {
  const r = parts(remote), l = parts(local);
  for (let i = 0; i < Math.max(r.length, l.length); i++) {
    const a = r[i] || 0, b = l[i] || 0;
    if (a !== b) return a > b;
  }
  return false;
}

const isCount = n => Number.isSafeInteger(n) && n > 0;
const ourFile = url => typeof url === 'string' && url.startsWith(DOWNLOADS)
  && /^[A-Za-z0-9_-][A-Za-z0-9._-]*\.apk$/.test(url.slice(DOWNLOADS.length));

const plugins = () => {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  return cap?.isNativePlatform?.() ? cap.Plugins || {} : null;
};

async function installed() {
  const native = plugins();
  if (!native) return { how: 'page', version: CONFIG.version };
  if (native.AppUpdate) return { how: 'app', ...await native.AppUpdate.installed() };
  if (native.App?.getInfo) {
    try {
      const info = await native.App.getInfo();
      if (info?.version) return { how: 'link', version: String(info.version) };
    } catch { /* fall back to the page's own version */ }
  }
  return { how: 'link', version: CONFIG.version };
}

// What to offer someone who has `have`, or null. Throws when version.json is
// not one this can go by; that is a failed look, not "nothing new".
function offerFrom(info, have) {
  if (!info?.version) throw new Error('not a release note');   // half-deployed
  const { notes } = info, version = String(info.version);
  if (have.how === 'page') {
    // The app file is released apart from the page, so the page has its own
    // number. The notes are about the app file.
    const page = String(info.page || version);
    return isNewer(page, have.version) ? { how: 'page', version: page, notes: page === version ? notes : '' } : null;
  }
  if (have.how === 'link') {
    return isNewer(version, have.version) ? { how: 'link', version, notes, apkUrl: ourFile(info.apkUrl) ? info.apkUrl : null } : null;
  }
  const { versionCode, size, sha256, apkUrl: url } = info;
  if (!isCount(have.versionCode) || !isCount(versionCode) || !isCount(size) || size > MAX_BYTES
    || !/^[0-9a-f]{64}$/.test(sha256) || !ourFile(url)) throw new Error('not an app file to install');
  return versionCode > have.versionCode ? { how: 'app', version, notes, url, size, sha256, versionCode } : null;
}

// The plugin's error codes, and what to say. Anything else is the network.
const REASONS = {
  damaged: 'upd.errDamaged', 'wrong-file': 'upd.errWrong', installer: 'upd.errInstaller'
};

export function createUpdater({ now = () => Date.now(), storage = globalThis.localStorage } = {}) {
  // phase: idle | checking | downloading | installing. error is a key for t().
  // latest: they asked, and there is nothing newer.
  let state = { phase: 'idle', offer: null, have: null, percent: 0, error: '', latest: false, later: '' };
  try { state.later = storage?.getItem(LATER) || ''; } catch { /* storage blocked: it asks again */ }

  const listeners = new Set();
  const set = change => { state = { ...state, ...change }; listeners.forEach(fn => fn(state)); };

  let checkedAt = null, inFlight = null, asking = false, hearing = false;
  const busy = () => state.phase === 'downloading' || state.phase === 'installing';

  async function look() {
    try {
      const res = await fetch('./version.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('status ' + res.status);
      const info = await res.json(), have = await installed();
      const offer = offerFrom(info, have);
      if (busy()) return state.offer;   // they said yes while this was looking
      checkedAt = now();
      // The file this version came from is of no more use.
      if (!offer && have.how === 'app') plugins().AppUpdate.clear?.()?.catch?.(() => {});
      set({ phase: 'idle', offer, have, error: '', latest: asking && !offer });
    } catch {
      if (!busy()) set({ phase: 'idle', error: asking ? 'upd.errCheck' : state.error });
    } finally {
      inFlight = null;
      asking = false;
    }
    return state.offer;
  }

  // Resolves to the offer, or null. `asked`: the person pressed the button, so
  // look now and answer them whatever happens.
  function check(asked = false) {
    if (busy()) return Promise.resolve(state.offer);
    if (asked) { asking = true; set({ phase: 'checking', error: '', latest: false }); }
    if (inFlight) return inFlight;
    // A clock set back must not stop it from ever looking again.
    const since = checkedAt === null ? Infinity : now() - checkedAt;
    if (!asked && since >= 0 && since < RECHECK_MS) return Promise.resolve(state.offer);
    return inFlight = look();
  }

  // 'app' only: download (or use the file already here), then Android's
  // installer, which asks the person itself.
  async function install() {
    const { offer } = state, phone = plugins()?.AppUpdate;
    if (offer?.how !== 'app' || !phone || state.phase !== 'idle') return;
    set({ phase: 'downloading', percent: 0, error: '' });
    try {
      if (!hearing) {
        hearing = true;
        phone.addListener('progress', p => { if (state.phase === 'downloading') set({ percent: p.percent }); });
      }
      const { url, size, sha256, versionCode } = offer;
      await phone.download({ url, size, sha256, versionCode });
      set({ phase: 'installing' });
      await phone.install();
      // Android has taken over. Saying no there leads back here, to try again.
      set({ phase: 'idle' });
    } catch (e) {
      set({ phase: 'idle', error: REASONS[e?.code] || 'upd.errNet' });
    }
  }

  // Not now. Remembered for this version; the next one asks again.
  function later() {
    if (!state.offer) return;
    set({ later: state.offer.version, error: '' });
    try { storage?.setItem(LATER, state.later); } catch { /* full or blocked: only until the app closes */ }
  }

  return { check, install, later, getState: () => state,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); } };
}

export const updater = createUpdater();
