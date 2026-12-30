// App shell: boot sequence, auth screen, router, tab bar, global wiring.
// Everything else (views, sheets) is imported for its side effects
// (registerActions) and default-exported render/lifecycle object.
import { CONFIG } from './config.js';
import { initNet, sb, onSyncState, outboxCount, droppedWrites, ackDropped, flush, problemKey } from './net.js';
import { S, onChange, loadFromCache, syncNow, startRealtime, notify, savePrefs, teamBehind } from './state.js';
import { setLang, currentLang, t, dateLabel } from './i18n.js';
import { currentSession, onAuthChange, signIn, signUp, resetPassword, usernameAvailable, ensureProfile, signInWithProvider } from './auth.js';
import { loadWorkspace, refreshWorkspace } from './org.js';
import { installDelegation, installEdgeBack, installPullToRefresh, installKeyboardInset, swapScreen, toast, haptic, registerActions, runAction, openSheet, readForm, $ , closeSheet, refocusByKey } from './ui.js';
import { installShortcuts, SHORTCUTS } from './keys.js';
import { installErrorCapture } from './support.js';
import { logActivity } from './state.js';
import { streakNow } from './gamify.js';
import { maybeShowOnboarding } from './onboarding.js';
import { startReminderWatch, startTaskShade } from './notify.js';
import { resetTimer, resumeTimer } from './timer.js';
import { hydrateImages, flushImageDeletes } from './images.js';
import { syncGoogleCalendar, googleSyncBlockedReason, resetGoogleSyncBlock, googleSyncInFlight, verifyGoogleRefreshToken } from './google.js';
import { requestGoogleCalendarAccess, captureGoogleRefreshToken } from './auth.js';
import { openQuickAdd } from './sheets.js';
import { openPasswordSheet } from './password.js';
import { paintUpdate, startUpdateWatch } from './updatecard.js';
import './search.js';
import { debounce, untilDone, whenIdle, esc, todayISO, addDays, localDay, announce, moveFocus, focusKey, matchesKey, siblingKeys, focusLost } from './util.js';

import viewToday from './view.today.js';
import viewCalendar from './view.calendar.js';
import viewTasks from './view.tasks.js';
import viewGoals from './view.goals.js';
import viewReview from './view.review.js';
import viewTeam from './view.team.js';
import viewSettings from './view.settings.js';

installErrorCapture();

const VIEWS = { today: viewToday, calendar: viewCalendar, tasks: viewTasks, goals: viewGoals, review: viewReview, team: viewTeam, settings: viewSettings };
// Route id, translation KEY, icon - not the translated label. Resolving t()
// here would run it at import time, before setLang() has fetched a pack, and
// freeze all six at English for every language. navItems() resolves them at
// render instead.
const NAV = [
  ['today', 'nav.today', icon('sun')],
  ['calendar', 'nav.calendar', icon('cal')],
  ['tasks', 'nav.tasks', icon('check')],
  ['goals', 'nav.goals', icon('flag')],
  ['review', 'nav.review', icon('chart')],
  ['settings', 'nav.settings', icon('gear')],
  ['team', 'nav.team', icon('team')]
];
const navItems = () => NAV.map(([id, key, svg]) => [id, t(key), svg]);
// Six tabs already fill a 320px bar, so on a phone Team opens from Settings:
// that tab stays lit, and going back leads there.
const PARENT = { team: 'settings' };
const tabItems = () => navItems().filter(([id]) => !PARENT[id]);
const goBack = () => { if (S.route !== 'today') go(PARENT[S.route] || 'today'); };

function icon(name) {
  const paths = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    check: '<path d="M4 12l5 5L20 6"/>',
    flag: '<path d="M5 3v18M5 4h11l-3 4 3 4H5"/>',
    team: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14c2.8 0 5 2 5 5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.2-1.6l2-1.6-2-3.4-2.4.7a7 7 0 0 0-2.8-1.6L13 2h-4l-.6 2.5a7 7 0 0 0-2.8 1.6l-2.4-.7-2 3.4 2 1.6A7 7 0 0 0 3 12c0 .5 0 1.1.2 1.6l-2 1.6 2 3.4 2.4-.7a7 7 0 0 0 2.8 1.6L9 22h4l.6-2.5a7 7 0 0 0 2.8-1.6l2.4.7 2-3.4-2-1.6c.1-.5.2-1 .2-1.6Z"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    keys: '<rect x="2" y="6" width="20" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}

// ------------------------------------------------------------------ boot

// A reset or confirmation link that is too old comes back with this in the
// address and no session. Read before the SDK can tidy the address away.
const staleLink = /[#&?]error_code=otp_expired\b/.test(location.href);

// A reset link signs the user in and announces PASSWORD_RECOVERY, before or
// after the app is on screen. Nothing used to listen, so the link opened the
// app and the forgotten password could never be replaced.
let recovering = false, appReady = false;
function offerNewPassword() {
  recovering = true;
  if (appReady) openPasswordSheet();
}

async function boot() {
  await setLang(navigator.language?.slice(0, 2) || 'en');
  initNet();

  // Registered IMMEDIATELY after the client exists, and deliberately before
  // any await. detectSessionInUrl means supabase-js starts consuming the
  // OAuth callback the moment it is constructed and fires SIGNED_IN from
  // that work — the previous version registered this inside afterSignIn(),
  // several awaits later, so the event had already come and gone and the
  // refresh token was lost with it. This is the only shot at capturing it.
  onAuthChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') return offerNewPassword();
    if (event !== 'SIGNED_IN' || !session) return;
    captureGoogleRefreshToken(session).then(r => {
      recordGoogleCapture(r);
      if (r?.ok) {
        resetGoogleSyncBlock();
        syncGoogleCalendar({ force: true }).then(renderGoogleBanner).catch(() => {});
      }
    }).catch(() => {});
  });

  installDelegation();
  installKeyboardInset();
  startUpdateWatch();   // before sign-in: a fix for signing in has to reach people too

  const session = await currentSession();
  if (!session) return renderAuth();

  S.user = session.user;
  await afterSignIn(session);
}

