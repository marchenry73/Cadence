// The interaction layer — everything that makes this read as an app rather
// than a page. Press feedback on pointerdown (not click), sheets that drag,
// swipe-to-complete rows, edge-back, pull-to-refresh, directional screen
// transitions, haptics, and a keyboard-safe viewport.
import { S } from './state.js';
import { t } from './i18n.js';
import { esc, announce, moveFocus, focusKey, findByKey } from './util.js';
import { COLOR_KEYS } from './config.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// The spoken name of a swatch colour, in the user's language. Falls back to
// the hex for a colour neither palette offers (one saved by an older build).
export const colorName = hex => {
  const k = COLOR_KEYS[String(hex || '').toUpperCase()];
  return k ? t(k) : String(hex || '');
};

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- haptics

export function haptic(kind = 'light') {
  if (!S.prefs.haptics) return;
  const H = window.Capacitor?.Plugins?.Haptics;
  if (H) {
    if (kind === 'success') H.notification({ type: 'SUCCESS' }).catch(() => {});
    else if (kind === 'warn') H.notification({ type: 'WARNING' }).catch(() => {});
    else H.impact({ style: kind === 'heavy' ? 'HEAVY' : kind === 'medium' ? 'MEDIUM' : 'LIGHT' }).catch(() => {});
    return;
  }
  if (navigator.vibrate) navigator.vibrate(kind === 'success' ? [8, 40, 12] : kind === 'heavy' ? 18 : 8);
}

// ---------------------------------------------------------------- guest

// Call at the top of any action that needs a real account (team, the
// weekly board, support tickets, image uploads). Returns true — and tells
// the guest why — so the caller can just `if (guestBlocked()) return;`.
export function guestBlocked(message = t('guest.blocked')) {
  if (!S.guest) return false;
  toast(message, 'warn');
  return true;
}

// ---------------------------------------------------------------- actions

const actions = new Map();

export function registerActions(map) {
  for (const k in map) actions.set(k, map[k]);
}

export function runAction(name, node, ev) {
  const fn = actions.get(name);
  if (!fn) { console.warn('No action', name); return; }
  fn(node?.dataset || {}, node, ev);
}

// A gesture that already did something must swallow the click the browser
// sends afterwards, or one finger movement fires two actions. Two gestures
// need this:
//
//   swipe  - the row underneath is a button, so releasing the swipe would
//            also click it. The guard that used to stand here read
//            node.dataset.swipeOpen, which nothing has ever set.
//   hold   - the long-press action fires at 480ms while the finger is
//            still down. Nothing stopped the click that followed on
//            release, so every long-press ran its data-hold action AND
//            its data-act one: hold a block and the context sheet opened,
//            then the editor opened straight over it.
let suppressClickUntil = 0;
// WHICH element the gesture happened on. Without this the window is global:
// a long-press opens a sheet in ~260ms and then swallows the taps on that
// sheet's own buttons for the rest of its 700ms, and an aborted swipe kills
// the next tap on any other row. Only clicks inside this node are the
// gesture's own trailing click.
let suppressClickNode = null;

