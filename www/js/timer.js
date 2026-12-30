// Focus timer. Device-local by design: a timer running on your phone should
// not start ticking on your laptop. Survives reload, backgrounding and app
// restarts by storing the target time rather than a countdown.
//
// It records whose it is, and does nothing at launch until resumeTimer() is
// told who signed in. It used to tick from the moment it was imported, so a
// timer that ran out while the app was closed was logged a second after launch:
// before the account was known (no user on the row), or for whoever signed in
// next, and dated at the launch instead of when the session ended.
import { logActivity, S } from './state.js';
import { t } from './i18n.js';
import { haptic, toast } from './ui.js';
import { TIMER_KEY as KEY } from './device.js';

const blank = () => ({ label: '', minutes: 25, endsAt: null, remaining: 25 * 60, owner: null });

let timer = load();
let ticking = null;
const listeners = new Set();

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') return { ...blank(), ...raw };
  } catch {}
  return blank();
}

function persist() {
  if (S.guest) return;
  try { localStorage.setItem(KEY, JSON.stringify(timer)); } catch {}
}

export function onTimer(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach(fn => { try { fn(snapshot()); } catch {} });

export function snapshot() {
  const running = !!timer.endsAt;
  const remaining = running
    ? Math.max(0, Math.round((timer.endsAt - Date.now()) / 1000))
    : timer.remaining;
  return { running, remaining, minutes: timer.minutes, label: timer.label };
}

export function timerChip() {
  const s = snapshot();
  const m = Math.floor(s.remaining / 60), sec = s.remaining % 60;
  return `${s.running ? '▮▮' : '▶'} ${m}:${String(sec).padStart(2, '0')}`;
}

export function startTimer(minutes = timer.minutes, label = '') {
  timer.minutes = minutes;
  timer.label = label || timer.label;
  timer.owner = S.user?.id ?? null;
  timer.endsAt = Date.now() + (timer.remaining && timer.remaining < minutes * 60 ? timer.remaining : minutes * 60) * 1000;
  persist(); tick(); haptic('medium'); emit();
}

export function pauseTimer() {
  const s = snapshot();
  timer.remaining = s.remaining;
  timer.endsAt = null;
  persist(); stop(); emit();
}

export function resetTimer(minutes = timer.minutes) {
  timer.minutes = minutes;
  timer.remaining = minutes * 60;
  timer.endsAt = null;
  persist(); stop(); emit();
}

// Called once the signed-in account is known. A timer stored by another
// account is dropped. One saved before owners were recorded is kept only when
// `adopt` says this device's data was already this account's. A timer that ran
// out while the app was closed is logged now, dated when it ended.
export function resumeTimer(userId, { adopt = false } = {}) {
  stop();
  timer = load();
  const ours = !!userId && (timer.owner ? timer.owner === userId : adopt);
  if (!ours) { clearTimer(); return; }
  timer.owner = userId;
  if (timer.endsAt && timer.endsAt <= Date.now()) end(true);
  else if (timer.endsAt) tick();
  persist(); emit();
}

// Forget the timer here. Sign-out and account deletion clear the stored copy in
// releaseDevice() (device.js) and then reload, which stops the ticking.
export function clearTimer() {
  stop();
  timer = blank();
  try { localStorage.removeItem(KEY); } catch {}
  emit();
}

function stop() { clearInterval(ticking); ticking = null; }

function tick() {
  stop();
  ticking = setInterval(() => {
    const s = snapshot();
    if (!s.running) { stop(); return; }
    if (s.remaining <= 0) end(false);
    emit();
  }, 1000);
}

// Stop first and persist, so a reload during the log cannot log it twice.
function end(late) {
  const endedAt = timer.endsAt;
  timer.endsAt = null;
  timer.remaining = timer.minutes * 60;
  persist(); stop();
  logActivity('focus', timer.label || t('timer.focus'), timer.minutes, new Date(endedAt).toISOString());
  toast(t('timer.finished'), 'good');
  // Chime and notify only when it ends in front of you, not at the next launch.
  if (late) return;
  haptic('success');
  chime();
  if (S.prefs.reminders && 'Notification' in window && Notification.permission === 'granted') {
    new Notification('Cadence', { body: t('timer.finished') });
  }
}

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sine'; osc.frequency.value = 660;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.1);
    osc.start(); osc.stop(ctx.currentTime + 1.15);
    setTimeout(() => ctx.close?.(), 1400);
  } catch {}
}