// Why the last capture attempt succeeded or failed. Kept in localStorage
// because the whole problem with the first two attempts was that failure
// was invisible — this makes it answerable without another blind round.
function recordGoogleCapture(result) {
  try {
    localStorage.setItem('cadence.googleCapture', JSON.stringify({
      at: new Date().toISOString(),
      ok: !!result?.ok,
      reason: result?.reason || 'unknown',
      detail: result?.detail || null
    }));
  } catch { /* private mode — not worth failing over */ }
}
window.cadenceGoogleCaptureStatus = () => {
  try { return JSON.parse(localStorage.getItem('cadence.googleCapture') || 'null'); }
  catch { return null; }
};

// Everything that needs the server at launch. Whatever did not work is tried
// again by the timer and on coming back online, until `connected` is true.
let connected = false, toldOffline = false, startUp = null;
// First run waits for this account's prefs: see maybeShowOnboarding().
let rowsSynced = false, firstRunOwed = false;
function offerFirstRun() {
  if (recovering) return;   // not over the new-password sheet; next launch
  firstRunOwed = maybeShowOnboarding({ prefsKnown: rowsSynced || !!S.prefs.updated_at });
}
async function connect() {
  const offline = () => { if (!toldOffline) toast(t('app.offline'), 'warn'); toldOffline = true; };
  // Not even tried offline: with an expired token the SDK retries the renewal
  // for up to half a minute, and reminders and the status pill wait on this.
  if (!navigator.onLine) { offline(); return; }
  // Separate steps: a problem with the profile must not stop blocks syncing.
  startUp ||= untilDone({
    profile: () => ensureProfile(),
    rows: async () => { await syncNow({ full: true }); startRealtime(); },
    team: () => loadWorkspace()
  });
  const left = await startUp();
  connected = !left.length;
  if (left.includes('rows')) offline();
  else rowsSynced = true;
  // On a new device the language and theme arrive with that first sync. A
  // shell redraw would strand an open sheet, so then it waits for a relaunch.
  applyTheme();
  if (S.prefs.lang !== currentLang() && !document.body.classList.contains('sheet-open')) {
    await setLang(S.prefs.lang);
    window.cadenceRelocalise();
  }
  // First run put off by a failed first sync, now in the right language.
  // Not over a sheet someone is using; then it comes at the next launch.
  if (rowsSynced && firstRunOwed && appReady && !document.body.classList.contains('sheet-open')) offerFirstRun();
}