// One listener for the whole app. Buttons carry data-act (+ any data-* the
// handler needs), so re-rendering markup never leaks listeners.
export function installDelegation() {
  document.addEventListener('click', ev => {
    const node = ev.target.closest('[data-act]');
    if (!node || node.hasAttribute('disabled')) return;
    // Time AND place: the trailing click lands on the element the gesture
    // started on, never on something a sheet put on top of it.
    if (Date.now() < suppressClickUntil && suppressClickNode
        && (suppressClickNode === ev.target || suppressClickNode.contains(ev.target))) return;
    // Native inputs keep their own behaviour (date/time pickers, selects,
    // text carets). Calling preventDefault on those stops the picker opening.
    const tag = node.tagName;
    if (tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') ev.preventDefault();
    runAction(node.dataset.act, node, ev);
  });

  // Press state fires on pointerdown: that ~120 ms gap between touch and
  // click is most of what people mean by "it feels like a website".
  const press = ev => {
    const node = ev.target.closest('.tap, button, [data-act]');
    if (!node) return;
    node.classList.add('is-press');
    const off = () => { node.classList.remove('is-press'); };
    node.addEventListener('pointerup', off, { once: true });
    node.addEventListener('pointercancel', off, { once: true });
    node.addEventListener('pointerleave', off, { once: true });
  };
  document.addEventListener('pointerdown', press, { passive: true });

  // Long-press = context sheet, for anything that declares data-hold.
  let holdTimer = null;
  document.addEventListener('pointerdown', ev => {
    const node = ev.target.closest('[data-hold]');
    if (!node) return;
    holdTimer = setTimeout(() => {
      haptic('medium');
      // Set BEFORE running the action: the action may open a sheet, and
      // the click still arrives on release either way.
      suppressClickUntil = Date.now() + 700;
      suppressClickNode = node;
      runAction(node.dataset.hold, node, ev);
    }, 480);
  }, { passive: true });
  const clearHold = () => { clearTimeout(holdTimer); holdTimer = null; };
  ['pointerup', 'pointercancel', 'pointermove', 'scroll'].forEach(e =>
    document.addEventListener(e, clearHold, { passive: true }));
}

// Reveal the row a search just landed on, and make sure the mark removes
// itself.
//
// The ring is a class plus a keyframe. The keyframe ends on its own, but
// under prefers-reduced-motion there is no keyframe - just a static ring -
// and the class is only recomputed when something re-renders. justTouched()
// expires at 2.5s and schedules nothing, so on an idle offline screen
// nothing ever calls notify() and the ring stays indefinitely. The reader
// who asked for less motion got the one version that never stopped.
//
// Shared because Tasks and Goals have already drifted apart twice on this
// one feature, and a third copy would drift again.
export function revealFound(root, ms = 2600) {
  const el = root && root.querySelector('.is-found');
  if (!el) return;
  el.scrollIntoView({ block: 'center' });
  setTimeout(() => el.classList.remove('is-found'), ms);
}

// ---------------------------------------------------------------- toast

let toastTimer = null;
let toastEnd = null;      // the current toast's onEnd, called once
let toastHold = false;    // pointer over it or focus in it: do not time out

// `action` ({ label, run }) adds one button, for Undo. A toast with a button
// stays longer (`ms`), does not time out while the pointer or keyboard focus
// is on it, and calls `onEnd` once whenever it goes - timed out, replaced
// by the next toast, or hidden - so its owner knows the offer is over.
export function toast(msg, kind = 'info', { action = null, ms = 2600, onEnd = null } = {}) {
  const host = $('#toast');
  if (!host) return;
  endToast();
  host.className = 'toast on ' + kind + (action ? ' has-action' : '');
  // The toast was never a live region, so no toast was ever spoken. Its host
  // is aria-hidden and the text goes through the shared region instead,
  // which also repeats an identical message (a second "Saved"). A button
  // cannot live inside aria-hidden, so a toast with one un-hides the host
  // and hides just its text: the words are still spoken once, by announce().
  if (action) {
    host.removeAttribute('aria-hidden');
    host.innerHTML = `<span class="toast-msg" aria-hidden="true">${esc(msg)}</span><button type="button" class="toast-act">${esc(action.label)}</button>`;
    host.querySelector('.toast-act').addEventListener('click', () => {
      // The button is about to vanish; leave focus somewhere real.
      const hadFocus = host.contains(document.activeElement);
      // Hiding ends the offer (onEnd), so let go of it first: the action
      // IS the end of this offer, and onEnd would close it before it ran.
      toastEnd = null;
      hideToast();
      action.run();
      if (hadFocus) moveFocus($('#routeTitle'));
    });
    host.inert = false;
    installToastHold();
  } else {
    host.setAttribute('aria-hidden', 'true');
    host.textContent = msg;
  }
  toastEnd = onEnd;
  announce(msg);
  toastHold = false;
  armToast(ms);
}

function armToast(ms) {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (!toastHold) hideToast(); }, ms);
}

