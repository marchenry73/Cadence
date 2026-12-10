// Real-browser narrow-phone check for Cadence. NOT part of `npm test`: it
// needs a Chromium (Edge or Chrome) installed, and takes ~20 s.
//
//   node tools/phone-check.js [--width 320] [--shots <dir>]
//
// What it does, all on this machine:
//   - serves www/ from tools/serve.js's logic on a free localhost port
//   - starts headless Edge/Chrome with a throwaway profile
//   - speaks the DevTools protocol over Node's built-in WebSocket
//   - EVERY request that is not localhost is intercepted. The supabase-js
//     CDN script is answered with a tiny local stub (enough for boot() to
//     reach the sign-in screen with no session); everything else (Google
//     Fonts) is failed. Nothing leaves the machine, and nothing can touch
//     the live Supabase project.
//   - emulates a touch phone at the given width, signs in as a guest,
//     dismisses onboarding, then opens every screen and the main sheets
//   - on each, lists elements that stick out past the viewport edge and
//     are not inside something that clips or scrolls them, and the page's
//     own horizontal overflow
//
// Exit code 0 means no overflow was found on any screen; 1 means some was
// (each listed); 2 means the harness itself could not run. Screens it could
// not open are reported as failures, not skipped - a check that silently
// visits nothing reports a clean result.
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const WIDTH = Number(arg('width', 320));
const HEIGHT = Number(arg('height', 640));
const SHOTS = arg('shots', null);
const ROOT = path.join(__dirname, '..', 'www');

const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
].filter(Boolean);

// Enough of supabase-js for boot() with no session: createClient returns a
// client whose auth has no session and whose every other call resolves to
// an empty, error-free result. Guest mode never calls it after boot.
const SUPABASE_STUB = `
(() => {
  const empty = () => Promise.resolve({ data: null, error: null });
  const q = new Proxy(function () {}, {
    get: (t, k) => k === 'then' ? (res) => res({ data: [], error: null }) : () => q,
    apply: () => q,
  });
  const auth = {
    getSession: () => Promise.resolve({ data: { session: null }, error: null }),
    getUser: () => Promise.resolve({ data: { user: null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: empty, signInWithPassword: empty, signUp: empty, signInWithOAuth: empty,
    resetPasswordForEmail: empty, startAutoRefresh() {}, stopAutoRefresh() {},
  };
  window.supabase = { createClient: () => ({
    auth, from: () => q, rpc: () => q, channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel() {}, removeAllChannels() {},
  }) };
})();`;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json' };

function serve() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const url = decodeURIComponent((req.url || '/').split('?')[0]);
      const full = path.join(ROOT, url === '/' ? '/index.html' : url);
      if (!path.resolve(full).startsWith(path.resolve(ROOT))) return res.writeHead(403).end();
      fs.readFile(full, (err, buf) => {
        if (err) return res.writeHead(404).end('nf');
        res.writeHead(200, { 'content-type': TYPES[path.extname(full)] || 'application/octet-stream',
          'cache-control': 'no-store' }).end(buf);
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function launch() {
  const exe = BROWSERS.find(p => fs.existsSync(p));
  if (!exe) throw new Error('no Edge/Chrome found; set CHROME_PATH');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-phone-'));
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-sync', '--disable-component-update',
    '--disable-features=Translate,OptimizationHints,MediaRouter', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise((resolve, reject) => {
    let buf = '';
    const to = setTimeout(() => reject(new Error('browser did not report a DevTools port')), 20000);
    proc.stderr.on('data', d => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(to); resolve(m[1]); }
    });
    proc.on('exit', c => reject(new Error('browser exited early: ' + c)));
  });
  return { proc, ws, profile };
}

function cdp(url) {
  const sock = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  const listeners = [];
  sock.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    } else if (msg.method) listeners.forEach(l => l(msg));
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    sock.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  const ready = new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  return { ready, send, on: l => listeners.push(l), close: () => sock.close() };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Runs in the page. Lists visible elements whose box crosses the viewport's
// left or right edge, skipping anything hidden, the visually-hidden helpers
// (.sr-only, the parked skip link), and anything inside a deliberate
// SIDEWAYS SCROLLER (overflow-x auto/scroll: the tiles strip, the week).
// An overflow-x:HIDDEN ancestor does not excuse it: .screen-scroll is one,
// and content it clips is exactly the cut-off this check exists to find.
const PROBE = `(() => {
  const W = innerWidth, out = [];
  const clips = el => /auto|scroll/.test(getComputedStyle(el).overflowX)
    && el.scrollWidth > el.clientWidth && !el.matches('.screen-scroll, #scroller');
  const hidden = el => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return true;
      if (n.matches('.sr-only, .skip-link:not(:focus), [inert]')) return true;
    }
    return false;
  };
  const clipped = el => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement)
      if (clips(n)) return true;
    return false;
  };
  for (const el of document.body.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.right <= W + 1 && r.left >= -1) continue;
    if (hidden(el) || clipped(el)) continue;
    if (getComputedStyle(el).position === 'fixed' && (r.left >= W || r.right <= 0)) continue;
    out.push({ el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
        (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : ''),
      left: Math.round(r.left), right: Math.round(r.right),
      text: (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 50) });
  }
  // Scroll containers that scroll sideways when they were meant to scroll
  // down only: a vertical scroller with horizontal overflow means something
  // inside is too wide even though the page edge hides it.
  const sideways = [];
  for (const el of document.querySelectorAll('.screen-scroll, #scroller, .sheet-body')) {
    if (hidden(el)) continue;
    const cs = getComputedStyle(el);
    if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'hidden')
      sideways.push({ el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '.' + el.className),
        scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
  }
  // Report only the outermost offender of each nested chain.
  const top = out.filter(o => !out.some(p => p !== o && p.text.includes(o.text) && p.text.length > o.text.length && p.left <= o.left && p.right >= o.right));
  return { width: W, docWidth: document.documentElement.scrollWidth, overflow: top, sideways };
})()`;

