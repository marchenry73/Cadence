// Give someone else your week: one printed page for the fridge, or a message.
//
// Only titles and times leave the app. Notes, images and goals do not, and the
// sheet shows exactly what will go.
import { S, occurrencesOn, catColor } from './state.js';
import { t, dateLabel } from './i18n.js';
import { esc, fmtRange, addDays } from './util.js';
import { openSheet, closeSheet, registerActions, haptic, toast, $ } from './ui.js';

const native = () => !!window.Capacitor?.isNativePlatform?.();
// Android's web view has no print dialog: print() is there and does nothing.
const canPrint = () => !native() && typeof window.print === 'function';

const short = day => dateLabel(day, { month: 'short', day: 'numeric' });
const long = day => dateLabel(day, { weekday: 'long', month: 'short', day: 'numeric' });
const time = o => fmtRange(o.start, o.end, S.prefs.clock24);
const weekTitle = first => `${short(first)} – ${short(addDays(first, 6))}`;
const week = first => Array.from({ length: 7 }, (_, i) => addDays(first, i)).map(day => ({ day, blocks: occurrencesOn(day) }));

/** Beside the week's totals, which are only drawn when there is something planned. */
export const shareButton = first => `<button type="button" class="btn ghost sm share-btn" data-act="openShareWeek" data-day="${first}"
  aria-label="${esc(t('share.week'))}">${esc(t('share.go'))}</button>`;

/** The week as plain text. A day with nothing on it is left out. */
export function weekText(first) {
  return [weekTitle(first), ...week(first).filter(d => d.blocks.length)
    .map(d => [long(d.day), ...d.blocks.map(o => `${time(o)}  ${o.title}`)].join('\n'))].join('\n\n');
}

function printPage(first) {
  return `<h1>${esc(weekTitle(first))}</h1><div class="pp-week">${week(first).map(({ day, blocks }) => `<section>
    <h2>${esc(dateLabel(day, { weekday: 'short' }))} <b>${Number(day.slice(8))}</b></h2>
    ${blocks.map(o => `<p style="border-color:${catColor(o.category_id)}"><span>${esc(time(o))}</span>${esc(o.title)}</p>`).join('')}
  </section>`).join('')}</div>`;
}

let first = null;

registerActions({
  openShareWeek: d => {
    first = d.day;
    haptic('light');
    openSheet({
      title: t('share.week'),
      body: `<div class="sheet-sub">${esc(weekTitle(first))}</div>
        <p class="field-hint">${esc(t('share.only'))}</p>
        ${week(first).filter(x => x.blocks.length).map(x => `<div class="section-head"><h3 class="eyebrow">${esc(long(x.day))}</h3></div>
          ${x.blocks.map(o => `<div class="share-row"><span class="dim mono">${esc(time(o))}</span><span>${esc(o.title)}</span></div>`).join('')}`).join('')}`,
      footer: `<div class="share-foot">${canPrint() ? `<button class="btn ghost" data-act="sharePrint">${esc(t('share.print'))}</button>` : ''}
        <button class="btn primary" data-act="shareSend">${esc(t('share.send'))}</button></div>`
    });
  },

  // What to print is added beside the app, and the print rules in app.css show
  // only that. It goes again afterwards, so that the browser's own Print still
  // prints the screen.
  sharePrint: () => {
    $('#printPage')?.remove();
    const page = document.createElement('div');
    page.id = 'printPage';
    page.innerHTML = printPage(first);
    document.body.appendChild(page);
    window.addEventListener('afterprint', () => page.remove(), { once: true });
    window.print();
  },

  shareSend: async () => {
    const what = { title: weekTitle(first), text: weekText(first) };
    const plugin = native() && window.Capacitor.Plugins?.Share;
    try {
      if (plugin) await plugin.share({ ...what, dialogTitle: t('share.week') });
      else if (navigator.share) await navigator.share(what);
      else { await navigator.clipboard.writeText(what.text); toast(t('msg.copied'), 'good'); }
      closeSheet();
    } catch (e) {
      // Closing the list of apps is not a failure; the sheet stays for another try.
      if (e?.name !== 'AbortError' && !/cancel/i.test(e?.message || '')) toast(t('msg.somethingWrong'), 'warn');
    }
  }
});
