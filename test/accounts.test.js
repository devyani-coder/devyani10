// Customer accounts (test cycle 2026-12-07): src/customers.js, the /api/account routes in src/app.js,
// the customers tables in src/db.js, and public/login.html + js/login.js + js/account.js + the
// prefill in js/order.js. Case IDs (ACC-*) match docs/test-reports/2026-12-07-customer-accounts.md.
// Server tests use their own in-memory database on a random port and a fixed, movable clock;
// file tests use a fresh temp folder. Nothing touches data/cakes.db or the network.
// Browser scripts are read from the real files and run against a tiny fake DOM.
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { el } from '../public/js/common.js';
import {
  validateRegistration, validateLogin, hashPassword, checkPassword, normaliseUsername, CUSTOMER_LIMITS,
} from '../src/customers.js';
import { LOGIN_DAYS, MAX_LOGIN_ATTEMPTS, LOCKOUT_MINUTES, STARTER_CAKES } from '../src/config.js';

const L = CUSTOMER_LIMITS;
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

const MSG = {
  usernameMissing: 'Please enter a username.',
  usernameLength: `Username must be ${L.usernameMin}–${L.usernameMax} characters.`,
  usernameChars: 'Username can use letters, numbers, dots, dashes and underscores, and must start with a letter or number.',
  usernameTaken: 'That username is already taken. Please choose another, or log in.',
  passwordMissing: 'Please enter a password.',
  passwordShort: `Password must be at least ${L.passwordMin} characters.`,
  passwordLong: `Password can be at most ${L.passwordMax} characters.`,
  passwordMix: 'Password must contain at least one letter and one number.',
  passwordIsUsername: 'Password must not be the same as your username.',
  nameMissing: 'Please enter your name.',
  nameLong: `Name can be at most ${L.nameMax} characters.`,
  loginUsername: 'Please enter your username.',
  loginPassword: 'Please enter your password.',
  loginUsernameLength: `Usernames are ${L.usernameMin}–${L.usernameMax} characters long.`,
  loginPasswordLength: `Passwords are ${L.passwordMin}–${L.passwordMax} characters long.`,
  loginPasswordMix: 'Passwords contain at least one letter and one number.',
  incorrect: 'Username or password is incorrect.',
};
const lockedMsg = (m) => `Too many wrong passwords. Please try again in ${m} ${m === 1 ? 'minute' : 'minutes'}.`;

const notTaken = () => false;
const reg = (o) => validateRegistration({ username: 'asha', password: 'cake1234', name: 'Asha', ...o }, { usernameTaken: notTaken });

