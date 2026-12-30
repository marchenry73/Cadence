#!/usr/bin/env node
// Wrap up the day: the evening card on Today, and the sheet that sorts what
// is left, pressed through the real actions.
//
//   node tools/test-wrapup.js
process.env.TZ = 'America/Toronto';
const path = require('path');
const { pathToFileURL } = require('url');
const mod = f => import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

const plain = () => ({ classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: {}, dataset: {},
  setAttribute() {}, removeAttribute() {}, getAttribute: () => null, addEventListener() {}, contains: () => false, closest: () => null,
  matches: () => false, querySelector: () => null, querySelectorAll: () => [], innerHTML: '', textContent: '', className: '', value: '',
  inert: false, isConnected: true, focus() { document.activeElement = this; } });

// The sheet's body, whose buttons are read back from the markup really drawn.
const wrapBody = plain();
const buttons = html => [...html.matchAll(/<button\b([^>]*)>/g)].map(([, tag]) => {
  const b = { ...plain(), tagName: 'BUTTON', tag };
  for (const [, k, v] of tag.matchAll(/data-(\w+)="([^"]*)"/g)) b.dataset[k] = v;
  return b;
});
wrapBody.querySelectorAll = () => buttons(wrapBody.innerHTML);
const closeBtn = { ...plain(), name: 'close' }, title = { ...plain(), name: 'title' };
const nodes = { '#sheet': plain(), '#sheet2': plain(), '#scrim': plain(), '#toast': plain(), '#wrapBody': wrapBody,
  '#sheet [data-act=wrapClose]': closeBtn, '#routeTitle': title };
const mm = () => ({ matches: false, addEventListener() {} });
globalThis.document = { documentElement: plain(), body: plain(), activeElement: null, addEventListener() {},
  querySelector: s => nodes[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: plain };
globalThis.window = { addEventListener() {}, cadenceRerender() {}, matchMedia: mm };
globalThis.matchMedia = mm;
globalThis.getComputedStyle = () => ({ fontSize: '16px' });
globalThis.requestAnimationFrame = f => f();
const mem = {};
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };

const RealDate = Date;
let now = 0;
const at = (h, m = 0, d = 14) => { now = new RealDate(2026, 11, d, h, m).getTime(); };
at(19);
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };

