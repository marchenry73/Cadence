// Today — the screen the app opens on. A full 24-hour spine (never a 9-to-5
// window), what is running now, what is next, and gaps you can still use.
// Tap a gap to fill it; tap a block to edit it; hold a block for quick actions.
import { S, occurrencesOn, dayLoad, freeGaps, catColor, moveBlock, nextUp, openTasks, mine, goalProgress, taskScore, isBlockDone, markBlockDone, unmarkBlockDone } from './state.js';
import { t, dateLabel } from './i18n.js';
import { esc, fmtTime, fmtRange, fmtDur, todayISO, addDays, minutesNow, DAY_MINUTES, snap } from './util.js';
import { openBlockSheet, parsePhrase, phraseDay, phraseExamples, previewPhrase, refuseProtected, savePhrase } from './sheets.js';
import { openTaskSheet } from './sheets.js';
import { toast, haptic, registerActions, $ } from './ui.js';
import { startTimer, pauseTimer, resetTimer, snapshot, onTimer, timerChip } from './timer.js';
import { playCue } from './notify.js';
import { streakNow } from './gamify.js';
import { wrapCard } from './wrapup.js';
import { copyButton } from './copyplan.js';
import { packOverlaps, laneStyle, revealMinute, openingMinute, capDensity, overflowW, typeScale, GAP_PX, offHoursBand, inFocusMin, placeInGrid } from './layout.js';

// A glyph that marks a block (lock = protected, ↻ = routine). The block is a
// button whose spoken name comes from its content, so a bare glyph was read
// as "locked, clockwise open circle arrow". role="img" with a translated
// label makes it say "Protected" / "Routine"; title is the same word for a
// mouse hover. Pass 30.
const flag = (cls, key, glyph) =>
  `<span class="${cls}" role="img" aria-label="${esc(t(key))}" title="${esc(t(key))}">${glyph}</span>`;

const pxPerHour = () => S.prefs.density === 'compact' ? 52 : 68;

// The waking window. Free time only means anything inside it: a night
// counted as "open" is how the header came to advertise eight hours of
// sleep as availability. Shared by the readout and the gap chips so the
// two cannot drift apart again.
const WAKE_A = 6 * 60, WAKE_B = 23 * 60;

// Unbooked minutes inside the waking window, and on today only the part
// still ahead. Measured from the same gaps the chips are drawn from, with
// no minimum length - a scatter of short gaps is still open time even
// when none of it is worth a chip.
function openMinutes(day, isToday) {
  const from = Math.max(WAKE_A, isToday ? minutesNow() : 0);
  if (from >= WAKE_B) return 0;
  return freeGaps(day, 0)
    .map(([a, b]) => [Math.max(a, from), Math.min(b, WAKE_B)])
    .filter(([a, b]) => b > a)
    .reduce((sum, [a, b]) => sum + (b - a), 0);
}

function dayStrip() {
  // Anchored on the day being VIEWED, not on today. Built from todayISO()
  // the strip showed the same seven days forever, so opening any day
  // outside that window left nothing marked and nowhere to step.
  const today = todayISO();
  const days = Array.from({ length: 7 }, (_, i) => addDays(S.day, i - 1));
  const chips = days.map(d => {
    const on = d === S.day;
    const isToday = d === today;
    const load = dayLoad(d);
    return `<button class="daychip tap${on ? ' on' : ''}" aria-pressed="${on}" data-act="pickDay" data-day="${d}">
      <span class="dc-dow">${esc(dateLabel(d, { weekday: 'short' }))}</span>
      <span class="dc-num${isToday ? ' today' : ''}">${Number(d.slice(8))}</span>
      <span class="dc-dot" style="opacity:${load ? Math.min(1, load / 480) : 0}"></span>
    </button>`;
  }).join('');
  // Now that the window follows you, it can carry you somewhere with no
  // one-tap way back - and Today has no jump-home control the way the
  // calendar does. This is that control, and it exists only while it has
  // something to do. Its side says which way home is.
  const home = days.includes(today) ? '' : `<button class="daychip tap dc-home" data-act="pickDay" data-day="${today}">
      <span class="dc-dow">${esc(t('cal.today'))}</span>
      <span class="dc-num today">${Number(today.slice(8))}</span>
      <span class="dc-dot" style="opacity:0"></span>
    </button>`;
  return `<div class="daystrip">${today < S.day ? home + chips : chips + home}</div>`;
}