// ================================================================ validation (pure functions)
describe('ACC-V validateRegistration', () => {
  test('ACC-V-P-01 a valid sign-up: username trimmed + lowercased, password kept as typed, name trimmed', () => {
    const r = validateRegistration(
      { username: '  Asha.K_99-x ', password: ' My cake 1 ', name: '  Asha Kulkarni  ' },
      { usernameTaken: notTaken },
    );
    assert.deepEqual(r, { customer: { username: 'asha.k_99-x', password: ' My cake 1 ', name: 'Asha Kulkarni' } });
  });

  for (const username of ['abc', '007', 'a.b', 'a_b', 'a-b', 'x..', '9-_.']) {
    test(`ACC-V-P-02 username ${JSON.stringify(username)} is allowed`, () => {
      assert.equal(reg({ username }).customer?.username, username);
    });
  }

  for (const [label, password] of [
    ['Devanagari letters and digits', 'केकपासवर्ड१२३'],
    ['Arabic letters and Arabic-Indic digits', 'كلمةسر١٢٣٤'],
    ['Cyrillic letters', 'пароль12'],
    ['only spaces besides one letter and one digit', 'a      1'],
  ]) {
    test(`ACC-V-P-03 password with ${label} is accepted`, () => {
      assert.equal(reg({ password }).customer?.password, password);
    });
  }

  test('ACC-V-P-04 usernameTaken is asked about the lowercased, trimmed username', () => {
    const asked = [];
    validateRegistration({ username: ' ASHA ', password: 'cake1234', name: 'A' }, { usernameTaken: (u) => (asked.push(u), false) });
    assert.deepEqual(asked, ['asha']);
  });

  for (const [label, input] of [['undefined', undefined], ['null', null], ['a string', 'asha'], ['an array', []], ['an empty object', {}]]) {
    test(`ACC-V-N-01 ${label} as input reports all three fields`, () => {
      assert.deepEqual(validateRegistration(input, { usernameTaken: notTaken }), {
        errors: { username: MSG.usernameMissing, password: MSG.passwordMissing, name: MSG.nameMissing },
      });
    });
  }

  test('ACC-V-N-02 non-string values count as missing (no crash, no String() coercion)', () => {
    assert.deepEqual(
      validateRegistration({ username: 12345, password: 12345678, name: ['Asha'] }, { usernameTaken: notTaken }),
      { errors: { username: MSG.usernameMissing, password: MSG.passwordMissing, name: MSG.nameMissing } },
    );
  });

  for (const username of ['asha!', 'as ha', '.asha', '-asha', '_asha', 'asha@x.in', 'ásha', 'аsha' /* Cyrillic а */, 'as​ha', '<b>x</b>']) {
    test(`ACC-V-N-03 username ${JSON.stringify(username)} breaks the character rule`, () => {
      assert.deepEqual(reg({ username }).errors, { username: MSG.usernameChars });
    });
  }

  test('ACC-V-N-04 a taken username is refused with the "already taken" message', () => {
    const r = validateRegistration({ username: 'Asha', password: 'cake1234', name: 'A' }, { usernameTaken: (u) => u === 'asha' });
    assert.deepEqual(r, { errors: { username: MSG.usernameTaken } });
  });

  test('ACC-V-N-05 usernameTaken is not asked when the username is already invalid', () => {
    let asked = false;
    validateRegistration({ username: 'a!', password: 'cake1234', name: 'A' }, { usernameTaken: () => (asked = true) });
    assert.equal(asked, false);
  });

  for (const password of ['abcdefgh', '12345678', '!!!!!!!!', '        ', 'abc_def-', '１２３４!!!!' /* full-width digits, no letter */]) {
    test(`ACC-V-N-06 password ${JSON.stringify(password)} without a letter and a digit is refused`, () => {
      assert.deepEqual(reg({ password }).errors, { password: MSG.passwordMix });
    });
  }

  for (const [username, password] of [['asha1234', 'asha1234'], ['asha1234', 'ASHA1234'], ['asha1234', '  Asha1234 '], ['Asha1234', 'asha1234']]) {
    test(`ACC-V-N-07 password ${JSON.stringify(password)} equal to username ${JSON.stringify(username)} is refused`, () => {
      assert.deepEqual(reg({ username, password }).errors, { password: MSG.passwordIsUsername });
    });
  }

  test('ACC-V-E-01 a password that only contains the username is fine', () => {
    assert.ok(reg({ username: 'asha1234', password: 'asha12345' }).customer);
    assert.ok(reg({ username: 'asha1234', password: 'asha 1234' }).customer);
  });

  for (const name of ['', '   ', '\n\t']) {
    test(`ACC-V-N-08 name ${JSON.stringify(name)} is missing`, () => {
      assert.deepEqual(reg({ name }).errors, { name: MSG.nameMissing });
    });
  }

  test('ACC-V-N-09 whitespace-only username is missing, not "too short"', () => {
    assert.deepEqual(reg({ username: '    ' }).errors, { username: MSG.usernameMissing });
  });

  // Boundaries
  const ok = (r) => assert.ok(r.customer, JSON.stringify(r.errors));
  test(`ACC-V-B-01 username of ${L.usernameMin - 1} characters is too short, ${L.usernameMin} is fine`, () => {
    assert.deepEqual(reg({ username: 'a'.repeat(L.usernameMin - 1) }).errors, { username: MSG.usernameLength });
    ok(reg({ username: 'a'.repeat(L.usernameMin) }));
  });
  test(`ACC-V-B-02 username of ${L.usernameMax} characters is fine, ${L.usernameMax + 1} is too long`, () => {
    ok(reg({ username: 'a'.repeat(L.usernameMax) }));
    assert.deepEqual(reg({ username: 'a'.repeat(L.usernameMax + 1) }).errors, { username: MSG.usernameLength });
  });
  test('ACC-V-B-03 outer spaces do not count toward the username length', () => {
    ok(reg({ username: `  ${'a'.repeat(L.usernameMax)}  ` }));
  });
  test(`ACC-V-B-04 password of ${L.passwordMin - 1} characters is too short, ${L.passwordMin} is fine`, () => {
    assert.deepEqual(reg({ password: `a1${'x'.repeat(L.passwordMin - 3)}` }).errors, { password: MSG.passwordShort });
    ok(reg({ password: `a1${'x'.repeat(L.passwordMin - 2)}` }));
  });
  test(`ACC-V-B-05 password of ${L.passwordMax} characters is fine, ${L.passwordMax + 1} is too long`, () => {
    ok(reg({ password: `a1${'x'.repeat(L.passwordMax - 2)}` }));
    assert.deepEqual(reg({ password: `a1${'x'.repeat(L.passwordMax - 1)}` }).errors, { password: MSG.passwordLong });
  });
  test('ACC-V-B-06 spaces count toward the password length (it is not trimmed)', () => {
    ok(reg({ password: ' a1xxxx ' })); // 8 with the spaces
    assert.deepEqual(reg({ password: ' a1xxx ' }).errors, { password: MSG.passwordShort });
  });
  test(`ACC-V-B-07 name of ${L.nameMax} characters is fine, ${L.nameMax + 1} is too long`, () => {
    ok(reg({ name: 'n'.repeat(L.nameMax) }));
    assert.deepEqual(reg({ name: 'n'.repeat(L.nameMax + 1) }).errors, { name: MSG.nameLong });
  });

  test('ACC-V-E-02 every invalid field is reported at once', () => {
    assert.deepEqual(reg({ username: 'a', password: 'short', name: '' }).errors, {
      username: MSG.usernameLength, password: MSG.passwordShort, name: MSG.nameMissing,
    });
  });

  test('ACC-V-E-03 the Kelvin sign lowercases to an ASCII "k", so it maps to the plain username', () => {
    assert.equal(normaliseUsername('Ksha'), 'ksha');
  });

  // Open bug ACC-BUG-03 (needs a decision): lengths are counted in UTF-16 units, so a password
  // of 5 visible characters made of emoji passes the 8-character minimum.
  test('ACC-V-E-04 password length counts characters, not UTF-16 units', { todo: 'ACC-BUG-03 open: emoji count as 2' }, () => {
    assert.deepEqual(reg({ password: '😀😀😀a1' }).errors, { password: MSG.passwordShort });
  });
});

describe('ACC-V validateLogin', () => {
  test('ACC-V-P-05 username trimmed + lowercased, password exactly as typed', () => {
    assert.deepEqual(validateLogin({ username: ' Asha ', password: ' Cake 1234 ' }), { username: 'asha', password: ' Cake 1234 ' });
  });

  for (const [label, input] of [['undefined', undefined], ['null', null], ['{}', {}], ['spaces only username', { username: '   ' }]]) {
    test(`ACC-V-N-10 ${label}: both fields asked for`, () => {
      assert.deepEqual(validateLogin(input), { errors: { username: MSG.loginUsername, password: MSG.loginPassword } });
    });
  }

  test('ACC-V-N-11 non-string fields count as missing', () => {
    assert.deepEqual(validateLogin({ username: 5, password: { a: 1 } }).errors, { username: MSG.loginUsername, password: MSG.loginPassword });
  });

  // Login now checks the sign-up rules first (see test/login-checks.test.js for the full set, LGN-*).
  test('ACC-V-B-08 login username of max length is checked; one more gets the sign-up length message', () => {
    assert.equal(validateLogin({ username: 'a'.repeat(L.usernameMax), password: 'cake1234' }).username, 'a'.repeat(L.usernameMax));
    assert.deepEqual(validateLogin({ username: 'a'.repeat(L.usernameMax + 1), password: 'cake1234' }).errors, { username: MSG.loginUsernameLength });
  });

  test('ACC-V-B-09 login password of max length is checked; one more gets the length message (no huge scrypt input)', () => {
    assert.equal(validateLogin({ username: 'asha', password: `a1${'p'.repeat(L.passwordMax - 2)}` }).password.length, L.passwordMax);
    assert.deepEqual(validateLogin({ username: 'asha', password: `a1${'p'.repeat(L.passwordMax - 1)}` }).errors, { password: MSG.loginPasswordLength });
  });

  test('ACC-V-E-05 a spaces-only password is refused before the password check (too short, or no letter and number)', () => {
    assert.deepEqual(validateLogin({ username: 'asha', password: '   ' }), { errors: { password: MSG.loginPasswordLength } });
    assert.deepEqual(validateLogin({ username: 'asha', password: ' '.repeat(L.passwordMin) }), { errors: { password: MSG.loginPasswordMix } });
  });
});

