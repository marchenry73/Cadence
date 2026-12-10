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

const html = fs.readFileSync(path.join(__dirname, '..', 'www', 'book.html'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '..', 'www', 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'www', 'sw.js'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (scripts.length !== 1) throw new Error('expected one inline script in book.html, found ' + scripts.length);
const SRC = scripts[0];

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

function boot({ sdk = true, slug = 'sam', rpc = {} } = {}) {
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
    location: { search: slug ? '?u=' + slug : '', hash: '', reload() { page.reloaded = true; } },
    URLSearchParams, Date, Promise, String, Number, Math, Set, Error, console
  };
  ctx.window = sdk ? { supabase } : {};
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return ctx;
}
const tick = () => new Promise(r => setTimeout(r, 0));
const linkOk = () => ({ data: [LINK], error: null });
const netErr = () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } });

(async () => {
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
    ok(/Couldn't load this page/.test(page.app), 'shows an error card, not an endless "Loading…"');
    ok(/role="alert"/.test(page.app) && page.focused === 'head', 'the error is an alert and its heading takes focus');
    ctx.retry();
    ok(page.reloaded, 'Try again reloads the page (the only way to fetch the SDK again)');
  }

  console.log('Network error loading the link');
  {
    boot({ rpc: { public_booking_link: netErr, public_booked_times: () => ({ data: [], error: null }) } });
    await tick(); await tick();
    ok(/Couldn't load this page/.test(page.app), 'says it could not load');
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
    ok(/Couldn't load/.test(page.app), 'first load fails');
    up = true;
    ctx.retry();
    await tick(); await tick();
    ok(/Intro call/.test(page.app), 'Try again loads the link without a reload');
  }

  console.log('Booked-times failure is a failed load');
  {
    boot({ rpc: { public_booking_link: linkOk, public_booked_times: netErr } });
    await tick(); await tick();
    ok(/Couldn't load this page/.test(page.app), 'does not render times it cannot vouch for');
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
    ok(/aria-label="[^"]+: (\d+ openings?|no openings)"/.test(page.app), 'day buttons say how many openings');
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
    ok(/Couldn't reach the server/.test(page.els.bMsg.textContent), 'explains the connection failed, not "TypeError: Failed to fetch"');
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
    ok(/Couldn't reach the server/.test(page.els.bMsg.textContent), 'a rejected promise is handled the same way');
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
    ok(/You're booked/.test(page.app) && page.focused === 'head', 'confirms, with focus on the confirmation');
    ok(/Join the meeting/.test(page.app), 'shows the meeting link');
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
