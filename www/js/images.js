// Calendar images. Local-only images would not survive a reinstall and would
// not appear on the user's other devices, which reads as data loss — so the
// original goes to Supabase Storage and a copy is cached on the device for
// instant display and offline viewing.
import { CONFIG } from './config.js';
import { sb, isNetworkError } from './net.js';
import { S } from './state.js';
import { uid } from './util.js';
import { idb, metaGet, metaSet } from './idb.js';

const MAGIC = [
  { type: 'image/jpeg', bytes: [0xFF, 0xD8, 0xFF] },
  { type: 'image/png', bytes: [0x89, 0x50, 0x4E, 0x47] },
  { type: 'image/webp', bytes: [0x52, 0x49, 0x46, 0x46] }         // RIFF….WEBP
];

// HEIF is an ISO-BMFF container ("ftyp" at byte 4), the same box format as
// MP4 and MOV. Only the major brand at byte 8 tells a photo from a video, so
// matching "ftyp" alone let any phone video through as an "image".
const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);

// Never trust the filename. Read the actual file signature. Takes the first
// 16 bytes so it can be tested without a File.
export function sniffBytes(head) {
  const ascii = (a, b) => String.fromCharCode(...head.slice(a, b));
  if (ascii(4, 8) === 'ftyp') return HEIF_BRANDS.has(ascii(8, 12)) ? 'image/heic' : null;
  for (const m of MAGIC) {
    if (m.bytes.every((b, i) => head[i] === b)) {
      if (m.type === 'image/webp' && ascii(8, 12) !== 'WEBP') continue;
      return m.type;
    }
  }
  return null;
}

async function sniff(file) {
  return sniffBytes(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
}

// Downscale and re-encode before upload: a 4 MB phone photo becomes ~200 KB.
// A file that passes the signature check can still fail to decode. HEIC is
// the usual case: Safari reads it, Chrome and the Android WebView do not. Say
// which, rather than "Something went wrong".
async function normalise(file, kind) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error(kind === 'image/heic' ? 'heic' : 'bad-type'); }
  const scale = Math.min(1, CONFIG.imageMaxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const blob = await new Promise(res => canvas.toBlob(res, 'image/webp', 0.82))
    || await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
  if (!blob) throw new Error('bad-type');
  return blob;
}

// Errors carry a code in .message: too-big, bad-type, heic, offline. Anything
// else is unexpected and the caller says so generically.
export async function uploadImage(file) {
  if (file.size > CONFIG.maxImageBytes) throw new Error('too-big');
  const kind = await sniff(file);
  if (!kind) throw new Error('bad-type');
  // Checked after the file, so a wrong file is reported as wrong even
  // offline: getting a connection would not have helped.
  if (!navigator.onLine) throw new Error('offline');

  const blob = await normalise(file, kind);
  const path = `${S.user.id}/${uid()}.webp`;
  let error;
  try {
    ({ error } = await sb.storage.from(CONFIG.imageBucket)
      .upload(path, blob, { contentType: 'image/webp', cacheControl: '31536000', upsert: false }));
  } catch (e) { error = e; }
  if (error) throw isNetworkError(error) ? new Error('offline') : error;

  // Warm the local cache. The upload has already succeeded, so a failed cache
  // write (private mode, a full disk) must not report it as failed: the
  // caller would then drop a file that is sitting in Storage.
  await idb.set('cache', 'img:' + path, blob).catch(() => {});
  return path;
}

const urls = new Map();   // path -> object URL

export async function imageUrl(path) {
  if (!path) return null;
  if (urls.has(path)) return urls.get(path);

  const cached = await idb.get('cache', 'img:' + path).catch(() => null);
  if (cached) {
    const url = URL.createObjectURL(cached);
    urls.set(path, url);
    return url;
  }
  if (!navigator.onLine) return null;

  const { data, error } = await sb.storage.from(CONFIG.imageBucket).createSignedUrl(path, 3600);
  if (error) return null;
  try {
    const blob = await (await fetch(data.signedUrl)).blob();
    await idb.set('cache', 'img:' + path, blob);
    const url = URL.createObjectURL(blob);
    urls.set(path, url);
    return url;
  } catch {
    return data.signedUrl;
  }
}

// ---------------------------------------------------------------- deletions
// A removal saved offline used to clear only the local copy: Storage was
// called only when navigator.onLine said so, and never again. The file then
// sat in Storage for good, counting against the user's quota with nothing
// pointing at it. Now a removal that cannot reach Storage is queued in
// `meta` and retried whenever the outbox is (online, back in view, sign-out).
const DELETE_QUEUE = 'imageDeletes';
// A refusal (RLS, a bad path) is retried this many times, then dropped:
// retrying it forever would cost a request on every reconnect for nothing.
// A network failure never counts, since the file is still there to delete.
export const DELETE_TRIES = 5;