// The hero panel that leads the screen: what's running right now, or what's
// next. Solid color instead of a bordered card — the one thing on Today that
// should read before anything else, the way the whole redesign is built
// around "what matters most gets the most visual weight."
function hero(next, isToday, timer) {
  const showTimerChip = timer.running || timer.remaining < timer.minutes * 60;
  // It draws a pause glyph, so it has to pause. This is the only timer
  // control in the app: tap toggles, hold resets.
  const timerBtn = showTimerChip
    ? `<button class="btn ghost sm mono" data-act="toggleFocus" data-hold="resetFocus"
        aria-label="${esc(timer.running ? t('timer.pause') : t('timer.resume'))}">${esc(timerChip())}</button>`
    : '';
  if (!next) {
    return `<div class="hero hero-empty">
      <div class="hero-eyebrow">${esc(t('today.nextUp'))}</div>
      <div class="hero-title">${esc(t('today.nothingLeft'))}</div>
      <div class="btn-row">
        <button class="btn ghost sm" data-act="startTimerQuick" data-minutes="25" data-label="">${esc(t('today.startFocus'))}</button>
        ${timerBtn}
      </div>
    </div>`;
  }
  const color = catColor(next.category_id);
  const running = isToday && next.start <= minutesNow();
  if (running) {
    const total = next.end - next.start;
    const elapsed = minutesNow() - next.start;
    const pct = Math.max(3, Math.min(100, Math.round(elapsed / total * 100)));
    return `<div class="hero" style="--hero-a:${color}">
      <div class="hero-eyebrow"><i></i>${esc(t('today.nowRunning'))}</div>
      <div class="hero-title">${esc(next.title)}</div>
      <div class="hero-time mono">${esc(fmtRange(next.start, next.end, S.prefs.clock24))} · ${esc(t('today.left', { t: fmtDur(next.end - minutesNow()) }))}</div>
      <div class="hero-bar"><i style="width:${pct}%"></i></div>
      <div class="btn-row">
        <button class="btn ghost sm" data-act="startTimerQuick" data-minutes="25" data-label="${esc(next.title)}">${esc(t('today.startFocus'))}</button>
        ${timerBtn}
      </div>
    </div>`;
  }
  return `<div class="hero" style="--hero-a:${color}">
    <div class="hero-eyebrow">${esc(t('today.nextUp'))}</div>
    <div class="hero-title">${esc(next.title)}</div>
    <div class="hero-time mono">${esc(fmtRange(next.start, next.end, S.prefs.clock24))}</div>
    <div class="btn-row">
      <button class="btn ghost sm" data-act="startTimerQuick" data-minutes="25" data-label="${esc(next.title)}">${esc(t('today.startFocus'))}</button>
      ${timerBtn}
    </div>
  </div>`;
}

// Goals used to be invisible unless you opened a separate tab. This puts
// the two most relevant ones — plus the streak, which was buried in Review
// — right on the screen you actually open first.
function tileRow(committed) {
  const goals = mine('goals').slice(0, 2);
  const tints = ['t-moss', 't-peri'];
  const rings = ['--moss', '--peri'];
  const goalTiles = goals.map((g, i) => {
    const pct = goalProgress(g);
    return `<button class="tile ${tints[i % 2]} tap" data-act="gotoGoals">
      <div class="tile-ring" style="background:conic-gradient(var(${rings[i % 2]}) 0 ${pct}%, color-mix(in oklab, var(${rings[i % 2]}) 25%, transparent) 0)">${pct}%</div>
      <div class="tile-label">${esc(g.title)}</div>
      <div class="tile-sub">${esc(g.area || '')}</div>
    </button>`;
  }).join('');
  const streak = streakNow();
  const streakPct = Math.min(100, streak * (100 / 7));
  // A button, like the two tiles it sits beside and is indistinguishable
  // from. It was a div, so the one tile that looked most like a score you
  // could drill into was the one that ignored you.
  const streakTile = `<button class="tile t-honey tap" data-act="gotoReview"
      aria-label="${esc(t('today.streak'))}: ${streak}. ${esc(t('today.streakHow'))}">
    <div class="tile-ring" style="background:conic-gradient(var(--honey) 0 ${streakPct}%, color-mix(in oklab, var(--honey) 25%, transparent) 0)">${streak}</div>
    <div class="tile-label">${esc(t('today.streak'))}</div>
    <div class="tile-sub">${streak ? `${esc(fmtDur(committed))} ${esc(t('today.todayLower'))}` : esc(t('today.streakHow'))}</div>
  </button>`;
  return `<div class="tiles">${goalTiles}${streakTile}</div>`;
}

