#!/usr/bin/env node
// Block images: what a picked file turns into, and which stored files an
// editor session leaves behind.
//
// Every failure used to say "Something went wrong": offline, a HEIC photo on
// Chrome or the Android WebView (which cannot decode it), and a phone video,
// which passed the signature check because MP4 and HEIC share a container.
// Removing an image deleted the file at once, so removing it and cancelling
// left the block pointing at nothing.
//
// images.js is driven for real, with the browser parts it touches stubbed:
// navigator.onLine, createImageBitmap, a canvas, and the Supabase client that
// initNet() builds from window.supabase. sheets.js imports ui.js, which reads
// matchMedia at import time, so its wiring is checked in the source.
//
//   node tools/test-images.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const root = path.join(__dirname, '..', 'www');
const mod = f => pathToFileURL(path.join(root, 'js', f)).href;

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

// ---- file fixtures: real signatures, padded to 16 bytes
const bytes = (...parts) => {
  const out = [];
  for (const p of parts) typeof p === 'string' ? out.push(...[...p].map(c => c.charCodeAt(0))) : out.push(...p);
  while (out.length < 16) out.push(0);
  return new Uint8Array(out);
};
const JPEG = bytes([0xFF, 0xD8, 0xFF, 0xE0]);
const PNG = bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
const WEBP = bytes('RIFF', [0, 0, 0, 0], 'WEBP');
const WAV = bytes('RIFF', [0, 0, 0, 0], 'WAVE');
const ftyp = brand => bytes([0, 0, 0, 0x18], 'ftyp', brand);

// ---- browser stubs
const setNav = onLine => Object.defineProperty(globalThis, 'navigator',
  { value: { onLine }, configurable: true, writable: true });
let decodes = true;
globalThis.createImageBitmap = async () => {
  if (!decodes) throw new Error('The source image could not be decoded.');
  return { width: 4000, height: 3000, close() {} };
};
globalThis.document = {
  createElement: () => ({ getContext: () => ({ drawImage() {} }), toBlob: cb => cb(new Blob(['x'], { type: 'image/webp' })) })
};
let uploadImpl = async () => ({ error: null });
const uploads = [];
globalThis.window = {
  supabase: {
    createClient: () => ({
      storage: { from: () => ({ upload: (p, blob, opts) => { uploads.push(p); return uploadImpl(p, blob, opts); } }) }
    })
  }
};

const file = (head, size = 1000) => new Blob([head, new Uint8Array(Math.max(0, size - head.length))]);

