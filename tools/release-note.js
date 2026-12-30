#!/usr/bin/env node
// Puts a built app file where phones update from: copies it over
// www/downloads/cadence-latest.apk and writes www/version.json to match.
// Publishes nothing; phones see it after a push to main (DEPLOY.md).
//
//   npm run release-note -- [--apk=<file>] [--check] [--new-key] "What is new"
//
//   --check    only says whether the file could be released
//   --new-key  release although the file is signed with another key. Every
//              phone then refuses the update until Cadence is removed first.
//
// Version and package are read out of the file itself with aapt2, not from the
// source: an old file left in the build folder must not go out as the new one.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHash } = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PACKAGE = 'com.yourname.kingdomos';
const DOWNLOADS = 'https://marchenry73.github.io/Cadence/downloads/';
const PUBLISHED = path.join(ROOT, 'www', 'downloads', 'cadence-latest.apk');
const NOTE = path.join(ROOT, 'www', 'version.json');

// What aapt2's "package:" line says.
function readBadging(text) {
  const m = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(text);
  return m && { name: m[1], versionCode: Number(m[2]), version: m[3] };
}

// The signing certificate's fingerprint, from apksigner.
const readCert = text => (/certificate SHA-256 digest: ([0-9a-f]{64})/.exec(text) || [])[1] || null;

// The first four fields are what phones from before 2.6.0 read.
function releaseNote(app, bytes, { notes, build, page }) {
  return {
    version: app.version,
    build,
    notes,
    apkUrl: DOWNLOADS + 'cadence-latest.apk',
    versionCode: app.versionCode,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    page
  };
}

// Why this file may not go out, or '' if it may.
function refusal(app, { source, published, cert, oldCert, newKey }) {
  if (!app || app.name !== PACKAGE) return 'that file is not Cadence';
  if (app.version !== source) return `the file is ${app.version} but the code is ${source}: build it again`;
  if (app.versionCode <= published.versionCode) return `version code ${app.versionCode} is not above ${published.versionCode}, the one phones have: raise it in build.gradle`;
  if (!cert || !oldCert) return 'could not read who signed the files';
  if (cert !== oldCert && !newKey) return 'the file is signed with another key than the published one, so no phone can install it as an update. Build it with the old key, or see --new-key';
  return '';
}

function sdkTool(...file) {
  const tools = path.join(process.env.ANDROID_HOME || path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk'), 'build-tools');
  const newest = fs.readdirSync(tools).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();
  return path.join(tools, newest, ...file);
}
const run = (exe, args) => execFileSync(exe, args, { encoding: 'utf8', maxBuffer: 1e8 });
const certOf = apk => readCert(run(process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java',
  ['-jar', sdkTool('lib', 'apksigner.jar'), 'verify', '--print-certs', apk]));

function main(args) {
  const apk = args.find(a => a.startsWith('--apk='))?.slice(6)
    || path.join(ROOT, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
  const notes = args.filter(a => !a.startsWith('--')).join(' ').trim(), only = args.includes('--check');
  if (!fs.existsSync(apk)) throw new Error(`no app file at ${apk}: build it first`);
  if (!notes && !only) throw new Error('say what is new, in one short line');

  const app = readBadging(run(sdkTool(process.platform === 'win32' ? 'aapt2.exe' : 'aapt2'), ['dump', 'badging', apk]));
  const config = fs.readFileSync(path.join(ROOT, 'www', 'js', 'config.js'), 'utf8');
  const source = /version: '([^']+)'/.exec(config)[1], build = /build: '([^']+)'/.exec(config)[1];
  const published = JSON.parse(fs.readFileSync(NOTE, 'utf8'));
  const no = refusal(app, { source, published, cert: certOf(apk), oldCert: certOf(PUBLISHED), newKey: args.includes('--new-key') });
  if (no) throw new Error(no);
  if (only) return console.log(`Cadence ${app.version} (${app.versionCode}) can be released.`);

  const note = JSON.stringify(releaseNote(app, fs.readFileSync(apk), { notes, build, page: source }), null, 2) + '\n';
  fs.copyFileSync(apk, PUBLISHED);
  fs.writeFileSync(NOTE, note);
  console.log(note);
}

module.exports = { readBadging, readCert, releaseNote, refusal };

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}
