#!/usr/bin/env node
// The public booking page (www/book.html), run for real.
//
// This is the one page strangers see, and every failure on it used to be
// silent or wrong:
//   - SDK blocked or offline: `supabase.createClient` threw at the top of the
//     script and the page sat on "Loading…" forever.
//   - Network error fetching the link: reported as "Link not found".
//   - Booked-times call failed: ignored, so taken times showed as open and
//     the visitor learned otherwise only when the booking was refused.
//   - "That slot was just taken": shown raw, with the dead slot still selected.
//   - Slots were <div onclick>, unreachable by keyboard.
//
// The inline script is evaluated in a vm context with a fake document and a
// scripted supabase client, then driven the way the page's onclick handlers
// drive it.
//
//   node tools/test-book.js
process.env.TZ = 'America/Toronto';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

const WWW = path.join(__dirname, '..', 'www');
const html = fs.readFileSync(path.join(WWW, 'book.html'), 'utf8');
const index = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(WWW, 'sw.js'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (scripts.length !== 1) throw new Error('expected one inline script in book.html, found ' + scripts.length);
// The page loads its strings with import('./js/i18n.js'). A vm script has no
// module loader, so that one call is pointed at a function that imports the
// REAL module, resolved against book.html as a browser would.
const IMPORTS = (scripts[0].match(/\bimport\(/g) || []).length;
if (IMPORTS !== 1) throw new Error('expected one import() in book.html, found ' + IMPORTS);
const SRC = scripts[0].replace(/\bimport\(/, '__import(');
const realImport = spec => import(pathToFileURL(path.join(WWW, spec)).href);
// setLang (in the real i18n.js, running in this context) sets lang/dir here.
globalThis.document = { documentElement: {} };

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name); }
}

const LINK = {
  link_id: 'L1', host_id: 'H1', title: 'Intro call', blurb: 'A quick chat',
  duration_min: 30, lead_hours: 0, horizon_days: 3,
  routines: [], events: [], day_start: 9, day_end: 11,
  host_name: 'Sam', meeting_url: 'https://meet.example/x'
};

// Minimal element: what the script reads and writes, nothing more.
function el(id) {
  return {
    id, value: '', className: '', textContent: '', disabled: false, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    focus() { page.focused = this.id; },
    scrollIntoView() { page.scrolled = this.id; }
  };
}
let page;

// rpc returns a thenable with no .catch(), like postgrest-js's builder.
const thenable = p => ({ then: (a, b) => p.then(a, b) });

function boot({ sdk = true, slug = 'sam', rpc = {}, langs = ['en-US'], query: extra = '', strings = true } = {}) {
  page = { app: '', focused: null, scrolled: null, reloaded: false, calls: [], els: {} };
  // Setting innerHTML builds fresh elements for exactly what the markup holds,
  // as a browser would: an element from the previous render is gone.
  const app = {
    get innerHTML() { return page.app; },
    set innerHTML(v) {
      page.app = v; page.els = {};
      for (const [, id] of v.matchAll(/ id="(\w+)"/g)) page.els[id] = el(id);
      for (const [, k, n] of v.matchAll(/data-(day|slot)="(\d+)"/g)) page.els[k + n] = el(k + n);
    }
  };
  const query = sel => {
    if (sel === '#app') return app;
    const m = sel.match(/^#(\w+)$/);
    const attr = sel.match(/^\[data-(day|slot)="(\d+)"\]$/);
    const key = m ? m[1] : attr ? attr[1] + attr[2] : null;
    return (key && page.els[key]) || null;
  };
  const supabase = {
    createClient: () => ({
      rpc: (name, args) => {
        page.calls.push(name);
        const h = rpc[name];
        return thenable(Promise.resolve().then(() => (h ? h(args) : { data: null, error: null })));
      }
    })
  };
  const ctx = {
    document: { querySelector: query },
    location: { search: (slug ? '?u=' + slug : '?') + extra, hash: '', reload() { page.reloaded = true; } },
    navigator: { languages: langs, language: langs[0] },
    // strings:false is the language module failing to load (offline, blocked).
    __import: strings ? realImport : () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')),
    URLSearchParams, Date, Promise, String, Number, Math, Set, Error, Intl,
    console: { ...console, warn() {} }  // the expected "strings failed" warning
  };
  ctx.window = sdk ? { supabase } : {};
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return ctx;
}
// The strings import is real; main() loads every module once up front so in
// the boots it resolves from the module cache, and a short tick is enough.
const tick = () => new Promise(r => setTimeout(r, 5));
const linkOk = () => ({ data: [LINK], error: null });
const netErr = () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } });

