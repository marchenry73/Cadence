// The Android icon and start screen are Cadence's own, and the same drawing as
// www/icons/icon.svg. Until 2.6.0 both were the blue X of Capacitor's template.
//
//   node tools/test-icons.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const RES = 'android/app/src/main/res/';
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : `\n    ${detail}`}`);
};

const svg = read('www/icons/icon.svg'), vector = read(RES + 'drawable-v24/ic_launcher_foreground.xml');
const nums = s => (s.match(/-?\d+(\.\d+)?/g) || []).map(Number).join(' ');
const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}="([^"]+)"`)) || [])[1];

const color = attr(svg.match(/<rect[^>]*>/)[0], 'fill');
check('the icon is on the colour of the web icon', read(RES + 'values/ic_launcher_background.xml').includes(`>${color}<`), color);

const [dome, rays] = [...vector.matchAll(/android:pathData="([^"]+)"/g)].map(m => m[1]);
check('the sun is the same shape', nums(dome) === nums(attr(svg.match(/<path[^>]*>/)[0], 'd')), dome);
const lines = [...svg.matchAll(/<line[^>]*>/g)].map(([l]) => ['x1', 'y1', 'x2', 'y2'].map(k => attr(l, k)).join(' '));
check('...with the same rays and horizon', lines.length === 4 && nums(rays) === lines.join(' '), `${rays} vs ${lines.join(' ')}`);
check('...drawn as thick, in the same colour', attr(vector, 'android:strokeWidth') === attr(svg, 'stroke-width')
  && [...vector.matchAll(/(?:fill|stroke)Color="([^"]+)"/g)].every(m => m[1] === attr(svg, 'stroke')));

// Phones cut an adaptive icon to any shape, but never into the 66dp circle in the middle.
const scale = Number(attr(vector, 'android:scaleX')), shift = Number(attr(vector, 'android:translateX'));
const p = rays.match(/\d+/g).map(Number), far = [];
for (let i = 0; i < p.length; i += 2) far.push(Math.hypot(p[i] * scale + shift - 54, p[i + 1] * scale + shift - 54) + 8 * scale);
check('no phone cuts a piece off it', Math.max(...far) <= 33, String(Math.max(...far)));

for (const f of ['ic_launcher', 'ic_launcher_round']) {
  const icon = read(`${RES}mipmap-anydpi-v26/${f}.xml`);
  check(`${f} uses it, also as the one-colour icon`, /<background android:drawable="@color\/ic_launcher_background"/.test(icon)
    && ['foreground', 'monochrome'].every(l => icon.includes(`<${l} android:drawable="@drawable/ic_launcher_foreground"/>`)), icon);
}

const styles = read(RES + 'values/styles.xml');
check('the start screen is ours too', styles.includes('@drawable/launch<') && !styles.includes('@drawable/splash')
  && /windowSplashScreenBackground">@color\/ic_launcher_background</.test(styles));
check('...on every Android version, with the mark only where it can be drawn', read(RES + 'drawable/launch.xml').includes('@color/ic_launcher_background')
  && !read(RES + 'drawable/launch.xml').includes('foreground') && read(RES + 'drawable-v24/launch.xml').includes('@drawable/ic_launcher_foreground'));

console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
