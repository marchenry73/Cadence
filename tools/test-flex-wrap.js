#!/usr/bin/env node
// User text in flex rows must be able to shrink, or a narrow phone cuts it off.
//
// A flex item's minimum width is its longest word. One unbroken title - a
// pasted URL, a German compound - made the item wider than its row, which
// pushed the row's other parts past the screen edge. .screen-scroll clips
// sideways, so nothing scrolled: the text and controls were simply cut off at
// 320px. This was invisible in every screenshot made with sample data, which
// has short English words.
//
// Two markup shapes carry the risk, and this test finds both in the views:
//   A. A flex row with BARE escaped text beside a child element
//        <button class="cat-row"><i class="dot"></i>${esc(c.name)}</button>
//      The text is an anonymous flex item that no selector can reach, so the
//      ROW needs overflow-wrap:anywhere (that lowers the item's min width).
//   B. An element that holds escaped text and is itself told to flex:1
//        <span class="ttitle-mini">${esc(tk.title)}</span>
//      It needs min-width:0 (or overflow-wrap:anywhere).
// The finders are checked against known rows first, so a regex that stops
// matching cannot turn this into a test that passes by finding nothing.
//
//   node tools/test-flex-wrap.js
const fs = require('fs');
const path = require('path');

const WWW = path.join(__dirname, '..', 'www');
const css = fs.readFileSync(path.join(WWW, 'css', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.log('  ✗ ' + msg); } };

// ---- what the stylesheet says about each plain class ----
// Only selectors that are exactly one class (".foo", ".foo:hover" excluded)
// are read: a descendant rule like ".hero .btn" applies only in context, so
// counting it would let a rule elsewhere satisfy the check by accident.
const decls = new Map(); // class -> concatenated declarations
for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  for (const sel of m[1].split(',').map(s => s.trim())) {
    const c = sel.match(/^\.([\w-]+)$/);
    if (c) decls.set(c[1], (decls.get(c[1]) || '') + ';' + m[2]);
  }
}
const has = (cls, re) => re.test(decls.get(cls) || '');
const isFlex = cls => has(cls, /(^|;)\s*display\s*:\s*(inline-)?flex\b/);
const flexOne = cls => has(cls, /(^|;)\s*flex\s*:\s*1(\s|;|$)/);
const canShrink = cls => has(cls, /(^|;)\s*min-width\s*:\s*0(px)?\s*(;|$)/) || wrapsAnywhere(cls);
const wrapsAnywhere = cls => has(cls, /overflow-wrap\s*:\s*anywhere/);

ok(/body\s*\{[^}]*overflow-wrap\s*:\s*break-word/.test(css),
  'body breaks a word too long for its line (overflow-wrap:break-word)');

// ---- find the two shapes in the views ----
const views = fs.readdirSync(path.join(WWW, 'js')).filter(f => f.endsWith('.js'))
  .map(f => ({ f, src: fs.readFileSync(path.join(WWW, 'js', f), 'utf8') }));

// Class names in a class attribute, minus any ${...} conditional parts.
const classesOf = attr => attr.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/).filter(c => /^[\w-]+$/.test(c));

// User data, not chrome. In these views the user's words are always reached
// as a record's title or name (esc(tk.title), esc(c.name), esc(next.title))
// or a variable holding one (esc(label), esc(name)). Translated labels and
// generated figures (esc(t('key')), esc(timerChip())) are ordinary words or
// digits that wrap at spaces; the risk is text someone typed or pasted.
const USER_TEXT = /\$\{esc\((?:[\w?.]+\.)?(?:title|name|label)\)/;
const VOID = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'source']);

// Walks an element's content and reports what sits DIRECTLY inside it (depth
// 0): whether user text comes before any child element, and whether it comes
// after one. Text inside a nested child belongs to that child, not this row.
function directText(rest, tag) {
  const run = from => rest.slice(from, (rest.indexOf('<', from) + 1 || rest.length + 1) - 1);
  let depth = 0, leadsWithText = USER_TEXT.test(run(0)), textAfterChild = false;
  const re = /<(\/?)(\w+)[^>]*?(\/?)>/g;
  let m;
  while ((m = re.exec(rest))) {
    const [, closing, name, selfClose] = m;
    if (closing) {
      if (depth === 0) return name === tag ? { leadsWithText, textAfterChild } : null;
      depth--;
      if (depth === 0 && USER_TEXT.test(run(re.lastIndex))) textAfterChild = true;
    } else if (!selfClose && !VOID.has(name)) depth++;
  }
  return null;
}

const shapeA = [], shapeB = [];
for (const { f, src } of views) {
  for (const m of src.matchAll(/<(\w+) class="((?:[^"$]|\$\{[^}]*\})*)"[^>]*>/g)) {
    const [open, tag, attr] = m;
    const r = directText(src.slice(m.index + open.length), tag);
    if (!r) continue;
    const line = src.slice(0, m.index).split('\n').length;
    for (const cls of classesOf(attr)) {
      if (isFlex(cls) && r.textAfterChild) shapeA.push({ cls, at: `${f}:${line}` });
      if (flexOne(cls) && r.leadsWithText) shapeB.push({ cls, at: `${f}:${line}` });
    }
  }
}

// Finder canaries: rows known to have each shape. If these vanish, the
// regexes broke (or the markup changed shape) and an empty result would lie.
for (const known of ['cat-row', 'rv-label', 'rail-task', 'goal-next', 'wk-chip', 'task-meta'])
  ok(shapeA.some(r => r.cls === known), `finder sees "${known}" as a flex row with bare text`);
ok(shapeB.some(r => r.cls === 'ttitle-mini'), 'finder sees "ttitle-mini" as flex:1 text');

const uniq = rows => [...new Map(rows.map(r => [r.cls, r])).values()];
for (const r of uniq(shapeA))
  ok(wrapsAnywhere(r.cls), `.${r.cls} (${r.at}) lets its bare text wrap: overflow-wrap:anywhere`);
for (const r of uniq(shapeB))
  ok(canShrink(r.cls), `.${r.cls} (${r.at}) can shrink below its longest word`);

// Rows the finders cannot see (text one element deeper), fixed by hand.
ok(canShrink('member-main'), '.member-main can shrink (team member name)');
ok(wrapsAnywhere('ms-row'), '.ms-row lets a milestone title wrap');
ok(wrapsAnywhere('rail-goal'), '.rail-goal lets a goal title wrap (Review, Today rail, Settings)');
// Review's figures must not be squeezed into wrapping by a long label.
ok(has('rv-nums', /flex-shrink\s*:\s*0/) && has('rv-nums', /white-space\s*:\s*nowrap/),
  '.rv-nums keeps the hours on one line beside a long category name');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