function endToast() {
  const fn = toastEnd;
  toastEnd = null;
  if (fn) { try { fn(); } catch (e) { console.warn(e); } }
}

export function hideToast() {
  clearTimeout(toastTimer);
  const host = $('#toast');
  if (host) {
    host.classList.remove('on');
    // An invisible button must not stay in the tab order.
    if (host.classList.contains('has-action')) {
      host.inert = true;
      host.setAttribute('aria-hidden', 'true');
    }
  }
  endToast();
}

// Pause while someone is reaching for the button, resume when they leave.
function installToastHold() {
  const host = $('#toast');
  if (!host || host.dataset.hold) return;
  host.dataset.hold = '1';
  const hold = () => { toastHold = true; clearTimeout(toastTimer); };
  const release = () => {
    if (host.matches(':hover') || host.contains(document.activeElement)) return;
    toastHold = false;
    if (host.classList.contains('on') && host.classList.contains('has-action')) armToast(2000);
  };
  host.addEventListener('pointerenter', hold);
  host.addEventListener('focusin', hold);
  host.addEventListener('pointerleave', release);
  host.addEventListener('focusout', () => setTimeout(release));
}

// ---------------------------------------------------------------- sheets

let sheetStack = [];

export function openSheet({ title = '', body = '', footer = '', onMount, dismissable = true, full = false, layer = 1, onDismiss }) {
  const scrim = $('#scrim');
  const wrap = $(layer > 1 ? '#sheet2' : '#sheet');
  // Re-opening into a node that is already on the stack REPLACES its entry.
  // Pushing a second one for the same node would leave a phantom layer: the
  // first close would pop it without emptying the stack, so the scrim would
  // stay lit over a sheet that is no longer there.
  const below = sheetStack[sheetStack.length - 1];
  const replacing = !!below && below.wrap === wrap;
  // Who opened this, so closing can hand focus back. Read BEFORE the layer
  // underneath goes inert (that blurs the Delete button that opened a
  // confirm) and before the markup is replaced. A replaced sheet keeps the
  // original opener: the focused node is inside the sheet being rewritten.
  const active = document.activeElement;
  const opener = replacing ? below.opener
    : active && active !== document.body && !wrap.contains(active) ? active : null;
  // The layer underneath goes inert, so the tab order and a screen reader
  // cannot wander into a form that is currently buried under a dialog.
  if (below && !replacing) below.wrap.inert = true;
  wrap.inert = false;
  wrap.className = 'sheet' + (layer > 1 ? ' sheet-alt' : '') + (full ? ' sheet-full' : '');
  wrap.innerHTML = `
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="sheet-head">
      <h2>${esc(title)}</h2>
      <button class="icon-btn" data-act="sheetClose" aria-label="${esc(t('common.close'))}">✕</button>
    </div>
    <div class="sheet-body">${body}</div>
    ${footer ? `<div class="sheet-foot">${footer}</div>` : ''}`;
  scrim.classList.add('on');
  document.body.classList.add('sheet-open');
  wrap.style.transform = 'translateY(100%)';
  requestAnimationFrame(() => {
    wrap.style.transition = reduceMotion ? 'none' : 'transform .26s cubic-bezier(.2,.8,.2,1)';
    wrap.style.transform = 'translateY(0)';
  });
  const entry = { wrap, dismissable, onDismiss, opener,
    openerKey: replacing ? below.openerKey : focusKey(opener) };
  if (replacing) sheetStack[sheetStack.length - 1] = entry;
  else sheetStack.push(entry);
  installSheetGlobals();
  installSheetDrag(wrap, dismissable);
  onMount?.(wrap);
  // Autofocus the first field, but never on touch — it yanks the keyboard up
  // before the sheet has finished moving.
  // A confirmation has no input to focus. Without the footer fallback the
  // keyboard stayed on the Delete button in the sheet underneath - which is
  // the button that opened this dialog in the first place.
  if (!matchMedia('(pointer: coarse)').matches)
    ($('input,textarea', wrap) || $('.sheet-foot .btn', wrap))?.focus();
  return closeSheet;
}