async function afterSignIn(bootSession = null) {
  // The focus timer waits for this: it records whose it is, and one saved
  // before it did is this account's only if the cache was.
  const switched = await loadFromCache();
  resumeTimer(S.user?.id, { adopt: !switched });
  await setLang(S.prefs.lang || currentLang());
  applyTheme();
  renderShell();
  renderRoute(0);

  await connect();
  renderRoute(0);
  appReady = true;
  if (recovering) openPasswordSheet();

  // Signed out, or signed in as someone else: another tab, or a different
  // Google account picked when reconnecting. Carrying on would pull their rows
  // into this account's screen and cache. A fresh start opens the right one.
  const me = S.user.id;
  onAuthChange((event, session) => {
    if (event === 'SIGNED_OUT' || (session?.user?.id && session.user.id !== me)) location.reload();
  });
  // Belt and braces: if SIGNED_IN somehow still slipped past, the boot
  // session may carry the token. Costs one no-op call when it does not.
  captureGoogleRefreshToken(bootSession).then(r => {
    if (r?.ok) { recordGoogleCapture(r); resetGoogleSyncBlock(); }
  }).catch(() => {});
  onSyncState(updateSyncPill);
  setInterval(() => {
    if (!navigator.onLine) return;
    if (!connected) connect().catch(() => {});
    syncNow().catch(() => {});
    if (S.org) refreshWorkspace(teamBehind() ? 0 : 5 * 60000);
  }, 45000);
  // Pull AND push. flush() is otherwise only called from enqueue(), so a
  // write that failed mid-flush because the network dropped sat in the
  // outbox until the user happened to make another edit. syncNow() only
  // pulls, so reconnecting alone never resent it.
  // Image removals saved offline ride along: their queue is separate from the
  // row outbox (a Storage call, not an upsert) but wants the same moments.
  window.addEventListener('online', () => {
    if (!connected) connect().catch(() => {});
    syncNow().catch(() => {});
    flush().catch(() => {});
    flushImageDeletes().catch(() => {});
  });
  // Same reason, for the case where the network never dropped but the app
  // was backgrounded long enough for a flush to have been interrupted.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      flush().catch(() => {});
      flushImageDeletes().catch(() => {});
    }
  });
  // And once per launch, for work queued in a session that ended offline.
  flushImageDeletes().catch(() => {});
  flush().catch(() => {});

  // Google Calendar keeps itself current on its own. syncGoogleCalendar()
  // no-ops safely when the user is not signed in with Google, so all of
  // this costs a password account nothing.
  startGoogleAutoSync();
  installEdgeBack(goBack);
  startReminderWatch();
  startTaskShade();   // no-op unless this device turned the shade on
  awardDailyLogin();
  setTimeout(offerFirstRun, 600);
}

// Never touches Supabase or IndexedDB — no initNet(), no loadFromCache(),
// no ensureProfile/syncNow/loadWorkspace/startRealtime. The synthetic user
// id just gives save()'s row.user_id something consistent to filter on in
// memory; state.js's guest guard is what actually stops anything from
// being written anywhere.
function guestBoot() {
  S.guest = true;
  S.user = { id: 'guest', email: null };
  S.profile = { user_id: 'guest', username: 'guest', full_name: null };
  // timer.js reads localStorage at module-init time, before this function
  // ever runs — a leftover timer from a real session on this same device
  // would otherwise bleed into a "blank slate" guest session.
  resetTimer(25);
  applyTheme();
  renderShell();
  renderRoute(0);
  installEdgeBack(goBack);
  startReminderWatch();
  awardDailyLogin();
  setTimeout(() => toast(t('guest.bannerBody'), 'warn'), 500);
  setTimeout(() => maybeShowOnboarding(), 2200);
}

// ------------------------------------------------------------------ auth screen

function renderAuth() {
  document.getElementById('app').innerHTML = `<div class="screen-scroll"><div id="updateBanner"></div><div class="auth-wrap" id="authWrap"></div></div>
    <div id="scrim"></div><div class="sheet" id="sheet"></div><div class="sheet sheet-alt" id="sheet2" inert></div><div class="toast" id="toast" aria-hidden="true"></div>`;
  paintUpdate();
  if (!staleLink) return paintAuth('signin');
  history.replaceState(null, '', location.pathname);
  paintAuth('forgot', t('auth.linkExpired'));
}

