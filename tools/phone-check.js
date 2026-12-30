// Real-browser narrow-phone check for Cadence. NOT part of `npm test`: it
// needs a Chromium (Edge or Chrome) installed, and takes ~20 s.
//
//   node tools/phone-check.js [--width 320] [--lang de] [--dark] [--shots <dir>]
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
//   - reloads as a signed-in user arriving from a password reset link, and
//     sets a password through the sheet; then Settings and the sign-out sheet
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
const LANG = arg('lang', 'en');
const DARK = process.argv.includes('--dark');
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
  // The second half of the run is signed in, as if from a reset link.
  const lang = localStorage.getItem('phone-check.signedIn');
  const session = lang && { access_token: 'x', user: { id: 'u1', email: 'a.rather.long.address@example.test', app_metadata: {} } };
  const row = data => { const p = { select: () => p, eq: () => p, maybeSingle: () => Promise.resolve({ data, error: null }) }; return p; };
  const known = { prefs: row({ user_id: 'u1', lang, onboarded: true }), profiles: row({ user_id: 'u1', username: 'sam' }) };
  const auth = {
    getSession: () => Promise.resolve({ data: { session: session || null }, error: null }),
    getUser: () => Promise.resolve({ data: { user: null }, error: null }),
    onAuthStateChange: fn => { (window.__auth ||= []).push(fn); if (session) setTimeout(() => fn('PASSWORD_RECOVERY', session));
      return { data: { subscription: { unsubscribe() {} } } }; },
    updateUser: a => { window.__password = a.password; return empty(); },
    signOut: empty, signUp: empty,
    signInWithPassword: () => Promise.resolve({ data: {}, error: { code: 'invalid_credentials', message: 'Invalid login credentials' } }),
    signInWithOAuth: () => Promise.resolve({ data: { url: 'https://example.test/' }, error: null }),
    exchangeCodeForSession: () => Promise.resolve({ data: { session: { access_token: 'x', user: { id: 'u1', email: 'sam@example.test' } } }, error: null }),
    resetPasswordForEmail: empty, startAutoRefresh() {}, stopAutoRefresh() {},
  };
  window.supabase = { createClient: () => ({
    auth, from: t => session && known[t] ? { ...known[t], upsert: empty } : q, rpc: () => q, channel: () => ({ on() { return this; }, subscribe() { return this; } }),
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
          // index.html loads the SDK with crossorigin, so without the CORS
          // header the browser refuses the stub and boot fails.
          responseHeaders: [{ name: 'content-type', value: 'text/javascript' },
            { name: 'access-control-allow-origin', value: '*' }],
          body: Buffer.from(SUPABASE_STUB).toString('base64') }).catch(() => {});
      return send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await send('Page.enable');
    // What the page itself complained about, for when it never starts.
    const errors = [];
    c.on(({ method, params }) => {
      if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map(a => a.value ?? a.description).join(' '));
    });
    await send('Runtime.enable');
    // A service worker fetches outside this page session, so the interception
    // above never sees it, and sw.js precaches the real SDK from the CDN.
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = () => Promise.reject(new Error('off in phone-check'));` });
    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    // Pin language so a non-English machine does not change what is measured.
    await send('Emulation.setLocaleOverride', { locale: LANG === 'en' ? 'en-US' : LANG }).catch(() => {});
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `Object.defineProperty(navigator, 'language', { get: () => ${JSON.stringify(LANG)} });` });
    // Always set, or a "light" run follows this machine's own setting.
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: DARK ? 'dark' : 'light' }] });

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
    if (!await waitFor(`!!document.getElementById('authGuest')`, 60000))   // a busy PC has needed more than 15 s
      throw new Error('sign-in screen never appeared: ' + await evalJs('document.body.innerText.slice(0,200)') + (errors.length ? '\n' + errors.join('\n') : ''));

    const results = [];
    const probe = async (name) => {
      await sleep(350);
      const r = await evalJs(PROBE);
      results.push({ name, ...r });
      await shot(name);
    };
    await probe('signin');

    // A refused sign-in must explain itself in the user's language and leave
    // what was typed where it is.
    const refused = await evalJs(`(async () => {
      const at = s => document.querySelector('#authForm ' + s);
      at('[name=email]').value = 'sam@example.test'; at('[name=password]').value = 'wrong-one';
      at('button').click();
      await new Promise(r => setTimeout(r, 400));
      const said = document.querySelector('.auth-error')?.innerText || '';
      if (!said) return 'nothing was said';
      if (${JSON.stringify(LANG)} !== 'en' && /invalid|password/i.test(said)) return 'said it in English: ' + said;
      if (at('[name=email]').value !== 'sam@example.test' || !at('[name=password]').value) return 'the form was emptied';
      return at('button').disabled ? 'the button stayed off' : '';
    })()`);
    if (refused) results.push({ name: 'signin-refused', error: refused }); else await probe('signin-refused');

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
    // Team has no tab of its own: it opens from Settings, the last one above.
    if (await evalJs(`(() => { const b = document.querySelector('#routeHost [data-route="team"]'); if (!b) return false; b.click(); return true; })()`)) await probe('team');
    else results.push({ name: 'team', error: 'Settings has no button for it' });

    // Drag a block to the next day in the week grid, with a real pointer. The
    // drop column is found by geometry, which no test without a browser sees.
    const drag = await (async () => {
      await evalJs(`document.querySelector('.tabbar [data-route="calendar"]')?.click()`);
      await sleep(300);
      // Wednesday of the week on screen, so both days exist in it.
      const at = await evalJs(`(async () => {
        const st = await import('./js/state.js');
        const [from, to] = st.weekDays(st.S.calWeekOffset).slice(3, 5);
        const row = st.save('events', { title: 'Drag me', day: from, start_min: 600, end_min: 660 });
        window.__drag = { st, id: row.id, from, to };
        await new Promise(r => setTimeout(r, 200));
        const b = document.querySelector('.wk-block[data-key="e:' + row.id + '"]');
        b.scrollIntoView({ block: 'center', inline: 'center' });
        await new Promise(r => setTimeout(r, 400));
        const r = b.getBoundingClientRect(), x = r.left + r.width / 2;
        const there = document.querySelector('.wk-body[data-day="' + to + '"]').getBoundingClientRect();
        return { x, y: r.top + 8, dx: there.left + there.width / 2 - x, to };   // leftwards in Arabic
      })()`);
      const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
      await mouse('mousePressed', at.x, at.y);
      for (let i = 1; i <= 5; i++) await mouse('mouseMoved', at.x + at.dx * i / 5, at.y);
      await mouse('mouseReleased', at.x + at.dx, at.y);
      await sleep(300);
      return evalJs(`(() => { const { st, id, to } = window.__drag; const e = st.S.events.find(x => x.id === id);
        const ok = e?.day === to && e.start_min === 600 && e.end_min === 660 && !!document.querySelector('.wk-block[data-day="' + to + '"][data-key="e:' + id + '"]');
        if (e) st.remove('events', id);
        return ok ? '' : 'a block dragged to ' + to + ' ended up as ' + JSON.stringify(e && { day: e.day, start: e.start_min, end: e.end_min }); })()`);
    })();
    results.push(drag ? { name: 'week-drag', error: drag } : { name: 'week-drag', overflow: [], sideways: [], width: WIDTH, docWidth: WIDTH });
    // The quick-add / new-event sheet, reached from the FAB.
    await evalJs(`document.querySelector('.tabbar [data-route="today"]')?.click()`);
    await sleep(200);
    if (await evalJs(`(() => { const f = document.querySelector('.fab'); if (!f) return false; f.click(); return true; })()`)
        && await waitFor(SHEET_OPEN, 3000)) await probe('fab-sheet');
    else results.push({ name: 'fab-sheet', error: 'FAB did not open a sheet' });
    // A date is read in every language, and its read-back has the year in it.
    const dated = await evalJs(`(async () => {
      const { phraseDay } = await import('./js/sheets.js'), { addDays, todayISO, fromISO } = await import('./js/util.js');
      const i = document.querySelector('#sheet input[name=phrase]'), day = addDays(todayISO(), -1);   // so, a year from now
      if (!i) return 'the sheet has no field';
      const d = fromISO(day), next = (d.getFullYear() + 1) + day.slice(4);
      i.value = 'Physiotherapy with a rather long name ' + d.getDate() + ' ' + new Intl.DateTimeFormat('en', { month: 'long' }).format(d) + ' 3pm';
      i.dispatchEvent(new Event('input'));
      const said = document.querySelector('#qaPreview').textContent;
      return day.endsWith('02-29') || said.includes(phraseDay(next)) ? '' : 'the read-back says ' + said;
    })()`);
    if (dated) results.push({ name: 'dated-line', error: dated }); else await probe('dated-line');

    // ---- Enter twice, and a double click on Add: one of each, not two.
    // Real key and mouse events, since the browser decides who gets them.
    await closeTopSheet();
    const titled = x => evalJs(`import('./js/state.js').then(st => st.S.tasks.filter(x => x.title === ${JSON.stringify(x)}).length)`);
    const openWith = async x => {
      await sleep(300);
      // Nothing focused, as after the C shortcut: nothing to hand focus back to.
      await evalJs(`(() => { document.activeElement?.blur(); document.querySelector('.fab').click(); const i = document.querySelector('#sheet input[name=phrase]'); i.focus(); i.value = ${JSON.stringify(x)}; })()`);
      await sleep(400);
    };
    await openWith('Twice by key');
    for (let i = 0; i < 2; i++) for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
    const byKey = await titled('Twice by key');
    await openWith('Twice by click');
    const add = await evalJs(`(() => { const r = document.querySelector('[data-act="quickAddCommit"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 4 }; })()`);
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...add, button: 'left', clickCount });
    const byClick = await titled('Twice by click');
    results.push(byKey === 1 && byClick === 1 ? { name: 'double-submit', overflow: [], sideways: [], width: WIDTH, docWidth: WIDTH }
      : { name: 'double-submit', error: `Enter twice saved ${byKey}, a double click saved ${byClick}` });
    await evalJs(`import('./js/state.js').then(st => st.S.tasks.filter(x => /^Twice by/.test(x.title)).forEach(x => st.remove('tasks', x.id)))`);
    await sleep(300);

    // ---- left open: a sync every 45 seconds, and a new day
    await closeTopSheet();
    const live = await evalJs(`(async () => {
      const st = await import('./js/state.js'), wait = ms => new Promise(r => setTimeout(r, ms)), bad = [];
      const $ = s => document.querySelector(s);
      $('.tabbar [data-route="today"]').click(); await wait(400);
      $('#spineScroll').scrollTop = 40; const top = $('#spineScroll').scrollTop;
      st.notify('sync'); await wait(400);
      if (Math.abs($('#spineScroll').scrollTop - top) > 2) bad.push('a sync scrolled the day away from ' + top + ' to ' + $('#spineScroll').scrollTop);
      const box = $('#nlInput'); box.focus(); box.value = 'Half typ'; box.dispatchEvent(new Event('input'));
      st.notify('sync'); await wait(400);
      if ($('#nlInput').value !== 'Half typ') bad.push('a sync wiped the line being typed');
      if (document.activeElement !== $('#nlInput')) bad.push('a sync took focus from the line being typed');
      $('#nlInput').blur(); await wait(500);
      if ($('#nlInput').value !== 'Half typ') bad.push('leaving the line wiped it');
      $('#nlInput').value = '';
      let shells = 0; const seen = new MutationObserver(() => { shells++; });
      for (let i = 0; i < 3; i++) window.cadenceRelocalise();
      await wait(100); seen.observe($('#routeHost'), { childList: true });
      st.notify('sync'); await wait(400); seen.disconnect();
      if (shells !== 1) bad.push('one change repainted the screen ' + shells + ' times after switching language');
      const was = st.S.day, Real = Date, later = 864e5;
      window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + later); } static now() { return Real.now() + later; } };
      document.dispatchEvent(new Event('visibilitychange')); await wait(400);
      const tomorrow = new Date(); const want = tomorrow.getFullYear() + '-' + String(tomorrow.getMonth() + 1).padStart(2, '0') + '-' + String(tomorrow.getDate()).padStart(2, '0');
      if (st.S.day !== want) bad.push('opened the next morning it still shows ' + st.S.day + ', not ' + want);
      window.Date = Real; st.S.day = was;
      return bad;
    })()`);
    results.push(live.length ? { name: 'left-open', error: live.join('; ') } : { name: 'left-open', overflow: [], sideways: [], width: WIDTH, docWidth: WIDTH });

    const step = (name, ok, error) => { if (!ok) results.push({ name, error }); return ok; };

    // ---- seven in the evening: the add line's own example, then wrapping up
    const evening = await evalJs(`(async () => {
      const st = await import('./js/state.js'), { addDays, todayISO } = await import('./js/util.js'), { t } = await import('./js/i18n.js');
      const wait = ms => new Promise(r => setTimeout(r, ms)), $ = s => document.querySelector(s);
      const Real = window.Date, seven = new Real(); seven.setHours(19, 0, 0, 0);
      window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(+seven); } static now() { return +seven; } };
      window.__evening = { st, Real, t };
      const day = todayISO(), next = addDays(day, 1);
      $('#nlInput').value = t('today.nlEg2'); $('[data-act="nlCommit"]').click(); await wait(200);
      const added = st.S.tasks.find(x => x.due_date === next && x.est_min === 45);
      const e = st.save('events', { title: 'Physiotherapy with a rather long name for one line', day, start_min: 600, end_min: 660 });
      st.save('events', { title: 'Standup', day: next, start_min: 555, end_min: 570 });
      window.__evening.block = 'e:' + e.id;
      window.__evening.ids = ['Send the quarterly report to everyone on the distribution list', 'Donaudampfschifffahrtsgesellschaftskapitaen', 'Call mum']
        .map((title, i) => st.save('tasks', { title, due_date: i ? day : addDays(day, -2), est_min: 30 }).id);
      st.save('tasks', { title: 'Paid the rent', due_date: day, est_min: 10, done_at: new Date().toISOString() });
      await wait(400);
      $('.wrap-card')?.scrollIntoView({ block: 'center' });
      return !added ? 'the example in the add line was not read' : $('.wrap-card') ? '' : 'Today does not offer to wrap up';
    })()`);
    if (step('evening', !evening, evening)) {
      await probe('evening');
      await evalJs(`document.querySelector('.wrap-card').click()`);
      if (step('wrap-up', await waitFor(`!!document.querySelector('#scrim.on #wrapBody, #sheet #wrapBody')`, 3000), 'the sheet did not open')) {
        await probe('wrap-up');
        const sorted = await evalJs(`(async () => {
          const { st, ids, block } = window.__evening, $ = s => document.querySelector(s), bad = [];
          const wait = ms => new Promise(r => setTimeout(r, ms));
          const small = [...document.querySelectorAll('#wrapBody button')].filter(b => b.getBoundingClientRect().height < 44);
          if (small.length) bad.push('buttons under 44px: ' + small.map(b => b.textContent.trim()).join(', '));
          const cut = [...document.querySelectorAll('.wrap-pick')].filter(b => b.scrollWidth > b.clientWidth + 1);
          if (cut.length) bad.push('cut off: ' + cut.map(b => b.textContent).join(', '));
          $('#wrapBody [data-key="' + block + '"]').click(); await wait(100);
          if ($('#wrapBody [data-key="' + block + '"]').getAttribute('aria-pressed') !== 'true') bad.push('the block was not ticked');
          const pick = $('#wrapBody [data-id="' + ids[0] + '"][data-pick="later"]'); pick.focus(); pick.click(); await wait(200);
          if (st.S.tasks.find(x => x.id === ids[0]).due_date !== null) bad.push('"no date" kept the date');
          if (document.activeElement?.dataset.id !== ids[0]) bad.push('the pressed button lost focus');
          $('#wrapBody [data-act="wrapRest"][data-pick="tomorrow"]').click(); await wait(200);
          if (ids.slice(1).some(id => $('#wrapBody [data-id="' + id + '"][data-pick="tomorrow"]').getAttribute('aria-pressed') !== 'true')) bad.push('the rest did not move to tomorrow');
          const body = $('#sheet .sheet-body'); body.scrollTop = body.scrollHeight;
          return bad.join('; ');
        })()`);
        step('wrap-up', !sorted, sorted);
        await probe('wrap-up-sorted');
        await evalJs(`document.querySelector('[data-act="wrapClose"]').click()`);
        step('wrap-up', await waitFor(`!document.querySelector('#scrim.on') && !document.querySelector('.wrap-card')`, 3000), 'closing the day left the sheet or the card');
      }
    }
    await evalJs(`(() => { window.Date = window.__evening.Real; })()`);

    // ---- copy a day from Today, then a week from the calendar
    const copyFrom = async (name, route, kind) => {
      await evalJs(`document.querySelector('.tabbar [data-route="${route}"]').click()`);
      await sleep(400);
      await evalJs(`document.querySelector('[data-act="openCopy"]')?.scrollIntoView({ block: 'center' })`);
      await probe(name + '-button');
      await evalJs(`document.querySelector('[data-act="openCopy"][data-kind="${kind}"]')?.click()`);
      if (!step(name, await waitFor(`!!document.querySelector('#scrim.on') && !!document.querySelector('#copyBody')`, 3000), 'the sheet did not open')) return;
      const said = await evalJs(`(async () => {
        const st = await import('./js/state.js'), $ = s => document.querySelector(s), bad = [], wait = ms => new Promise(r => setTimeout(r, ms));
        const small = [...document.querySelectorAll('#copyBody button')].filter(b => b.getBoundingClientRect().height < 44);
        if (small.length) bad.push('buttons under 44px: ' + small.map(b => b.textContent.trim()).join(', '));
        const cut = [...document.querySelectorAll('.copy-day .dc-dow, .copy-week')].filter(b => b.scrollWidth > b.clientWidth + 1);
        if (cut.length) bad.push('cut off: ' + cut.map(b => b.textContent).join(', '));
        const grid = $('.copy-days')?.getBoundingClientRect(), cells = [...document.querySelectorAll('.copy-day')].map(b => b.getBoundingClientRect());
        if (cells.some(c => c.right > grid.right + 1 || c.left < grid.left - 1)) bad.push('the days do not fit side by side');
        const free = [...document.querySelectorAll('[data-act="copyPick"]:not([disabled])')].map(b => b.dataset.day).slice(1, 3);
        for (const day of free) { const b = $('[data-act="copyPick"][data-day="' + day + '"]'); b.focus(); b.click(); await wait(50); }
        if (document.activeElement?.dataset.day !== free[1]) bad.push('the pressed day lost focus');
        window.__copy = st.S.events.length;
        return bad.join('; ');
      })()`);
      step(name, !said, said);
      await probe(name);
      const undone = await evalJs(`(async () => {
        const st = await import('./js/state.js'), wait = ms => new Promise(r => setTimeout(r, ms));
        document.querySelector('[data-act="copyGo"]').click(); await wait(500);
        const n = st.S.events.length;
        document.querySelector('#toast .toast-act')?.click(); await wait(300);
        return n > window.__copy && st.S.events.length === window.__copy ? '' : 'blocks before, after and undone: ' + [window.__copy, n, st.S.events.length];
      })()`);
      step(name, !undone, undone);
    };
    await copyFrom('copy-day', 'today', 'day');
    await copyFrom('copy-week', 'calendar', 'week');

    // ---- share the week, and print it for real, into a PDF
    await evalJs(`document.querySelector('[data-act="openShareWeek"]')?.scrollIntoView({ block: 'center' })`);
    await probe('share-button');
    await evalJs(`document.querySelector('[data-act="openShareWeek"]')?.click()`);
    if (step('share-week', await waitFor(`!!document.querySelector('#scrim.on [data-act="shareSend"], #sheet [data-act="shareSend"]')`, 3000), 'the sheet did not open')) {
      await probe('share-week');
      const small = await evalJs(`[...document.querySelectorAll('.share-foot button')].filter(b => b.getBoundingClientRect().height < 44 || b.scrollWidth > b.clientWidth + 1).map(b => b.textContent.trim()).join(', ')`);
      step('share-week', !small, 'buttons under 44px or cut off: ' + small);
      await evalJs(`window.print = () => {}; document.querySelector('[data-act="sharePrint"]').click()`);
      const pdf = Buffer.from((await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: false })).data, 'base64');
      if (SHOTS) fs.writeFileSync(path.join(SHOTS, `${WIDTH}-week.pdf`), pdf);
      const sheets = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
      step('print-week', sheets === 1, `the week printed on ${sheets} pages`);
      step('print-week', await waitFor(`!document.querySelector('#printPage')`, 2000), 'the printed page stayed in the app');
      await closeTopSheet();
    }
    await evalJs(`document.querySelector('.tabbar [data-route="today"]').click()`);
    await sleep(400);

    // ---- a newer version, in an Android app that can update itself. The
    // plugin and version.json are made up here; nothing is downloaded.
    const newer = `(async () => {
      const real = window.__fetch ||= window.fetch.bind(window);
      window.fetch = (u, o) => String(u).endsWith('version.json') ? Promise.resolve(new Response(JSON.stringify({
        version: '99.10.0', notes: 'Plan a day by typing it, wrap it up in the evening, and see next week at a glance on every phone.',
        apkUrl: 'https://marchenry73.github.io/Cadence/downloads/cadence-latest.apk', versionCode: 999, size: 22099340, sha256: 'a'.repeat(64) }))) : real(u, o);
      window.Capacitor = { isNativePlatform: () => true, Plugins: { AppUpdate: {
        installed: async () => ({ version: '2.6.0', versionCode: 7 }), clear: async () => {}, install: async () => {},
        addListener: (e, fn) => { window.__progress = fn; },
        download: () => new Promise((ok, no) => { window.__refuse = () => no(Object.assign(new Error('x'), { code: 'damaged' })); }) } } };
      const { updater } = await import('./js/update.js');
      await updater.check();   // the look from opening the page may still be on its way, with the real file
      await updater.check(true);
      return !!document.querySelector('#updateBanner [data-act="updGo"]');
    })()`;
    if (step('update', await evalJs(newer), 'Today does not say that there is a newer version')) {
      await probe('update');
      const going = await evalJs(`(async () => {
        const $ = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms)), bad = [];
        const small = [...document.querySelectorAll('#updateBanner button')].filter(b => b.getBoundingClientRect().height < 44);
        if (small.length) bad.push('buttons under 44px: ' + small.map(b => b.textContent).join(', '));
        $('#updateBanner [data-act="updGo"]').focus(); $('#updateBanner [data-act="updGo"]').click(); await wait(50);
        for (const percent of [1, 30, 62]) window.__progress({ percent });
        const go = $('#updateBanner [data-act="updGo"]');
        if (!go.textContent.includes('62')) bad.push('no progress figure: ' + go.textContent);
        if (document.activeElement !== go) bad.push('the pressed button lost focus');
        if ($('#updateBanner [data-act="updLater"]')) bad.push('"Later" during the download');
        return bad.join('; ');
      })()`);
      step('update-going', !going, going);
      await probe('update-going');
      await evalJs(`window.__refuse()`);
      step('update-damaged', await waitFor(`!!document.querySelector('#updateBanner [role=alert]')`, 2000), 'a damaged download was not said');
      await probe('update-damaged');
      await evalJs(`document.querySelector('.tabbar [data-route="settings"]').click()`);
      await sleep(400);
      step('update-settings', await evalJs(`!document.querySelector('#updateBanner').innerHTML && !!document.querySelector('#updateRow [data-act="updGo"]')`), 'Settings should show the card and not the banner');
      await evalJs(`document.querySelector('#updateRow').scrollIntoView({ block: 'center' })`);
      await probe('update-settings');
      await evalJs(`document.querySelector('.tabbar [data-route="today"]').click()`);
      await sleep(400);
      await evalJs(`document.querySelector('#updateBanner [data-act="updLater"]').click()`);
      step('update', await evalJs(`!document.querySelector('#updateBanner').innerHTML`), '"Later" left the banner up');
      await evalJs(`localStorage.removeItem('cadence.updateLater')`);
    }

    // ---- "Continue with Google" as the Android app does it: the first try
    // is abandoned in the browser, the second comes back with a code
    await send('Page.navigate', { url: base + '?native' });
    if (step('native-google', await waitFor(`location.search === '?native' && !!document.getElementById('authGoogle')`, 15000), 'no Google button')) {
      if (step('update-signin', await evalJs(newer), 'the sign-in screen does not say that there is a newer version')) await probe('update-signin');
      await evalJs(`(() => { const on = []; let opened = 0;
        window.Capacitor = { isNativePlatform: () => true, Plugins: {
          App: { addListener: (e, fn) => { const h = { remove: () => on.splice(on.indexOf(fn), 1) }; if (e === 'appUrlOpen') on.push(fn); return Promise.resolve(h); } },
          Browser: { close: () => Promise.resolve(), open: async () => { if (++opened > 1) [...on].forEach(fn => fn({ url: 'com.yourname.kingdomos://auth?code=1' })); } } } };
        const b = document.getElementById('authGoogle'); b.click(); setTimeout(() => b.click(), 200); })()`);
      step('native-google', await waitFor(`!!document.querySelector('.tabbar')`, 5000), 'signed in with Google, but the sign-in screen stayed');
    }

    // ---- signed in, from a reset link
    await evalJs(`localStorage.setItem('phone-check.signedIn', ${JSON.stringify(LANG)})`);
    await send('Page.navigate', { url: base + '?signed-in' });
    if (step('new-password', await waitFor(`!!document.querySelector('#scrim.on') && !!document.getElementById('pwForm')`, 15000), 'a reset link did not open the new-password sheet')) {
      const submit = (a, b) => evalJs(`(() => { const f = document.getElementById('pwForm');
        f.elements.password.value = ${JSON.stringify(a)}; f.elements.repeat.value = ${JSON.stringify(b)};
        document.querySelector('[form=pwForm]').click(); })()`);
      await submit('long enough', 'different');
      step('new-password', await waitFor(`!!document.querySelector('#pwError .auth-error')`, 2000), 'a mismatch was not reported');
      await probe('new-password');
      await submit('long enough', 'long enough');
      step('new-password', await waitFor(`window.__password === 'long enough' && !document.querySelector('#scrim.on')`, 3000), 'the password was not saved, or the sheet stayed open');
    }
    await evalJs(`document.querySelector('.tabbar [data-route="settings"]')?.click()`);
    await evalJs(`document.querySelector('[data-act="doSignOut"]')?.scrollIntoView({ block: 'center' })`);
    await probe('settings-signed-in');
    await evalJs(`document.querySelector('[data-act="doSignOut"]')?.click()`);
    if (step('sign-out', await waitFor(`!!document.querySelector('#sheet2 .sheet-foot')`, 3000), 'the sign-out sheet did not open')) await probe('sign-out');

    // ---- another tab signs in as someone else
    const tell = id => evalJs(`window.__same = true; window.__auth.forEach(f => f('SIGNED_IN', { user: { id: '${id}' } }))`);
    await tell('u1');
    await sleep(500);
    step('account-change', await evalJs(`window.__same === true`), 'the same account signing in again restarted the app');
    await tell('u2').catch(() => {});
    step('account-change', await waitFor(`window.__same === undefined`, 5000), 'a different account signed in and this one’s screen stayed');

    let bad = 0;
    console.log(`phone-check at ${WIDTH}x${HEIGHT} (touch, ${LANG}, ${DARK ? 'dark' : 'light'})`);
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

module.exports = { launch, cdp };   // tools/make-icons.js draws in the same browser
if (require.main === module) main();