export function closeSheet() {
  // Pop first and act on what was popped. The old version read #sheet
  // unconditionally and guarded on the scrim still being on - which is true
  // whenever anything is open - so closing the second layer tore down the
  // first, and an early return left the stack counter stranded at 1 for the
  // rest of the session.
  const top = sheetStack.pop();
  if (!top) return;
  const wrap = top.wrap;
  wrap.style.transition = reduceMotion ? 'none' : 'transform .2s ease-out';
  wrap.style.transform = 'translateY(100%)';
  setTimeout(() => {
    // Decided when the slide-out ends, not when it starts. Escape hands focus
    // back to the opener, so Escape then Enter reopens this layer inside the
    // 190 ms, and tearing down then blanked the new sheet, made it inert and
    // turned the scrim off under it.
    if (!sheetStack.length) {
      $('#scrim')?.classList.remove('on');
      document.body.classList.remove('sheet-open');
    }
    if (sheetStack.some(e => e.wrap === wrap)) return;
    wrap.innerHTML = '';
    wrap.style.transition = '';
    wrap.inert = true;
  }, reduceMotion ? 0 : 190);
  // Whatever is left on the stack becomes reachable again.
  const below = sheetStack[sheetStack.length - 1];
  if (below) below.wrap.inert = false;
  returnFocus(top);
  // On its way out it still took clicks and Enter, so a double click on Add,
  // or Enter twice, saved the same thing twice. Not when a sheet lies below:
  // the second click would land on that one's buttons instead.
  if (!below) wrap.inert = true;
  // Fires for every close, including a scrim tap or Escape - which is the
  // whole point: those used to leave the awaited promise dangling forever.
  top.onDismiss?.();
}

// The sheet is emptied on close, so focus used to fall to <body> and a
// keyboard user started again from the top of the page. Hand it back to the
// control that opened the sheet - or, if a save already re-rendered the
// screen, to that control's rebuilt twin.
//
// Only when focus is still in the closing sheet or already lost. If it is
// anywhere else, something moved it on purpose (an action that navigated
// before closing focused the new heading), and that must win. Callers that
// close and THEN navigate, like a search result, are fine too: go() moves
// focus on to the heading straight after this.
function returnFocus(entry) {
  const active = document.activeElement;
  if (active && active !== document.body && !entry.wrap.contains(active)) return;
  if (entry.opener?.isConnected && !entry.opener.closest('[inert]')) {
    if (focusable(entry.opener)) moveFocus(entry.opener);
    return;
  }
  refocusByKey(entry.openerKey);
}

// Never pull the on-screen keyboard up by itself: on touch, a text field is
// left alone. Buttons are fine - a focused button shows nothing on touch.
function focusable(el) {
  return !(matchMedia('(pointer: coarse)').matches && el.matches('input,textarea,select'));
}

// Focus the control `key` describes, if exactly one in `root` fits and it is
// reachable. Shared by closing a sheet and by the same-route repaint.
export function refocusByKey(key, root = document) {
  const el = findByKey(key, root.querySelectorAll('[id],[data-act]'));
  if (!el || el.closest('[inert]') || !focusable(el)) return false;
  return moveFocus(el);
}

// A sheet must always have a way out: tap the scrim, press Escape, hit ✕,
// or drag it down. "dismissable:false" now only means "don't close by
// accident" — it never means trapped.
let sheetGlobals = false;
function installSheetGlobals() {
  if (sheetGlobals) return;
  sheetGlobals = true;
  document.addEventListener('click', ev => {
    if (ev.target.id === 'scrim' && sheetStack.length) closeSheet();
  });
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && sheetStack.length) { ev.preventDefault(); closeSheet(); }
  });
}

