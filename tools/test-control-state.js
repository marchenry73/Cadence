#!/usr/bin/env node
// Every on/off and pick-one control must say its state to a screen reader.
//
// Settings switches, segmented controls (theme, density, week start, reminder
// lead, calendar mode, goal horizon, task filter, block scope, ideal-week
// part, support kind), the Today day strip, onboarding interests and the
// category colour swatches all showed their state only through the `.on`
// class. A screen reader read "Dark, button" whether Dark was the theme or
// not, and "Show me on the leaderboard, button" with no hint it was on.
// The bottom tabs set aria-current once, when the shell was drawn, so the
// first screen stayed "current page" wherever the user went.
//
//   node tools/test-control-state.js
//
// Three layers, so none of them can quietly pass on its own:
//   1. the helpers in ui.js, on stand-in nodes;
//   2. the real Settings render() and the real actions (prefToggle,
//      toggleInterest), called the way the app calls them;
//   3. a scan of every view for a button whose class turns `on` with no
//      aria state next to it, which is how the next one would slip in.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const read = f => fs.readFileSync(path.join(JS, f), 'utf8');
const mod = f => pathToFileURL(path.join(JS, f)).href;

globalThis.document = { documentElement: {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const mem = {};
globalThis.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; }
};
globalThis.window = { cadenceRerender() {}, cadenceApplyAccent() {} };

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

// Enough of an element for the helpers: attributes, a class list, children.
function el(role = null) {
  const attrs = role ? { role } : {};
  const classes = new Set();
  const node = {
    attrs, children: [], parentNode: null, dataset: {},
    getAttribute: k => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = String(v); },
    classList: {
      toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); },
      contains: c => classes.has(c),
      add: c => classes.add(c), remove: c => classes.delete(c)
    },
    querySelectorAll: () => node.children,
    querySelector: () => node.children[0] || null
  };
  return node;
}
function group(n, role = null) {
  const parent = el();
  for (let i = 0; i < n; i++) { const c = el(role); c.parentNode = parent; parent.children.push(c); }
  return parent;
}