function paintAuth(mode, error = '') {
  const host = document.getElementById('authWrap');
  const signup = mode === 'signup';
  const forgot = mode === 'forgot';
  host.innerHTML = `
    <div class="auth-logo">Cadence</div>
    <div class="auth-tag">${t('auth.tagline')}</div>
    <div id="authError" role="alert"></div>
    <form id="authForm">
      ${signup ? `<div class="field"><input class="input" name="name" placeholder="${t('auth.name')}" autocomplete="name"></div>
        <div class="field"><input class="input" name="username" placeholder="${t('auth.username')}" autocomplete="off" autocapitalize="none"></div>` : ''}
      <div class="field"><input class="input" name="email" type="${signup ? 'email' : 'text'}" placeholder="${signup ? t('auth.emailOnly') : t('auth.email')}" autocomplete="email"></div>
      ${!forgot ? `<div class="field"><input class="input" name="password" type="password" placeholder="${t('auth.password')}" autocomplete="${signup ? 'new-password' : 'current-password'}"></div>` : ''}
      <button class="btn primary" type="submit" style="width:100%">${forgot ? t('auth.reset') : signup ? t('auth.signUp') : t('auth.signIn')}</button>
    </form>
    ${!forgot ? `<div class="auth-or"><span>${t('auth.or')}</span></div>
      <button type="button" class="btn google" id="authGoogle">
        <svg viewBox="0 0 18 18" width="17" height="17" aria-hidden="true"><path fill="#4285F4" d="M17.6 9.2c0-.6 0-1.2-.2-1.7H9v3.4h4.8a4.1 4.1 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.6z"/><path fill="#34A853" d="M9 18c2.4 0 4.5-.8 6-2.2l-2.9-2.2c-.8.5-1.8.9-3.1.9-2.4 0-4.4-1.6-5.1-3.8H.9v2.3A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.9 10.7a5.4 5.4 0 0 1 0-3.4V5H.9a9 9 0 0 0 0 8l3-2.3z"/><path fill="#EA4335" d="M9 3.6c1.3 0 2.5.5 3.4 1.3l2.6-2.6A9 9 0 0 0 .9 5l3 2.3C4.6 5.2 6.6 3.6 9 3.6z"/></svg>
        ${t('auth.google')}
      </button>
      <div class="auth-switch"><a href="#" id="authForgot">${t('auth.forgot')}</a></div>` : ''}
    <div class="auth-switch"><a href="#" id="authFlip">${signup ? t('auth.haveAccount') : t('auth.noAccount')}</a></div>
    ${!forgot ? `<div class="auth-switch"><a href="#" id="authGuest">${t('auth.continueGuest')}</a></div>` : ''}`;

  // Written into the screen that is there. Drawing it again emptied the form,
  // so one taken username cost everything typed at sign-up.
  const say = msg => {
    const box = $('#authError', host);
    if (box) box.innerHTML = msg ? `<div class="auth-error">${esc(msg)}</div>` : '';
  };
  say(error);

  $('#authFlip', host).onclick = e => { e.preventDefault(); paintAuth(signup ? 'signin' : 'signup'); };
  $('#authForgot', host)?.addEventListener('click', e => { e.preventDefault(); paintAuth('forgot'); });
  $('#authGuest', host)?.addEventListener('click', e => { e.preventDefault(); guestBoot(); });
  $('#authGoogle', host)?.addEventListener('click', async () => {
    try {
      // On the web this leaves the page and comes back through boot(). In the
      // Android app it returns here, already signed in, and nothing went on
      // from there: the sign-in screen stayed up until the app was restarted.
      const made = await signInWithProvider('google');
      if (made?.session) { S.user = made.session.user; await afterSignIn(made.session); }
    } catch (err) { if (host.isConnected) say(t(problemKey(err))); }
  });
  $('#authForm', host).addEventListener('submit', async e => {
    e.preventDefault();
    const f = readForm(host);
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    say('');
    try {
      if (forgot) { await resetPassword(f.email); toast(t('auth.checkEmail'), 'good'); paintAuth('signin'); return; }
      if (signup) {
        const made = await signUp({ email: f.email, password: f.password, username: f.username, name: f.name });
        // No email to confirm: they are in, so do not ask them to sign in.
        if (made.session) { S.user = made.user; await afterSignIn(made.session); return; }
        toast(t('auth.confirmEmail'), 'good');
        paintAuth('signin');
        return;
      }
      const user = await signIn(f.email, f.password);
      S.user = user;
      await afterSignIn();
    } catch (err) {
      say(t(problemKey(err)));
    } finally { btn.disabled = false; }
  });
}

// ------------------------------------------------------------------ shell + router

function renderShell() {
  document.getElementById('app').innerHTML = `
    <a class="skip-link" href="#scroller">${t('app.skip')}</a>
    <div class="app-shell">
      <nav class="sidebar" id="sidebar" aria-label="${esc(t('nav.main'))}">
        <div class="sidebar-logo">Cad<b>ence</b></div>
        ${navItems().map(([id, label, svg]) => `<button class="side-link tap${S.route === id ? ' on' : ''}" data-act="goTab" data-route="${id}" aria-current="${S.route === id ? 'page' : 'false'}">${svg}<span>${label}</span></button>`).join('')}
        <div class="sidebar-spacer"></div>
        <button class="side-link tap" data-act="showShortcuts" aria-keyshortcuts="?">${icon('keys')}<span>${t('keys.title')}</span></button>
        <button class="sidebar-add tap" data-act="quickAdd" aria-keyshortcuts="C">＋ ${t('common.add')}</button>
      </nav>
      <div class="main-col">
        <div class="topbar">
          <h1 id="routeTitle" tabindex="-1"></h1>
          <button class="icon-btn topbar-search" data-act="openSearch" aria-label="${t('common.search')}" aria-keyshortcuts="/ Control+K"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg></button>
          <span class="sync-pill${S.guest ? ' guest' : ''}" id="syncPill"><i class="dot"></i><span id="syncLabel">${S.guest ? t('app.guest') : t('app.synced')}</span></span>
        </div>
        <div id="updateBanner"></div>
        <div id="gsyncBanner"></div>
        <main class="screen-scroll" id="scroller" tabindex="-1"><div class="screen" id="routeHost"></div></main>
      </div>
    </div>
    <button class="fab tap" data-act="quickAdd" aria-label="${t('common.add')}">＋</button>
    <nav class="tabbar" id="tabbar" aria-label="${esc(t('nav.main'))}">
      ${tabItems().map(([id, label, svg]) => `<button class="tab tap${S.route === id ? ' on' : ''}" data-act="goTab" data-route="${id}" aria-current="${S.route === id ? 'page' : 'false'}">${svg}<span>${label}</span></button>`).join('')}
    </nav>
    <div id="ptr"></div>
    <div id="scrim"></div><div class="sheet" id="sheet"></div><div class="sheet sheet-alt" id="sheet2" inert></div><div class="toast" id="toast" aria-hidden="true"></div>`;

  installPullToRefresh($('#scroller'), () => S.guest ? Promise.resolve() : syncNow().catch(() => {}));

  keepCurrent();
}