// A handful of the highest-scored open tasks, right under the day — the
// mobile view previously had no task visibility at all outside a separate
// tab. Desktop already had this via the rail; now everyone does.
function taskListMini() {
  const open = openTasks();
  if (!open.length) return '';
  const top = open.slice().sort((a, b) => taskScore(b) - taskScore(a)).slice(0, 3);
  return `
    <div class="section-head"><span class="eyebrow">${esc(t('nav.tasks'))}</span><span class="dim small mono">${open.length} ${esc(t('task.open'))}</span></div>
    <div class="tasks-mini">${top.map(tk => `
      <button class="trow-mini tap" data-act="editTaskFromRail" data-id="${tk.id}">
        <span class="task-check"></span>
        <span class="ttitle-mini${tk.done_at ? ' strike' : ''}">${esc(tk.title)}</span>
      </button>`).join('')}</div>`;
}

function spine() {
  const pph = pxPerHour();
  const height = 24 * pph;
  const list = occurrencesOn(S.day);
  const isToday = S.day === todayISO();
  const compact = S.prefs.density === 'compact';
  // Hour rules as hairlines at ~1.05:1, matching the week grid. The spine
  // used to paint alternating two-hour bands in solid --surface-2, which is
  // the zebra-striped table look every calendar people call beautiful has
  // deliberately dropped: the grid should read as paper, the blocks as ink.
  const rules = `repeating-linear-gradient(to bottom, var(--line-hour) 0, var(--line-hour) 1px, transparent 1px, transparent ${pph}px)`;
  // The hours outside the focus window, shaded so the claimed part of the
  // day reads as the lit part. Hard colour stops, no blur: this is a
  // boundary, not a vignette. Layered above the hour rules so those soften
  // out there too, which is right - those hours matter less.
  // Ordering lives in offHoursBand, which handles a window that wraps
  // midnight. Building the stops here assumed start < end, and an inverted
  // pair does not error - CSS raises the lower stop to the higher one, the
  // lit span collapses, and the band swallows the whole day.
  const band = `${offHoursBand(S.prefs.focus_start, S.prefs.focus_end, pph)}, ${rules}`;

  const hours = Array.from({ length: 25 }, (_, h) => {
    const hide = compact && h % 2 === 1 && h !== 24;
    const inFocus = inFocusMin(h * 60, S.prefs.focus_start, S.prefs.focus_end);
    return `<div class="hour" style="top:${h * pph}px">
      <span class="hour-label${inFocus ? ' in-focus' : ''}">${hide ? '' : esc(fmtTime((h % 24) * 60, S.prefs.clock24))}</span>
      <span class="hour-tick"></span>
    </div>`;
  }).join('');

  // Cluster-scoped lanes: only blocks that actually collide share width.
  // The old version divided the whole day by the busiest moment, so a
  // single 9am double-booking left every block half-width until midnight.
  const dayHasFuture = list.some(o => o.end > minutesNow());

  // Usable spine width, derived the same way the week grid derives its
  // column width: from the live scroller, before paint, so density is
  // decided by measurement rather than by hope. A post-mount measure and
  // re-render would paint the wrong density for one frame every time.
  const scrollerW = document.getElementById('scroller')?.clientWidth || 390;
  const wide = window.matchMedia('(min-width:960px)').matches;
  // Everything below that is written in pixels was measured at a 16px root.
  // The type scale is in rem now, so a reader with a larger browser font
  // gets larger text in the same boxes unless these move with it.
  const scale = typeScale();
  const chipW = overflowW(scale);
  // The spine's own left margin is the hour gutter, and the gutter is rem
  // now (--spine-gutter): 3.375rem, which is 54px at a 16px root. Budgeting
  // a flat 54 here would hand the blocks width the gutter is still using.
  // On desktop the 320px rail and its 24px gap come out of the same budget.
  const gutter = 54 * scale;
  const spineW = Math.max(60, scrollerW - (wide ? 64 : 32) - (wide ? 344 : 0) - gutter);
  const { shown, piles } = capDensity(packOverlaps(list), spineW, scale);

  const blocks = shown.map((o, i) => {
    // 30px is one title line plus the block's padding, at a 16px root.
    const { top, height: h } = placeInGrid(o.start, o.end, pph, 30 * scale, 3);
    const color = catColor(o.category_id);
    // A capped cluster gives up one chip-width, shared across its lanes.
    const { left, width: w } = laneStyle(o, GAP_PX, 0, o.capped ? chipW : 0);
    const running = isToday && o.start <= minutesNow() && o.end > minutesNow();
    // Two questions that used to share one answer. `past` is a LOOK:
    // elapsed blocks only step back while the day still has something
    // ahead, or the whole screen fades and says nothing. Whether a block
    // can be CONFIRMED is a different question, answered in confirms below.
    const past = isToday && dayHasFuture && o.end <= minutesNow();
    const done = isBlockDone(o, S.day);
    // Tall blocks show the whole title; only short ones truncate. The
    // thresholds are heights that a title of a GIVEN SIZE fits in, so they
    // scale with it - left fixed, a 24px root asks a 62px block to hold two
    // 24.4px lines plus a time, and the title is cut mid-glyph with nothing
    // on screen saying so.
    const lines = h >= 96 * scale ? 3 : h >= 62 * scale ? 2 : 1;
    return `<button class="block tap${running ? ' running' : ''}${past ? ' is-past' : ''}${past && done ? ' is-done' : ''}${S.lastTouched && S.lastTouched.id === o.id && Date.now() - S.lastTouched.at < 1800 ? ' is-new' : ''}" data-act="openBlock" data-key="${esc(o.key)}" data-hold="blockMenu"
      style="top:${top}px;height:${h}px;left:${left};width:${w};--i:${Math.min(i, 12)};--lines:${lines};--evc:${color}">
      <span class="block-body">
        <span class="block-title">${esc(o.title)}</span>
        ${h > 46 * scale ? `<span class="block-time">${esc(fmtRange(o.start, o.end, S.prefs.clock24))}</span>` : ''}
      </span>
      ${o.image_path ? `<img class="block-img" data-img="${esc(o.image_path)}" alt="">` : ''}
      ${o.protected ? flag('protect-flag', 'block.protected', '\u{1F512}') : ''}
      ${o.kind === 'routine' ? flag('block-flag', 'block.routine', '\u21bb') : ''}
    </button>`;
  }).join('');

  // Elapsed blocks get a confirm tick. It sits OUTSIDE the block because
  // the block is a <button> and a button inside a button is invalid - which
  // is why this used to be an unfocusable <span>. A transparent slot is
  // positioned over the same lane box and only the tick inside it takes
  // pointer events, so the rest of the block still opens the sheet.
  //
  // No height gate: a 15-minute block is exactly the one you forget to
  // tick, and it was the one that could never be ticked.
  const confirms = shown.map((o, ci) => {
    const elapsed = isToday ? o.end <= minutesNow() : S.day < todayISO();
    if (!elapsed) return '';
    // Identical placement to the block it sits over, so the tick cannot
    // drift away from its block at the end of the day.
    const { top: cTop, height: cH } = placeInGrid(o.start, o.end, pph, 30 * scale, 3);
    const { left: cL, width: cW } = laneStyle(o, GAP_PX, 0, o.capped ? chipW : 0);
    const isDone = isBlockDone(o, S.day);
    return `<div class="confirm-slot" style="top:${cTop}px;height:${cH}px;left:${cL};width:${cW};--i:${Math.min(ci, 12)}">
      <button class="block-confirm tap${isDone ? ' on' : ''}" data-act="confirmBlock" data-key="${esc(o.key)}"
        aria-pressed="${isDone}" aria-label="${esc(t(isDone ? 'today.markNotDone' : 'today.markDone'))}: ${esc(o.title)}">✓</button>
    </div>`;
  }).join('');

  // One chip per pile, at the time the pile happens, carrying a dot per
  // category so the mix reads before you open it.
  const more = piles.map(p => {
    const { top, height: h } = placeInGrid(p.start, p.end, pph, 33 * scale, 2);
    const dots = [...new Set(p.items.map(x => catColor(x.category_id)))].slice(0, 3)
      .map(c => `<i style="background:${c}"></i>`).join('');
    return `<button class="wk-more tap" data-act="showPile" data-day="${S.day}" data-start="${p.start}" data-end="${p.end}"
      aria-label="${esc(t('today.blocks', { n: p.items.length }))}, ${esc(fmtRange(p.start, p.end, S.prefs.clock24))}"
      style="top:${top}px;height:${h}px;width:${chipW - 3}px">
      <span class="wm-n">+${p.items.length}</span><span class="wm-dots">${dots}</span>
    </button>`;
  }).join('');

  // Free time is only meaningful as a POCKET BETWEEN COMMITMENTS. An empty
  // day produced one 0:00–24:00 gap, which rendered as a full-height dotted
  // slab labelled "24h free time" — visually loud and informationally
  // useless, since a blank day is obvious from the blank grid. So: gaps are
  // clamped to waking hours, and a day with nothing on it gets a real empty
  // state instead of one enormous rectangle.
  const gaps = list.length ? freeGaps(S.day, 45)
    .map(([a, b]) => [Math.max(a, WAKE_A), Math.min(b, WAKE_B)])
    .filter(([a, b]) => b - a >= 45 && b > (isToday ? minutesNow() : 0))
    .slice(0, 4).map(([a, b]) => {
      const from = Math.max(a, isToday ? snap(minutesNow(), 15) : a);
      if (b - from < 45) return '';
      return `<button class="gap tap" data-act="fillGap" data-start="${from}" data-end="${b}"
        style="top:${(from / 60) * pph}px;height:${Math.max(26, ((b - from) / 60) * pph - 4)}px">
        <span>${esc(fmtDur(b - from))} ${esc(t('today.freeTime').toLowerCase())}</span>
      </button>`;
    }).join('') : '';

  // A blank day is the one moment the app can say something useful about
  // planning rather than just showing ruled paper. A focus window that wraps
  // midnight (20:00-01:00) is planned up to midnight: passing its end as-is
  // opened a 20:00-01:00 block that could not be saved.
  const planEnd = S.prefs.focus_end > S.prefs.focus_start ? S.prefs.focus_end : 1440;
  const emptyDay = list.length ? '' : `
    <div class="spine-empty" style="top:${(S.prefs.focus_start / 60) * pph}px">
      <div class="se-title">${esc(t('today.empty'))}</div>
      <div class="se-sub">${esc(t('set.focusWindow'))} ${esc(fmtTime(S.prefs.focus_start, S.prefs.clock24))}–${esc(fmtTime(S.prefs.focus_end, S.prefs.clock24))}</div>
      <button class="btn primary sm" data-act="fillGap" data-start="${S.prefs.focus_start}" data-end="${planEnd}">${esc(t('today.planDay'))}</button>
    </div>`;

  return `<div class="spine" id="spine" style="height:${height}px;background:${band}" data-act="spineTap" data-pph="${pph}">
    ${hours}${gaps}${emptyDay}${blocks}${confirms}${more}
    ${isToday ? `<div class="nowline" id="nowline" style="top:${(minutesNow() / 60) * pph}px"><i></i></div>` : ''}
  </div>`;
}

