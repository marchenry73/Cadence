#!/usr/bin/env node
// Updating (www/js/update.js and updatecard.js), called the way the app calls it.
//
// The Android app is a shell around the live site (capacitor.config.json
// server.url), so the JavaScript it runs, CONFIG.version included, is always
// the newest deploy. Comparing version.json with CONFIG.version therefore
// compared the site with itself, and a phone holding an old APK was never told
// a new one existed. The installed app's own version is what has to be compared:
// its versionCode where the AppUpdate plugin is there to say it, its
// versionName (from the App plugin) in the older apps that lack it.
//
// Also covered: a failed or offline check is not remembered as "no update", a
// phone that stays open looks again after a while, the download and its
// failures, "Later", what is on screen, and that the app files, the numbers and
// version.json agree.
//
//   node tools/test-update.js

const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { pathToFileURL } = require('url');

let failed = 0, passed = 0;
const check = (name, ok, extra) => {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || extra === undefined ? '' : `  (${extra})`}`);
};
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const mod = f => pathToFileURL(path.join(root, 'www', 'js', f)).href;

// Just enough page for updatecard.js: two places to draw in.
const host = () => ({ innerHTML: '', contains: () => false, querySelector: () => null });
const nodes = {};
globalThis.document = { documentElement: {}, body: {}, activeElement: null, visibilityState: 'visible',
  heard: {}, addEventListener(e, fn) { this.heard[e] = fn; }, getElementById: () => null,
  querySelector: sel => nodes[sel] || null, querySelectorAll: () => [] };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const mem = {};
globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };

// A scripted network for version.json.
let remote = { version: '2.6.0', apkUrl: 'https://example.invalid/cadence-latest.apk' };
let offline = false, status = 200, fetches = 0;
globalThis.fetch = async (url, init) => {
  fetches++;
  if (!String(url).endsWith('version.json')) throw new Error('unexpected fetch ' + url);
  if (init?.cache !== 'no-store') throw new Error('version.json must not come from a cache');
  if (offline) throw new TypeError('Failed to fetch');
  return { ok: status >= 200 && status < 300, status, json: async () => remote };
};

const native = (version, { fails = false } = {}) => {
  globalThis.window = { Capacitor: {
    isNativePlatform: () => true,
    Plugins: { App: { getInfo: async () => { if (fails) throw new Error('no plugin'); return { version, build: '6' }; } } }
  } };
};
const web = () => { globalThis.window = {}; };

const SHA = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const FOLDER = 'https://marchenry73.github.io/Cadence/downloads/';
const NOTE = { version: '2.7.0', build: '2027-01-10', notes: 'Something new', apkUrl: FOLDER + 'cadence-latest.apk',
  versionCode: 8, size: 22099340, sha256: SHA, page: '2.7.0' };
const refuse = code => Promise.reject(Object.assign(new Error(code), { code }));

// A phone with the plugin, on version code 7.
function phone(over = {}) {
  native('2.6.0');
  const calls = [], p = { calls, progress: null };
  window.Capacitor.Plugins.AppUpdate = {
    installed: async () => ({ version: '2.6.0', versionCode: 7 }),
    download: async file => { calls.push('download'); p.file = file; },
    install: async () => { calls.push('install'); },
    clear: async () => { calls.push('clear'); },
    addListener: (event, fn) => { calls.push('listen ' + event); p.progress = fn; },
    ...over
  };
  return p;
}

(async () => {
  const { CONFIG } = await import(mod('config.js'));
  const upd = await import(mod('update.js'));
  const checker = opts => { const u = upd.createUpdater(opts); return () => u.check(); };
  const fresh = () => checker();

  // ------------------------------------------------ the phone with an old APK
  // The site has been deployed with the new version everywhere, so CONFIG
  // matches version.json, as it does in the APK's WebView after a deploy.
  remote = { version: CONFIG.version, apkUrl: 'https://example.invalid/a.apk' };
  native('2.4.0');
  let info = await fresh()();
  check('an APK older than the site is offered the update', info && info.version === CONFIG.version, JSON.stringify(info));
  check('...but not a file from another address', info.apkUrl === null, info.apkUrl);

  native(CONFIG.version);
  info = await fresh()();
  check('an APK that is current is not', info === null, JSON.stringify(info));

  native('9.0.0');
  info = await fresh()();
  check('nor one newer than the manifest (a test build)', info === null, JSON.stringify(info));

  // No App plugin answer: fall back to the page's own version, never throw.
  native('ignored', { fails: true });
  info = await fresh()();
  check('a plugin that fails falls back to the page version', info === null, JSON.stringify(info));

  // ------------------------------------------------ the website
  web();
  remote = { version: CONFIG.version };
  info = await fresh()();
  check('on the web the site is current by definition', info === null, JSON.stringify(info));
  remote = { version: '99.0.0' };
  info = await fresh()();
  check('on the web a newer manifest is still reported', info && info.version === '99.0.0', JSON.stringify(info));
  remote = { ...NOTE, version: '99.0.0', page: CONFIG.version };
  info = await fresh()();
  check('...but not a newer app file on the same page', info === null, JSON.stringify(info));
  remote = { ...NOTE, version: '2.5.0', page: '99.0.0' };
  info = await fresh()();
  check('...and a newer page is offered without the app file or its notes', info?.how === 'page' && !JSON.stringify(info).includes('.apk') && !info.notes, JSON.stringify(info));

  // ------------------------------------------------ failures are not remembered
  native('2.4.0');
  remote = { version: '2.6.0', apkUrl: 'x' };
  let t = 1_000_000;
  let run = checker({ now: () => t });
  offline = true;
  info = await run();
  check('offline the check says nothing', info === null);
  offline = false;
  info = await run();
  check('...and the next look, online, finds the update', info && info.version === '2.6.0', JSON.stringify(info));

  run = checker({ now: () => t });
  status = 503;
  info = await run();
  check('a server error says nothing', info === null);
  status = 200;
  info = await run();
  check('...and is retried next time, not taken as "no update"', info && info.version === '2.6.0', JSON.stringify(info));

  run = checker({ now: () => t });
  remote = 'not json';
  info = await run();
  check('a broken manifest says nothing', info === null);
  remote = { version: '2.6.0', apkUrl: 'x' };
  info = await run();
  check('...and is retried too', info && info.version === '2.6.0');

  // ------------------------------------------------ a phone that stays open
  run = checker({ now: () => t });
  remote = { version: '2.4.0' };            // nothing new yet
  info = await run();
  check('no update at first', info === null);
  remote = { version: '2.7.0', apkUrl: 'x' }; // released while the app is open
  fetches = 0;
  t += 10 * 60 * 1000;
  info = await run();
  check('opening Settings again soon after does not refetch', info === null && fetches === 0, `fetches ${fetches}`);
  t += upd.RECHECK_MS;
  info = await run();
  check('a few hours later it looks again and finds the new build', info && info.version === '2.7.0', JSON.stringify(info));
  t -= 40 * 24 * 3600 * 1000;
  fetches = 0;
  await run();
  check('a clock set back does not stop it from looking', fetches === 1, `fetches ${fetches}`);

  // Two screens asking at once share one request.
  run = checker({ now: () => t });
  fetches = 0;
  const [a, b] = await Promise.all([run(), run()]);
  check('two calls at once make one request', fetches === 1 && a === b, `fetches ${fetches}`);

  // ------------------------------------------------ an app that can update itself
  remote = NOTE;
  let p = phone(), u = upd.createUpdater();
  info = await u.check();
  check('with the plugin a higher version code is offered', info?.how === 'app' && info.version === '2.7.0', JSON.stringify(info));
  check('...and nothing is downloaded unasked', !p.calls.includes('download'), p.calls.join());
  for (const [versionCode, what] of [[7, 'the same'], [6, 'an older']]) {
    remote = { ...NOTE, versionCode };
    p = phone(); u = upd.createUpdater();
    info = await u.check(true);
    check(`${what} version code is not, whatever the version is called`, info === null && u.getState().latest, JSON.stringify(info));
    check('...and the file it came from is thrown away', p.calls.join() === 'clear', p.calls.join());
  }
  for (const [what, bad] of Object.entries({
    'another site': { apkUrl: 'https://example.invalid/Cadence/downloads/cadence-latest.apk' },
    'a lookalike site': { apkUrl: 'https://marchenry73.github.io.example.invalid/Cadence/downloads/a.apk' },
    'plain http': { apkUrl: NOTE.apkUrl.replace('https', 'http') },
    'another folder': { apkUrl: FOLDER + '../../Other/a.apk' },
    'a hidden folder': { apkUrl: FOLDER + '%2e%2e/a.apk' },
    'a file that is not an app': { apkUrl: FOLDER + 'a.html' },
    'no checksum': { sha256: undefined }, 'half a checksum': { sha256: SHA.slice(1) },
    'no size': { size: undefined }, 'a size far too big': { size: 1e10 }, 'a version code in words': { versionCode: '8' }
  })) {
    remote = { ...NOTE, ...bad };
    phone(); u = upd.createUpdater();
    info = await u.check(true);
    check(`a note with ${what} is not offered, nor called "newest"`, info === null && !u.getState().latest && u.getState().error === 'upd.errCheck', JSON.stringify(u.getState()));
  }

  remote = NOTE;
  let done;
  p = phone({ download: () => new Promise(r => { done = r; }) }); u = upd.createUpdater();
  await u.check();
  const first = u.install(), second = u.install();   // a double tap
  p.progress({ percent: 40 });
  check('the download shows how far it is', u.getState().phase === 'downloading' && u.getState().percent === 40, JSON.stringify(u.getState()));
  fetches = 0;
  await u.check(true);
  check('...and is not disturbed by coming back to the app', fetches === 0 && u.getState().phase === 'downloading');
  done(); await Promise.all([first, second]);
  check('...then opens the installer once', p.calls.filter(c => c === 'install').length === 1, p.calls.join());
  check('saying no to Android leaves the offer standing', u.getState().phase === 'idle' && u.getState().offer?.version === '2.7.0');

  p = phone(); u = upd.createUpdater();
  await u.check(); await u.install(); await u.install();
  check('the plugin gets exactly what was published', JSON.stringify(p.file) === JSON.stringify({ url: NOTE.apkUrl, size: NOTE.size, sha256: SHA, versionCode: 8 }), JSON.stringify(p.file));
  check('...and is listened to once, however often they try', p.calls.filter(c => c.startsWith('listen')).length === 1, p.calls.join());

  // A look that was already on its way when they pressed Update.
  let answer;
  const plain = globalThis.fetch;
  p = phone({ download: () => new Promise(r => { done = r; }) });
  u = upd.createUpdater({ now: () => t });
  await u.check(); t += upd.RECHECK_MS;
  globalThis.fetch = () => new Promise(r => { answer = r; });
  const late = u.check(), going = u.install();
  answer({ ok: true, json: async () => NOTE }); await late;
  check('a look that ends during the download does not stop it', u.getState().phase === 'downloading', u.getState().phase);
  globalThis.fetch = plain; done(); await going;

  for (const [code, key] of [['damaged', 'upd.errDamaged'], ['wrong-file', 'upd.errWrong'], ['network', 'upd.errNet'], [undefined, 'upd.errNet']]) {
    p = phone({ download: () => refuse(code) }); u = upd.createUpdater();
    await u.check(); await u.install();
    check(`a download refused as ${code} is said, and never installed`, u.getState().error === key && u.getState().phase === 'idle' && !p.calls.includes('install'), JSON.stringify(u.getState()));
  }
  phone({ install: () => refuse('installer') }); u = upd.createUpdater();
  await u.check(); await u.install();
  check('an installer that does not open is said too', u.getState().error === 'upd.errInstaller');

  offline = true;
  phone(); u = upd.createUpdater();
  await u.check();
  check('no signal: quiet when nobody asked', u.getState().error === '');
  await u.check(true);
  check('...and answered when they did, not with "newest version"', u.getState().error === 'upd.errCheck' && !u.getState().latest);
  offline = false;

  // ------------------------------------------------ Later
  delete mem['cadence.updateLater'];
  phone(); u = upd.createUpdater();
  await u.check(); u.later();
  check('"Later" is remembered after a restart', upd.createUpdater().getState().later === '2.7.0');
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  u = upd.createUpdater({ storage: blocked });
  await u.check(); u.later();
  check('blocked storage does not stop it', u.getState().offer && u.getState().later === '2.7.0');
  delete mem['cadence.updateLater'];

  // ------------------------------------------------ on screen
  const { S } = await import(mod('state.js'));
  const { EN, setLang, LANGS } = await import(mod('i18n.js'));
  const ui = await import(mod('ui.js'));
  const card = await import(mod('updatecard.js'));
  const banner = nodes['#updateBanner'] = host();
  const settle = () => new Promise(r => setTimeout(r, 20));
  const press = act => ui.runAction(act, { dataset: {} });
  S.route = 'today';
  p = phone(); remote = NOTE;
  card.startUpdateWatch(); await settle();
  check('opening the app asks, on whatever screen', banner.innerHTML.includes('v2.7.0') && banner.innerHTML.includes('Update (22 MB)') && banner.innerHTML.includes('Something new'), banner.innerHTML);
  nodes['#updateRow'] = host(); S.route = 'settings'; card.paintUpdate();
  const row = nodes['#updateRow'];
  check('in Settings the card says it, not both', row.innerHTML.includes('updGo') && row.innerHTML.includes('You have v2.6.0') && banner.innerHTML === '', banner.innerHTML);
  S.route = 'today'; card.paintUpdate();
  press('updLater');
  check('"Later" takes the banner away', banner.innerHTML === '', banner.innerHTML);
  check('...and Settings still offers it', row.innerHTML.includes('updGo') && !row.innerHTML.includes('updLater'));
  const RealNow = Date.now;
  Date.now = () => RealNow() + upd.RECHECK_MS;
  remote = { ...NOTE, version: '2.8.0', versionCode: 9 };
  document.heard.visibilitychange(); await settle();
  check('coming back later, the next version asks again', banner.innerHTML.includes('v2.8.0'), banner.innerHTML);
  press('updGo'); await settle();
  check('Update downloads and opens the installer', p.calls.join().endsWith('download,install'), p.calls.join());

  // The same page in an app from before the plugin.
  native('2.5.0');
  let shared = null;
  window.Capacitor.Plugins.Share = { share: async x => { shared = x; throw new Error('Share canceled'); } };
  Date.now = () => RealNow() + 3 * upd.RECHECK_MS;
  document.heard.visibilitychange(); await settle();
  check('an old app without the plugin gets the download link', banner.innerHTML.includes('Download v2.8.0'), banner.innerHTML);
  press('updGo'); await settle();
  check('...which goes to a real browser', shared?.url === NOTE.apkUrl, JSON.stringify(shared));
  remote = { ...remote, version: '2.9.0', apkUrl: 'https://example.invalid/a.apk' };
  Date.now = () => RealNow() + 5 * upd.RECHECK_MS;
  document.heard.visibilitychange(); await settle();
  check('...and no button at all when there is nothing safe behind it', banner.innerHTML.includes('v2.9.0') && !banner.innerHTML.includes('updGo'), banner.innerHTML);

  web();
  let reloads = 0;
  globalThis.location = { reload: () => { reloads++; } };
  remote = { ...NOTE, version: '2.5.0', page: '99.0.0' };
  Date.now = () => RealNow() + 7 * upd.RECHECK_MS;
  document.heard.visibilitychange(); await settle();
  check('a browser is offered a reload, never an app file', banner.innerHTML.includes('>Reload<') && !/apk|MB|Download/i.test(banner.innerHTML), banner.innerHTML);
  press('updGo');
  check('...and the button reloads', reloads === 1);
  S.guest = true; card.paintUpdate();
  check('a guest is told first that nothing is kept', banner.innerHTML.includes(EN['guest.bannerBody'].slice(0, 30)), banner.innerHTML);
  S.guest = false;
  remote = { ...remote, page: CONFIG.version };
  Date.now = () => RealNow() + 9 * upd.RECHECK_MS;
  document.heard.visibilitychange(); await settle();
  check('nothing newer: no banner, and Settings can look again', banner.innerHTML === '' && row.innerHTML.includes('updCheck'), row.innerHTML);
  press('updCheck'); await settle();
  check('...and says so when asked', row.innerHTML.includes(EN['upd.latest']), row.innerHTML);
  offline = true; press('updCheck'); await settle();
  check('...or that there is no signal', row.innerHTML.includes(EN['upd.errCheck']), row.innerHTML);
  offline = false; Date.now = RealNow;

  const keys = Object.keys(EN).filter(k => k.startsWith('upd.'));
  for (const { code } of LANGS.filter(l => l.code !== 'en')) {
    await setLang(code);
    const pack = (await import(mod(`lang/${code}.js`))).default;
    const same = keys.filter(k => !pack[k] || pack[k] === EN[k]), slots = keys.filter(k => String(pack[k]).match(/\{\w\}/g)?.join() !== EN[k].match(/\{\w\}/g)?.join());
    check(`${code}: every word of it is translated, with its figures`, !same.length && !slots.length, [...same, ...slots].join());
  }

  // ------------------------------------------------ the numbers agree
  // The check trusts what the installed app says, so a release whose build.gradle
  // was not bumped would offer itself forever after installing (the owner
  // reported exactly that once). The page and the app file are released apart:
  // between building and releasing, version.json still names the old file.
  const manifest = JSON.parse(read('www/version.json'));
  const gradle = read('android/app/build.gradle');
  const versionName = (gradle.match(/versionName\s+"([^"]+)"/) || [])[1];
  const versionCode = Number((gradle.match(/versionCode\s+(\d+)/) || [])[1]);
  check('version.json names the page it is deployed with', manifest.page === CONFIG.version, `${manifest.page} vs ${CONFIG.version}`);
  check('the APK versionName in build.gradle matches CONFIG.version', versionName === CONFIG.version, `${versionName} vs ${CONFIG.version}`);
  check('version.json is this version, or an earlier one with a lower code', manifest.version === versionName
    ? manifest.versionCode === versionCode : manifest.versionCode < versionCode, `${manifest.version} ${manifest.versionCode} vs ${versionName} ${versionCode}`);
  const apk = fs.readFileSync(path.join(root, 'www', 'downloads', 'cadence-latest.apk'));
  check('version.json describes the file that is there', manifest.size === apk.length
    && manifest.sha256 === createHash('sha256').update(apk).digest('hex') && manifest.apkUrl === FOLDER + 'cadence-latest.apk');
  check('...in the fields older phones read', ['version', 'build', 'notes', 'apkUrl'].every(k => typeof manifest[k] === 'string' && manifest[k]));

  // ------------------------------------------------ the release tool
  const tool = require('./release-note.js');
  const app = tool.readBadging("package: name='com.yourname.kingdomos' versionCode='8' versionName='2.7.0' platformBuildVersionName='14'\n");
  const made = tool.releaseNote(app, Buffer.from('abc'), { notes: NOTE.notes, build: NOTE.build, page: '2.7.0' });
  check('the release tool writes a note the app accepts', JSON.stringify(made) === JSON.stringify({ ...NOTE, size: 3 }), JSON.stringify(made));
  const ok = { source: '2.7.0', published: { versionCode: 7 }, cert: 'a', oldCert: 'a' };
  check('...for a newer file signed with the same key', tool.refusal(app, ok) === '', tool.refusal(app, ok));
  for (const [what, no] of Object.entries({
    'an old build': { source: '2.8.0' }, 'a version code phones already have': { published: { versionCode: 8 } },
    'another key': { cert: 'b' }, 'a key it could not read': { cert: null }
  })) check(`...and refuses ${what}`, tool.refusal(app, { ...ok, ...no }) !== '');
  check('...and another app', tool.refusal({ ...app, name: 'com.other' }, ok) !== '' && tool.refusal(null, ok) !== '');
  check('the key is read from what apksigner prints', tool.readCert(`Signer #1 certificate SHA-256 digest: ${SHA}\n`) === SHA && tool.readCert('') === null);

  // ------------------------------------------------ the Android side is plugged in
  const java = f => read(`android/app/src/main/java/com/yourname/kingdomos/${f}.java`);
  const xml = read('android/app/src/main/AndroidManifest.xml').replace(/<!--[\s\S]*?-->/g, '');
  check('the app may open the installer', /<uses-permission\s+android:name="android\.permission\.REQUEST_INSTALL_PACKAGES"\s*\/>/.test(xml));
  check('...and the plugin is registered before the bridge is built', /registerPlugin\(AppUpdatePlugin\.class\);\s+super\.onCreate/.test(java('MainActivity')));
  check('...under the name the page looks for, with every method it calls', /@CapacitorPlugin\(name = "AppUpdate"\)/.test(java('AppUpdatePlugin'))
    && ['installed', 'download', 'install', 'clear'].every(m => new RegExp(`@PluginMethod\\s+public void ${m}\\(`).test(java('AppUpdatePlugin'))));
  check('...the download names no phone and carries no cookies', /setRequestProperty\("User-Agent", "app-update"\)/.test(java('AppUpdatePlugin'))
    && /try \(NoCookies none = new NoCookies\(\)\) \{\s+fetchBare\(/.test(java('AppUpdatePlugin')) && /extends CookieHandler implements AutoCloseable/.test(java('NoCookies')));
  check('...the page and the app allow the same folder', upd.DOWNLOADS === FOLDER && gradle.includes(`'UPDATE_FILES_URL', '"${FOLDER}"'`) && /buildConfig\s+true/.test(gradle));
  check('...and the installer may read the cache folder', /<cache-path[^>]*path="\."/.test(read('android/app/src/main/res/xml/file_paths.xml')));

  check('Settings draws the card and looks when it opens', /id="updateRow"/.test(read('www/js/view.settings.js')) && /updater\.check\(\)/.test(read('www/js/view.settings.js')));
  const appJs = read('www/js/app.js');
  check('app.js starts looking before anyone signs in', /startUpdateWatch\(\);[\s\S]*await currentSession\(\)/.test(appJs)
    && (appJs.match(/id="updateBanner"/g) || []).length === 2);

  console.log(`\n${passed}/${passed + failed} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