// ------------------------------------------------------------------ staying current

// Repaint for something the user did not just do: a sync, a change from
// another device, the clock. Never under their hands. Rebuilding the screen
// while a field is being typed in empties it and drops the keyboard, and
// between press and release it removes the button being pressed or the block
// being dragged. So it waits until they are done.
let pressed = 0;
const typing = () => {
  const a = document.activeElement;
  return !!a?.matches?.('input,textarea,select') && !!$('#routeHost')?.contains(a);
};
// The time limit is for a release that never arrives.
const repaint = whenIdle(() => renderRoute(0, true), () => typing() || Date.now() - pressed < 10000);

let current = false, today = todayISO();
function keepCurrent() {
  // The shell is drawn again on a language change. This must not be, or every
  // change repaints the screen once more per switch.
  if (current) return;
  current = true;
  const soon = debounce(repaint, 40);
  onChange(reason => { if (reason === 'prefs') applyTheme(); soon(); });
  document.addEventListener('pointerdown', () => { pressed = Date.now(); }, { passive: true, capture: true });
  ['pointerup', 'pointercancel'].forEach(e => document.addEventListener(e, () => {
    pressed = 0;
    setTimeout(repaint.settle, 60);   // after the click this release is about to send
  }, { passive: true, capture: true }));
  document.addEventListener('focusout', () => setTimeout(repaint.settle, 300));

  setInterval(clockTick, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') clockTick(); });
  try {
    window.Capacitor?.Plugins?.App?.addListener?.('appStateChange', ({ isActive }) => { if (isActive) clockTick(); });
  } catch { /* web build, or plugin not installed */ }
}

// Moves the now-line, and the day. A phone keeps the app open for days, and it
// used to open each morning on yesterday, where quick add then put the block.
// Someone looking at another day on purpose is left there.
function clockTick() {
  const now = todayISO();
  if (now !== today) {
    if (S.day === today) S.day = now;
    today = now;
    awardDailyLogin();
  }
  if (S.route === 'today' || S.route === 'calendar') repaint();
}

let currentView = null, shown = '';

// The parts of a screen that scroll by themselves and are rebuilt with it.
const SCROLLERS = '#scroller, #spineScroll, .week-wrap, .daystrip, .tiles';
const scrolls = () => [...document.querySelectorAll(SCROLLERS)].map(el => [el.scrollLeft, el.scrollTop]);

function renderRoute(dir = 0, sameRoute = false, takeFocus = false) {
  const view = VIEWS[S.route];
  if (!view) return;
  const host = $('#routeHost');
  if (!sameRoute) currentView?.onUnmount?.();
  const html = view.render();
  // A same-route repaint follows every save and rebuilds the screen with
  // innerHTML, so the control a keyboard user was on became a detached node
  // and focus fell to <body>: tick a task, and Tab started again from the top.
  // Remember what was focused and find its rebuilt twin afterwards.
  const active = sameRoute ? document.activeElement : null;
  const refocus = active && host.contains(active) ? focusKey(active) : null;
  // If the save deleted that row there is no twin to find, so note now -
  // while the deleted row is still in the list - who its neighbours are.
  const neighbours = refocus ? siblingKeys(active, host.querySelectorAll('[id],[data-act]')) : [];
  // The same day in the same view, drawn again: it stays scrolled where the
  // user left it. Opening at the current hour is for arriving somewhere. Other
  // screens may be repainting to scroll to a search result; leave those alone.
  const place = [S.route, S.day, S.calMode, S.calWeekOffset].join();
  const was = sameRoute && place === shown && /^(today|calendar)$/.test(S.route) ? scrolls() : null;
  shown = place;
  const draft = sameRoute ? $('#nlInput', host)?.value : '';
  if (sameRoute) host.innerHTML = html;
  else swapScreen(host, html, dir);
  if (draft && $('#nlInput', host)) $('#nlInput', host).value = draft;
  currentView = view;
  const title = navItems().find(n => n[0] === S.route)?.[1] || '';
  $('#routeTitle').textContent = title;
  // Speak the destination on navigation only. A same-route repaint follows
  // every save, and the old aria-live on #routeHost read the whole screen
  // back after each one.
  //
  // A user-driven navigation (go(), takeFocus) also moves focus to the new
  // heading. Focus used to stay on the tab button, so a keyboard or switch
  // user had to walk the whole tab bar again to reach the screen. A focused
  // heading is spoken by the screen reader, so the live region is the
  // fallback, not an addition. Boot passes takeFocus=false: grabbing focus on
  // launch would skip the skip link.
  if (!sameRoute && !(takeFocus && moveFocus($('#routeTitle')))) announce(title);
  $$tabsSync();
  hydrateImages(host);
  view.onMount?.(host, { reveal: !was });
  paintUpdate();
  if (was) document.querySelectorAll(SCROLLERS).forEach((el, i) => {
    if (was[i]) [el.scrollLeft, el.scrollTop] = was[i];
  });
  // After onMount, which may focus something itself; that wins. So does a
  // sheet that opened in the meantime: only focus that was lost is restored.
  if (refocus && focusLost()) restoreFocus(host, refocus, neighbours);
}

// The rebuilt twin if there is one. If the row is GONE (deleted, or moved out
// of this list), the next row, then the previous, then the screen heading -
// anything but <body>, where a keyboard user starts again from the top. A row
// that still exists but cannot take focus (ambiguous, inert, a text field on
// touch) is left alone rather than swapped for a neighbour.
function restoreFocus(host, key, neighbours) {
  if (refocusByKey(key, host)) return;
  const all = [...host.querySelectorAll('[id],[data-act]')];
  if (all.some(el => matchesKey(key, el))) return;
  if (neighbours.some(k => refocusByKey(k, host))) return;
  moveFocus($('#routeTitle'));
}

function $$tabsSync() {
  // aria-current moves with the highlight. It used to be set once when the
  // shell was drawn, so a screen reader called the first screen "current
  // page" wherever the user went afterwards.
  document.querySelectorAll('.tab, .side-link').forEach(b => {
    const here = b.dataset.route === S.route;
    // A tab also stands for the screens behind it. The sidebar lists them all.
    const on = here || (b.classList.contains('tab') && b.dataset.route === PARENT[S.route]);
    b.classList.toggle('on', on);
    b.setAttribute('aria-current', here ? 'page' : String(on));
  });
}

function go(route) {
  if (route === S.route) return;
  const dir = NAV.findIndex(n => n[0] === route) > NAV.findIndex(n => n[0] === S.route) ? 1 : -1;
  S.route = route;
  renderRoute(dir, false, true);
}

function applyTheme() {
  // 'system' leaves [data-theme] unset so the CSS prefers-color-scheme
  // query decides; 'light'/'dark' pin it regardless of the OS setting.
  if (S.prefs.theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = S.prefs.theme;
  // Writes --accent-user, NOT --accent. Setting --accent inline beat the
  // dark-theme token at every specificity, so dusk silently kept the dawn
  // coral and the 'brighter after dark' half of the palette never shipped.
  // The themes now derive --accent from this, so a chosen accent still wins
  // and still lifts in the dark.
  document.documentElement.style.setProperty('--accent-user', S.prefs.accent);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#F6EEE4';
}

// Live-follow the OS theme while S.prefs.theme is 'system'.
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (S.prefs.theme === 'system') applyTheme();
});