describe('ACC-H hashPassword / checkPassword', () => {
  test('ACC-H-P-01 stored as "salt:hash" in hex (16-byte salt, 32-byte hash), never the password', () => {
    const h = hashPassword('cake1234');
    assert.match(h, /^[0-9a-f]{32}:[0-9a-f]{64}$/);
    assert.equal(h.includes('cake1234'), false);
  });
  test('ACC-H-P-02 the right password matches; a wrong, re-cased or space-padded one does not', () => {
    const h = hashPassword('Cake 1234');
    assert.equal(checkPassword('Cake 1234', h), true);
    for (const wrong of ['cake 1234', 'Cake 1234 ', 'Cake1234', '', 'Cake 12345']) assert.equal(checkPassword(wrong, h), false, wrong);
  });
  test('ACC-H-E-01 the same password hashes differently each time (random salt), and both still match', () => {
    const [a, b] = [hashPassword('cake1234'), hashPassword('cake1234')];
    assert.notEqual(a, b);
    assert.ok(checkPassword('cake1234', a) && checkPassword('cake1234', b));
  });
  test('ACC-H-E-02 Unicode passwords round-trip', () => {
    assert.equal(checkPassword('केक१२३४५', hashPassword('केक१२३४५')), true);
  });
  // Regression for ACC-BUG-01: a stored value whose hash part decoded to zero bytes compared two
  // empty buffers and accepted ANY password.
  for (const stored of ['zz:zz', 'x:y', 'salt:hash', '00:zz', '', 'nocolon', ':', 'abcd:', ':abcd', null, undefined]) {
    test(`ACC-H-N-01 a malformed stored hash ${JSON.stringify(stored)} never matches (and does not throw)`, () => {
      assert.equal(checkPassword('anything1', stored), false);
    });
  }
});

// ================================================================ HTTP API
const NOW = new Date(2026, 11, 7, 12, 0, 0); // local time, so localDate(now()) is 2026-12-07 everywhere
const JSON_HEADERS = { 'content-type': 'application/json' };
const RED_VELVET_ID = STARTER_CAKES.findIndex((c) => c.name === 'Red Velvet') + 1;
const MIN = 60_000;
const DAY = 86_400_000;

async function startServer() {
  const db = openDb(':memory:');
  const clock = { t: NOW.getTime() };
  const app = createApp({ db, adminPassword: 'acc-test-secret', now: () => new Date(clock.t) });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  });
  return { db, base, close, clock };
}

const cookieOf = (res) => res.headers.getSetCookie().find((c) => c.startsWith('cake_session=')) ?? null;
const tokenOf = (res) => cookieOf(res)?.match(/^cake_session=([^;]*)/)[1] ?? null;

const validOrder = (o = {}) => ({
  cakeId: RED_VELVET_ID, size: '6in', message: '', neededOn: '2026-12-10', fulfilment: 'pickup',
  customerName: 'Asha', email: 'asha@example.com', phone: '98765 43210', notes: '', ...o,
});