(async () => {
  const { setLang, t, LANGS } = await mod('i18n.js');
  const { S, isBlockDone, occurrencesOn } = await mod('state.js');
  const { runAction, closeSheet } = await mod('ui.js');
  const { wrapCard, eveningFrom } = await mod('wrapup.js');
  const view = (await mod('view.today.js')).default;
  await setLang('en');
  S.guest = true; S.user = { id: 'u1' };
  S.prefs = { ...S.prefs, haptics: false, clock24: true, focus_start: 540, focus_end: 1020 };
  const TODAY = '2026-12-14', TOMORROW = '2026-12-15', YESTERDAY = '2026-12-13';
  const T = (id, title, due_date, more) => ({ id, user_id: 'u1', title, due_date, est_min: 30, ...more });
  const reset = () => { S.day = TODAY; S.events = []; S.routines = []; S.tasks = []; S.goals = []; S.categories = []; S.activity = []; };
  const task = id => S.tasks.find(x => x.id === id);
  const html = () => nodes['#sheet'].innerHTML;
  const open = () => { runAction('openWrapUp', plain()); wrapBody.innerHTML = /id="wrapBody">([\s\S]*)<\/div><\/div>/.exec(html())?.[1] ?? html(); };
  const find = (act, data = {}) => buttons(wrapBody.innerHTML).find(b => b.dataset.act === act && Object.keys(data).every(k => b.dataset[k] === data[k]));
  const press = (act, data) => { const b = find(act, data); if (!b) throw new Error(`no ${act} ${JSON.stringify(data)}`); runAction(act, b); return b; };
  const pressed = (act, data) => /aria-pressed="true"/.test(find(act, data)?.tag || '');

  // ------------------------------------------------- when the card shows
  reset(); S.tasks = [T('a', 'Brief', TODAY)];
  check('evening: Today offers to wrap up, and says how much is left', view.render().includes('data-act="openWrapUp"') && wrapCard().includes('To sort out: 1'));
  at(16, 59);
  check('...not before the focus hours are over', wrapCard() === '');
  at(17);
  check('...and from the minute they are', wrapCard() !== '');
  S.day = TOMORROW;
  check('another day on screen does not show it', !view.render().includes('openWrapUp'));
  S.day = TODAY;
  S.prefs.focus_end = 60; S.prefs.focus_start = 1200;
  check('focus hours past midnight: from 20:00', eveningFrom() === 1200);
  S.prefs.focus_start = 300; S.prefs.focus_end = 660;
  check('an early shift: not before 15:00', eveningFrom() === 900);
  S.prefs.focus_start = 540; S.prefs.focus_end = 1020;
  at(19); reset();
  check('a day with nothing in it is not asked about', wrapCard() === '');
  S.tasks = [T('b', 'Someday', null), T('c', 'Later', TOMORROW)];
  check('...nor tasks that were not for today', wrapCard() === '');
  S.tasks = [T('d', 'Paid', TODAY, { done_at: new Date().toISOString() })];
  check('a day where all is done can still be looked at', wrapCard().includes(t('wrap.clear')));
  S.tasks = []; S.events = [{ id: 'e', user_id: 'u2', title: 'Theirs', day: TODAY, start_min: 540, end_min: 600 }];
  check('a teammate\'s block is not mine to sort out', wrapCard() === '');

  // ------------------------------------------------- what the sheet shows
  reset();
  S.events = [
    { id: 'e1', user_id: 'u1', title: 'Gym <b>', day: TODAY, start_min: 360, end_min: 420 },
    { id: 'e2', user_id: 'u1', title: 'Dinner', day: TODAY, start_min: 1170, end_min: 1230 },
    { id: 'e3', user_id: 'u1', title: 'Standup', day: TOMORROW, start_min: 555, end_min: 570 }];
  S.tasks = [T('a', 'Brief', TODAY), T('b', 'Tax', YESTERDAY), T('c', 'Call', TODAY), T('d', 'Paid', TODAY, { done_at: new Date().toISOString() }),
    T('x', 'Theirs', TODAY, { user_id: 'u2' })];
  S.activity = [{ id: 'f', user_id: 'u1', kind: 'focus', minutes: 50, at: new Date().toISOString() }];
  open();
  check('it lists what was finished, and the focus time', wrapBody.innerHTML.includes('<li>Paid</li>') && wrapBody.innerHTML.includes('Focus 50m'));
  check('it asks about the block that is over, not the one still to come', !!find('wrapBlock', { key: 'e:e1' }) && !find('wrapBlock', { key: 'e:e2' }));
  check('titles are escaped', wrapBody.innerHTML.includes('Gym &lt;b&gt;') && !wrapBody.innerHTML.includes('Gym <b>'));
  check('unfinished: mine, today and older, the overdue one marked', ['a', 'b', 'c'].every(id => find('wrapTask', { id })) && !find('wrapTask', { id: 'x' })
    && (wrapBody.innerHTML.match(/>Overdue</g) || []).length === 1);
  check('it says what tomorrow starts with', wrapBody.innerHTML.includes('Blocks: 1, first at 09:15'));
  check('every choice names its task for a screen reader', buttons(wrapBody.innerHTML).filter(b => b.dataset.act === 'wrapTask').every(b => /aria-label="[^":]+: [^"]+"/.test(b.tag)));

  // ------------------------------------------------- sorting it
  press('wrapBlock', { key: 'e:e1' });
  const gym = occurrencesOn(TODAY).find(o => o.id === 'e1');
  check('a block is ticked off, and stays on the list', isBlockDone(gym, TODAY) && pressed('wrapBlock', { key: 'e:e1' }));
  press('wrapBlock', { key: 'e:e1' });
  check('...and tapping again takes it back', !isBlockDone(gym, TODAY) && !pressed('wrapBlock', { key: 'e:e1' }));

  press('wrapTask', { id: 'b', pick: 'tomorrow' });
  check('tomorrow: the task moves there at once', task('b').due_date === TOMORROW && pressed('wrapTask', { id: 'b', pick: 'tomorrow' }));
  check('...the row keeps focus', document.activeElement?.dataset?.id === 'b' && document.activeElement.dataset.pick === 'tomorrow');
  check('...and tomorrow counts it', wrapBody.innerHTML.includes('Tasks: 1 (30m)'));
  press('wrapTask', { id: 'b', pick: 'tomorrow' });
  check('...tapped again, it goes back to its own day, not to today', task('b').due_date === YESTERDAY);
  press('wrapTask', { id: 'b', pick: 'done' });
  check('done: finished, on the day it was for', !!task('b').done_at && task('b').due_date === YESTERDAY);
  press('wrapTask', { id: 'b', pick: 'later' });
  check('changing to "no date" is one choice, not two', !task('b').done_at && task('b').due_date === null && !pressed('wrapTask', { id: 'b', pick: 'done' }));
  check('...and the task still exists', !!task('b') && task('b').title === 'Tax');

  press('wrapRest', { pick: 'tomorrow' });
  check('the rest to tomorrow: only those without an answer', task('a').due_date === TOMORROW && task('c').due_date === TOMORROW && task('b').due_date === null);
  check('...someone else\'s and finished ones are left alone', task('x').due_date === TODAY && task('d').due_date === TODAY);
  check('...the button is gone, so focus goes to the way out', !find('wrapRest') && document.activeElement === closeBtn);

  S.tasks = S.tasks.filter(x => x.id !== 'c');
  press('wrapTask', { id: 'a', pick: 'later' });
  check('a task deleted elsewhere meanwhile just leaves the list', !find('wrapTask', { id: 'c' }) && task('a').due_date === null);

  // ------------------------------------------------- closing
  document.activeElement = null;
  runAction('wrapClose', closeBtn);
  check('closing puts the card away and focus on the heading', wrapCard() === '' && document.activeElement === title);
  check('a guest leaves nothing on the device', !Object.keys(mem).length, Object.keys(mem).join());
  at(19, 0, 15); S.tasks = [T('n', 'New', TOMORROW)];
  check('the next evening it is back', wrapCard() !== '');

  at(23, 58, 14); S.tasks = [T('n', 'Late', TODAY)];
  S.user = { id: 'u3' }; S.tasks[0].user_id = 'u3';
  check('another account on this device gets its own', wrapCard() !== '');
  open(); at(0, 3, 15);
  press('wrapTask', { id: 'n', pick: 'tomorrow' });
  check('past midnight, "tomorrow" is still the day after the one being closed', task('n').due_date === TOMORROW);
  closeSheet();

  // A second copy of the module is what the next launch of the app sees.
  const relaunched = await import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', 'wrapup.js')).href + '?again');
  at(19); reset(); S.guest = false; S.user = { id: 'u5' }; S.tasks = [{ ...T('a', 'A', TODAY), user_id: 'u5' }];
  check('signed in: the card is there after a relaunch', relaunched.wrapCard() !== '');
  runAction('openWrapUp', plain()); runAction('wrapClose', closeBtn);
  check('...and stays closed after the next one', (await import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', 'wrapup.js')).href + '?third')).wrapCard() === '');
  S.guest = true;

  // ------------------------------------------------- every language
  for (const { code } of LANGS) {
    await setLang(code); at(19); reset(); S.user = { id: 'u4' };
    S.tasks = [{ ...T('a', 'A', TODAY), user_id: 'u4' }, { ...T('b', 'B', TODAY), user_id: 'u4' }];
    S.events = [{ id: 'e', user_id: 'u4', title: 'E', day: TOMORROW, start_min: 540, end_min: 600 }];
    open();
    check(`${code}: no slot left unfilled, no key shown raw`, !/\{\w+\}|wrap\.\w+/.test((wrapCard() + html()).replace(/data-act="[^"]*"/g, '')));
    closeSheet();
  }

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