function desktopRail() {
  const tasks = openTasks().sort((a, b) => taskScore(b) - taskScore(a)).slice(0, 5);
  const goals = mine('goals').slice(0, 4);
  // No week card here. The day strip above already spans this column and is
  // the better control by a distance: names, dates, load dots and seven
  // real buttons, against seven dots. It also hardcoded a Sunday week via
  // getDay(), ignoring S.prefs.week_starts, so deleting it deletes a bug.
  return `<div class="desktop-rail">
    <div class="rail-card">
      <h3>${esc(t('nav.tasks'))}</h3>
      ${tasks.length ? tasks.map(tk => `<button class="rail-task tap" data-act="editTaskFromRail" data-id="${tk.id}">
        <span class="task-check" style="width:16px;height:16px"></span>${esc(tk.title)}</button>`).join('')
        : `<span class="dim small">${esc(t('task.empty'))}</span>`}
    </div>
    <div class="rail-card">
      <h3>${esc(t('nav.goals'))}</h3>
      ${goals.length ? goals.map(g => `<div class="rail-goal"><span style="flex:1">${esc(g.title)}</span><span class="mono dim">${goalProgress(g)}%</span></div>`).join('')
        : `<span class="dim small">${esc(t('goal.empty'))}</span>`}
    </div>
  </div>`;
}