describe('ACC-A account API over HTTP', () => {
  let srv;
  beforeEach(async () => { srv = await startServer(); });
  afterEach(async () => { await srv.close(); });

  const post = (path, body, headers = {}) => fetch(`${srv.base}${path}`, {
    method: 'POST', headers: { ...JSON_HEADERS, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const register = (o = {}, headers) => post('/api/account/register', { username: 'asha', password: 'cake1234', name: 'Asha K', ...o }, headers);
  const login = (username, password, headers) => post('/api/account/login', { username, password }, headers);
  const me = async (token) => {
    const res = await fetch(`${srv.base}/api/account`, { headers: token ? { cookie: `cake_session=${token}` } : {} });
    assert.equal(res.status, 200);
    return (await res.json()).customer;
  };
  const order = (token, o) => post('/api/orders', validOrder(o), token ? { cookie: `cake_session=${token}` } : {});
  const count = (table) => srv.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  const later = (ms) => { srv.clock.t = NOW.getTime() + ms; };

  // ---- positive
  test('ACC-A-P-01 sign-up: 201, customer in the body, hashed password row, session cookie', async () => {
    const res = await register({ username: '  Asha ' });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { customer: { username: 'asha', name: 'Asha K', email: '', phone: '' } });
    const row = srv.db.prepare('SELECT username, password_hash, name FROM customers').get();
    assert.equal(row.username, 'asha');
    assert.equal(row.name, 'Asha K');
    assert.match(row.password_hash, /^[0-9a-f]{32}:[0-9a-f]{64}$/);
    assert.equal(checkPassword('cake1234', row.password_hash), true);
    const cookie = cookieOf(res);
    assert.match(cookie, /^cake_session=[0-9a-f]{64}; Max-Age=2592000; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Lax$/);
    assert.equal(LOGIN_DAYS * 86400, 2592000);
  });

  test('ACC-A-P-02 the session row stores only the SHA-256 of the token and expires LOGIN_DAYS later', async () => {
    const token = tokenOf(await register());
    const rows = srv.db.prepare('SELECT token_hash, customer_id, expires_at FROM customer_sessions').all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].token_hash, sha256(token));
    assert.notEqual(rows[0].token_hash, token);
    assert.equal(rows[0].expires_at, new Date(NOW.getTime() + LOGIN_DAYS * DAY).toISOString());
  });

  test('ACC-A-P-03 GET /api/account: null + limits when logged out; the customer when logged in; never cached', async () => {
    const out = await fetch(`${srv.base}/api/account`);
    assert.equal(out.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await out.json(), { customer: null, limits: L });
    const token = tokenOf(await register());
    const res = await fetch(`${srv.base}/api/account`, { headers: { cookie: `cake_session=${token}` } });
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { customer: { username: 'asha', name: 'Asha K', email: '', phone: '' }, limits: L });
  });

  test('ACC-A-P-04 login in any letter case: 200, a new session, contact details from the latest order', async () => {
    const first = tokenOf(await register());
    assert.equal((await order(first, { email: 'old@example.com', phone: '1111111' })).status, 201);
    assert.equal((await order(first, { email: 'new@example.com', phone: '+91 22 2222 2222' })).status, 201);
    const res = await login('  ASHA ', 'cake1234');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { customer: { username: 'asha', name: 'Asha K', email: 'new@example.com', phone: '+91 22 2222 2222' } });
    const token = tokenOf(res);
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.notEqual(token, first);
    assert.equal((await me(token)).email, 'new@example.com');
    assert.equal(count('customer_sessions'), 2, 'the first browser stays logged in too');
  });

  test('ACC-A-P-05 logout: 204, session row deleted, cookie cleared, the token no longer works', async () => {
    const token = tokenOf(await register());
    const res = await post('/api/account/logout', {}, { cookie: `cake_session=${token}` });
    assert.equal(res.status, 204);
    assert.match(cookieOf(res), /^cake_session=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax$/);
    assert.equal(count('customer_sessions'), 0);
    assert.equal(await me(token), null);
  });

  test('ACC-A-P-06 an order placed while logged in is linked to the customer; a guest order is not', async () => {
    const token = tokenOf(await register());
    const mine = await (await order(token)).json();
    const guest = await (await order(null)).json();
    const cid = srv.db.prepare('SELECT id FROM customers').get().id;
    const byRef = srv.db.prepare('SELECT customer_id FROM orders WHERE ref = ?');
    assert.equal(byRef.get(mine.ref).customer_id, cid);
    assert.equal(byRef.get(guest.ref).customer_id, null);
  });

  test('ACC-A-P-07 the customer lookup by ref does not expose customer_id', async () => {
    const token = tokenOf(await register());
    const { ref } = await (await order(token)).json();
    const { order: o } = await (await fetch(`${srv.base}/api/orders/${ref}`)).json();
    assert.equal(Object.hasOwn(o, 'customer_id'), false);
  });

  test('ACC-A-P-08 behind https (X-Forwarded-Proto) the cookie is Secure; plain http is not', async () => {
    const https = await register({ username: 'secure1' }, { 'x-forwarded-proto': 'https' });
    assert.match(cookieOf(https), /; Secure;|; Secure$/);
    const http = await register({ username: 'plain1' });
    assert.doesNotMatch(cookieOf(http), /Secure/);
    const out = await post('/api/account/logout', {}, { 'x-forwarded-proto': 'https' });
    assert.match(cookieOf(out), /Secure/);
  });

  test('ACC-A-P-09 a logged-in customer with no orders gets empty email and phone', async () => {
    const token = tokenOf(await register());
    await order(null, { email: 'guest@example.com' }); // somebody else's guest order
    assert.deepEqual(await me(token), { username: 'asha', name: 'Asha K', email: '', phone: '' });
  });

  // ---- negative
  test('ACC-A-N-01 invalid sign-up: 400 with every field error, no cookie, nothing saved', async () => {
    const res = await register({ username: 'a', password: 'short', name: ' ' });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { username: MSG.usernameLength, password: MSG.passwordShort, name: MSG.nameMissing } });
    assert.equal(cookieOf(res), null);
    assert.equal(count('customers'), 0);
    assert.equal(count('customer_sessions'), 0);
  });

  test('ACC-A-N-02 a username taken in another letter case: 400 "already taken", the first account unchanged', async () => {
    await register();
    const res = await register({ username: 'ASHA', password: 'other1234', name: 'Impostor' });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { username: MSG.usernameTaken } });
    assert.equal(cookieOf(res), null);
    assert.deepEqual({ ...srv.db.prepare('SELECT name FROM customers').get() }, { name: 'Asha K' });
    assert.equal((await login('asha', 'cake1234')).status, 200);
  });

  test('ACC-A-N-03 unknown username and wrong password get the identical 401 answer', async () => {
    await register();
    const unknown = await login('nobody', 'cake1234');
    const wrong = await login('asha', 'cake12345');
    assert.equal(unknown.status, 401);
    assert.equal(wrong.status, 401);
    const expected = { errors: { form: MSG.incorrect } };
    assert.deepEqual(await unknown.json(), expected);
    assert.deepEqual(await wrong.json(), expected);
    assert.equal(cookieOf(unknown), null);
    assert.equal(cookieOf(wrong), null);
  });

  test('ACC-A-N-04 empty login fields: 400 with both field errors', async () => {
    const res = await post('/api/account/login', { username: '  ', password: '' });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { username: MSG.loginUsername, password: MSG.loginPassword } });
  });

  for (const path of ['register', 'login', 'logout']) {
    for (const [label, headers, body] of [
      ['text/plain', { 'content-type': 'text/plain' }, '{"username":"asha","password":"cake1234","name":"A"}'],
      ['a form post', { 'content-type': 'application/x-www-form-urlencoded' }, 'username=asha&password=cake1234&name=A'],
      ['no content type', {}, undefined],
    ]) {
      test(`ACC-A-N-05 POST /api/account/${path} as ${label} is 415 and changes nothing`, async () => {
        const token = tokenOf(await register());
        const res = await fetch(`${srv.base}/api/account/${path}`, {
          method: 'POST', headers: { ...headers, cookie: `cake_session=${token}` }, body,
        });
        assert.equal(res.status, 415);
        assert.deepEqual(await res.json(), { error: 'Send JSON.' });
        assert.equal(cookieOf(res), null);
        assert.equal(count('customers'), 1);
        assert.equal(count('customer_sessions'), 1, 'a cross-site form cannot log the customer out');
      });
    }
  }

  test('ACC-A-N-06 malformed JSON is 400 "Bad request." with no stack trace', async () => {
    const res = await post('/api/account/login', '{"username": "asha",');
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Bad request.' });
  });

  test('ACC-A-N-07 a body over the 10 kB JSON limit is refused (413) without creating an account', async () => {
    const res = await register({ name: 'n'.repeat(11 * 1024) });
    assert.equal(res.status, 413);
    assert.equal(count('customers'), 0);
  });

  for (const [label, cookie] of [
    ['a made-up 64-hex token', `cake_session=${'a'.repeat(64)}`],
    ['a short token', 'cake_session=abc'],
    ['SQL in the cookie', "cake_session=' OR 1=1 --"],
    ['an empty cookie', 'cake_session='],
    ['a cookie with a different name', 'cake_sessionx=whatever'],
  ]) {
    test(`ACC-A-N-08 ${label} is treated as logged out (GET /api/account and orders)`, async () => {
      await register();
      const res = await fetch(`${srv.base}/api/account`, { headers: { cookie } });
      assert.equal((await res.json()).customer, null);
      const placed = await post('/api/orders', validOrder(), { cookie });
      assert.equal(placed.status, 201);
      const { ref } = await placed.json();
      assert.equal(srv.db.prepare('SELECT customer_id FROM orders WHERE ref = ?').get(ref).customer_id, null);
    });
  }

  test('ACC-A-N-09 the real token in upper case is not accepted (exact match only)', async () => {
    const token = tokenOf(await register());
    assert.equal(await me(token.toUpperCase()), null);
  });

  test('ACC-A-N-10 unknown /api/account paths are 404 JSON; GET needs no JSON content type', async () => {
    const res = await post('/api/account/delete', {});
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Not found.' });
    assert.equal((await fetch(`${srv.base}/api/account`)).status, 200);
  });

  // ---- boundary: lockout and session expiry
  test(`ACC-A-B-01 ${MAX_LOGIN_ATTEMPTS - 1} wrong passwords then the right one logs in and resets the count`, async () => {
    await register();
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS - 1; i++) assert.equal((await login('asha', 'wrong1234')).status, 401);
    assert.equal((await login('asha', 'cake1234')).status, 200);
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS - 1; i++) assert.equal((await login('asha', 'wrong1234')).status, 401);
    assert.equal((await login('asha', 'cake1234')).status, 200, 'count started again from zero');
  });

  test(`ACC-A-B-02 the ${MAX_LOGIN_ATTEMPTS}th wrong password is still 401; after it even the right password is 429`, async () => {
    await register();
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) {
      const res = await login('asha', 'wrong1234');
      assert.equal(res.status, 401, `attempt ${i + 1}`);
    }
    const locked = await login('asha', 'cake1234');
    assert.equal(locked.status, 429);
    assert.deepEqual(await locked.json(), { errors: { form: lockedMsg(LOCKOUT_MINUTES) } });
    assert.equal(cookieOf(locked), null);
  });

  test('ACC-A-B-03 lock countdown: 15 minutes at the start, "1 minute" in the last minute, open at exactly 15:00', async () => {
    await register();
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) await login('asha', 'wrong1234');
    later(1);
    assert.deepEqual(await (await login('asha', 'cake1234')).json(), { errors: { form: lockedMsg(LOCKOUT_MINUTES) } });
    later(LOCKOUT_MINUTES * MIN - 60_001);
    assert.deepEqual(await (await login('asha', 'cake1234')).json(), { errors: { form: lockedMsg(2) } });
    later(LOCKOUT_MINUTES * MIN - 60_000);
    assert.deepEqual(await (await login('asha', 'cake1234')).json(), { errors: { form: lockedMsg(1) } });
    later(LOCKOUT_MINUTES * MIN - 1);
    assert.equal((await login('asha', 'cake1234')).status, 429);
    later(LOCKOUT_MINUTES * MIN);
    assert.equal((await login('asha', 'cake1234')).status, 200);
  });

  test('ACC-A-B-04 after a lock runs out, one wrong password is 401 again (not an instant re-lock)', async () => {
    await register();
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) await login('asha', 'wrong1234');
    later(LOCKOUT_MINUTES * MIN);
    assert.equal((await login('asha', 'wrong1234')).status, 401);
    assert.equal((await login('asha', 'cake1234')).status, 200);
  });

  test('ACC-A-B-05 a session works 1 ms before LOGIN_DAYS and is gone at exactly LOGIN_DAYS', async () => {
    const token = tokenOf(await register());
    later(LOGIN_DAYS * DAY - 1);
    assert.equal((await me(token))?.username, 'asha');
    later(LOGIN_DAYS * DAY);
    assert.equal(await me(token), null);
    const placed = await order(token, { neededOn: '2027-01-10' }); // a date still 2+ days ahead of the moved clock
    assert.equal(placed.status, 201);
    const { ref } = await placed.json();
    assert.equal(srv.db.prepare('SELECT customer_id FROM orders WHERE ref = ?').get(ref).customer_id, null,
      'an expired session places a guest order');
  });

  test('ACC-A-B-06 expired sessions are cleared from the database at the next login', async () => {
    await register();
    later(LOGIN_DAYS * DAY);
    assert.equal(count('customer_sessions'), 1);
    await login('asha', 'cake1234');
    const rows = srv.db.prepare('SELECT expires_at FROM customer_sessions').all();
    assert.deepEqual(rows.map((r) => r.expires_at), [new Date(NOW.getTime() + 2 * LOGIN_DAYS * DAY).toISOString()]);
  });

  // ---- edge
  test('ACC-A-E-01 the lock is per username: another customer can still log in; letter case shares one counter', async () => {
    await register();
    await register({ username: 'ravi', password: 'ravi9876x', name: 'Ravi' });
    for (const u of ['asha', 'ASHA', 'Asha', ' asha ', 'aSHA']) await login(u, 'wrong1234');
    assert.equal((await login('asha', 'cake1234')).status, 429);
    assert.equal((await login('ravi', 'ravi9876x')).status, 200);
  });

  test('ACC-A-E-02 an unknown username is also locked after the same number of tries (no hint it does not exist)', async () => {
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) assert.equal((await login('ghost', 'wrong1234')).status, 401);
    const res = await login('ghost', 'wrong1234');
    assert.equal(res.status, 429);
    assert.deepEqual(await res.json(), { errors: { form: lockedMsg(LOCKOUT_MINUTES) } });
  });

  test('ACC-A-E-03 empty-field (400) logins do not count toward the lock', async () => {
    await register();
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS + 2; i++) assert.equal((await login('asha', '')).status, 400);
    assert.equal((await login('asha', 'cake1234')).status, 200);
  });

  test('ACC-A-E-04 a name with HTML is stored and returned as plain text (the pages use textContent)', async () => {
    const name = '<img src=x onerror=alert(1)> Asha';
    const token = tokenOf(await register({ name }));
    assert.equal((await me(token)).name, name);
  });

  test('ACC-A-E-05 two sign-ups for the same username at the same moment: exactly one account', async () => {
    const results = await Promise.all([register(), register({ username: 'ASHA', name: 'Twin' })]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
    assert.equal(count('customers'), 1);
  });

  test('ACC-A-E-06 the session cookie is found among other cookies', async () => {
    const token = tokenOf(await register());
    const res = await fetch(`${srv.base}/api/account`, { headers: { cookie: `theme=dark; cake_session=${token}; lang=hi` } });
    assert.equal((await res.json()).customer.username, 'asha');
  });

  test('ACC-A-E-07 logging out one browser leaves the other logged in', async () => {
    const a = tokenOf(await register());
    const b = tokenOf(await login('asha', 'cake1234'));
    await post('/api/account/logout', {}, { cookie: `cake_session=${a}` });
    assert.equal(await me(a), null);
    assert.equal((await me(b)).username, 'asha');
  });

  test('ACC-A-E-08 logout without a cookie (or a bogus one) is still 204 and deletes nothing', async () => {
    await register();
    assert.equal((await post('/api/account/logout', {})).status, 204);
    assert.equal((await post('/api/account/logout', {}, { cookie: 'cake_session=nope' })).status, 204);
    assert.equal(count('customer_sessions'), 1);
  });

  test('ACC-A-E-09 a JSON array or string body is a clean 400, not a crash', async () => {
    const arr = await post('/api/account/register', '[]');
    assert.equal(arr.status, 400);
    assert.deepEqual(Object.keys((await arr.json()).errors).sort(), ['name', 'password', 'username']);
    const str = await post('/api/account/login', '"asha"');
    assert.equal(str.status, 400);
  });

  test('ACC-A-E-10 /login.html is served with the anti-framing headers', async () => {
    const res = await fetch(`${srv.base}/login.html`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/html/);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
    assert.equal(await res.text(), read('public/login.html'));
  });
});