// ---------------------------------------------------------- sync banner
//
// Google access expires after about an hour and Supabase does not refresh
// it, so sync quietly stops. Quietly is the problem: changes still save
// locally and flush on reconnect, but with no signal people reasonably
// assume it is broken. This makes the pause visible and one tap to fix.
function renderGoogleBanner() {
  const host = $('#gsyncBanner');
  if (!host) return;
  const why = googleSyncBlockedReason();
  if (!why) { host.innerHTML = ''; return; }

  // needs-refresh-token is a WARNING, not a pause: sync is working right
  // now and will keep working for about an hour. Calling that "paused"
  // would be false, and the user would reasonably ignore it next time.
  const soon = why === 'needs-refresh-token';
  const title = soon ? t('gsync.willPause') : t('gsync.paused');
  const body = soon ? t('gsync.needsRefresh')
    : why === 'expired' ? t('gsync.pausedWhy')
    : why === 'needs-calendar-consent' ? t('gsync.needsConsent')
    : t('gsync.apiDisabled');
  // Only these are fixable by tapping; a disabled API has to be turned on
  // in Google Cloud, so offering a button there would lie.
  const canReconnect = soon || why === 'expired' || why === 'needs-calendar-consent';

  host.innerHTML = `<div class="gsync-banner">
    <div class="gsync-main">
      <div class="gsync-title">${esc(title)}</div>
      <div class="gsync-body">${esc(body)}</div>
    </div>
    ${canReconnect ? `<button class="btn primary sm" data-act="reconnectGoogle">${esc(t('gsync.reconnect'))}</button>` : ''}
  </div>`;
}