function installSheetDrag(wrap, dismissable) {
  const grip = $('.sheet-grip', wrap);
  const head = $('.sheet-head', wrap);
  const bodyEl = $('.sheet-body', wrap);
  let startY = null, dy = 0;
  const down = e => {
    // Drag from the body only when it is already scrolled to the top,
    // otherwise the gesture belongs to the scroller.
    if (e.currentTarget === bodyEl && bodyEl.scrollTop > 2) return;
    if (e.target.closest('input,textarea,select,button')) return;
    startY = e.clientY; dy = 0;
    wrap.style.transition = 'none';
    wrap.setPointerCapture?.(e.pointerId);
  };
  const move = e => {
    if (startY == null) return;
    dy = Math.max(0, e.clientY - startY);
    wrap.style.transform = `translateY(${dy}px)`;
  };
  const up = () => {
    if (startY == null) return;
    startY = null;
    if (dy > 110) { haptic('light'); closeSheet(); }
    else {
      wrap.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)';
      wrap.style.transform = 'translateY(0)';
    }
  };
  [grip, head, bodyEl].filter(Boolean).forEach(node => {
    node.addEventListener('pointerdown', down);
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', up);
    node.addEventListener('pointercancel', up);
  });
}

export function confirmSheet({ title, message, confirm = t('common.delete'), danger = true }) {
  return new Promise(resolve => {
    let settled = false;
    const finish = v => { if (settled) return; settled = true; closeSheet(); resolve(v); };
    registerActions({
      __confirmYes: () => { haptic(danger ? 'warn' : 'light'); finish(true); },
      __confirmNo: () => finish(false)
    });
    openSheet({
      layer: 2,
      // Dismissing by scrim, Escape or drag never reached finish(), so the
      // await never settled. Resolve directly rather than calling finish:
      // finish would re-enter closeSheet and pop the editor underneath.
      onDismiss: () => { if (!settled) { settled = true; resolve(false); } },
      title,
      body: `<p class="sheet-msg">${esc(message || '')}</p>`,
      footer: `<button class="btn ghost" data-act="__confirmNo">${esc(t('common.cancel'))}</button>
               <button class="btn ${danger ? 'danger' : 'primary'}" data-act="__confirmYes">${esc(confirm)}</button>`
    });
  });
}

// ---------------------------------------------------------------- screens

// Directional transition between screens. Kept deliberately short — anything
// over ~150ms reads as lag on a phone. Any leftover screen from an
// interrupted transition is dropped first so nothing ghosts behind.
export function swapScreen(host, html, dir = 0) {
  while (host.children.length > 1) host.lastElementChild.remove();
  if (reduceMotion || !host.firstElementChild) { host.innerHTML = html; return; }
  const old = host.firstElementChild;
  const next = document.createElement('div');
  next.className = 'screen';
  next.innerHTML = html;
  const from = dir === 0 ? 0 : dir > 0 ? 14 : -14;
  host.appendChild(next);
  old.style.position = 'absolute';
  old.style.inset = '0';
  old.style.pointerEvents = 'none';
  const fade = old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: 'ease-out', fill: 'forwards' });
  next.animate([{ opacity: 0, transform: `translateX(${from}px)` },
                { opacity: 1, transform: 'translateX(0)' }],
               { duration: 140, easing: 'cubic-bezier(.2,.8,.2,1)' });
  fade.onfinish = () => old.remove();
  setTimeout(() => old.remove(), 200);
}

// ---------------------------------------------------------------- gestures