// Drag a block up or down to reschedule it. Snaps to 15 minutes, keeps the
// duration, and clamps inside the 24h day. A routine occurrence dragged on a
// single day becomes a one-off override for that day (the series is left
// alone) — same rule as "edit just today" in the block sheet.
function installBlockDrag(root) {
  const spineEl = $('#spine', root);
  if (!spineEl) return;
  const pph = Number(spineEl.dataset.pph) || 68;
  let dragging = null, startY = 0, startX = 0, origTop = 0, moved = false, dayShift = 0;
  const SIDE = 64;   // px sideways before it counts as "move to another day"

  spineEl.addEventListener('pointerdown', e => {
    const el = e.target.closest('.block');
    if (!el) return;
    dragging = el; startY = e.clientY; startX = e.clientX;
    origTop = parseFloat(el.style.top) || 0; moved = false; dayShift = 0;
    el.setPointerCapture?.(e.pointerId);
  });

  spineEl.addEventListener('pointermove', e => {
    if (!dragging) return;
    const dy = e.clientY - startY;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dy) < 5 && Math.abs(dx) < 5) return;
    moved = true;
    dragging.style.zIndex = '30';
    dragging.style.opacity = '.92';
    const max = spineEl.offsetHeight - dragging.offsetHeight;
    dragging.style.top = Math.max(0, Math.min(max, origTop + dy)) + 'px';
    dragging.style.transform = `translateX(${Math.max(-120, Math.min(120, dx))}px)`;
    // Tomorrow is to the left in Arabic, as it is in the day strip above.
    const ahead = document.documentElement.dir === 'rtl' ? dx < 0 : dx > 0;
    const shift = Math.abs(dx) < SIDE ? 0 : (ahead ? 1 : -1);
    if (shift !== dayShift) { dayShift = shift; if (shift) haptic('light'); }
    dragging.classList.toggle('drag-to-day', !!dayShift);
    dragging.dataset.dayHint = dayShift
      ? dateLabel(addDays(S.day, dayShift), { weekday: 'short' }) : '';
  });

  const finish = e => {
    if (!dragging) return;
    const el = dragging; dragging = null;
    const shift = dayShift; dayShift = 0;
    el.style.zIndex = ''; el.style.opacity = ''; el.style.transform = '';
    el.classList.remove('drag-to-day'); el.dataset.dayHint = '';
    if (!moved) return;
    // Interrupted (a call came in, a second finger): put it back.
    if (e.type === 'pointercancel') { el.style.top = origTop + 'px'; return; }
    el.dataset.justDragged = '1';
    const occ = occurrencesOn(S.day).find(o => o.key === el.dataset.key);
    if (!occ) return;
    const dur = occ.end - occ.start;
    const targetDay = shift ? addDays(S.day, shift) : S.day;
    const newStart = Math.max(0, Math.min(DAY_MINUTES - dur, snap((parseFloat(el.style.top) / pph) * 60, 15)));
    if (newStart === occ.start && targetDay === S.day) return;
    // Refused: nothing is saved, so nothing repaints; put the block back.
    if (refuseProtected(targetDay, newStart, newStart + dur, occ.key, !!occ.protected)) {
      el.style.top = origTop + 'px';
      return;
    }
    moveBlock(occ, S.day, targetDay, newStart);
    haptic('success');
    toast(shift ? t('block.movedTo', { day: dateLabel(targetDay, { weekday: 'short' }) }) : t('msg.saved'), 'good');
  };
  spineEl.addEventListener('pointerup', finish);
  spineEl.addEventListener('pointercancel', finish);
}

