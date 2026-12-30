// Undo after delete.
//
// A delete used to be instant and permanent, with a confirm sheet as the
// only guard. Google Calendar, Todoist and Sunsama all answer "oops" with a
// toast and an Undo button instead, and that is what this is: the caller
// snapshots the rows it is about to drop, deletes them as before, and hands
// the snapshot here. Undo writes them back through restore() in state.js,
// so it syncs like any other edit and needs no schema change.
//
// Two things must not happen inside the window, or Undo would bring back
// something broken:
//   - Image files. A block's image is deleted from Storage on delete, so an
//     undone block would point at a file that is gone. The caller passes
//     those paths here instead; they are deleted when the window closes.
//   - Google. A deleted Google-linked event queues a delete for Google
//     straight away (state.js -> google.js). Callers do not offer Undo for
//     those rows: un-queueing races the next sync, and a plain "Deleted"
//     is honest where a half-working Undo is not.
//
// The window ends when the toast does (time, a new toast, or a second
// delete), or when the app goes to the background, where it may be killed
// before a timer fires and the files would never be deleted.

import { restore } from './state.js';
import { toast, hideToast } from './ui.js';
import { t } from './i18n.js';
import { deleteImage } from './images.js';

export const UNDO_MS = 6000;

// The one side effect worth watching from a test: when files are deleted.
export const deps = { deleteImage };

let pending = null;   // { rows: [{ table, row }], undo, undone, images: [path] }

// Rows a delete is about to drop, deep-copied so later edits to the live
// objects (there are none today, but the store mutates in place) cannot
// change what Undo puts back.
export const snapshot = (table, rows) =>
  rows.filter(Boolean).map(row => ({ table, row: structuredClone(row) }));

// Close the window for good: the deletes stand and the images go.
export function commitUndo() {
  const p = pending;
  pending = null;
  if (p) p.images.forEach(path => deps.deleteImage(path));
}

// Put every row back, in the order they were dropped.
export function runUndo() {
  const p = pending;
  if (!p) return false;
  pending = null;
  p.rows.forEach(({ table, row }) => restore(table, row));
  p.undo?.();
  toast(p.undone, 'good');
  return true;
}

// Show "Deleted · Undo" for this delete. A previous window still open is
// committed first: one Undo at a time, the newest, like every snackbar.
// `undo` is for taking back something other than a delete (a copied week);
// `undone` is what to say afterwards.
export function offerUndo({ rows = [], images = [], message = t('msg.deleted'), undo = null, undone = t('msg.restored') } = {}) {
  commitUndo();
  if (!rows.length && !undo) {
    images.forEach(path => deps.deleteImage(path));
    toast(message);
    return;
  }
  const offer = pending = { rows, undo, undone, images: [...new Set(images.filter(Boolean))] };
  installGlobals();
  toast(message, 'info', {
    ms: UNDO_MS,
    action: { label: t('common.undo'), run: runUndo },
    // Only ever closes THIS offer. Showing the next toast ends this one,
    // and by then `pending` may already be the newer offer.
    onEnd: () => { if (pending === offer) commitUndo(); }
  });
}

export const undoPending = () => !!pending;

let globals = false;
function installGlobals() {
  if (globals || typeof document === 'undefined') return;
  globals = true;
  // Ctrl/Cmd+Z, the shortcut every desktop user tries first. Not while
  // typing - the field's own undo owns it there - and not with a sheet
  // open, where it would undo something the user cannot see.
  document.addEventListener('keydown', e => {
    if (!pending || e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    const a = document.activeElement;
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    if (document.body.classList.contains('sheet-open')) return;
    e.preventDefault();
    runUndo();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || !pending) return;
    hideToast();      // its Undo would do nothing once the window is shut
    commitUndo();
  });
}