// ================================================================ database
describe('ACC-D database', () => {
  const cleanup = [];
  afterEach(() => { while (cleanup.length) cleanup.pop()(); });
  const tempFile = () => {
    const dir = mkdtempSync(join(tmpdir(), 'cake-acc-test-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    return join(dir, 'cakes.db');
  };
  const columns = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

  // The orders and cakes tables exactly as they were before accounts (and, for the second test, before recipes).
  const OLD_SCHEMA = (withRecipe) => `
    CREATE TABLE cakes (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, flavour TEXT NOT NULL,
      base_price_cents INTEGER NOT NULL, image_url TEXT, ${withRecipe ? "recipe TEXT NOT NULL DEFAULT ''," : ''}
      available INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE, cake_id INTEGER NOT NULL REFERENCES cakes(id),
      size TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', needed_on TEXT NOT NULL,
      fulfilment TEXT NOT NULL CHECK (fulfilment IN ('pickup', 'delivery')), address TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
      total_cents INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO cakes (name, description, flavour, base_price_cents) VALUES ('Red Velvet', 'd', 'f', 95000);
    INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents, status)
      VALUES ('old-ref', 1, '8in', '2026-12-10', 'pickup', 'Old Customer', 'old@example.com', '1234567', 125000, 'confirmed');`;

  const makeOld = (withRecipe) => {
    const file = tempFile();
    const old = new DatabaseSync(file);
    old.exec(OLD_SCHEMA(withRecipe));
    old.close();
    return file;
  };

  test('ACC-D-P-01 a new database has customers, customer_sessions and orders.customer_id', () => {
    const db = openDb(':memory:');
    assert.deepEqual(columns(db, 'customers'), ['id', 'username', 'password_hash', 'name', 'created_at']);
    assert.deepEqual(columns(db, 'customer_sessions'), ['token_hash', 'customer_id', 'expires_at']);
    assert.ok(columns(db, 'orders').includes('customer_id'));
    db.close();
  });

  test('ACC-D-P-02 an old database file gets orders.customer_id and the new tables; its orders are kept as guest orders', () => {
    const file = makeOld(true);
    const db = openDb(file);
    // design (2026-12-09) is added after customer_id by the next upgrade.
    assert.deepEqual(columns(db, 'orders').slice(-2), ['customer_id', 'design']);
    assert.deepEqual({ ...db.prepare('SELECT ref, customer_name, total_cents, status, customer_id FROM orders').get() },
      { ref: 'old-ref', customer_name: 'Old Customer', total_cents: 125000, status: 'confirmed', customer_id: null });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM customers').get().n, 0);
    db.close();
  });

  test('ACC-D-E-01 opening the migrated file again is a no-op (no "duplicate column" error, data unchanged)', () => {
    const file = makeOld(true);
    openDb(file).close();
    const db = openDb(file);
    assert.equal(columns(db, 'orders').filter((c) => c === 'customer_id').length, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
    db.close();
  });

  test('ACC-D-E-02 a database from before recipes AND accounts gets both upgrades in one start', () => {
    const file = makeOld(false);
    const db = openDb(file);
    assert.ok(columns(db, 'cakes').includes('recipe'));
    assert.ok(columns(db, 'orders').includes('customer_id'));
    const rv = STARTER_CAKES.find((c) => c.name === 'Red Velvet');
    assert.equal(db.prepare('SELECT recipe FROM cakes WHERE id = 1').get().recipe, rv.recipe);
    db.close();
  });

  test('ACC-D-E-03 the migrated database works with the app: a logged-in order is linked, the old order is untouched', async () => {
    const db = openDb(makeOld(true));
    const app = createApp({ db, adminPassword: 'x', now: () => NOW });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const res = await fetch(`${base}/api/account/register`, {
        method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ username: 'asha', password: 'cake1234', name: 'Asha' }),
      });
      const token = tokenOf(res);
      const placed = await fetch(`${base}/api/orders`, {
        method: 'POST', headers: { ...JSON_HEADERS, cookie: `cake_session=${token}` }, body: JSON.stringify(validOrder({ cakeId: 1 })),
      });
      assert.equal(placed.status, 201);
      const rows = db.prepare('SELECT ref, customer_id FROM orders ORDER BY id').all().map((r) => ({ ...r }));
      assert.equal(rows[0].customer_id, null);
      assert.equal(rows[1].customer_id, 1);
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      db.close();
    }
  });

  test('ACC-D-N-01 the schema rejects a duplicate username, a session or order for a customer that does not exist', () => {
    const db = openDb(':memory:');
    db.prepare("INSERT INTO customers (username, password_hash, name) VALUES ('asha', 'h', 'A')").run();
    assert.throws(() => db.prepare("INSERT INTO customers (username, password_hash, name) VALUES ('asha', 'h', 'B')").run(), /UNIQUE constraint failed/);
    assert.throws(() => db.prepare("INSERT INTO customer_sessions VALUES ('t', 99, '2027-01-01')").run(), /FOREIGN KEY constraint failed/);
    assert.throws(() => db.prepare(`INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents, customer_id)
      VALUES ('r', 1, '6in', '2026-12-10', 'pickup', 'A', 'a@b.c', '1234567', 100, 99)`).run(), /FOREIGN KEY constraint failed/);
    db.close();
  });
});