// Every read-modify-write of the queue goes through here, in order. Removing
// a block's image and its uploads fires several deleteImage() calls at once,
// and two of them each reading the queue and writing it back would lose one.
let queueTail = Promise.resolve();
const serial = fn => (queueTail = queueTail.then(fn, fn));

// 'gone' (deleted, or already absent: Storage reports no error for a missing
// path), 'retry' (could not reach Storage), or 'refused'.
async function removeRemote(path) {
  if (!sb || !navigator.onLine) return 'retry';
  let error;
  try { ({ error } = await sb.storage.from(CONFIG.imageBucket).remove([path])); }
  catch (e) { error = e; }
  if (!error) return 'gone';
  return isNetworkError(error) ? 'retry' : 'refused';
}

// The queue after one attempt at each entry. Pure, so the retry rules are
// testable without Storage. `results` maps path -> removeRemote() outcome;
// an entry with no result was not attempted and is kept as it was.
export function nextDeleteQueue(queue, results) {
  const out = [];
  for (const item of queue) {
    const r = results[item.path];
    if (r === 'gone') continue;
    if (r === 'refused') {
      if (item.tries + 1 >= DELETE_TRIES) continue;
      out.push({ ...item, tries: item.tries + 1 });
    } else out.push(item);
  }
  return out;
}

const readQueue = async () => {
  const q = await metaGet(DELETE_QUEUE, []);
  return Array.isArray(q) ? q : [];
};

async function queueDelete(path, tries) {
  const queue = await readQueue();
  if (!queue.some(q => q.path === path)) queue.push({ path, tries });
  await metaSet(DELETE_QUEUE, queue);
}

// Retry every queued removal. Stops at the first network failure: the rest
// would fail the same way, and each costs a request.
export function flushImageDeletes() {
  return serial(async () => {
    const queue = await readQueue();
    if (!queue.length || !navigator.onLine) return;
    const results = {};
    for (const { path } of queue) {
      const r = await removeRemote(path);
      if (r === 'retry') break;
      results[path] = r;
    }
    await metaSet(DELETE_QUEUE, nextDeleteQueue(queue, results));
  });
}

export function deleteImage(path) {
  if (!path) return Promise.resolve();
  if (urls.has(path)) { URL.revokeObjectURL(urls.get(path)); urls.delete(path); }
  idb.del('cache', 'img:' + path).catch(() => {});
  // Tried at once first, so a browser with no IndexedDB (private mode),
  // where the queue cannot persist, still deletes whenever it is online.
  return serial(async () => {
    const r = await removeRemote(path);
    if (r !== 'gone') await queueDelete(path, r === 'refused' ? 1 : 0);
  });
}

// Which stored images an editor session leaves behind. `orig` is the image
// the block had when the sheet opened; `uploads` are what this session put
// in Storage; `kept` is the one the save wrote to the row (null if none).
// A cancelled sheet changed nothing, so only its own uploads go. A saved
// one also lets go of the original if the row no longer points at it.
// Removing an image used to delete the file on the spot, so removing it and
// then cancelling left the block pointing at a file that no longer existed.
export function imagesToDelete({ orig = null, uploads = [], kept = null, saved = false }) {
  const owned = saved && orig ? [orig, ...uploads] : uploads;
  return [...new Set(owned)].filter(p => p && p !== kept);
}

// Whether saving the block editor as it stands writes an event row, the only
// kind of row with an image column. It mirrors blockSave()'s branches in
// sheets.js: a routine's whole series, or any event given repeat days, is
// saved as a `routines` row, and routines carry no image. The sheet uses this
// to say so BEFORE save rather than drop the image without a word.
export function blockKeepsImage({ kind, scope, days = [] }) {
  if (kind === 'routine') return scope !== 'series';
  return days.length === 0;
}

export async function storageUsed() {
  try {
    const { data, error } = await sb.rpc('my_storage_bytes');
    if (error) throw error;
    return Number(data || 0);
  } catch { return null; }
}

// Fill every <img data-img="path"> that is on screen. Called after each render.
export function hydrateImages(root = document) {
  root.querySelectorAll('img[data-img]:not([data-img-done])').forEach(async node => {
    node.setAttribute('data-img-done', '1');
    const url = await imageUrl(node.dataset.img);
    if (url) { node.src = url; node.classList.add('loaded'); }
  });
}

export function pickFile({ capture = false } = {}) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/heic';
    if (capture) input.capture = 'environment';
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}