// Swipe a row: drag left/right past the threshold to fire its action.
export function installRowSwipes(root) {
  let node = null, startX = 0, startY = 0, dx = 0, active = false, locked = false;

  root.addEventListener('pointerdown', e => {
    const row = e.target.closest('[data-swipe]');
    // Text controls keep the exclusion - a horizontal drag inside one means
    // selecting text. Buttons do not: a swipeable row is made ENTIRELY of
    // buttons, so excluding them left nowhere for the gesture to begin.
    if (!row || e.target.closest('input,textarea,select')) return;
    node = row; startX = e.clientX; startY = e.clientY; dx = 0; active = true; locked = false;
    node.style.transition = 'none';
  }, { passive: true });

  root.addEventListener('pointermove', e => {
    if (!active || !node) return;
    const ax = e.clientX - startX, ay = e.clientY - startY;
    if (!locked) {
      if (Math.abs(ay) > Math.abs(ax) || Math.abs(ax) < 8) {
        if (Math.abs(ay) > 10) { reset(); return; }   // it's a scroll, let it scroll
        return;
      }
      locked = true;
    }
    dx = ax;
    const clamped = Math.max(-140, Math.min(140, dx));
    node.style.transform = `translateX(${clamped}px)`;
    node.classList.toggle('swipe-armed', Math.abs(dx) > 88);
  }, { passive: true });

  const end = () => {
    if (!active || !node) return;
    const fired = Math.abs(dx) > 88;
    const which = dx > 0 ? node.dataset.swipeRight : node.dataset.swipeLeft;
    const n = node;
    n.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
    n.style.transform = 'translateX(0)';
    n.classList.remove('swipe-armed');
    active = false; node = null;
    // Only when the finger actually travelled: a plain tap must still reach
    // the button it landed on. Scoped to this row, so an aborted swipe here
    // cannot eat the next tap on a different one. `n`, not `node`: node was
    // cleared above, and a null guard matched nothing, so every mouse swipe
    // also clicked the button under it (tools/test-swipe.js).
    if (locked) { suppressClickUntil = Date.now() + 350; suppressClickNode = n; }
    if (fired && which) { haptic('success'); runAction(which, n); }
  };
  const reset = () => {
    if (node) {
      node.style.transition = 'transform .18s ease-out';
      node.style.transform = 'translateX(0)';
      node.classList.remove('swipe-armed');
    }
    if (locked) { suppressClickUntil = Date.now() + 350; suppressClickNode = node; }
    active = false; node = null;
  };
  root.addEventListener('pointerup', end, { passive: true });
  root.addEventListener('pointercancel', reset, { passive: true });
}

// Swipe in from the left edge to go back, the way every native stack works.
export function installEdgeBack(onBack) {
  let tracking = false, startX = 0, startY = 0;
  document.addEventListener('pointerdown', e => {
    tracking = e.clientX < 26 && !document.body.classList.contains('sheet-open');
    startX = e.clientX; startY = e.clientY;
  }, { passive: true });
  document.addEventListener('pointerup', e => {
    if (!tracking) return;
    tracking = false;
    if (e.clientX - startX > 70 && Math.abs(e.clientY - startY) < 60) { haptic('light'); onBack(); }
  }, { passive: true });
}

// Pull down at the top of a scroller to force a sync.
export function installPullToRefresh(scroller, onRefresh) {
  const spinner = $('#ptr');
  let startY = null, pull = 0, busy = false;

  scroller.addEventListener('pointerdown', e => {
    if (scroller.scrollTop > 2 || busy) { startY = null; return; }
    startY = e.clientY; pull = 0;
  }, { passive: true });

  scroller.addEventListener('pointermove', e => {
    if (startY == null) return;
    pull = e.clientY - startY;
    if (pull <= 0) { spinner.style.transform = 'translateY(-40px)'; return; }
    const eased = Math.min(84, pull * 0.55);
    spinner.style.transform = `translateY(${eased - 40}px) rotate(${eased * 4}deg)`;
    spinner.classList.toggle('armed', eased > 52);
  }, { passive: true });

  const release = async () => {
    if (startY == null) return;
    const eased = Math.min(84, pull * 0.55);
    startY = null;
    spinner.classList.remove('armed');
    if (eased > 52) {
      busy = true;
      spinner.classList.add('spin');
      spinner.style.transform = 'translateY(14px)';
      haptic('light');
      try { await onRefresh(); } finally {
        busy = false;
        spinner.classList.remove('spin');
        spinner.style.transform = 'translateY(-40px)';
      }
    } else {
      spinner.style.transform = 'translateY(-40px)';
    }
  };
  scroller.addEventListener('pointerup', release, { passive: true });
  scroller.addEventListener('pointercancel', release, { passive: true });
}

