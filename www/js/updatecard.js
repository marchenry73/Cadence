// What the person sees of an update (the rules are in update.js): a banner
// under the top bar, on every screen and on the sign-in screen, and a card in
// Settings. The banner goes away with "Later" until the next version; Settings
// keeps offering, and has the button that looks again.
import { S } from './state.js';
import { t } from './i18n.js';
import { esc, announce, moveFocus, focusLost } from './util.js';
import { registerActions, haptic, $ } from './ui.js';
import { updater } from './update.js';

const btn = (act, label, kind, off) =>
  `<button type="button" class="btn ${kind}" data-act="${act}"${off ? ' aria-disabled="true"' : ''}>${esc(label)}</button>`;

function actionLabel({ phase, percent, offer }) {
  if (phase === 'downloading') return t('upd.downloading', { n: percent });
  if (phase === 'installing') return t('upd.opening');
  if (offer.how === 'app') return t('upd.now', { n: Math.max(1, Math.round(offer.size / 1e6)) });
  return offer.how === 'page' ? t('upd.reload') : t('upd.download', { v: offer.version });
}

function offerHtml(st, withLater) {
  const { offer, phase, percent, error, have } = st, busy = phase === 'downloading' || phase === 'installing';
  // Said before they press, not after: a reload or an update ends a guest's session.
  const hint = S.guest ? t('guest.bannerBody') : offer.how === 'app' ? t('upd.confirm') : '';
  return `<div class="upd-title">${esc(t('upd.available', { v: offer.version }))}</div>
    ${offer.notes ? `<p class="upd-notes" dir="auto">${esc(offer.notes)}</p>` : ''}
    ${!withLater && offer.how !== 'page' && have?.version ? `<p class="dim small">${esc(t('upd.have', { v: have.version }))}</p>` : ''}
    ${offer.how === 'link' && !offer.apkUrl ? `<p class="dim small">${esc(t('upd.soon'))}</p>` : ''}
    ${phase === 'downloading' ? `<div class="upd-track" role="progressbar" aria-label="${esc(t('upd.available', { v: offer.version }))}"
      aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${percent}%"></i></div>` : ''}
    ${error ? `<p class="small danger-text" role="alert">${esc(t(error))}</p>` : hint ? `<p class="dim small">${esc(hint)}</p>` : ''}
    <div class="upd-acts">
      ${offer.how === 'link' && !offer.apkUrl ? '' : btn('updGo', actionLabel(st), 'primary', busy)}
      ${withLater && !busy ? btn('updLater', t('upd.later'), 'ghost') : ''}
    </div>`;
}

const bannerHtml = st => {
  const { offer, phase, later } = st;
  if (!offer || (phase === 'idle' && later === offer.version)) return '';
  if (S.route === 'settings' && $('#updateRow')) return '';   // the card there says it
  return `<section class="upd-banner" aria-label="${esc(t('upd.available', { v: offer.version }))}">${offerHtml(st, true)}</section>`;
};

const cardHtml = st => {
  if (st.offer) return `<div class="card upd-card">${offerHtml(st, false)}</div>`;
  return `<div class="card">
    ${btn('updCheck', t(st.phase === 'checking' ? 'upd.checking' : 'upd.check'), 'ghost', st.phase === 'checking')}
    ${st.error ? `<p class="small danger-text">${esc(t(st.error))}</p>` : st.latest ? `<p class="dim small">${esc(t('upd.latest'))}</p>` : ''}
  </div>`;
};

// Both places are emptied whenever the shell or the screen is drawn again, so
// what is there is compared with what should be, and only then replaced. While
// it downloads only the figure moves: rebuilding the button a hundred times
// would drop the focus on it as often.
const drawn = new WeakMap();
function put(host, html, st) {
  if (!host) return;
  const same = drawn.get(host);
  if (same === html && !!host.innerHTML === !!html) return;
  drawn.set(host, html);
  const bar = html && st.phase === 'downloading' && host.querySelector('.upd-track');
  if (bar) {
    bar.setAttribute('aria-valuenow', st.percent);
    bar.firstElementChild.style.width = `${st.percent}%`;
    host.querySelector('[data-act="updGo"]').textContent = actionLabel(st);
    return;
  }
  const had = host.contains(document.activeElement);
  host.innerHTML = html;
  if (had && focusLost()) moveFocus(host.querySelector('button') || $('#routeTitle'));
}

let told = '';
export function paintUpdate() {
  const st = updater.getState(), banner = $('#updateBanner'), html = bannerHtml(st);
  put(banner, html, st);
  put($('#updateRow'), cardHtml(st), st);
  if (banner && html && told !== st.offer.version) {
    told = st.offer.version;
    announce(t('upd.available', { v: told }));
  }
}

// On opening, and each time the app comes back to the front. Capacitor does
// not reliably fire visibilitychange in the Android shell, so both are heard;
// looking twice costs nothing, update.js shares one request.
export function startUpdateWatch() {
  updater.subscribe(paintUpdate);
  const look = () => { updater.check(); };
  look();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
  try {
    window.Capacitor?.Plugins?.App?.addListener?.('appStateChange', ({ isActive }) => { if (isActive) look(); });
  } catch { /* web build, or plugin not installed */ }
}

registerActions({
  updCheck: async () => {
    if (updater.getState().phase !== 'idle') return;
    await updater.check(true);
    const { offer, error, latest } = updater.getState();
    if (offer) announce(t('upd.available', { v: offer.version }));
    else if (error || latest) announce(t(error || 'upd.latest'));
  },
  updLater: () => { haptic('light'); updater.later(); },
  updGo: async () => {
    const { offer, phase } = updater.getState();
    if (!offer || phase !== 'idle') return;
    haptic('light');
    if (offer.how === 'page') return location.reload();
    if (offer.how === 'app') return updater.install();
    // An app from before the updater. Capacitor's WebView has no second window,
    // so a plain link can load the APK inside the app instead of downloading
    // it, and the Browser plugin (a Custom Tab) was seen on a phone to drop the
    // download silently. Share hands the address to a real browser the person
    // picks, which downloads it as usual.
    const Share = window.Capacitor?.Plugins?.Share;
    if (!Share) return window.open(offer.apkUrl, '_blank', 'noopener');
    try { await Share.share({ url: offer.apkUrl, dialogTitle: t('upd.openWith') }); }
    catch { /* they closed the list */ }
  }
});
