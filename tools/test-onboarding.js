#!/usr/bin/env node
// First run is decided by the account's own prefs, never by the defaults.
//
// On a new device, or after signing out (which clears the cache), S.prefs are
// the defaults until the first sync brings the account's row, and the default
// says onboarded: false for everyone. If that sync failed, the first-run sheet
// opened anyway, and it cannot be dismissed: both ways out save prefs. That
// stamped the defaults (language, theme, focus hours, nickname, ideal self)
// with a newer time than the real row, so the next sync ignored the real row
// and uploaded the defaults over it, and four starter categories were added
// next to the account's own.
//
//   node tools/test-onboarding.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const WWW = path.join(__dirname, '..', 'www', 'js');
const mod = f => import(pathToFileURL(path.join(WWW, f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

const plain = () => ({ classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, dataset: {},
  setAttribute() {}, removeAttribute() {}, getAttribute: () => null, addEventListener() {}, focus() {}, contains: () => false,
  querySelector: () => null, querySelectorAll: () => [], innerHTML: '', textContent: '', className: '', inert: false, isConnected: true });
const sheet = { ...plain(), html: '' };
Object.defineProperty(sheet, 'innerHTML', { get: () => sheet.html, set(v) { sheet.html = v; } });
const nodes = { '#sheet': sheet, '#sheet2': plain(), '#scrim': plain(), '#toast': { ...plain(), querySelector: plain } };
globalThis.document = { documentElement: plain(), body: plain(), activeElement: null, addEventListener() {},
  querySelector: s => nodes[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: plain };
globalThis.window = { addEventListener() {}, cadenceRerender() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = f => f();

(async () => {
  const { setLang, t } = await mod('i18n.js');
  const { S, mine } = await mod('state.js');
  const { runAction } = await mod('ui.js');
  const { maybeShowOnboarding } = await mod('onboarding.js');
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, haptics: false, onboarded: false };
  S.categories = []; S.goals = [];
  const firstRunOpen = () => sheet.html.includes(t('onb.pick'));

  // A launch whose first sync failed: nothing is known about this account yet.
  sheet.html = '';
  maybeShowOnboarding({ prefsKnown: false });
  check('first run waits while the account\'s prefs are unknown', !firstRunOpen());
  check('...so no starter categories are made', mine('categories').length === 0);
  check('...and nothing is saved as onboarded', S.prefs.onboarded === false);

  // The sync came through and this really is a new account.
  maybeShowOnboarding({ prefsKnown: true });
  check('once they are known, a new account gets first run', firstRunOpen());
  runAction('skipOnboarding', { ...plain(), dataset: { first: '1' } });
  check('skipping it marks the account onboarded', S.prefs.onboarded === true);
  check('...and gives it the starter categories', mine('categories').length === 4, String(mine('categories').length));
  sheet.html = '';
  maybeShowOnboarding({ prefsKnown: true });
  check('an onboarded account never sees it again', !firstRunOpen());

  // A guest has no account to wait for.
  S.prefs.onboarded = false;
  maybeShowOnboarding();
  check('a guest still gets first run', firstRunOpen());

  // ---- wiring: app.js cannot be imported off a browser, so read it.
  const app = fs.readFileSync(path.join(WWW, 'app.js'), 'utf8');
  check('a signed-in launch says whether the prefs are known',
    /maybeShowOnboarding\(\{\s*prefsKnown:/.test(app));
  check('...known means synced this launch, or a prefs row from this account\'s cache',
    /prefsKnown:\s*rowsSynced\s*\|\|\s*!!S\.prefs\.updated_at/.test(app));
  check('...and a later successful sync offers first run again',
    /else rowsSynced = true;[\s\S]{0,600}if \(rowsSynced && firstRunOwed[^\n]{0,120}offerFirstRun\(\)/.test(app));
  check('...after the account\'s language is applied, so the sheet is in it',
    (() => {
      const lang = app.search(/await setLang\(S\.prefs\.lang\);\s*window\.cadenceRelocalise\(\);/);
      return lang > 0 && app.indexOf('if (rowsSynced && firstRunOwed') > lang;
    })());

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