// ================================================================ pages and browser scripts
const loginHtml = read('public/login.html');
const loginJs = read('public/js/login.js');
const accountJs = read('public/js/account.js');
const orderJs = read('public/js/order.js');
const HEADER_PAGES = ['index.html', 'order.html', 'confirmation.html', 'track.html'];

describe('ACC-UI page markup', () => {
  test('ACC-UI-P-01 login.html has both forms, the right input types/autocomplete, and loads login.js', () => {
    assert.match(loginHtml, /<form id="login-form" class="panel" novalidate>/);
    assert.match(loginHtml, /<form id="register-form" class="panel" novalidate>/);
    assert.match(loginHtml, /<input type="text" id="login-username" name="username" autocomplete="username"/);
    assert.match(loginHtml, /<input type="password" id="login-password" name="password" autocomplete="current-password"/);
    assert.match(loginHtml, /<input type="text" id="reg-name" name="name" autocomplete="name"/);
    assert.match(loginHtml, /<input type="text" id="reg-username" name="username" autocomplete="username"/);
    assert.match(loginHtml, /<input type="password" id="reg-password" name="password" autocomplete="new-password"/);
    for (const f of ['username', 'password', 'name']) assert.match(loginHtml, new RegExp(`data-field="${f}"`));
    assert.equal((loginHtml.match(/data-form-error role="alert"/g) ?? []).length, 2);
    assert.match(loginHtml, /<script type="module" src="\/js\/login.js"><\/script>/);
  });

  for (const page of HEADER_PAGES) {
    test(`ACC-UI-P-02 ${page} has the header "Log in" link and loads account.js`, () => {
      const html = read(`public/${page}`);
      const header = html.match(/<header class="site-header">([\s\S]*?)<\/header>/)[1];
      assert.match(header, /<a class="button small" id="account-link" href="\/login.html">Log in<\/a>/);
      assert.match(html, /<script type="module" src="\/js\/account.js"><\/script>/);
    });
  }

  test('ACC-UI-E-01 login page and account scripts never use innerHTML and friends', () => {
    for (const src of [loginHtml, loginJs, accountJs]) {
      assert.doesNotMatch(src, /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/);
    }
  });

  test('ACC-UI-E-02 styles.css styles password inputs like the other text boxes', () => {
    assert.match(read('public/styles.css'), /input\[type='password'\]/);
  });
});