// net.js announces six states. This used to render three and let the other
// three - 'rejected', 'error' and anything unrecognised - fall through to
// the final else, which said "Synced". A permanently discarded write and a
// successful one looked identical.
let lastSyncState = null;
// Every trigger goes through here so the banner is refreshed on all of them
// and a failure can never escape into an unhandled rejection that would
// stop the loop.
//
// Cadence's own server first: a phone waking up may be hours behind another
// device, and would otherwise send Google blocks that have since changed.
const googleTick = (force = false) =>
  syncNow().catch(() => {}).then(() => syncGoogleCalendar({ force })).then(renderGoogleBanner).catch(() => {});

function startGoogleAutoSync() {
  googleTick(true);
  // Answer "will this still be syncing in an hour?" now, rather than
  // letting the user discover the answer in an hour.
  verifyGoogleRefreshToken().then(renderGoogleBanner).catch(() => {});

  // The baseline. On a phone this is the least reliable of the four: a
  // backgrounded WebView has its timers frozen, and a hidden tab throttles
  // them to about once a minute.
  setInterval(() => googleTick(), 5 * 60 * 1000);
  window.addEventListener('online', () => googleTick());

  // Coming back to the app is the trigger that actually carries a phone.
  // syncGoogleCalendar rate-limits itself, so returning after twenty
  // seconds costs nothing while returning after three hours syncs at once.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') googleTick();
  });
  // Capacitor does not reliably fire visibilitychange in the Android
  // wrapper, which is the build where backgrounding is most aggressive.
  try {
    window.Capacitor?.Plugins?.App?.addListener?.(
      'appStateChange', ({ isActive }) => { if (isActive) googleTick(); });
  } catch { /* web build, or plugin not installed */ }

  // And push a local edit up promptly rather than on the next tick. NOT
  // armed while a sync is running: a pull saves every event it imports,
  // each save notifies, and arming on those would make the sync retrigger
  // itself forever.
  let nudge = null;
  onChange(reason => {
    if (!/^(save|remove):/.test(String(reason || ''))) return;
    if (googleSyncInFlight()) return;
    clearTimeout(nudge);
    nudge = setTimeout(() => googleTick(true), 15000);
  });
}

function updateSyncPill({ state, pending, dropped }) {
  const pill = $('#syncPill'), label = $('#syncLabel');
  if (!pill) return;
  const failed = state === 'rejected' || state === 'error';
  pill.className = 'sync-pill ' + (state === 'offline' ? 'offline'
    : state === 'syncing' ? 'syncing'
    : failed ? 'failed'
    : state === 'synced' ? 'synced' : '');
  label.textContent = state === 'offline' ? t('app.offline')
    : state === 'syncing' ? t('app.syncing')
    : state === 'rejected' ? t('app.dropped', { n: dropped })
    : state === 'error' ? t('app.syncError')
    : state === 'pending' ? t('app.pending', { n: pending })
    : t('app.synced');
  // The pill is on screen at 390px too (measured: 136x31, top right), but it
  // is a 12px label that changes colour, easy to miss. Toast once on the
  // transition into a failure state, not on every flush that finds the same
  // unacknowledged drop.
  //
  // Only 'rejected' means a write was thrown away. 'error' is the outer
  // catch in flush() - an IndexedDB hiccup, a read that failed before any op
  // was even looked at - and the outbox is untouched, so the next flush
  // retries it. Both used to raise the same toast, and its wording matches
  // the settings card: "Nothing here is recoverable". Telling someone their
  // work is permanently gone when it is safely queued is its own bug, and a
  // worse one than saying nothing.
  if (failed && lastSyncState !== state) {
    toast(state === 'rejected' ? t('app.dropped', { n: dropped || 1 }) : t('app.syncError'), 'warn');
  }
  lastSyncState = state;
}

// Showing up counts, but only once a day and only two points — the score
// has to stay something you earn by doing, not by opening the app.
function awardDailyLogin() {
  // Local day on both sides. Comparing UTC to UTC was self-consistent but
  // meant the "day" rolled over at 7pm in Toronto, and pointsOn() files the
  // row by its local day.
  const today = todayISO();
  const already = S.activity.some(a => a.user_id === S.user?.id && a.kind === 'login'
    && localDay(a.at) === today);
  if (already) return;
  logActivity('login', today);
  const n = streakNow();
  if (n >= 2) setTimeout(() => toast(t('app.streakToast', { n }), 'good'), 1200);
}

// ------------------------------------------------------------------ globals used by views

