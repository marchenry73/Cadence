#!/usr/bin/env node
// Run every tools/test-*.js, each in its own process.
//
//   npm test
//
// The list is DISCOVERED, not written down. A test file that exists but is
// missing from a hand-kept list passes silently forever, which is worse than
// having no test: it reads as coverage. Each file runs in a fresh process
// because several pin process.env.TZ before anything reads the clock, and that
// only works if nothing else has read it first.
//
// Zero test files is a failure, not a pass - an empty run proves nothing.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const DIR = __dirname;
const files = fs.readdirSync(DIR)
  .filter(f => /^test-.+\.js$/.test(f))
  .sort();

if (!files.length) {
  console.error('No tools/test-*.js files found. Refusing to report a pass on zero tests.');
  process.exit(1);
}

const failed = [];
for (const f of files) {
  console.log(`\n=== ${f}`);
  // www/ has no package.json saying its modules are ESM (adding one would ship
  // a stray file to the site and the APK), so Node warns on every import.
  // The detection is correct; only the warning is noise.
  const r = spawnSync(process.execPath,
    ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', path.join(DIR, f)],
    { stdio: 'inherit' });
  // status is null when the child was killed by a signal; that is a failure too.
  if (r.error || r.status !== 0) failed.push(f);
}

console.log(`\n${files.length - failed.length}/${files.length} test files passed.`);
if (failed.length) {
  console.error('Failed: ' + failed.join(', '));
  process.exit(1);
}