/** Pulls `function name(...) { ... }` out of a source file and returns it, with `location` injected. */
function extractWithLocation(source, name, location) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `function ${name} not found`);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) {
      return new Function('location', `${source.slice(start, i + 1)}; return ${name};`)(location);
    }
  }
  throw new Error('unbalanced braces');
}

describe('ACC-UI login.js: where to go after logging in (nextPage)', () => {
  const ORIGIN = 'https://cake-shop.example';
  const nextFor = (search) => extractWithLocation(loginJs, 'nextPage', { search, origin: ORIGIN, href: `${ORIGIN}/login.html${search}` })();

  for (const [search, expected] of [
    ['', '/'],
    ['?next=%2Forder.html%3Fcake%3D3', '/order.html?cake=3'],
    ['?next=/track.html?ref=abc', '/track.html?ref=abc'], // only & splits the query, so an unencoded "?" stays in next
    ['?next=%2Ftrack.html%3Fref%3Dabc%23top', '/track.html?ref=abc#top'],
    ['?next=/', '/'],
  ]) {
    test(`ACC-UI-P-03 ${JSON.stringify(search)} goes to ${expected}`, () => {
      assert.equal(nextFor(search), expected);
    });
  }

  // Regression for ACC-BUG-02: the browser drops tabs and new lines from URLs, so "/<tab>/evil" became "//evil".
  for (const evil of [
    'https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 'evil.example',
    '/%09/evil.example', '/%0A/evil.example', '/%0D%0A/evil.example', '/%09%5Cevil.example', '%2F%2Fevil.example',
    '/%5C%09evil.example', ' //evil.example',
  ]) {
    test(`ACC-UI-N-01 next=${evil} never leaves the site`, () => {
      const target = nextFor(`?next=${evil}`);
      assert.equal(new URL(target, ORIGIN).origin, ORIGIN, `went to ${target}`);
    });
  }
});