(async () => {
  const { EN, LANGS } = await realImport('./js/i18n.js');
  for (const l of LANGS) if (l.code !== 'en') await realImport(`./js/lang/${l.code}.js`);

  console.log('SDK URL');
  {
    const url = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
    ok(html.includes(`<script src="${url}"`), 'book.html loads the same SDK URL as index.html');
    ok(index.includes(`<script src="${url}"`), 'index.html still loads that URL');
    ok(sw.includes(`'${url}'`), 'and it is the URL sw.js caches');
  }

  console.log('SDK missing');
  {
    const ctx = boot({ sdk: false });
    await tick();
    ok(/Couldn’t load this page/.test(page.app), 'shows an error card, not an endless "Loading…"');
    ok(/role="alert"/.test(page.app) && page.focused === 'head', 'the error is an alert and its heading takes focus');
    ctx.retry();
    ok(page.reloaded, 'Try again reloads the page (the only way to fetch the SDK again)');
  }

  console.log('Network error loading the link');
  {
    boot({ rpc: { public_booking_link: netErr, public_booked_times: () => ({ data: [], error: null }) } });
    await tick(); await tick();
    ok(/Couldn’t load this page/.test(page.app), 'says it could not load');
    ok(!/Link not found/.test(page.app), 'does not claim the link does not exist');
    ok(/Nothing has been booked/.test(page.app), 'reassures that nothing was booked');
    ok(/onclick="retry\(\)"/.test(page.app), 'offers Try again');
  }

  console.log('Retry recovers');
  {
    let up = false;
    const ctx = boot({ rpc: {
      public_booking_link: () => (up ? linkOk() : netErr()),
      public_booked_times: () => ({ data: [], error: null })
    } });
    await tick(); await tick();
    ok(/Couldn’t load/.test(page.app), 'first load fails');
    up = true;
    ctx.retry();
    await tick(); await tick();
    ok(/Intro call/.test(page.app), 'Try again loads the link without a reload');
  }

  console.log('Booked-times failure is a failed load');
  {
    boot({ rpc: { public_booking_link: linkOk, public_booked_times: netErr } });
    await tick(); await tick();
    ok(/Couldn’t load this page/.test(page.app), 'does not render times it cannot vouch for');
  }

  console.log('Link not found');
  {
    boot({ rpc: { public_booking_link: () => ({ data: [], error: null }), public_booked_times: () => ({ data: [], error: null }) } });
    await tick(); await tick();
    ok(/Link not found/.test(page.app), 'an empty result is "not found"');
    ok(!/retry\(\)/.test(page.app), 'with no pointless Try again');
  }

  console.log('No slug');
  {
    boot({ slug: '' });
    await tick();
    ok(/No link specified/.test(page.app), 'explains a link is needed');
    ok(page.calls.length === 0, 'and calls nothing');
  }

  console.log('Rendering and keyboard');
  {
    const ctx = boot({ rpc: { public_booking_link: linkOk, public_booked_times: () => ({ data: [], error: null }) } });
    await tick(); await tick();
    ok(page.calls.includes('public_booking_link') && page.calls.includes('public_booked_times'), 'fetches link and booked times');
    ok(!/<div class="slot[ "]/.test(page.app) && /<button type="button" class="slot/.test(page.app), 'slots are buttons, not divs');
    ok(/aria-pressed="false"[^>]*onclick="pickSlot/.test(page.app), 'slots expose pressed state');
    ok(/data-day="\d+" aria-pressed="true"/.test(page.app), 'the selected day is pressed');
    ok(/aria-label="[^"]+, (open times: \d+|no open times)"/.test(page.app), 'day buttons say how many open times');
    const firstSlot = page.app.match(/data-slot="(\d+)"/)[1];
    ctx.pickSlot(Number(firstSlot));
    ok(page.focused === 'slot' + firstSlot, 'picking a slot keeps focus on that slot after the repaint');
    ok(page.scrolled === 'bForm', 'and scrolls the form into view');
    ok(/<label for="bName">/.test(page.app) && /<label for="bEmail">/.test(page.app) && /<label for="bNote">/.test(page.app), 'labels are tied to their fields');
    ok(/autocomplete="name"/.test(page.app) && /autocomplete="email"/.test(page.app), 'name and email autofill');
    ctx.pickDay(1);
    ok(page.focused === 'day1', 'picking a day keeps focus on that day');
    ok(!/id="bForm"/.test(page.app), 'and clears the selected slot');
  }

  console.log('Validation');
  {
    const ctx = boot({ rpc: { public_booking_link: linkOk, public_booked_times: () => ({ data: [], error: null }) } });
    await tick(); await tick();
    ctx.pickSlot(0);
    ctx.document.querySelector('#bName').value = '';
    await ctx.submit();
    ok(page.focused === 'bName' && page.els.bName.attrs['aria-invalid'] === 'true', 'missing name: focus and aria-invalid on the name');
    ok(!page.calls.includes('create_booking'), 'nothing is sent');
    page.els.bName.value = 'Alex';
    page.els.bEmail.value = 'alex@nowhere';
    await ctx.submit();
    ok(page.focused === 'bEmail' && page.els.bEmail.attrs['aria-invalid'] === 'true', '"alex@nowhere" is rejected (the old check only wanted an @)');
    ok(page.els.bName.attrs['aria-invalid'] === 'false', 'and the fixed name is no longer marked invalid');
  }

  console.log('Slot taken while choosing');
  {
    let booked = [];
    const ctx = boot({ rpc: {
      public_booking_link: linkOk,
      public_booked_times: () => ({ data: booked, error: null }),
      create_booking: a => {
        booked = [{ starts_at: a.slot_start, ends_at: new Date(Date.parse(a.slot_start) + 30 * 60e3).toISOString() }];
        return { data: null, error: { message: 'That slot was just taken' } };
      }
    } });
    await tick(); await tick();
    const before = (page.app.match(/class="slot /g) || []).length;
    ctx.pickSlot(0);
    page.els.bName.value = 'Alex'; page.els.bEmail.value = 'alex@example.com';
    await ctx.submit();
    const after = (page.app.match(/class="slot /g) || []).length;
    ok(/Someone just booked that time/.test(page.app) && /role="alert"/.test(page.app), 'says the time was taken, as an alert above the times');
    ok(after === before - 1, `the taken time disappears from the list (${before} -> ${after})`);
    ok(!/id="bForm"/.test(page.app), 'the dead selection is cleared');
    ok(page.focused === 'head', 'focus goes to the heading, not <body>');
    ctx.pickSlot(0);
    ok(!/Someone just booked/.test(page.app), 'the notice clears on the next pick');
  }

  console.log('Network error while booking');
  {
    const ctx = boot({ rpc: { public_booking_link: linkOk, public_booked_times: () => ({ data: [], error: null }), create_booking: netErr } });
    await tick(); await tick();
    ctx.pickSlot(0);
    page.els.bName.value = 'Alex'; page.els.bEmail.value = 'alex@example.com';
    await ctx.submit();
    ok(/Couldn’t reach the server/.test(page.els.bMsg.textContent), 'explains the connection failed, not "TypeError: Failed to fetch"');
    ok(page.els.bGo.disabled === false, 'the button is usable again');
    ok(/id="bForm"/.test(page.app), 'and what they typed is still there');
  }

  console.log('Thrown rejection while booking');
  {
    const ctx = boot({ rpc: { public_booking_link: linkOk, public_booked_times: () => ({ data: [], error: null }), create_booking: () => { throw new TypeError('Failed to fetch'); } } });
    await tick(); await tick();
    ctx.pickSlot(0);
    page.els.bName.value = 'Alex'; page.els.bEmail.value = 'alex@example.com';
    await ctx.submit();
    ok(/Couldn’t reach the server/.test(page.els.bMsg.textContent), 'a rejected promise is handled the same way');
    ok(page.els.bGo.disabled === false, 'and does not leave the button stuck disabled');
  }

  console.log('Success');
  {
    let sent;
    const ctx = boot({ rpc: { public_booking_link: linkOk, public_booked_times: () => ({ data: [], error: null }), create_booking: a => { sent = a; return { data: 'id', error: null }; } } });
    await tick(); await tick();
    ctx.pickSlot(0);
    page.els.bName.value = ' Alex '; page.els.bEmail.value = 'alex@example.com';
    await ctx.submit();
    ok(sent && sent.visitor_name === 'Alex' && sent.visitor_note === null, 'sends trimmed name and a null empty note');
    ok(/You’re booked/.test(page.app) && page.focused === 'head', 'confirms, with focus on the confirmation');
    ok(/Join the meeting/.test(page.app), 'shows the meeting link');
  }

  console.log('Every string the page asks for exists');
  {
    const keys = [...new Set([...SRC.matchAll(/\bT\('([\w.]+)'/g)].map(m => m[1]))];
    const missing = keys.filter(k => !(k in EN));
    ok(keys.length >= 30, `book.html asks for ${keys.length} keys`);
    ok(!missing.length, 'all of them are in EN' + (missing.length ? ': ' + missing.join(', ') : ''));
    // The old literals, so a hardcoded English line cannot creep back in.
    const OLD = ['Couldn\'t load this page', 'Link not found', 'No openings this day', 'Your name<',
      'Confirm booking<', "You're booked", 'Join the meeting<', 'Scheduling by <a', 'Enter your name.\''];
    const left = OLD.filter(s => SRC.includes(s));
    ok(!left.length, 'no English literal is left in the script' + (left.length ? ': ' + left.join(' | ') : ''));
  }

  // Booking flow in one language: load, pick the first slot, fail on the
  // network, then succeed. Returns what each step showed.
  async function flow(opts) {
    let fails = 1;
    const ctx = boot({ ...opts, rpc: {
      public_booking_link: linkOk, public_booked_times: () => ({ data: [], error: null }),
      create_booking: () => (fails-- > 0 ? netErr() : { data: 'id', error: null })
    } });
    await tick(); await tick();
    const list = page.app;
    ctx.pickSlot(0);
    const form = page.app;
    page.els.bName.value = 'Alex'; page.els.bEmail.value = 'alex@example.com';
    await ctx.submit();
    const netMsg = page.els.bMsg.textContent;
    await ctx.submit();
    return { list, form, netMsg, done: page.app, title: ctx.document.title };
  }

  console.log('German visitor');
  {
    const r = await flow({ langs: ['de-DE', 'en'] });
    const de = (await realImport('./js/lang/de.js')).default;
    ok(globalThis.document.documentElement.lang === 'de', 'the browser\'s language picks the pack');
    ok(r.title === de['book.title'], 'the tab title is translated: ' + r.title);
    ok(r.list.includes(de['book.timeGroup']) && r.list.includes(de['book.foot'].split('{app}')[0]), 'labels and footer are German');
    // Which slots are left depends on the hour the test runs, so check the
    // format: the German clock pads the hour, the English one says am/pm.
    ok(/class="slot[^>]*>\d\d:\d\d</.test(r.list) && !/\d(am|pm)</.test(r.list), 'times use the German clock (09:00), not 9am');
    ok(/aria-label="(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag)/.test(r.list), 'day names are German');
    ok(r.form.includes(de['book.confirm']) && r.form.includes(de['book.name']), 'the form is German');
    ok(r.netMsg === de['book.netErr'], 'the network error is German');
    ok(r.done.includes(de['book.booked']) && r.done.includes('alex@example.com'), 'so is the confirmation, with the email filled in');
    ok(!/Couldn’t|Confirm booking|Your name|open times|You’re booked/.test(r.list + r.form + r.done), 'no English on any step');
  }

  console.log('Arabic visitor');
  {
    const r = await flow({ langs: ['ar-EG'] });
    const ar = (await realImport('./js/lang/ar.js')).default;
    ok(globalThis.document.documentElement.dir === 'rtl', 'the page is laid out right to left');
    ok(r.done.includes(ar['book.booked']), 'and confirms in Arabic');
  }

  console.log('Language choice');
  {
    await flow({ langs: ['ja-JP'], query: '&lang=fr' });
    ok(globalThis.document.documentElement.lang === 'fr', '?lang= beats the browser (a host can pick for their client)');
    await flow({ langs: ['xx-YY', 'es-MX'] });
    ok(globalThis.document.documentElement.lang === 'es', 'an unknown first choice falls through to the next');
    const r = await flow({ langs: ['xx'] });
    ok(globalThis.document.documentElement.lang === 'en' && globalThis.document.documentElement.dir === 'ltr', 'nothing known: English, left to right');
    ok(/class="slot[^>]*>\d{1,2}(:\d\d)?(am|pm)</.test(r.list), 'English keeps the app\'s compact 9am');
  }

  console.log('Server wording only in English');
  {
    const run = async langs => {
      const ctx = boot({ langs, rpc: { public_booking_link: linkOk, public_booked_times: () => ({ data: [], error: null }),
        create_booking: () => ({ data: null, error: { message: 'Bookings are paused for this link' } }) } });
      await tick(); await tick();
      ctx.pickSlot(0);
      page.els.bName.value = 'Alex'; page.els.bEmail.value = 'alex@example.com';
      await ctx.submit();
      return page.els.bMsg.textContent;
    };
    ok(await run(['en']) === 'Bookings are paused for this link', 'English shows the server\'s reason');
    const ja = (await realImport('./js/lang/ja.js')).default;
    ok(await run(['ja']) === ja['book.genericErr'], 'Japanese gets its own generic line, not an English sentence');
  }

  console.log('Strings fail to load');
  {
    const ctx = boot({ strings: false });
    await tick(); await tick();
    ok(/Couldn’t load this page/.test(page.app) && /role="alert"/.test(page.app), 'an English error card, not "…" forever or raw keys');
    ok(!/book\.|common\./.test(page.app), 'no raw key shows');
    ok(page.calls.length === 0, 'and nothing is fetched');
    ctx.retry();
    ok(page.reloaded, 'Try again reloads (a failed module import can stay failed)');
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
