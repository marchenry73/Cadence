// Desktop keyboard shortcuts.
//
// Escape (closes a sheet) and Ctrl/Cmd+Z (undo after delete) were the only
// keys the app answered, so on a laptop every move took the mouse. These are
// the keys Google Calendar and Todoist users already have in their fingers:
// c to create, / to search, t for today, j/k (or n/p) for next and previous,
// a digit for each screen, w/m/a for the calendar's three views, ? for the list.
//
// shortcutFor() only decides; it touches no DOM and no state, so the rules
// about when a key is NOT a shortcut can be tested on their own. Those rules
// matter more than the keys: a letter typed into a field, or pressed with a
// sheet open, must never move the screen underneath.

// Route order for the digit keys: the sidebar's order, top to bottom.
export const ROUTES = ['today', 'calendar', 'tasks', 'goals', 'review', 'settings', 'team'];

// What the help sheet lists, in order. `keys` are shown, not parsed.
export const SHORTCUTS = [
  { keys: ['c'], label: 'keys.add' },
  { keys: ['/', 'Ctrl K'], label: 'keys.search' },
  { keys: ['t'], label: 'keys.today' },
  { keys: ['j', 'n', '→'], label: 'keys.next' },
  { keys: ['k', 'p', '←'], label: 'keys.prev' },
  { keys: ['1–7'], label: 'keys.screens' },
  { keys: ['w', 'm', 'a'], label: 'keys.views' },
  { keys: ['?'], label: 'keys.help' }
];

const FIELD = /^(INPUT|TEXTAREA|SELECT)$/;

// e:   the keydown event (key, ctrlKey, metaKey, altKey, shiftKey, repeat,
//      defaultPrevented, target)
// ctx: { route, sheetOpen, shell, rtl }
// Returns { act, ...args } or null.
export function shortcutFor(e, ctx) {
  if (!e || e.defaultPrevented || !ctx?.shell) return null;
  // Someone typing owns every key, including the ones below.
  const tg = e.target;
  if (tg && (tg.isContentEditable || FIELD.test(tg.tagName || ''))) return null;
  // A sheet is a dialog: keys belong to it. Escape is handled in ui.js.
  if (ctx.sheetOpen) return null;

  const key = e.key || '';
  const mod = e.ctrlKey || e.metaKey;
  // The one modified shortcut. Every other Ctrl/Cmd/Alt combination is the
  // browser's or the OS's (Ctrl+T, Ctrl+1 for tabs), so leave it alone.
  if (mod && !e.altKey && !e.shiftKey && key.toLowerCase() === 'k') return { act: 'search' };
  if (mod || e.altKey) return null;

  // Stepping may repeat while held; nothing else should fire twenty times.
  // In a right-to-left language time runs leftwards, so the arrows swap.
  const right = ctx.rtl ? -1 : 1;
  const step = { j: 1, n: 1, ArrowRight: right, k: -1, p: -1, ArrowLeft: -right }[key];
  if (step) {
    // Arrows only on screens that have periods to step through, and never
    // from a focused control: arrows move inside radio groups and segments.
    if (key.startsWith('Arrow') && tg && !/^(BODY|MAIN|H1)$/.test(tg.tagName || '')) return null;
    return ctx.route === 'today' || ctx.route === 'calendar' ? { act: 'step', dir: step } : null;
  }
  if (e.repeat) return null;

  if (key === '?') return { act: 'help' };
  if (key === '/') return { act: 'search' };
  if (key === 'c') return { act: 'add' };
  if (key === 't') return { act: 'today' };
  if (/^[1-7]$/.test(key)) return { act: 'route', route: ROUTES[Number(key) - 1] };
  if (ctx.route === 'calendar') {
    const mode = { w: 'week', m: 'month', a: 'agenda' }[key];
    if (mode) return { act: 'calMode', mode };
  }
  return null;
}

// Listen on the document and hand each shortcut to `run`. `context` is read
// at the moment of the key press, never cached.
export function installShortcuts(run, context) {
  if (typeof document === 'undefined') return;
  document.addEventListener('keydown', e => {
    const hit = shortcutFor(e, context());
    if (!hit) return;
    e.preventDefault();
    run(hit);
  });
}