(async () => {
  setNav(true);
  const I = await import(mod('images.js'));
  const N = await import(mod('net.js'));
  const St = await import(mod('state.js'));
  const { CONFIG } = await import(mod('config.js'));
  N.initNet();
  St.S.user = { id: 'u1' };

  // ---------------------------------------------------------------- sniffing
  check('JPEG is an image', I.sniffBytes(JPEG) === 'image/jpeg');
  check('PNG is an image', I.sniffBytes(PNG) === 'image/png');
  check('WebP is an image', I.sniffBytes(WEBP) === 'image/webp');
  check('a RIFF that is not WebP (WAV) is not', I.sniffBytes(WAV) === null);
  for (const b of ['heic', 'heix', 'mif1', 'msf1', 'hevc'])
    check(`HEIF brand "${b}" is HEIC`, I.sniffBytes(ftyp(b)) === 'image/heic');
  for (const b of ['isom', 'mp42', 'qt  ', 'M4V ', '3gp4'])
    check(`video brand "${b.trim()}" is not an image`, I.sniffBytes(ftyp(b)) === null);
  check('random bytes are not an image', I.sniffBytes(bytes('hello world!')) === null);

  // ---------------------------------------------------------------- upload errors
  const code = async f => { try { await I.uploadImage(f); return 'ok'; } catch (e) { return e.message; } };

  check('over the limit: too-big', await code(file(JPEG, CONFIG.maxImageBytes + 1)) === 'too-big');
  check('a phone video: bad-type, not uploaded', await code(file(ftyp('isom'))) === 'bad-type' && uploads.length === 0);

  setNav(false);
  check('offline: says offline', await code(file(JPEG)) === 'offline');
  check('offline: nothing was sent', uploads.length === 0);
  check('offline with the wrong file: still the file\'s fault', await code(file(ftyp('mp42'))) === 'bad-type');
  setNav(true);

  decodes = false;
  check('HEIC this browser cannot decode: heic', await code(file(ftyp('heic'))) === 'heic');
  check('a JPEG that will not decode: bad-type', await code(file(JPEG)) === 'bad-type');
  check('…and neither was uploaded', uploads.length === 0);
  decodes = true;

  uploadImpl = async () => { throw new TypeError('Failed to fetch'); };
  check('connection drops mid-upload (thrown): offline', await code(file(JPEG)) === 'offline');
  uploadImpl = async () => ({ error: { message: 'Failed to fetch' } });
  check('connection drops mid-upload (returned): offline', await code(file(JPEG)) === 'offline');
  uploadImpl = async () => ({ error: { message: 'The object exceeded the maximum allowed size' } });
  check('a server refusal is passed through, not called offline',
    await code(file(JPEG)) === 'The object exceeded the maximum allowed size');

  uploadImpl = async () => ({ error: null });
  let got = null;
  try { got = await I.uploadImage(file(JPEG)); } catch (e) { got = 'threw ' + e.message; }
  check('a good upload returns its path even when the local cache cannot be written',
    typeof got === 'string' && got.startsWith('u1/') && got.endsWith('.webp'), String(got));

  // ---------------------------------------------------------------- what a session deletes
  const del = o => JSON.stringify(I.imagesToDelete(o));
  check('cancel, nothing uploaded: nothing deleted', del({ orig: 'a' }) === '[]');
  check('remove the original, then cancel: the original survives', del({ orig: 'a', kept: null }) === '[]');
  check('upload, then cancel: the upload goes', del({ orig: null, uploads: ['b'] }) === '["b"]');
  check('remove the original and save: the original goes', del({ orig: 'a', kept: null, saved: true }) === '["a"]');
  check('replace and save: the original goes, the new one stays',
    del({ orig: 'a', uploads: ['b'], kept: 'b', saved: true }) === '["a"]');
  check('upload twice and save the second: only the first goes',
    del({ orig: null, uploads: ['b', 'c'], kept: 'c', saved: true }) === '["b"]');
  check('save unchanged: nothing goes', del({ orig: 'a', kept: 'a', saved: true }) === '[]');
  check('delete the block: original and uploads go',
    del({ orig: 'a', uploads: ['b'], kept: null, saved: true }) === '["a","b"]');

  // ---------------------------------------------------------------- can the saved row hold an image?
  // One case per blockSave() branch. Only event rows have an image column.
  const keeps = d => I.blockKeepsImage(d);
  check('a one-off event keeps its image', keeps({ kind: 'event', days: [] }) === true);
  check('an event given repeat days becomes a routine: no image', keeps({ kind: 'event', days: [1] }) === false);
  check('an override (event with routine_id) given days edits the series: no image',
    keeps({ kind: 'event', routine_id: 'r', days: [1, 2] }) === false);
  check('a routine edited for today only becomes an event: image kept',
    keeps({ kind: 'routine', scope: 'once', days: [1, 2] }) === true);
  check('a routine edited as the whole series: no image',
    keeps({ kind: 'routine', scope: 'series', days: [1, 2] }) === false);
  check('a series with every day cleared is deleted: no image',
    keeps({ kind: 'routine', scope: 'series', days: [] }) === false);
  check('a draft without days counts as not repeating', keeps({ kind: 'event' }) === true);

  // ---------------------------------------------------------------- sheets.js wiring
  const src = fs.readFileSync(path.join(root, 'js', 'sheets.js'), 'utf8');
  const body = name => {
    const i = src.indexOf(`  ${name}: `);
    return i < 0 ? '' : src.slice(i, src.indexOf('\n  },', i));
  };
  // blockKeepsImage() mirrors blockSave(): exactly the two branches it says
  // keep an image (routine "today only", plain one-off) save one.
  check('blockSave keeps an image in exactly two branches',
    (body('blockSave').match(/kept = draft\.image_path;/g) || []).length === 2);
  const slotFn = (src.match(/const imageSlot = d => \{[\s\S]*?\n\};/) || [''])[0];
  check('the image field asks whether the block can hold an image', /blockKeepsImage\(d\)/.test(slotFn));
  check('a repeating block offers no add button and says why',
    /keeps\s*\?[^:]*data-act="blockImageAdd"[\s\S]*?:\s*`[^`]*block\.imageRepeats/.test(slotFn));
  check('an attached image on a repeating block is warned about', /keeps \? '' :[^\n]*block\.imageDropped/.test(slotFn));
  check('the add control is a real button', /<button type="button" class="img-empty tap" data-act="blockImageAdd">/.test(slotFn));
  check('the remove button has a name', /data-act="blockImageRemove" aria-label="\$\{esc\(t\('block\.removeImage'\)\)\}"/.test(slotFn));
  check('changing scope repaints the image field', /paintImage\(draft\)/.test(body('scopePick')));
  check('toggling a repeat day repaints the image field', /paintImage\(draft\)/.test(body('repeatDay')));
  check('upload refuses when the block cannot hold an image', /!blockKeepsImage\(d\)\) return/.test(body('blockImageAdd')));
  check('a finished upload repaints from the draft as it is now', /finally \{[\s\S]*?\}\s*[\s\S]*?paintImage\(d\)/.test(body('blockImageAdd')));
  check('the "Uploading…" placeholder invalidates the skip-if-unchanged key, so a failed upload cannot stay stuck on it',
    /Uploading|block\.uploading/.test(body('blockImageAdd')) && /delete slot\.dataset\.shown/.test(body('blockImageAdd')));
  check('removing an image hands focus to the add button', /blockImageAdd\]'\)\?\.focus\(\)/.test(body('blockImageRemove')));
  const enSrc = fs.readFileSync(path.join(root, 'js', 'i18n.js'), 'utf8');
  check('both notices have English text',
    ["'block.imageRepeats':", "'block.imageDropped':"].every(k => enSrc.includes(k)));
  check('removing an image no longer deletes the file', body('blockImageRemove') !== '' && !/deleteImage/.test(body('blockImageRemove')));
  check('the block sheet cleans up when it closes', /onDismiss:[\s\S]{0,200}imagesToDelete\(/.test(src));
  check('save waits for an upload in flight', /blockSave: \(\) => \{\s*\/\/[^\n]*\n\s*if \(draft\.uploading\)/.test(src));
  check('save records what it kept', /draft\.saved = true;\s*draft\.kept = kept/.test(body('blockSave')));
  // Since Undo (pass 33) the event's own image survives the close while the
  // delete can still be undone; undo.js deletes it when the window shuts.
  // Anything not undoable (Google-linked, a routine) still keeps nothing.
  check('delete keeps nothing but an undoable event\'s own image',
    /draft\.saved = true;\s*draft\.kept = ownImage/.test(body('blockDelete'))
    && /const ownImage = canUndo && draft\.kind === 'event' \? draft\.origImage : null/.test(body('blockDelete')));
  check('save and delete no longer delete files themselves',
    !/deleteImage/.test(body('blockSave')) && !/deleteImage/.test(body('blockDelete')));
  check('an upload that finishes after close is deleted', /if \(d\.closed\) \{ deleteImage\(path\); return; \}/.test(body('blockImageAdd')));

  const en = fs.readFileSync(path.join(root, 'js', 'i18n.js'), 'utf8');
  const keys = [...src.match(/const IMAGE_ERRORS = \{[\s\S]*?\};/)[0].matchAll(/'(msg\.[\w]+)'/g)].map(m => m[1]);
  check('every image error has an English message', keys.length === 4 && keys.every(k => en.includes(`'${k}':`)), keys.join(', '));

  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