export default {
  id: 'today',

  render() {
    const isToday = S.day === todayISO();
    const committed = dayLoad(S.day);
    // Nothing in a day that is over is open any more; say what it held.
    const over = S.day < todayISO();
    const readout = over
      ? `${fmtDur(committed)} ${t('today.committed').toLowerCase()}`
      : `${fmtDur(openMinutes(S.day, isToday))} ${t('today.open').toLowerCase()}`;
    const next = nextUp(S.day, isToday ? minutesNow() : 0);
    const timer = snapshot();

    return `
      <div class="pad">
      ${dayStrip()}
      <div class="today-main">
        <div class="nl-bar">
          <input class="input" id="nlInput" autocomplete="off" autocapitalize="sentences"
                 aria-label="${esc(t('today.nlLabel'))}"
                 aria-describedby="nlPreview"
                 placeholder="${esc(phraseExamples())}">
          <button class="btn primary sm" data-act="nlCommit">${esc(t('common.add'))}</button>
        </div>
        <!-- The same read-back the quick-add sheet shows. aria-live so the
             parse is announced as it changes, polite so it waits for a
             pause in typing rather than interrupting every keystroke. -->
        <div class="qa-preview" id="nlPreview" aria-live="polite"></div>

        ${hero(next, isToday, timer)}
        ${isToday ? wrapCard() : ''}
        ${tileRow(committed)}

        <div class="section-head"><span class="eyebrow">${esc(t('today.yourDay'))}</span><span class="head-end"><span class="dim small mono">${esc(readout)}</span>${copyButton('day', S.day)}</span></div>
        <div class="spine-scroll" id="spineScroll">${spine()}</div>

        ${taskListMini()}
      </div>
      ${desktopRail()}
      </div>`;
  },

  // `reveal` is false when the same day is only being drawn again.
  onMount(root, { reveal = true } = {}) {
    const spineEl = $('#spine', root);
    if (spineEl && reveal) {
      // Open on the live part of the day. The previous version computed
      // this offset and then discarded it, scrolling to 0 instead, so the
      // day always opened at midnight above six empty hours.
      // revealMinute does its own retry scheduling — wrapping this in rAF
      // would put it back behind the compositor.
      const list = occurrencesOn(S.day);
      // The grid's own scroller, not the page's. Pointed at the page, this
      // put the current hour near the top by pushing the day strip, the add
      // bar, the hero and the tiles off the top of the screen.
      revealMinute(
        $('#spineScroll', root) || root.closest('.screen-scroll'), spineEl,
        openingMinute({
          isToday: S.day === todayISO(),
          nowMin: minutesNow(),
          firstEventMin: list.length ? Math.min(...list.map(o => o.start)) : null,
          focusStart: S.prefs.focus_start
        }),
        pxPerHour()
      );
    }
    installBlockDrag(root);
    const nl = $('#nlInput', root);
    if (nl) {
      // Show what the parser made of it BEFORE committing, the way the
      // quick-add sheet always has.
      const preview = $('#nlPreview', root);
      const paint = () => { if (preview) preview.innerHTML = previewPhrase(nl.value); };
      nl.addEventListener('input', paint);
      nl.addEventListener('keydown', e => {
        // isComposing: an IME's Enter confirms a word, it does not submit.
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitNL(); }
      });
      paint();
    }
    this._offTimer = onTimer(s => {
      const chip = $('[data-act=toggleFocus]', root);
      if (!chip) return;
      // Back at full length means the timer is over and hero() would no
      // longer draw this. Rewriting its text instead left a live-looking
      // control for a timer that had already finished.
      if (!s.running && s.remaining >= s.minutes * 60) { chip.remove(); return; }
      chip.textContent = timerChip();
      chip.setAttribute('aria-label', s.running ? t('timer.pause') : t('timer.resume'));
    });
  },

  onUnmount() { this._offTimer?.(); }
};

