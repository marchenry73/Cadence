#!/usr/bin/env node
// Getting into an account: the first profile, a session that cannot be
// renewed offline, and a forgotten password.
//
// Runs the real auth.js against a fake Supabase that enforces the same rules
// on usernames as supabase-schema-v3-profiles.sql: unique, and 3 to 20 of
// [a-z0-9_]. The screens themselves are checked by tools/phone-check.js.
//
//   node tools/test-signin.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const JS = path.join(__dirname, '..', 'www', 'js');
const mod = f => import(pathToFileURL(path.join(JS, f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

const net = { onLine: true };
Object.defineProperty(globalThis, 'navigator', { value: net, configurable: true });
const ls = new Map();
globalThis.localStorage = { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: k => ls.delete(k) };
globalThis.location = { origin: 'http://x', pathname: '/', reload() {} };

const KEY = 'sb-test-auth-token';
const profiles = new Map();       // user_id -> row
let readError = null, raceFor = null, getSession, reset = null, updated = null, updateError = null, signUpArgs = null, signUpUser = null;
const taken = (u, me) => [...profiles.values()].some(p => p.username === u && p.user_id !== me);
globalThis.window = { supabase: { createClient: () => ({
  auth: {
    storageKey: KEY,
    getSession: () => getSession(),
    getUser: async () => ({ data: { user: null } }),
    signUp: async a => { signUpArgs = a; return { data: { session: null, user: signUpUser }, error: null }; },
    resetPasswordForEmail: async e => { reset = e; return { error: null }; },
    updateUser: async a => { updated = a; return { data: {}, error: updateError }; }
  },
  rpc: async (name, a) => ({ error: null, data: name === 'username_available' ? !taken(a.uname)
    : name === 'email_for_username' ? (a.uname === 'sam_r' ? 'sam@x.test' : null) : null }),
  from: () => {
    let id, row;
    const q = { select: () => q, eq: (k, v) => { id = v; return q; },
      upsert: r => { row = r; return q; },
      maybeSingle: async () => {
        if (!row) return readError ? { data: null, error: readError } : { data: profiles.get(id) || null, error: null };
        // Someone else takes the name between the check and the write.
        if (raceFor === row.username) { profiles.set('racer', { user_id: 'racer', username: raceFor }); raceFor = null; }
        if (!/^[a-z0-9_]{3,20}$/.test(row.username)) return { data: null, error: { code: '23514', message: 'violates check constraint "username_format"' } };
        if (taken(row.username, row.user_id)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
        profiles.set(row.user_id, row);
        return { data: row, error: null };
      } };
    return q;
  }
}) } };

(async () => {
  const N = await mod('net.js'), { S } = await mod('state.js'), A = await mod('auth.js');
  N.initNet();
  const first = async (user, patch) => {
    S.user = user; S.profile = null;
    try { await A.ensureProfile(patch); return S.profile?.username; } catch (e) { return 'threw: ' + e.message; }
  };
  const valid = u => /^[a-z0-9_]{3,20}$/.test(u);

  // ------------------------------------------------- the first profile
  check('an ordinary email gives its own name', await first({ id: 'a', email: 'sam@x.test' }) === 'sam');
  const second = await first({ id: 'b', email: 'sam@y.test' });
  check('a name already taken gets a variant', valid(second) && second !== 'sam' && second.startsWith('sam'), second);
  const short = await first({ id: 'c', email: 'jo@x.test' });
  check('a two-letter email still gets a valid name', valid(short) && short.startsWith('jo'), short);
  const none = await first({ id: 'd', email: '王@x.test' });
  check('an email with no usable letters does too', valid(none), none);
  const long = 'abcdefghijklmnopqrstuvwxyz';
  await first({ id: 'e', email: long + '@x.test' });
  const long2 = await first({ id: 'f', email: long + '@y.test' });
  check('a long name that is taken still fits in 20', valid(long2), long2);
  raceFor = 'kim';
  const raced = await first({ id: 'g', email: 'kim@x.test' });
  check('losing the name between check and save tries another', valid(raced) && raced !== 'kim', raced);
  check('the username typed at sign-up is used after confirming the email',
    await first({ id: 'h', email: 'h@x.test', user_metadata: { username: 'picked_me', full_name: 'Pat' } }) === 'picked_me'
    && S.profile.full_name === 'Pat');
  await A.signUp({ email: 'n@x.test', password: 'pw', username: 'New_One', name: 'Nia' });
  check('...because sign-up sends it along', signUpArgs.options?.data?.username === 'new_one' && signUpArgs.options.data.full_name === 'Nia');

  readError = { message: 'Failed to fetch' };
  profiles.set('a', { user_id: 'a', username: 'chosen' });
  await first({ id: 'a', email: 'sam2@x.test' });
  check('a failed read never overwrites the username', profiles.get('a').username === 'chosen', profiles.get('a').username);
  readError = null;

  // ------------------------------------------------- opening offline
  const stored = { access_token: 'old', expires_at: 1, user: { id: 'a' } };
  const lost = async () => ({ data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' } });
  ls.set(KEY, JSON.stringify(stored));
  net.onLine = false;
  let asked = 0; getSession = () => { asked++; return new Promise(() => {}); };
  const s1 = await Promise.race([A.currentSession(), new Promise(r => setTimeout(() => r('hung'), 200))]);
  check('offline, the stored session opens the app without waiting to renew it', s1?.user?.id === 'a' && asked === 0, String(s1));
  net.onLine = true; getSession = lost;
  check('the same when the connection is up but dead', (await A.currentSession())?.user?.id === 'a');
  getSession = async () => ({ data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 503, message: '{}' } });
  check('...or the server is down', (await A.currentSession())?.user?.id === 'a');
  getSession = async () => ({ data: { session: null }, error: { name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token' } });
  check('a session the server refuses is not used', await A.currentSession() === null);
  getSession = async () => ({ data: { session: null }, error: null });
  check('nor one the SDK says is gone', await A.currentSession() === null);
  ls.set(KEY, 'not json'); net.onLine = false;
  check('a damaged stored session means signed out, not a crash', await A.currentSession() === null);
  ls.delete(KEY);
  check('nothing stored and offline means signed out', await A.currentSession() === null);
  net.onLine = true;

  // ------------------------------------------------- forgotten password
  await A.resetPassword(' sam@x.test ');
  check('a reset goes to the email given', reset === 'sam@x.test');
  await A.resetPassword('sam_r');
  check('...or to the one behind a username, as the field promises', reset === 'sam@x.test');
  let msg = ''; reset = null;
  await A.resetPassword('nobody').catch(e => { msg = e.message; });
  check('an unknown username is an error, not a silent send', !!msg && reset === null);
  const P = A.passwordProblem || (() => 'missing');
  check('short and mismatched passwords are caught before sending',
    P('1234567', '1234567') === 'auth.passwordShort' && P('12345678', '12345679') === 'auth.passwordMismatch' && P('12345678', '12345678') === null);
  await A.setPassword?.('long enough');
  check('the new password is saved', updated?.password === 'long enough');
  updateError = { message: 'too weak' }; msg = '';
  await A.setPassword?.('long enough').catch(e => { msg = e.message; });
  check('a refusal is reported', msg === 'too weak');

  // ------------------------------------------------- saying what went wrong
  // Supabase and this app's own checks answered in English in every language.
  const why = N.problemKey || (() => 'missing');
  for (const [code, message, key] of [
    ['invalid_credentials', 'Invalid login credentials', 'auth.badLogin'], [undefined, 'Invalid login credentials', 'auth.badLogin'],
    ['email_not_confirmed', 'Email not confirmed', 'auth.confirmEmail'], ['user_already_exists', 'User already registered', 'auth.emailTaken'],
    ['weak_password', 'Password should contain a digit', 'auth.weakPassword'],
    ['same_password', 'New password should be different from the old password.', 'auth.samePassword'],
    ['over_email_send_rate_limit', 'For security purposes, you can only request this after 40 seconds.', 'auth.tooMany'],
    ['validation_failed', 'Unable to validate email address: invalid format', 'auth.badEmail'],
    [undefined, 'Failed to fetch', 'msg.noConnection'], ['XX000', 'internal', 'msg.somethingWrong']])
    check(`"${message}" is shown as ${key}`, why({ code, message }) === key, why({ code, message }));
  const failKey = async p => { try { await p; return 'worked'; } catch (e) { return why(e); } };
  check('an unknown username says so', await failKey(A.resetPassword('nobody')) === 'auth.noUser');
  check('a username that cannot be one says the rule', await failKey(A.signUp({ email: 'x@x.test', password: 'pw', username: 'a b' })) === 'auth.usernameRule');
  check('a taken one says so', await failKey(A.signUp({ email: 'x@x.test', password: 'pw', username: 'chosen' })) === 'auth.usernameTaken');
  // With email confirmation on, Supabase reports success for an address that
  // already has an account, and sends nothing: "check your email" was a wait
  // for a message that never came.
  signUpUser = { id: 'zz', identities: [] };
  check('an email that already has an account says so', await failKey(A.signUp({ email: 'sam@x.test', password: 'pw', username: 'brand_new' })) === 'auth.emailTaken');
  signUpUser = { id: 'zz', identities: [{}] };
  check('...and a new one does not', await failKey(A.signUp({ email: 'q@x.test', password: 'pw', username: 'brand_new' })) === 'worked');

  // ------------------------------------------------- joining a team
  const O = await mod('org.js');
  S.user = { id: 'a' };
  check('a join code that leads nowhere is not "Saved"', await failKey(O.joinWorkspace('NOPE12')) === 'team.badCode');

  // ------------------------------------------------- a start that half failed
  const { untilDone } = await mod('util.js');
  const ran = [], broken = new Set(['team']);
  let hold = null;
  const step = name => async () => { ran.push(name); if (hold) await hold; if (broken.has(name)) throw new Error('down'); };
  const start = untilDone({ profile: step('profile'), rows: step('rows'), team: step('team') });
  const warn = console.warn; console.warn = () => {};
  check('a step that fails is reported as left over', (await start()).join() === 'team');
  broken.add('profile');
  check('...and only that step is tried again', (await start()).join() === 'team' && ran.join() === 'profile,rows,team,team', ran.join());
  broken.clear();
  let go; hold = new Promise(r => { go = r; });
  const both = [start(), start()]; go();
  check('two tries at once are one try', (await Promise.all(both)).every(l => l.length === 0) && ran.length === 5, ran.join());
  check('once done, nothing runs again', (await start()).length === 0 && ran.length === 5);
  const order = [];
  const start2 = untilDone({ a: async () => { throw new Error('x'); }, b: async () => { order.push('b'); } });
  check('one failing step does not stop the next', (await start2()).join() === 'a' && order.join() === 'b');
  console.warn = warn;

  // ------------------------------------------------- wiring
  const src = f => fs.readFileSync(path.join(JS, f), 'utf8');
  const app = src('app.js');
  check('app.js asks for a new password after a reset link', /PASSWORD_RECOVERY[\s\S]{0,200}openPasswordSheet|PASSWORD_RECOVERY[\s\S]{0,200}offerNewPassword/.test(app));
  check('Settings can change the password too', /data-act="changePassword"/.test(src('view.settings.js')));
  check('a reconnect finishes a start that failed', /addEventListener\('online'[\s\S]{0,120}connect\(\)/.test(app));
  const connect = app.slice(app.indexOf('async function connect()'), app.indexOf('async function afterSignIn'));
  check('an offline launch does not wait on the server',
    connect.indexOf('!navigator.onLine') > 0 && connect.indexOf('!navigator.onLine') < connect.indexOf('ensureProfile()'));
  check('a team that did not load counts as unfinished', /team: \(\) => loadWorkspace\(\)/.test(connect) && !/loadWorkspace\(\)\.catch/.test(app));
  check('an unfinished start is retried on the timer, not only on reconnect',
    /setInterval\(\(\) => \{[\s\S]{0,200}if \(!connected\) connect\(\)/.test(app));
  check('password.js works offline (sw.js precaches it)',
    fs.readFileSync(path.join(JS, '..', 'sw.js'), 'utf8').includes("'./js/password.js'"));

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