(async () => {
  let ui, S, settings;
  try {
    ui = await import(mod('ui.js'));
    ({ S } = await import(mod('state.js')));
    settings = (await import(mod('view.settings.js'))).default;
    await import(mod('onboarding.js'));   // registers toggleInterest
  } catch (e) {
    console.error('Could not import ui.js / view.settings.js: ' + e.message);
    console.error('Control state is untested. That is a failure, not a skip.');
    process.exit(1);
  }
  const { setOn, pickOne, switchRow, setSwitch, segmented, runAction } = ui;

  // ---- 1. helpers
  const b = el();
  setOn(b, true);
  check('setOn: plain button gets aria-pressed="true"', b.attrs['aria-pressed'] === 'true' && b.classList.contains('on'));
  setOn(b, false);
  check('setOn: and "false" with the class gone', b.attrs['aria-pressed'] === 'false' && !b.classList.contains('on'));
  const r = el('radio'); setOn(r, true);
  check('setOn: role=radio uses aria-checked, not aria-pressed', r.attrs['aria-checked'] === 'true' && !('aria-pressed' in r.attrs));

  const g = group(3);
  pickOne(g.children[1], '.seg-item');
  check('pickOne: only the tapped one is pressed',
    g.children.map(c => c.attrs['aria-pressed']).join() === 'false,true,false');
  check('pickOne: class follows aria', g.children.map(c => c.classList.contains('on')).join() === 'false,true,false');
  pickOne(g.children[2], '.seg-item');
  check('pickOne: moving the choice un-presses the old one',
    g.children.map(c => c.attrs['aria-pressed']).join() === 'false,false,true');

  const onRow = switchRow('Label', true, 'data-act="x"');
  check('switchRow: role="switch" on the row', /<button[^>]*role="switch"/.test(onRow));
  check('switchRow: aria-checked="true" when on', /aria-checked="true"/.test(onRow));
  check('switchRow: the drawn switch is hidden from the reader', /class="switch on" aria-hidden="true"/.test(onRow));
  check('switchRow: aria-checked="false" when off', /aria-checked="false"/.test(switchRow('L', false, '')));
  check('switchRow: undefined reads as off, not "undefined"', /aria-checked="false"/.test(switchRow('L', undefined, '')));
  check('switchRow: hint is part of the row', /Hint text/.test(switchRow('L', 0, '', 'Hint text')));

  const row = el(); const drawn = el(); row.children.push(drawn);
  setSwitch(row, true);
  check('setSwitch: row aria-checked and drawn switch move together',
    row.attrs['aria-checked'] === 'true' && drawn.classList.contains('on'));
  setSwitch(row, false);
  check('setSwitch: and back off', row.attrs['aria-checked'] === 'false' && !drawn.classList.contains('on'));

  const seg = segmented('k', [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], 'b');
  check('segmented(): the chosen option is pressed', /data-value="b"/.test(seg) && (seg.match(/aria-pressed="true"/g) || []).length === 1);

  // ---- 2. the real Settings screen and actions
  S.guest = false;
  S.user = { id: 'u1', email: 'x@example.com' };
  Object.assign(S.prefs, { clock24: true, reminders: false, haptics: true, theme: 'dark', density: 'compact', remind_lead: 10, leaderboard_opt_in: null });
  let html = '';
  try { html = settings.render(); } catch (e) { check('Settings render() runs', false, e.message); }
  const btn = name => (html.match(new RegExp(`<button[^>]*data-name="${name}"[^>]*>`)) || [''])[0];
  check('Settings: 24-hour clock is a switch, checked', /role="switch"/.test(btn('clock24')) && /aria-checked="true"/.test(btn('clock24')));
  check('Settings: reminders off reads unchecked', /aria-checked="false"/.test(btn('reminders')));
  check('Settings: leaderboard (unset = opted in) reads checked', /aria-checked="true"/.test(btn('leaderboard_opt_in')));
  const segBtn = (name, v) => (html.match(new RegExp(`<button[^>]*aria-pressed="(true|false)"[^>]*data-name="${name}" data-value="${v}"`)) || [])[1];
  check('Settings: theme Dark pressed, Light not', segBtn('theme', 'dark') === 'true' && segBtn('theme', 'light') === 'false');
  check('Settings: density Compact pressed', segBtn('density', 'compact') === 'true');
  check('Settings: lead 10 min pressed, 5 not', segBtn('remind_lead', '10') === 'true' && segBtn('remind_lead', '5') === 'false');
  check('Settings: no switch is drawn outside a role="switch" row',
    (html.match(/class="switch/g) || []).length === (html.match(/role="switch"/g) || []).length && /role="switch"/.test(html));

  // prefToggle flips what is SHOWN. With the pref null, the switch shows on;
  // the old !S.prefs[name] saved true and the tap did nothing.
  // runAction(name, node) is how the click delegation calls a handler: the
  // data comes from node.dataset.
  const lb = el(); lb.attrs['aria-checked'] = 'true'; lb.dataset = { name: 'leaderboard_opt_in' };
  runAction('prefToggle', lb);
  check('prefToggle: tapping an on switch turns it off, even from null', S.prefs.leaderboard_opt_in === false,
    String(S.prefs.leaderboard_opt_in));
  lb.attrs['aria-checked'] = 'false';
  runAction('prefToggle', lb);
  check('prefToggle: and an off switch turns on', S.prefs.leaderboard_opt_in === true);

  const chip = el(); chip.dataset = { k: 'health' };
  runAction('toggleInterest', chip);
  check('onboarding interest: pressed after a tap', chip.attrs['aria-pressed'] === 'true' && chip.classList.contains('on'));
  runAction('toggleInterest', chip);
  check('onboarding interest: un-pressed after a second', chip.attrs['aria-pressed'] === 'false' && !chip.classList.contains('on'));

  // ---- 3. no stateful button without aria state, in any view
  // A button tag whose class gains ' on' from an expression must carry
  // aria-pressed, aria-checked or aria-current. The tag ends at the first '>'
  // that is not part of '=>'.
  const files = fs.readdirSync(JS).filter(f => f.endsWith('.js'));
  let considered = 0;
  const offenders = [];
  for (const f of files) {
    const src = read(f);
    const re = /<button\b/g;
    let m;
    while ((m = re.exec(src))) {
      let i = m.index, end = -1;
      while (++i < src.length) if (src[i] === '>' && src[i - 1] !== '=') { end = i; break; }
      const tag = src.slice(m.index, end + 1);
      if (!/class="[^"]*\$\{[^}]*'\s*on'/.test(tag)) continue;
      considered++;
      if (!/aria-(pressed|checked|current)=/.test(tag)) offenders.push(`${f}: ${tag.replace(/\s+/g, ' ').slice(0, 90)}`);
    }
    // A drawn switch belongs inside switchRow(), which carries role="switch".
    if (f !== 'ui.js' && /class="switch/.test(src)) offenders.push(`${f}: draws a .switch by hand; use switchRow()`);
  }
  check(`scan considered stateful buttons (${considered})`, considered >= 12, 'the pattern matched almost nothing; the scan is blind');
  check('every stateful button carries aria state', !offenders.length, '\n      ' + offenders.join('\n      '));
  // An attribute glued to the one before it ("…"data-act) is a parse error;
  // it slipped in once while adding aria-pressed.
  const glued = files.filter(f => /\}"[a-z][a-z-]*="/.test(read(f)));
  check('no attribute is glued to the previous one', !glued.length, glued.join(', '));

  // The same state drawn on a child: a milestone row's tick is a span.
  const goals = read('view.goals.js');
  check('goals: a milestone row says whether it is done',
    /<button class="ms-row tap" aria-pressed="\$\{!!m\.done_at\}"/.test(goals));

  // The task checklist tick had no name and no state (an empty button), and
  // every tap repainted the list and dropped focus to <body>.
  const sheets = read('sheets.js');
  check('checklist: the tick is named after its step',
    /class="ms-check[^"]*" aria-pressed="\$\{!!c\.done\}" aria-label="\$\{esc\(c\.text\)\}"/.test(sheets));
  check('checklist: the remove button is named', /aria-label="\$\{esc\(t\('common\.delete'\)\)\}: \$\{esc\(c\.text\)\}" data-act="chkRemove"/.test(sheets));
  const acts = sheets.slice(sheets.indexOf('chkAdd:'), sheets.indexOf('taskDelete:'));
  check('checklist: no handler repaints the list by hand any more',
    acts.length > 0 && !/checklistList'\)\.innerHTML/.test(acts) && (acts.match(/repaintChecklist\(/g) || []).length === 3);
  check('checklist: repaint puts focus back', /function repaintChecklist[\s\S]{0,700}\.focus\(\{ preventScroll: true \}\)/.test(sheets));
  // Pass 26: the add field had only an English placeholder (no name once
  // typed in) and Enter did nothing.
  check('checklist: the add field has a translated name',
    /id="chkInput"[^>]*aria-label="\$\{esc\(t\('task\.addStep'\)\)\}"/.test(sheets));
  const taskSheet = sheets.slice(sheets.indexOf('export function openTaskSheet'), sheets.indexOf('const rangeInput'));
  check('checklist: Enter in the add field adds the step',
    /onMount:[\s\S]{0,200}#chkInput[\s\S]{0,200}e\.key !== 'Enter' \|\| e\.isComposing[\s\S]{0,120}sheetActions\.chkAdd\(\)/.test(taskSheet));

  // Pass 27: category swatches were named by hex ("#E8604A", spelled out
  // character by character), and accent names were English in every language.
  const { CATEGORY_COLORS, ACCENTS, COLOR_KEYS } = await import(mod('config.js'));
  const { EN } = await import(mod('i18n.js'));
  const { colorName } = await import(mod('ui.js'));
  const unnamed = [...CATEGORY_COLORS, ...ACCENTS].filter(c => !COLOR_KEYS[c] || !EN[COLOR_KEYS[c]]);
  check('swatches: every palette colour has a translated name', !unnamed.length, unnamed.join(', '));
  const names = [...new Set([...CATEGORY_COLORS, ...ACCENTS])].map(colorName);
  check('swatches: no two colours share a name', new Set(names).size === names.length, names.join(', '));
  check('swatches: colorName() speaks a name, not the hex',
    colorName('#3E8E7E') === 'Teal' && colorName('#e8604a') === 'Coral');
  check('swatches: an unknown colour falls back to its hex', colorName('#123456') === '#123456' && colorName(null) === '');
  check('swatches: the category sheet names each swatch',
    /data-act="catColor"[^>]*aria-label="\$\{esc\(colorName\(p\)\)\}"/.test(sheets) && !/aria-label="\$\{p\}"/.test(sheets));
  check('swatches: the category colour group is labelled, not as "Accent"',
    /id="catColorLabel">\$\{esc\(t\('set\.catColor'\)\)\}[\s\S]{0,120}role="group" aria-labelledby="catColorLabel"/.test(sheets));
  check('swatches: Settings accents use colorName()',
    /data-act="prefColor"[^>]*aria-label="\$\{esc\(colorName\(c\)\)\}"/.test(read('view.settings.js')));
  // Pass 28: suggested "Admin" was #8A7E70, which the category sheet did not
  // offer, so editing it showed no swatch selected. Every suggested or
  // starter colour must be one the sheet can show as picked.
  const settingsSrc = read('view.settings.js');
  const suggested = settingsSrc.slice(settingsSrc.indexOf('const SUGGESTED_CATS'), settingsSrc.indexOf('function suggestedCats'));
  const suggestedHex = suggested.match(/#[0-9A-Fa-f]{6}/g) || [];
  const offPalette = suggestedHex.filter(h => !CATEGORY_COLORS.includes(h));
  check('swatches: every suggested category colour is in the palette',
    suggestedHex.length === 8 && !offPalette.length, offPalette.join(', ') || `${suggestedHex.length} found`);
  check('swatches: onboarding starter colours still index the original palette',
    CATEGORY_COLORS.slice(0, 8).join() === '#E8604A,#3E8E7E,#8670B3,#4F86C6,#C97A3A,#C15B7C,#8FA84E,#B54A42');
  check('swatches: the neutral is named "Stone"', colorName('#8A7E70') === 'Stone');

  const app = read('app.js');
  check('tabs: aria-current is updated with the highlight',
    /function \$\$tabsSync[\s\S]{0,600}setAttribute\('aria-current'/.test(app));

  console.log(`\n${total - failed}/${total} checks passed.`);
  process.exit(failed ? 1 : 0);
})();