window.cadenceGoRoute = go;
// go() returns early when the route is already current, so passing a route
// you are already on used to set S.day and then never repaint — tapping a
// search result for another day while already on Today changed nothing on
// screen. Only delegate to go() for an actual route change.
// The repaint for a new day is a same-route render, which (rightly) says
// nothing, so the day change itself is spoken: picking a day-strip chip or a
// search result on another day was otherwise silent to a screen reader. On a
// route change this lands after the heading, as "Today ... Friday, December 18".
window.cadenceGoDay = (day, route) => {
  const changed = day !== S.day;
  S.day = day;
  if (route && route !== S.route) go(route);
  else renderRoute(0, true);
  if (changed) announce(dateLabel(day, { weekday: 'long', month: 'long', day: 'numeric' }));
};
window.cadenceRerender = () => renderRoute(0, true);
// A language change has to re-render the SHELL too. The tab bar, the sidebar
// and the screen title all live there, so re-rendering only the route left the
// entire chrome in the previous language until the app was reloaded - which is
// why the tab bar still read English under Arabic even after the labels were
// made to resolve lazily.
window.cadenceRelocalise = () => { renderShell(); renderRoute(0, true); };
window.cadenceRenderGoogleBanner = renderGoogleBanner;
window.cadenceApplyAccent = c => document.documentElement.style.setProperty('--accent-user', c);

registerActions({
  // Re-running consent upgrades the SAME Google account rather than making
  // a second one, and clearing the latch lets the very next tick retry.
  reconnectGoogle: async () => {
    try {
      await requestGoogleCalendarAccess();
      resetGoogleSyncBlock();
      await syncGoogleCalendar({ force: true });
    } catch { toast(t('msg.somethingWrong'), 'warn'); }
    renderGoogleBanner();
  },
  goTab: d => { haptic('light'); go(d.route); },
  quickAdd: () => { haptic('light'); openQuickAdd(); },
  showShortcuts: () => openShortcuts()
});

// ------------------------------------------------------------------ keyboard

// The list behind "?". Arrows are drawn the way they work: in a right-to-left
// language → steps back, so the two rows swap their arrow.
function openShortcuts() {
  const rtl = document.documentElement.dir === 'rtl';
  const flip = k => !rtl ? k : k === '→' ? '←' : k === '←' ? '→' : k;
  // These two are made of names the app already shows, so they cannot drift
  // from the sidebar or the calendar's own tabs.
  const named = {
    'keys.screens': NAV.map(([, key]) => t(key)).join(', '),
    'keys.views': `${t('nav.calendar')}: ${['week', 'month', 'agenda'].map(m => t('cal.' + m)).join(', ')}`
  };
  openSheet({
    title: t('keys.title'),
    body: `<dl class="keys-list">${SHORTCUTS.map(s => `<div class="keys-row">
      <dt>${s.keys.map(k => `<kbd>${esc(flip(k))}</kbd>`).join(' ')}</dt>
      <dd>${esc(named[s.label] ?? t(s.label))}</dd></div>`).join('')}</dl>`
  });
}

// The calendar's buttons change the period silently: the label they sit next
// to is what a sighted user reads. A key press has no such label in reach.
const sayPeriod = () => announce($('.cal-period span')?.textContent || '');

const runShortcut = hit => {
  const onCal = S.route === 'calendar';
  switch (hit.act) {
    case 'help': return openShortcuts();
    case 'search': return runAction('openSearch');
    case 'add': return openQuickAdd();
    case 'route': return go(hit.route);
    case 'calMode': return runAction('calMode', { dataset: { mode: hit.mode } });
    case 'step':
      // Agenda is a horizon from today, not a period: nothing to step.
      if (onCal && S.calMode === 'agenda') return;
      if (onCal) { runAction('calStep', { dataset: { dir: String(hit.dir) } }); return sayPeriod(); }
      return window.cadenceGoDay(addDays(S.day, hit.dir));
    case 'today':
      if (onCal) { runAction('calToday'); return sayPeriod(); }
      return window.cadenceGoDay(todayISO(), 'today');
  }
};
installShortcuts(runShortcut, () => ({
  route: S.route,
  shell: !!document.getElementById('routeHost'),
  sheetOpen: document.body.classList.contains('sheet-open'),
  rtl: document.documentElement.dir === 'rtl'
}));

// A boot that throws used to be an unhandled rejection: nothing replaced the
// splash, so the app looked frozen forever with no way out but a force-quit.
// The common cause was a cold launch with no network and no cached copy of
// supabase-js (initNet() throws), but anything in boot() can land here.
function start() {
  boot().catch(showBootError);
}

function showBootError(err) {
  console.error('Boot failed', err);
  const offline = !navigator.onLine;
  const host = document.getElementById('app');
  if (!host) return;
  host.innerHTML = `<div class="screen-scroll"><div class="auth-wrap" role="alert">
    <div class="auth-logo">Cadence</div>
    <div class="auth-tag">${t(offline ? 'boot.failOffline' : 'boot.failBody')}</div>
    <button type="button" class="btn primary" id="bootRetry" style="width:100%">${t('common.retry')}</button>
  </div></div>`;
  const retry = () => location.reload();
  host.querySelector('#bootRetry').addEventListener('click', retry);
  host.querySelector('#bootRetry').focus();
  // Coming back online is the fix for the usual cause, so do not make the
  // user notice and tap.
  if (offline) addEventListener('online', retry, { once: true });
}

document.getElementById('app') ? start() : addEventListener('DOMContentLoaded', start);
