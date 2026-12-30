// Draws the launcher icon for Android 7.1 and older from www/icons/icon.svg.
//
//   node tools/make-icons.js
//
// Run it after changing icon.svg, look at the result, and commit the files. It
// needs an installed Edge or Chrome, like phone-check.js, and no network.
//
// Newer phones do not use these pictures. They have the same mark as a vector,
// res/drawable-v24/ic_launcher_foreground.xml, on the colour in
// res/values/ic_launcher_background.xml; tools/test-icons.js holds that to icon.svg.
'use strict';
const fs = require('fs');
const path = require('path');
const { launch, cdp } = require('./phone-check.js');

const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const SIZES = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

async function main() {
  const square = fs.readFileSync(path.join(ROOT, 'www', 'icons', 'icon.svg'), 'utf8');
  const round = square.replace('rx="112"', 'rx="256"');
  if (round === square) throw new Error('icon.svg no longer has the corners this makes round');
  const browser = await launch();
  try {
    const c = cdp(browser.ws);
    await c.ready;
    const page = (await c.send('Target.getTargets')).targetInfos.find(t => t.type === 'page');
    const { sessionId } = await c.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
    for (const [density, px] of Object.entries(SIZES)) for (const [name, svg] of [['ic_launcher', square], ['ic_launcher_round', round]]) {
      const sized = svg.replace('<svg ', `<svg width="${px}" height="${px}" `);
      const r = await c.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => {
        const img = new Image(); img.src = 'data:image/svg+xml;base64,${Buffer.from(sized).toString('base64')}'; await img.decode();
        const c = Object.assign(document.createElement('canvas'), { width: ${px}, height: ${px} });
        c.getContext('2d').drawImage(img, 0, 0); return c.toDataURL('image/png').split(',')[1]; })()` }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      fs.writeFileSync(path.join(RES, `mipmap-${density}`, `${name}.png`), Buffer.from(r.result.value, 'base64'));
    }
    c.close();
    console.log('10 icons drawn.');
  } finally {
    browser.proc.kill();
    await new Promise(r => setTimeout(r, 500));
    try { fs.rmSync(browser.profile, { recursive: true, force: true }); } catch { /* still locked */ }
  }
}

main().catch(e => { console.error('make-icons: ' + e.message); process.exit(1); });