// Keep inputs above the on-screen keyboard.
export function installKeyboardInset() {
  const vv = window.visualViewport;
  if (!vv) return;
  const apply = () => {
    const inset = Math.max(0, innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', inset + 'px');
    document.body.classList.toggle('kb-open', inset > 90);
  };
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  apply();
}

// ---------------------------------------------------------------- form bits

export const field = (label, control, hint = '') =>
  `<label class="field"><span class="field-label">${esc(label)}</span>${control}
   ${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}</label>`;

export const textInput = (name, value = '', extra = '') =>
  `<input class="input" name="${name}" value="${esc(value)}" ${extra}>`;

export const textArea = (name, value = '', rows = 3) =>
  `<textarea class="input" name="${name}" rows="${rows}">${esc(value)}</textarea>`;

export const segmented = (name, options, value) =>
  `<div class="segmented" data-seg="${name}">${options.map(o =>
    `<button type="button" class="seg-item${o.value === value ? ' on' : ''}" aria-pressed="${o.value === value}"
      data-act="segPick" data-seg="${name}" data-value="${esc(o.value)}">${esc(o.label)}</button>`).join('')}</div>`;

// ---------------------------------------------------------------- on/off state
// A control's state used to live only in its `.on` class, which a screen
// reader cannot see: "Light, button" read the same whether Light was the theme
// or not. State goes in aria as well, and these keep the two together when a
// handler flips one in place instead of re-rendering. Never in `data-*`: focus
// restore identifies a control by its data attributes, so one that changed
// with state would count as gone after a repaint.

// A pressable chip/segment/swatch: aria-pressed, or aria-checked for a
// role="radio" (the accent swatches) or role="switch".
export function setOn(node, on) {
  node.classList.toggle('on', !!on);
  const role = node.getAttribute('role');
  node.setAttribute(role === 'radio' || role === 'switch' ? 'aria-checked' : 'aria-pressed', String(!!on));
}

// One of a group is on: the one tapped.
export function pickOne(node, selector) {
  node.parentNode.querySelectorAll(selector).forEach(b => setOn(b, b === node));
}

// A labelled on/off row. The whole row is the control, so the row carries
// role="switch"; the `.switch` inside is only the drawing of it. `label` and
// `hint` are HTML: escape them first.
export const switchRow = (label, on, attrs, hint = '') =>
  `<button type="button" class="toggle-row tap" role="switch" aria-checked="${!!on}" ${attrs}>
    <span>${label}${hint ? `<br><span class="dim small">${hint}</span>` : ''}</span>
    <span class="switch${on ? ' on' : ''}" aria-hidden="true"></span>
  </button>`;

export function setSwitch(row, on) {
  row.setAttribute('aria-checked', String(!!on));
  row.querySelector('.switch')?.classList.toggle('on', !!on);
}

export const stepper = (name, value, { min = 0, max = 100, step = 1, unit = '' } = {}) =>
  `<div class="stepper">
     <button type="button" class="icon-btn" data-act="stepDown" data-name="${name}" data-step="${step}" data-min="${min}">−</button>
     <output data-out="${name}">${value}${esc(unit)}</output>
     <input type="hidden" name="${name}" value="${value}" data-min="${min}" data-max="${max}">
     <button type="button" class="icon-btn" data-act="stepUp" data-name="${name}" data-step="${step}" data-max="${max}">+</button>
   </div>`;

// Read a sheet's inputs as a plain object.
export function readForm(root = $('#sheet')) {
  const out = {};
  $$('input,textarea,select', root).forEach(node => {
    if (!node.name) return;
    out[node.name] = node.type === 'checkbox' ? node.checked : node.value;
  });
  return out;
}