async function main() {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/`;
  let browser;
  const fail = (msg) => { console.error('phone-check: ' + msg); };
  try {
    browser = await launch();
    const c = cdp(browser.ws);
    await c.ready;
    const { targetInfos } = await c.send('Target.getTargets');
    const page = targetInfos.find(t => t.type === 'page');
    const { sessionId: s } = await c.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
    const send = (m, p) => c.send(m, p, s);
    const external = new Set();
    c.on(msg => {
      if (msg.method !== 'Fetch.requestPaused' || msg.sessionId !== s) return;
      const { requestId, request } = msg.params;
      const u = new URL(request.url);
      if (u.hostname === '127.0.0.1') return send('Fetch.continueRequest', { requestId }).catch(() => {});
      external.add(u.hostname);
      if (/supabase-js/.test(request.url))
        return send('Fetch.fulfillRequest', { requestId, responseCode: 200,
          responseHeaders: [{ name: 'content-type', value: 'text/javascript' }],
          body: Buffer.from(SUPABASE_STUB).toString('base64') }).catch(() => {});
      return send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    // Pin language so a non-English machine does not change what is measured.
    await send('Emulation.setLocaleOverride', { locale: 'en-US' }).catch(() => {});

    const evalJs = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const waitFor = async (expr, ms = 8000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await evalJs(expr).catch(() => false)) return true; await sleep(100); }
      return false;
    };
    const shot = async (name) => {
      if (!SHOTS) return;
      fs.mkdirSync(SHOTS, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, `${WIDTH}-${name}.png`), Buffer.from(data, 'base64'));
    };

    await send('Page.navigate', { url: base });
    if (!await waitFor(`!!document.getElementById('authGuest')`, 15000))
      throw new Error('sign-in screen never appeared: ' + await evalJs('document.body.innerText.slice(0,200)'));

    const results = [];
    const probe = async (name) => {
      await sleep(350);
      const r = await evalJs(PROBE);
      results.push({ name, ...r });
      await shot(name);
    };
    await probe('signin');

    await evalJs(`document.getElementById('authGuest').click()`);
    if (!await waitFor(`!!document.querySelector('.tabbar')`)) throw new Error('guest boot never rendered the shell');
    // Onboarding opens 2.2 s after a guest boot.
    // A sheet is open when the scrim is (sheets themselves carry no class;
    // openSheet() in ui.js slides them in with a transform).
    const SHEET_OPEN = `!!document.querySelector('#scrim.on')`;
    const closeTopSheet = async () => {
      await evalJs(`(() => { const s = [...document.querySelectorAll('.sheet:not([inert])')].pop(); s?.querySelector('[data-act="sheetClose"]')?.click(); })()`);
      return waitFor(`!document.querySelector('#scrim.on')`, 3000);
    };
    if (await waitFor(SHEET_OPEN, 4000)) {
      await probe('onboarding');
      if (!await closeTopSheet()) results.push({ name: 'onboarding', error: 'could not close it; later screens are under it' });
    }

    for (const route of ['today', 'calendar', 'tasks', 'goals', 'review', 'settings']) {
      const ok = await evalJs(`(() => { const b = document.querySelector('.tabbar [data-route="${route}"]'); if (!b) return false; b.click(); return true; })()`);
      if (!ok) { results.push({ name: route, error: 'no tab button found' }); continue; }
      await probe(route);
    }
    // The quick-add / new-event sheet, reached from the FAB.
    await evalJs(`document.querySelector('.tabbar [data-route="today"]')?.click()`);
    await sleep(200);
    if (await evalJs(`(() => { const f = document.querySelector('.fab'); if (!f) return false; f.click(); return true; })()`)
        && await waitFor(SHEET_OPEN, 3000)) await probe('fab-sheet');
    else results.push({ name: 'fab-sheet', error: 'FAB did not open a sheet' });

    let bad = 0;
    console.log(`phone-check at ${WIDTH}x${HEIGHT} (touch, en-US)`);
    for (const r of results) {
      if (r.error) { bad++; console.log(`  ✗ ${r.name}: ${r.error}`); continue; }
      const n = r.overflow.length + r.sideways.length + (r.docWidth > r.width + 1 ? 1 : 0);
      bad += n ? 1 : 0;
      console.log(`  ${n ? '✗' : '✓'} ${r.name}${r.docWidth > r.width + 1 ? `  page ${r.docWidth}px wide` : ''}`);
      for (const o of r.overflow) console.log(`      ${o.el} [${o.left}..${o.right}] "${o.text}"`);
      for (const o of r.sideways) console.log(`      scrolls sideways: ${o.el} ${o.scrollWidth} > ${o.clientWidth}`);
    }
    console.log(`  external hosts intercepted (never contacted): ${[...external].join(', ') || 'none'}`);
    if (SHOTS) console.log(`  screenshots in ${SHOTS}`);
    c.close();
    process.exitCode = bad ? 1 : 0;
  } catch (e) {
    fail(e.message);
    process.exitCode = 2;
  } finally {
    srv.close();
    if (browser) {
      browser.proc.kill();
      await sleep(500);
      try { fs.rmSync(browser.profile, { recursive: true, force: true }); } catch { /* still locked */ }
    }
  }
}

main();
