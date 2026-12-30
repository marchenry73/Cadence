#!/usr/bin/env node
// Settings' support screens say "no connection" when they could not load.
//
// "Your messages", the support inbox and a ticket's conversation used to show
// "nothing yet" when the query failed, so offline, a customer waiting on a
// reply was told they had no tickets. test-support.js checks that support.js
// now throws; this runs the real Settings actions on top of it, the way a tap
// calls them, and reads what lands in the sheet.
//
//   node tools/test-support-view.js
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const mod = f => pathToFileURL(path.join(JS, f)).href;

function el(id) {
  const classes = new Set();
  const node = {
    id, tagName: 'DIV', style: {}, dataset: {}, inert: true, innerHTML: '', className: '',
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
    querySelector: sel => node.kids[sel] || null, querySelectorAll: () => [],
    contains: () => false, addEventListener() {}, kids: {}
  };
  return node;
}
const sheet = el('sheet'), sheetBody = el('sheetBody'), thread = el('thread');
sheet.kids['#thread'] = thread;
const nodes = { '#scrim': el('scrim'), '#sheet': sheet, '#sheet2': el('sheet2'), '#sheet .sheet-body': sheetBody };
const body = el('body');
globalThis.document = {
  documentElement: {}, body, activeElement: body,
  querySelector: sel => nodes[sel] || null, querySelectorAll: () => [],
  addEventListener() {}
};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
const mem = {};
globalThis.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; }
};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false, userAgent: 'test', language: 'en' }, configurable: true });

// The server: down answers the way supabase-js does when the fetch fails.
let down = true;
const TICKET = { id: 't1', ticket_no: 7, user_id: 'pat', subject: 'Sync broke', body: 'It stopped', created_at: '2026-12-01T10:00:00Z' };
const from = table => {
  const q = {
    select: () => q, order: () => q, limit: () => q, eq: () => q,
    then: (ok, no) => Promise.resolve(down
      ? { data: null, error: { message: 'TypeError: Failed to fetch' } }
      : { data: table === 'support_tickets' ? [structuredClone(TICKET)] : [], error: null }).then(ok, no)
  };
  return q;
};
globalThis.window = {
  cadenceRerender() {}, cadenceApplyAccent() {},
  supabase: { createClient: () => ({ from, rpc: async () => ({ data: true, error: null }) }) }
};

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

(async () => {
  let ui, N, S, EN;
  try {
    N = await import(mod('net.js'));
    ({ S } = await import(mod('state.js')));
    ({ EN } = await import(mod('i18n.js')));
    ui = await import(mod('ui.js'));
    await import(mod('view.settings.js'));
  } catch (e) {
    console.error('Could not import view.settings.js: ' + e.message);
    console.error('The support screens are untested. That is a failure, not a skip.');
    process.exit(1);
  }
  N.initNet();
  S.user = { id: 'pat' };
  const noConn = EN['msg.noConnection'];
  const press = (act, data = {}) => ui.runAction(act, { dataset: data, getAttribute: () => null, closest: () => sheet });
  const settle = () => new Promise(r => setTimeout(r, 20));

  await press('openMyTickets'); await settle();
  check('offline, "Your messages" says there is no connection',
    sheetBody.innerHTML.includes(noConn), sheetBody.innerHTML.slice(0, 80));
  check('...and not that there is nothing yet', !sheetBody.innerHTML.includes(EN['sup.noneYet']));

  await press('openInbox'); await settle();
  check('offline, the support inbox says there is no connection',
    sheetBody.innerHTML.includes(noConn), sheetBody.innerHTML.slice(0, 80));
  check('...and not "No messages yet."', !sheetBody.innerHTML.includes('No messages yet'));

  // Back online: the list loads; then the thread fails on its own.
  down = false;
  await press('openMyTickets'); await settle();
  check('online, "Your messages" lists the ticket', sheetBody.innerHTML.includes('Sync broke'),
    sheetBody.innerHTML.slice(0, 80));
  down = true;
  await press('openTicket', { i: '0', mine: '1' }); await settle();
  check('a conversation that failed to load still shows the opening message',
    thread.innerHTML.includes('It stopped'), thread.innerHTML.slice(0, 80));
  check('...and says the replies could not load', thread.innerHTML.includes(noConn), thread.innerHTML.slice(0, 120));

  down = false;
  await press('openTicket', { i: '0', mine: '1' }); await settle();
  check('online, the conversation has no error line', !thread.innerHTML.includes(noConn));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