// Natural language is the fastest way in: one line becomes a block or a
// task, whichever the phrase implies. Same parser the quick-add sheet uses.
function commitNL() {
  const input = $('#nlInput');
  const p = parsePhrase(input?.value);
  if (!p) { toast(t('today.nlHint', { a: `“${t('today.nlEg1')}”`, b: `“${t('today.nlEg2')}”` }), 'warn'); return; }
  // Refused: the line keeps its text, so only the time needs changing.
  if (!savePhrase(p)) return;
  // On another day it does not appear on this screen, so say where it went.
  const where = p.day === S.day ? '' : ` · ${phraseDay(p.day)}`;
  toast(p.type === 'block'
    ? `${p.title}${where} · ${fmtTime(p.start, S.prefs.clock24)}`
    : `${t('task.new')}: ${p.title}${where}`, 'good');
  input.value = '';
  haptic('success');
  window.cadenceRerender();
}

registerActions({
  nlCommit: () => commitNL(),
  gotoGoals: () => window.cadenceGoRoute('goals'),
  gotoReview: () => window.cadenceGoRoute('review'),
  confirmBlock: (d, node, ev) => {
    ev.stopPropagation();
    playCue('done');
    node.dataset.justDragged = '';
    const occ = occurrencesOn(S.day).find(o => o.key === d.key);
    if (!occ) return;
    if (isBlockDone(occ, S.day)) { unmarkBlockDone(occ, S.day); haptic('light'); }
    else { markBlockDone(occ, S.day); haptic('success'); }
    window.cadenceRerender();
  },
  pickDay: d => { window.cadenceGoDay(d.day); },
  spineTap: (d, node, ev) => {
    if (ev.target !== node) return;
    const rect = node.getBoundingClientRect();
    const pph = Number(node.dataset.pph);
    const min = snap(((ev.clientY - rect.top) / pph) * 60, 15);
    openBlockSheet({ day: S.day, start: Math.max(0, Math.min(1410, min)) });
  },
  openBlock: (d, node) => {
    // Ignore the click that always follows a drag gesture.
    if (d.justDragged) { delete node.dataset.justDragged; return; }
    const occ = occurrencesOn(S.day).find(o => o.key === d.key);
    if (occ) openBlockSheet({ occ, day: S.day });
  },
  blockMenu: async (d) => {
    const occ = occurrencesOn(S.day).find(o => o.key === d.key);
    if (!occ) return;
    haptic('medium');
    openBlockSheet({ occ, day: S.day });
  },
  fillGap: d => openBlockSheet({ day: S.day, start: Number(d.start), end: Math.min(Number(d.start) + 60, Number(d.end)) }),
  // Without the rerender the chip does not appear until something else
  // happens to repaint Today, so the timer ran with nothing on screen.
  startTimerQuick: d => { startTimer(Number(d.minutes) || 25, d.label || ''); toast(t('timer.start'), 'good'); window.cadenceRerender(); },
  // startTimer() with no argument resumes from whatever is left rather than
  // restarting, which is what makes this a toggle and not a restart button.
  toggleFocus: () => {
    if (snapshot().running) { pauseTimer(); toast(t('timer.paused'), 'good'); }
    else { startTimer(); toast(t('timer.resumed'), 'good'); }
    window.cadenceRerender();
  },
  resetFocus: () => { resetTimer(); toast(t('timer.reset'), 'good'); window.cadenceRerender(); },
  editTaskFromRail: d => openTaskSheet(d.id)
});
