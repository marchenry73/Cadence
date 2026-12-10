#!/usr/bin/env node
// Notifications: the task shade must follow the task list, and everything a
// notification says must come from the language packs.
//
// The shade ("today's tasks" pinned in the notification shade) was posted
// only when its Settings switch was turned on, so the first task ticked off
// made it wrong, and it stayed wrong across launches. Its title, its empty
// line, the reminder body and the tone names were English in every language.
//
//   node tools/test-notify.js
//
// Runs the real notify.js against the real store and packs, with a stand-in
// for the Capacitor LocalNotifications plugin and for the web Notification.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const read = f => fs.readFileSync(path.join(JS, f), 'utf8');
const mod = f => pathToFileURL(path.join(JS, f)).href;

globalThis.document = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const store = {};
globalThis.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};

// What the plugin was asked to do.
const scheduled = [], cancelled = [];
const plugin = {
  schedule: o => { scheduled.push(o.notifications[0]); return Promise.resolve(); },
  cancel: o => { cancelled.push(o.notifications[0].id); return Promise.resolve(); }
};
globalThis.window = { Capacitor: { Plugins: { LocalNotifications: plugin } } };

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms));

(async () => {
  let N, t, setLang, EN, S, notify;
  try {
    N = await import(mod('notify.js'));
    ({ t, setLang, EN } = await import(mod('i18n.js')));
    ({ S, notify } = await import(mod('state.js')));
  } catch (e) {
    console.error('Could not import notify.js and its modules: ' + e.message);
    console.error('Notifications are untested. That is a failure, not a skip.');
    process.exit(1);
  }
  await setLang('en');

  // A signed-in user (not a guest: guests never get a shade) whose device
  // has the shade on. Rows go straight into the store, so nothing is queued.
  S.guest = false;
  S.user = { id: 'u1' };
  store['cadence.taskShade'] = '1';
  const task = (id, title, importance = 5, extra = {}) =>
    ({ id, user_id: 'u1', title, importance, urgency: 5, done_at: null, ...extra });
  S.tasks = [
    task('a', 'Low', 1), task('b', 'Top', 10), task('c', 'Mid', 6),
    task('d', 'Four', 4), task('e', 'Three', 5), task('f', 'Two', 7),
    task('g', 'Done already', 9, { done_at: '2026-12-10T10:00:00Z' }),
    task('h', 'Someone else', 9, { user_id: 'u2' })
  ];

  // ------------------------------------------------------------ content
  const c = N.shadeContent(S.tasks.filter(x => x.user_id === 'u1' && !x.done_at));
  check('title counts every open task, not just the five shown', c.title === 'Tasks left: 6', c.title);
  const lines = c.body.split('\n');
  check('body lists five', lines.length === 5, String(lines.length));
  check('in the order Today ranks them (highest first)',
    lines.join('|') === '• Top|• Two|• Mid|• Three|• Four', lines.join('|'));
  check('shadeContent does not reorder the caller\'s array', S.tasks[0].id === 'a');
  check('an empty list says so', N.shadeContent([]).body === EN['shade.empty']
    && N.shadeContent([]).title === 'Tasks left: 0');

  // ------------------------------------------------------------ keeping it current
  const stop = N.startTaskShade(0);
  check('start posts the current list at once', scheduled.length === 1, String(scheduled.length));
  const first = scheduled[0] || {};
  check('as the ongoing notification 9001', first.id === 9001 && first.ongoing === true && first.autoCancel === false);
  check('with only this user\'s open tasks', first.title === 'Tasks left: 6'
    && !first.body.includes('Done already') && !first.body.includes('Someone else'), first.title);

  S.tasks.find(x => x.id === 'b').done_at = '2026-12-10T12:00:00Z';
  notify('save:tasks');
  await tick();
  check('ticking a task off re-posts', scheduled.length === 2, String(scheduled.length));
  check('with the new count and without the done task',
    scheduled[1]?.title === 'Tasks left: 5' && !scheduled[1]?.body.includes('Top'), scheduled[1]?.title);

  notify('save:events');
  notify('sync');
  await tick();
  check('a change that leaves the list as it was does not re-post', scheduled.length === 2, String(scheduled.length));

  for (let i = 0; i < 5; i++) notify('sync');
  S.tasks.push(task('i', 'Fresh', 8));
  notify('save:tasks');
  await tick();
  check('a burst of changes posts once', scheduled.length === 3, String(scheduled.length));
  check('a new task appears', scheduled[2]?.body.includes('Fresh') && scheduled[2]?.title === 'Tasks left: 6');

  await setLang('de');
  notify('prefs');
  await tick();
  check('switching language re-posts in the new language',
    scheduled.length === 4 && scheduled[3].title === t('shade.title', { n: 6 }) && scheduled[3].title !== 'Tasks left: 6',
    scheduled[3]?.title);
  S.tasks.forEach(x => { if (x.user_id === 'u1') x.done_at = x.done_at || '2026-12-10T13:00:00Z'; });
  notify('save:tasks');
  await tick();
  check('an emptied list says so in the user\'s language',
    scheduled[4]?.body === t('shade.empty') && scheduled[4]?.body !== EN['shade.empty'], scheduled[4]?.body);
  await setLang('en');

  // Turned off on this device: nothing is posted, whatever changes.
  store['cadence.taskShade'] = '0';
  const before = scheduled.length;
  S.tasks.push(task('j', 'While off', 5));
  notify('save:tasks');
  await tick();
  check('switched off: changes post nothing', scheduled.length === before);

  // Back on: setShade posts the real list, not an empty one.
  N.setShade(true);
  check('turning it on posts the real list', scheduled.length === before + 1
    && scheduled[before].body.includes('While off') && scheduled[before].title === 'Tasks left: 1',
    scheduled[before]?.title);

  N.clearTaskSummary();
  check('clearing cancels 9001', cancelled.at(-1) === 9001);
  check('after clearing, the same list posts again', N.postTaskSummary() === true);

  S.guest = true;
  check('a guest never gets a shade', N.postTaskSummary([task('k', 'Guest', 5)]) === false);
  S.guest = false;
  stop();
  S.tasks.push(task('l', 'After stop', 5));
  const n = scheduled.length;
  notify('save:tasks');
  await tick();
  check('the stop function unsubscribes', scheduled.length === n);

  // A plugin refusal must not leave the text marked as posted forever.
  plugin.schedule = () => Promise.reject(new Error('refused'));
  N.clearTaskSummary();
  N.postTaskSummary();
  await tick();
  plugin.schedule = o => { scheduled.push(o.notifications[0]); return Promise.resolve(); };
  check('a refused post is retried with the same text', N.postTaskSummary() === true);

  // ------------------------------------------------------------ web
  const shown = [];
  class FakeNotification {
    constructor(title, opts) { this.title = title; this.opts = opts; this.closed = false; shown.push(this); }
    close() { this.closed = true; }
  }
  FakeNotification.permission = 'granted';
  globalThis.window = { Notification: FakeNotification };
  globalThis.Notification = FakeNotification;
  N.clearTaskSummary();
  N.postTaskSummary();
  check('web: posts a tagged, silent notification',
    shown.length === 1 && shown[0].opts.tag === 'cadence-tasks' && shown[0].opts.silent === true);
  check('web: "1 tasks today" is gone', !/tasks today/.test(shown[0]?.title || ''), shown[0]?.title);
  check('web: the same text is not posted twice', N.postTaskSummary() === false && shown.length === 1);
  N.clearTaskSummary();
  check('web: clearing closes it', shown[0].closed === true);
  FakeNotification.permission = 'denied';
  check('web: no permission, no post', N.postTaskSummary() === false);
  globalThis.window = { Capacitor: { Plugins: { LocalNotifications: plugin } } };

  // ------------------------------------------------------------ strings
  const LANGS = fs.readdirSync(path.join(JS, 'lang')).map(f => f.replace(/\.js$/, ''));
  const toneKeys = Object.keys(N.TONES);
  check('every tone has an English name', toneKeys.every(k => typeof EN['tone.' + k] === 'string'),
    toneKeys.filter(k => !EN['tone.' + k]).join(', '));
  check('no tone carries a hardcoded label any more', toneKeys.every(k => !('label' in N.TONES[k])));
  check('toneLabel adds the emoji after the name', N.toneLabel('coin') === 'Coin 🪙' && N.toneLabel('chime') === 'Chime');
  check('toneLabel of an unknown key is empty, not "tone.x"', N.toneLabel('nope') === '');
  for (const code of LANGS) {
    await setLang(code);
    const own = (await import(mod(`lang/${code}.js`))).default;
    const missing = [...toneKeys.map(k => 'tone.' + k), 'remind.startsAt', 'shade.title', 'shade.empty']
      .filter(k => typeof own[k] !== 'string' || !own[k].trim());
    check(`${code}: every notification string is in the pack`, missing.length === 0, missing.join(', '));
    check(`${code}: the reminder keeps its time`, t('remind.startsAt', { time: '9:05' }).includes('9:05')
      && t('remind.startsAt', { time: '9:05' }) !== EN['remind.startsAt'].replace('{time}', '9:05'),
      t('remind.startsAt', { time: '9:05' }));
    check(`${code}: the shade title keeps its count`, t('shade.title', { n: 7 }).includes('7')
      && t('shade.title', { n: 7 }) !== 'Tasks left: 7', t('shade.title', { n: 7 }));
    check(`${code}: "Silent" is translated`, t('tone.none') !== EN['tone.none'], t('tone.none'));
  }
  await setLang('en');

  // ------------------------------------------------------------ what the device can do
  // The Android build ships no LocalNotifications plugin and its WebView has
  // no Notification API: Settings must not offer a prompt or a shade there.
  globalThis.window = { Capacitor: { isNativePlatform: () => true, Plugins: {} } };
  check('Android without the plugin: cannot notify', N.canNotify() === false);
  check('Android without the plugin: no shade', N.shadeSupported() === false);
  globalThis.window = { Notification: function () {} };
  check('a browser with notifications can notify, but has no shade', N.canNotify() === true && N.shadeSupported() === false);
  globalThis.window = { Capacitor: { Plugins: { LocalNotifications: plugin } } };
  check('with the plugin: both', N.canNotify() === true && N.shadeSupported() === true);

  // ------------------------------------------------------------ wiring
  const notifySrc = read('notify.js');
  check('notify.js: no English literals left',
    !/Starts at|tasks today|Nothing left today|label: '/.test(notifySrc));
  check('notify.js: the reminder body goes through t()', /t\('remind\.startsAt'/.test(notifySrc));
  const app = read('app.js');
  check('app.js: a signed-in boot starts the shade watch', /startReminderWatch\(\);\s*\n\s*startTaskShade\(\)/.test(app));
  const settings = read('view.settings.js');
  check('Settings: tone chips use toneLabel()', /toneLabel\(k\)/.test(settings) && !/v\.label/.test(settings));
  check('Settings: the selected tone is aria-pressed', /aria-pressed="\$\{S\.prefs\.tone === k\}"/.test(settings));
  check('Settings: no second, competing post on toggle', !/postTaskSummary/.test(settings));
  check('Settings: "Turn on notifications" only where a prompt exists',
    /notificationsAllowed\(\) \|\| !canNotify\(\) \? ''/.test(settings));
  check('Settings: the shade switch only where the plugin is', /\$\{shadeSupported\(\) \? switchRow\(.*toggleShade/.test(settings)
    && !/isNative\(\)/.test(settings));
  const auth = read('auth.js');
  const signOut = auth.slice(auth.indexOf('export async function signOut'), auth.indexOf('export async function deleteAccount'));
  const del = auth.slice(auth.indexOf('export async function deleteAccount'));
  check('sign-out clears the shade before reloading', signOut.includes('await clearTaskSummary()')
    && signOut.indexOf('clearTaskSummary()') < signOut.indexOf('location.reload'));
  check('account deletion clears it too', del.slice(0, del.indexOf('location.reload')).includes('await clearTaskSummary()'));
  // A static import would load ui.js into auth.js and google.js, which reads
  // matchMedia at load and broke test-gcal-filter the first time round.
  check('auth.js reaches notify.js lazily, not with a top-level import',
    !/^import[^\n]*notify\.js/m.test(auth) && /import\('\.\/notify\.js'\)/.test(auth));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
