#!/usr/bin/env node
// Toast text must clear WCAG AA (4.5:1) on the toast, in both themes and for
// every accent the user can pick.
//
// The toast sits on --surface-2, not on the page ground --bg. --accent-ink
// was tuned for --bg (see its comment in app.css), and --surface-2 is a step
// darker, so the Undo button - accent text on the toast - can pass on the
// page and still fail on the toast. Its text is 13px bold, which is NOT
// "large" text (that starts at 14pt = 18.67px bold), so the bar is 4.5:1.
//
// The colours are read out of app.css and resolved here, color-mix(in oklab)
// included, so a palette change is measured rather than trusted. The maths is
// checked against known pairs first: a resolver that silently returns black
// would otherwise make everything "pass" against a light toast.
//
//   node tools/test-toast-contrast.js
const fs = require('fs');
const path = require('path');

const WWW = path.join(__dirname, '..', 'www');
const css = fs.readFileSync(path.join(WWW, 'css', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const cfg = fs.readFileSync(path.join(WWW, 'js', 'config.js'), 'utf8');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FAIL ' + msg); } };

// ---- colour maths (sRGB <-> OKLab, WCAG luminance)
const lin = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const gam = c => c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
const hex = s => {
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim());
  if (!m) throw new Error('not a #rgb or #rrggbb colour: ' + s);
  const h = m[1].length === 3 ? m[1].replace(/./g, c => c + c) : m[1];
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
};
const toLab = rgb => {
  const [r, g, b] = rgb.map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const fromLab = ([L, a, b]) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(c => Math.min(1, Math.max(0, gam(c))));
};
const lum = rgb => { const [r, g, b] = rgb.map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// ---- tokens: light is :root; dark is :root + the [data-theme="dark"] block
const block = re => { const m = re.exec(css); if (!m) throw new Error('theme block not found: ' + re); return m[1]; };
const decls = body => Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const LIGHT = decls(block(/(?:^|\n):root\{([^}]*)\}/));
const DARK = { ...LIGHT, ...decls(block(/:root\[data-theme="dark"\]\{([^}]*)\}/)) };

// Resolves #hex, var(--x) and color-mix(in oklab, A p%, B) - the only forms
// the toast's colours use. Anything else throws, so it cannot guess.
function resolve(value, tokens, depth = 0) {
  if (depth > 20) throw new Error('token cycle at ' + value);
  value = value.trim();
  let m;
  if ((m = /^var\((--[\w-]+)\)$/.exec(value))) {
    if (!(m[1] in tokens)) throw new Error('undefined token ' + m[1]);
    return resolve(tokens[m[1]], tokens, depth + 1);
  }
  if ((m = /^color-mix\(in oklab,\s*(.+?)\s+(\d+(?:\.\d+)?)%,\s*(.+)\)$/.exec(value))) {
    const p = +m[2] / 100;
    const A = toLab(resolve(m[1], tokens, depth + 1)), B = toLab(resolve(m[3], tokens, depth + 1));
    return fromLab(A.map((v, i) => v * p + B[i] * (1 - p)));
  }
  return hex(value);
}
const withAccent = (tokens, accent) => ({ ...tokens, '--accent-user': accent });

// The declared colour of a selector's rule, as a token expression.
function colorOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('(?:^|[}\\s])' + esc + '\\s*\\{([^}]*)\\}').exec(css);
  if (!m) throw new Error('rule not found: ' + selector);
  const c = /(?:^|;)\s*color\s*:\s*([^;]+)/.exec(m[1]);
  if (!c) throw new Error('no color in ' + selector);
  return c[1].trim();
}
function backgroundOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('(?:^|[}\\s])' + esc + '\\s*\\{([^}]*)\\}').exec(css);
  const c = m && /background\s*:\s*([^;]+)/.exec(m[1]);
  if (!c) throw new Error('no background in ' + selector);
  return c[1].trim();
}

const ACCENTS = JSON.parse(/ACCENTS\s*=\s*(\[[^\]]*\])/.exec(cfg)[1].replace(/'/g, '"'));

console.log('maths');
ok(Math.abs(ratio(hex('#000000'), hex('#ffffff')) - 21) < 0.01, 'black on white is 21:1');
ok(Math.abs(ratio(hex('#777777'), hex('#ffffff')) - 4.48) < 0.01, '#777 on white is 4.48:1');
ok(resolve('color-mix(in oklab, #ffffff 100%, #000000)', {}).every(v => Math.abs(v - 1) < 1e-6), 'a 100% mix is the first colour');
ok(resolve('color-mix(in oklab, #ffffff 0%, #000000)', {}).every(v => Math.abs(v) < 1e-6), 'a 0% mix is the second colour');
ok(ACCENTS.length >= 3 && ACCENTS.every(a => /^#[0-9a-f]{6}$/i.test(a)), `found the accent list (${ACCENTS.length})`);

const bgExpr = backgroundOf('.toast');
ok(bgExpr === 'var(--surface-2)', `the toast sits on --surface-2 (${bgExpr})`);

const CASES = [
  ['the Undo button', colorOf('.toast-act')],
  ['plain toast text', colorOf('.toast')],
  ['a good toast', colorOf('.toast.good')],
  ['a warn toast', colorOf('.toast.warn')],
];

for (const [themeName, tokens] of [['light', LIGHT], ['dark', DARK]]) {
  console.log(themeName);
  for (const [what, expr] of CASES) {
    for (const accent of ACCENTS) {
      const tk = withAccent(tokens, accent);
      const r = ratio(resolve(expr, tk), resolve(bgExpr, tk));
      // Colours that do not depend on the accent need reporting only once.
      const accentFree = !/accent/.test(expr) && accent !== ACCENTS[0];
      if (accentFree) continue;
      ok(r >= 4.5, `${what} ${/accent/.test(expr) ? 'with ' + accent + ' ' : ''}is ${r.toFixed(2)}:1`);
    }
  }
}

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