// Minimal fake DOM for account.js and the order.js prefill.
class FakeEl {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.textContent = '';
    this.className = '';
    this.listeners = {};
    this.replacedWith = null;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  append(...c) { this.children.push(...c); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  replaceWith(n) { this.replacedWith = n; }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
  get allText() { return [this.textContent, ...this.children.map((c) => (typeof c === 'string' ? c : c.allText))].join(''); }
}

const ACCOUNT_SCRIPT = (() => {
  const imp = "import { el } from '/js/common.js';";
  assert.ok(accountJs.includes(imp), 'account.js imports something unexpected');
  assert.ok(accountJs.includes('export const account = loadAccount();'));
  return accountJs.replace(imp, '').replace('export const account', 'const account');
})();

async function runAccountJs({ path = '/order.html', search = '?cake=3', respond }) {
  const link = new FakeEl('a');
  link.href = '/login.html';
  const calls = [];
  let reloads = 0;
  const prevDoc = globalThis.document;
  globalThis.document = { getElementById: (id) => (id === 'account-link' ? link : null), createElement: (t) => new FakeEl(t) };
  try {
    const run = new Function('location', 'fetch', 'el', `'use strict'; return (async () => { ${ACCOUNT_SCRIPT}; return account; })();`);
    const fakeFetch = async (url, opts) => { calls.push({ url, opts }); return respond(url, opts); };
    const customer = await run({ pathname: path, search, reload: () => reloads++ }, fakeFetch, el);
    return { link, calls, customer, reloads: () => reloads };
  } finally {
    globalThis.document = prevDoc;
  }
}
const okJson = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('ACC-UI account.js header button (fake DOM)', () => {
  test('ACC-UI-P-04 logged out: the link stays "Log in" and points back to this page', async () => {
    const page = await runAccountJs({ respond: () => okJson({ customer: null, limits: L }) });
    assert.equal(page.customer, null);
    assert.equal(page.link.replacedWith, null);
    assert.equal(page.link.href, '/login.html?next=%2Forder.html%3Fcake%3D3');
    assert.deepEqual(page.calls.map((c) => c.url), ['/api/account']);
    assert.equal(page.calls[0].opts.cache, 'no-store');
  });

  test('ACC-UI-P-05 logged in: "Hi, <name>" and a Log out button that posts JSON and reloads', async () => {
    const customer = { username: 'asha', name: 'Asha', email: '', phone: '' };
    let n = 0;
    const page = await runAccountJs({ respond: () => (n++ ? new Response(null, { status: 204 }) : okJson({ customer })) });
    const span = page.link.replacedWith;
    assert.ok(span, 'the Log in link was replaced');
    assert.equal(span.className, 'account');
    const [hello, button] = span.children;
    assert.equal(hello.textContent, 'Hi, Asha');
    assert.equal(button.tagName, 'BUTTON');
    assert.equal(button.textContent, 'Log out');
    await button.listeners.click();
    assert.equal(button.disabled, true);
    const logoutCall = page.calls[1];
    assert.equal(logoutCall.url, '/api/account/logout');
    assert.equal(logoutCall.opts.method, 'POST');
    assert.equal(logoutCall.opts.headers['Content-Type'], 'application/json');
    assert.equal(page.reloads(), 1);
  });

  test('ACC-UI-E-03 a name with HTML is shown as text', async () => {
    const name = '<img src=x onerror=alert(1)>';
    const page = await runAccountJs({ respond: () => okJson({ customer: { username: 'x', name } }) });
    assert.equal(page.link.replacedWith.children[0].textContent, `Hi, ${name}`);
  });

  for (const [label, respond] of [
    ['a network failure', () => { throw new TypeError('Failed to fetch'); }],
    ['a 500 answer', () => new Response('oops', { status: 500 })],
  ]) {
    test(`ACC-UI-N-02 ${label} leaves the plain "Log in" link`, async () => {
      const page = await runAccountJs({ respond });
      assert.equal(page.customer, null);
      assert.equal(page.link.replacedWith, null);
    });
  }
});

describe('ACC-UI order.js prefill for a logged-in customer', () => {
  const start = orderJs.indexOf('// Logged-in repeat customer');
  const end = orderJs.indexOf("form.addEventListener('input'", start);
  assert.ok(start > 0 && end > start, 'prefill block not found in order.js');
  const PREFILL = new Function('form', 'account', `return (async () => { ${orderJs.slice(start, end)} })();`);
  const form = (values = {}) => ({
    customerName: { value: values.customerName ?? '' }, email: { value: values.email ?? '' }, phone: { value: values.phone ?? '' },
  });

  test('ACC-UI-P-06 fills empty name, email and phone', async () => {
    const f = form();
    await PREFILL(f, Promise.resolve({ name: 'Asha', email: 'a@example.com', phone: '1234567' }));
    assert.deepEqual([f.customerName.value, f.email.value, f.phone.value], ['Asha', 'a@example.com', '1234567']);
  });

  test('ACC-UI-E-04 never overwrites what the customer already typed; skips empty email/phone', async () => {
    const f = form({ email: 'typed@example.com' });
    await PREFILL(f, Promise.resolve({ name: 'Asha', email: 'a@example.com', phone: '' }));
    assert.deepEqual([f.customerName.value, f.email.value, f.phone.value], ['Asha', 'typed@example.com', '']);
  });

  test('ACC-UI-N-03 logged out: nothing is filled', async () => {
    const f = form();
    await PREFILL(f, Promise.resolve(null));
    assert.deepEqual([f.customerName.value, f.email.value, f.phone.value], ['', '', '']);
  });

  test('ACC-UI-P-07 the order form fields the prefill uses exist in order.html', () => {
    const html = read('public/order.html');
    for (const n of ['customerName', 'email', 'phone']) assert.match(html, new RegExp(`name="${n}"`));
  });
});
