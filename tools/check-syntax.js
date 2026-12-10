#!/usr/bin/env node
// Parse every script the app ships, without running any of them.
//
//   npm run check
//
// There is no bundler here: www/ is served as-is, so a stray brace in one
// module is first noticed as a blank screen on a phone. `node --check` parses
// a file and exits, which catches that in a second.
//
// Files are discovered by walking www/js (and the service worker), not listed,
// so a new module is covered the moment it exists. www/v1 is the frozen
// previous version and is left alone.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const WWW = path.join(__dirname, '..', 'www');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return walk(p);
    return d.name.endsWith('.js') ? [p] : [];
  });
}

const files = [...walk(path.join(WWW, 'js')), path.join(WWW, 'sw.js')].sort();
if (files.length < 2) {
  console.error('Found almost nothing to check under www/ - wrong directory?');
  process.exit(1);
}

const bad = [];
for (const f of files) {
  // The app modules use import/export. Classic scripts (sw.js) have none, so
  // they parse the same either way; Node detects which a file is.
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    bad.push(f);
    process.stderr.write(`\n${path.relative(WWW, f)}\n${r.stderr || r.error}\n`);
  }
}

console.log(`${files.length - bad.length}/${files.length} files parse.`);
process.exit(bad.length ? 1 : 0);
