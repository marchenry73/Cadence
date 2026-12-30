#!/usr/bin/env node
// A sheet opened right after another one closed must stay open.
//
// closeSheet() slides the sheet out and tears it down 190 ms later: it empties
// the markup, makes the layer inert and, if it was the last sheet, turns the
// scrim off. That timer did not check whether the same layer had been opened
// again in the meantime. Escape hands focus straight back to the control that
// opened the sheet, so Escape then Enter (or a double tap of the same block)
// reopens it inside that window, and 190 ms later the new sheet was blanked,
// made inert and left with no scrim, while still counting as open.
//
//   node tools/test-sheet-reopen.js
//
// Runs the real openSheet() and closeSheet() against stand-in elements.
const path = require('path');
const { pathToFileURL } = require('url');

const JS = path.join(__dirname, '..', 'www', 'js');
const mod = f => pathToFileURL(path.join(JS, f)).href;

function el(id) {
  const classes = new Set();
  return {
    id, tagName: 'DIV', style: {}, dataset: {}, inert: true, innerHTML: '', className: '',
    classList: {
      add: c => classes.add(c), remove: c => classes.delete(c),
      contains: c => classes.has(c)
    },
    querySelector: () => null, querySelectorAll: () => [],
    contains: () => false, addEventListener() {}
  };
}
const nodes = { '#scrim': el('scrim'), '#sheet': el('sheet'), '#sheet2': el('sheet2') };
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
globalThis.window = { cadenceRerender() {} };

let failed = 0, total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const isOpen = (wrap, title) =>
  wrap.innerHTML.includes(title) && !wrap.inert && nodes['#scrim'].classList.contains('on');

(async () => {
  let ui;
  try {
    ui = await import(mod('ui.js'));
  } catch (e) {
    console.error('Could not import ui.js: ' + e.message);
    console.error('Sheets are untested. That is a failure, not a skip.');
    process.exit(1);
  }
  const sheet = nodes['#sheet'], sheet2 = nodes['#sheet2'], scrim = nodes['#scrim'];

  // Plain open and close still tear down.
  ui.openSheet({ title: 'First' });
  check('a sheet opens', isOpen(sheet, 'First'));
  ui.closeSheet();
  await wait(250);
  check('closing empties it, makes it inert and turns the scrim off',
    sheet.innerHTML === '' && sheet.inert && !scrim.classList.contains('on'));

  // Escape, then Enter on the opener, inside the 190 ms slide-out.
  ui.openSheet({ title: 'Block A' });
  ui.closeSheet();
  await wait(40);
  ui.openSheet({ title: 'Block A again' });
  await wait(250);
  check('a sheet reopened during the slide-out keeps its content',
    sheet.innerHTML.includes('Block A again'), JSON.stringify(sheet.innerHTML.slice(0, 40)));
  check('it is not made inert', !sheet.inert);
  check('the scrim stays on under it', scrim.classList.contains('on'));
  check('the page stays locked under it', body.classList.contains('sheet-open'));
  ui.closeSheet();
  await wait(250);
  check('closing that one still tears it down', sheet.innerHTML === '' && sheet.inert
    && !scrim.classList.contains('on'));

  // A confirmation closes, and another is asked straight away on the same
  // layer, over an editor that stays open.
  ui.openSheet({ title: 'Editor' });
  ui.openSheet({ title: 'Sure?', layer: 2 });
  ui.closeSheet();
  await wait(40);
  ui.openSheet({ title: 'Really sure?', layer: 2 });
  await wait(250);
  check('a second confirmation opened during the first one\'s exit stays',
    isOpen(sheet2, 'Really sure?'));
  check('the editor underneath is untouched', sheet.innerHTML.includes('Editor'));
  ui.closeSheet();
  await wait(250);
  check('closing the confirmation leaves the editor open', isOpen(sheet, 'Editor')
    && sheet2.innerHTML === '');
  ui.closeSheet();
  await wait(250);
  check('and closing the editor turns the scrim off', !scrim.classList.contains('on'));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
