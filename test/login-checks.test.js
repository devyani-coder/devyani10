// Login checks the sign-up rules before the password (test cycle 2026-12-08):
// validateLogin in src/customers.js, POST /api/account/login in src/app.js, and checkLogin + the
// login form in public/js/login.js. Case IDs (LGN-*) match docs/test-reports/2026-12-08-login-checks.md.
// Server tests use their own in-memory database on a random port and a fixed, movable clock.
// login.js is read from the real file and run against a tiny fake DOM with a fake fetch.
// Nothing touches data/cakes.db or the network.
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { el } from '../public/js/common.js';
import { validateLogin, CUSTOMER_LIMITS } from '../src/customers.js';
import { MAX_LOGIN_ATTEMPTS, LOCKOUT_MINUTES } from '../src/config.js';

const L = CUSTOMER_LIMITS;
const loginJs = readFileSync(new URL('../public/js/login.js', import.meta.url), 'utf8');

// Expected wording, written out from the requirement (not read from the code).
const MSG = {
  usernameMissing: 'Please enter your username.',
  usernameLength: `Usernames are ${L.usernameMin}–${L.usernameMax} characters long.`,
  usernameChars: 'Usernames only use letters, numbers, dots, dashes and underscores, and start with a letter or number.',
  passwordMissing: 'Please enter your password.',
  passwordLength: `Passwords are ${L.passwordMin}–${L.passwordMax} characters long.`,
  passwordMix: 'Passwords contain at least one letter and one number.',
  incorrect: 'Username or password is incorrect.',
};
const lockedMsg = (m) => `Too many wrong passwords. Please try again in ${m} ${m === 1 ? 'minute' : 'minutes'}.`;

/** A password of exactly n characters with a letter and a digit. */
const pw = (n) => `a1${'x'.repeat(n - 2)}`;
const login = (username, password) => validateLogin({ username, password });

test('LGN-0 the limits these tests rely on are the documented ones', () => {
  assert.deepEqual(
    [L.usernameMin, L.usernameMax, L.passwordMin, L.passwordMax],
    [3, 30, 8, 100],
  );
});

// ================================================================ validateLogin (pure)
describe('LGN-V validateLogin', () => {
  test('LGN-V-P-01 a typical login: username trimmed + lowercased, password returned', () => {
    assert.deepEqual(login(' Asha ', 'cake1234'), { username: 'asha', password: 'cake1234' });
  });

  test('LGN-V-P-02 mixed case and surrounding spaces in the username are cleaned up, not refused', () => {
    assert.deepEqual(login('  ASHA.K_99-X \t', 'cake1234'), { username: 'asha.k_99-x', password: 'cake1234' });
  });

  for (const username of ['abc', '007', 'a.b', 'a_b', 'a-b', 'x..', '9-_.']) {
    test(`LGN-V-P-03 username ${JSON.stringify(username)} passes the format check`, () => {
      assert.equal(login(username, 'cake1234').username, username);
    });
  }

  for (const [label, password] of [
    ['Devanagari letters and digits', 'केकपासवर्ड१२३'],
    ['Arabic letters and Arabic-Indic digits', 'كلمةسر١٢٣٤'],
    ['Cyrillic letters and an ASCII digit', 'пароль12'],
    ['a Latin letter and a full-width digit', 'abcdefg１'],
    ['an accented letter and a Bengali digit', 'éééééé৩৩'],
  ]) {
    test(`LGN-V-P-04 password with ${label} passes`, () => {
      assert.deepEqual(login('asha', password), { username: 'asha', password });
    });
  }

  test('LGN-V-P-05 the password is returned exactly as typed (spaces and case kept)', () => {
    assert.equal(login('asha', ' Cake 1234 ').password, ' Cake 1234 ');
  });

  for (const [label, input] of [
    ['undefined', undefined], ['null', null], ['a string', 'asha'], ['a number', 42], ['an array', ['asha', 'cake1234']], ['true', true], ['{}', {}],
  ]) {
    test(`LGN-V-N-01 ${label} as the whole input asks for both fields`, () => {
      assert.deepEqual(validateLogin(input), { errors: { username: MSG.usernameMissing, password: MSG.passwordMissing } });
    });
  }

  for (const [label, value] of [
    ['a number', 12345678], ['true', true], ['an array', ['asha1234']], ['an object', { toString: () => 'asha1234' }], ['null', null],
  ]) {
    test(`LGN-V-N-02 ${label} as username and password counts as missing (no String() coercion)`, () => {
      assert.deepEqual(validateLogin({ username: value, password: value }), {
        errors: { username: MSG.usernameMissing, password: MSG.passwordMissing },
      });
    });
  }

  for (const username of [
    'asha@', 'asha!', 'as ha', '.asha', '-asha', '_asha', 'ásha', 'аsha' /* Cyrillic а */, 'as​ha',
    '<script>', 'asha@example.com', 'as\nha', "asha' OR 1=1", 'आशा',
  ]) {
    test(`LGN-V-N-03 username ${JSON.stringify(username)} breaks the character rule`, () => {
      assert.deepEqual(login(username, 'cake1234').errors, { username: MSG.usernameChars });
    });
  }

  for (const password of [
    'abcdefgh', '12345678', '!!!!!!!!', ' '.repeat(8), 'abc_def-', '１２３４!!!!' /* full-width digits, no letter */,
    '²³abcdef' /* superscripts are not decimal digits */, 'ⅫⅫⅫⅫ1234' /* Roman numerals are not letters */, '😀😀😀😀1',
  ]) {
    test(`LGN-V-N-04 password ${JSON.stringify(password)} without a letter and a digit is refused`, () => {
      assert.deepEqual(login('asha', password).errors, { password: MSG.passwordMix });
    });
  }

  test('LGN-V-N-05 both fields wrong are reported at once', () => {
    assert.deepEqual(login('asha@', 'short'), { errors: { username: MSG.usernameChars, password: MSG.passwordLength } });
    assert.deepEqual(login('', ''), { errors: { username: MSG.usernameMissing, password: MSG.passwordMissing } });
  });

  // ---- boundaries
  test(`LGN-V-B-01 username of ${L.usernameMin - 1} characters is too short; ${L.usernameMin} passes`, () => {
    assert.deepEqual(login('a'.repeat(L.usernameMin - 1), 'cake1234').errors, { username: MSG.usernameLength });
    assert.equal(login('a'.repeat(L.usernameMin), 'cake1234').username, 'a'.repeat(L.usernameMin));
  });

  test(`LGN-V-B-02 username of ${L.usernameMax} characters passes; ${L.usernameMax + 1} is too long`, () => {
    assert.equal(login('a'.repeat(L.usernameMax), 'cake1234').username, 'a'.repeat(L.usernameMax));
    assert.deepEqual(login('a'.repeat(L.usernameMax + 1), 'cake1234').errors, { username: MSG.usernameLength });
  });

  test('LGN-V-B-03 surrounding spaces do not count toward the username length', () => {
    assert.equal(login(`   ${'a'.repeat(L.usernameMax)}   `, 'cake1234').username, 'a'.repeat(L.usernameMax));
    assert.deepEqual(login(`   ${'a'.repeat(L.usernameMin - 1)}   `, 'cake1234').errors, { username: MSG.usernameLength });
  });

  test(`LGN-V-B-04 password of ${L.passwordMin - 1} characters is too short; ${L.passwordMin} passes`, () => {
    assert.deepEqual(login('asha', pw(L.passwordMin - 1)).errors, { password: MSG.passwordLength });
    assert.equal(login('asha', pw(L.passwordMin)).password, pw(L.passwordMin));
  });

  test(`LGN-V-B-05 password of ${L.passwordMax} characters passes; ${L.passwordMax + 1} is too long`, () => {
    assert.equal(login('asha', pw(L.passwordMax)).password, pw(L.passwordMax));
    assert.deepEqual(login('asha', pw(L.passwordMax + 1)).errors, { password: MSG.passwordLength });
  });

  test('LGN-V-B-06 spaces count toward the password length (it is not trimmed); 1 character is too short', () => {
    assert.equal(login('asha', ' a1xxxx ').password, ' a1xxxx '); // 8 with the spaces
    assert.deepEqual(login('asha', ' a1xxx ').errors, { password: MSG.passwordLength }); // 7
    assert.deepEqual(login('asha', 'a').errors, { password: MSG.passwordLength });
  });

  test('LGN-V-B-07 very long values (10 000 characters) get the length message quickly', () => {
    const t = performance.now();
    assert.deepEqual(login('a'.repeat(10_000), pw(10_000)).errors, { username: MSG.usernameLength, password: MSG.passwordLength });
    assert.deepEqual(login(`a${'.'.repeat(9_999)}!`, 'x').errors, { username: MSG.usernameLength, password: MSG.passwordLength });
    assert.ok(performance.now() - t < 200);
  });

  // ---- edge
  for (const username of ['', '   ', '\t\n', '　' /* ideographic space, removed by trim */]) {
    test(`LGN-V-E-01 whitespace-only username ${JSON.stringify(username)} is missing, not "too short"`, () => {
      assert.deepEqual(login(username, 'cake1234').errors, { username: MSG.usernameMissing });
    });
  }

  test('LGN-V-E-02 the length rule is checked before the character rule (one message per field)', () => {
    assert.deepEqual(login('a!', 'cake1234').errors, { username: MSG.usernameLength });
    assert.deepEqual(login('@'.repeat(L.usernameMax + 1), 'cake1234').errors, { username: MSG.usernameLength });
    assert.deepEqual(login('asha', '!!!').errors, { password: MSG.passwordLength });
  });

  test('LGN-V-E-03 the Kelvin sign lowercases to "k" (same as at sign-up); a Turkish dotted İ does not pass', () => {
    assert.equal(login('Ksha', 'cake1234').username, 'ksha');
    assert.deepEqual(login('İsha', 'cake1234').errors, { username: MSG.usernameChars });
  });

  test('LGN-V-E-04 a password equal to the username is not checked at login (it is just right or wrong)', () => {
    assert.deepEqual(login('asha1234', 'asha1234'), { username: 'asha1234', password: 'asha1234' });
  });

  test('LGN-V-E-05 emoji count as two characters, the same as at sign-up, so such an account can still log in', () => {
    // Matches open bug ACC-BUG-03 on purpose: login must never be stricter than sign-up.
    assert.deepEqual(login('asha', '😀😀😀a1'), { username: 'asha', password: '😀😀😀a1' });
  });

  test('LGN-V-E-06 a password that is only spaces around a letter and a digit passes as typed', () => {
    assert.equal(login('asha', 'a      1').password, 'a      1');
  });
});

// ================================================================ HTTP: POST /api/account/login
const NOW = new Date(2026, 11, 8, 12, 0, 0);
const MIN = 60_000;

async function startServer() {
  const db = openDb(':memory:');
  const clock = { t: NOW.getTime() };
  const app = createApp({ db, adminPassword: 'lgn-test-secret', now: () => new Date(clock.t) });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); });
  return { db, base, close, clock };
}
const cookieOf = (res) => res.headers.getSetCookie().find((c) => c.startsWith('cake_session=')) ?? null;

describe('LGN-A login API', () => {
  let srv;
  beforeEach(async () => { srv = await startServer(); });
  afterEach(async () => { await srv.close(); });

  const post = (path, body) => fetch(`${srv.base}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const register = (username = 'asha', password = 'cake1234') => post('/api/account/register', { username, password, name: 'Asha' });
  const tryLogin = (username, password) => post('/api/account/login', { username, password });
  const sessions = () => srv.db.prepare('SELECT COUNT(*) AS n FROM customer_sessions').get().n;
  const later = (ms) => { srv.clock.t = NOW.getTime() + ms; };

  async function expectFieldErrors(res, errors) {
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors });
    assert.equal(cookieOf(res), null);
  }

  // ---- positive
  test('LGN-A-P-01 a well-formed, correct login with capitals and spaces in the username: 200 and a session', async () => {
    await register();
    const res = await tryLogin('  ASHA ', 'cake1234');
    assert.equal(res.status, 200);
    assert.equal((await res.json()).customer.username, 'asha');
    assert.match(cookieOf(res), /^cake_session=[0-9a-f]{64};/);
    assert.equal(sessions(), 2);
  });

  test('LGN-A-P-02 accounts made at the limits log in: 3-char username + 8-char password, 30-char + 100-char', async () => {
    const short = ['a'.repeat(L.usernameMin), pw(L.passwordMin)];
    const long = ['b'.repeat(L.usernameMax), pw(L.passwordMax)];
    for (const [u, p] of [short, long]) {
      assert.equal((await register(u, p)).status, 201, u);
      assert.equal((await tryLogin(u, p)).status, 200, u);
    }
  });

  test('LGN-A-P-03 an account with a Unicode password (Devanagari letters and digits) logs in', async () => {
    await register('asha', 'केकपासवर्ड१२३');
    assert.equal((await tryLogin('asha', 'केकपासवर्ड१२३')).status, 200);
  });

  test('LGN-A-P-04 a well-formed wrong password still gets the plain 401 answer', async () => {
    await register();
    const res = await tryLogin('asha', 'cake12345');
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { errors: { form: MSG.incorrect } });
  });

  // ---- negative
  test('LGN-A-N-01 a username with "@" is 400 with the character message, no session', async () => {
    await register();
    await expectFieldErrors(await tryLogin('asha@', 'cake1234'), { username: MSG.usernameChars });
    assert.equal(sessions(), 1);
  });

  test('LGN-A-N-02 a 5-character password is 400 with the length message, not 401', async () => {
    await register();
    await expectFieldErrors(await tryLogin('asha', 'cak12'), { password: MSG.passwordLength });
  });

  test('LGN-A-N-03 a password without a number is 400 with the letter-and-number message', async () => {
    await register();
    await expectFieldErrors(await tryLogin('asha', 'cakecake'), { password: MSG.passwordMix });
  });

  test('LGN-A-N-04 both fields wrong: 400 with both messages', async () => {
    await expectFieldErrors(await tryLogin('a', 'x'), { username: MSG.usernameLength, password: MSG.passwordLength });
  });

  test(`LGN-A-N-05 a ${L.passwordMax + 1}-character password is 400 (never hashed), a ${L.usernameMax + 1}-character username too`, async () => {
    await register();
    await expectFieldErrors(await tryLogin('asha', pw(L.passwordMax + 1)), { password: MSG.passwordLength });
    await expectFieldErrors(await tryLogin('a'.repeat(L.usernameMax + 1), 'cake1234'), { username: MSG.usernameLength });
  });

  test('LGN-A-N-06 non-string JSON values are 400 "please enter", not a crash', async () => {
    await expectFieldErrors(await tryLogin(['asha'], 12345678), { username: MSG.usernameMissing, password: MSG.passwordMissing });
    await expectFieldErrors(await tryLogin({ a: 1 }, null), { username: MSG.usernameMissing, password: MSG.passwordMissing });
  });

  test('LGN-A-N-07 a malformed attempt gets the same answer for an existing and an unknown username', async () => {
    await register();
    const known = await tryLogin('asha', 'short');
    const unknown = await tryLogin('ghost', 'short');
    assert.equal(known.status, unknown.status);
    assert.deepEqual(await known.json(), await unknown.json());
  });

  // ---- boundary: the lockout only counts well-formed attempts
  test(`LGN-A-B-01 ${MAX_LOGIN_ATTEMPTS + 3} malformed attempts never lock the account`, async () => {
    await register();
    const bad = ['short', 'cakecake', '12345678', pw(L.passwordMin - 1), pw(L.passwordMax + 1), '', '        ', 'abc'];
    assert.ok(bad.length >= MAX_LOGIN_ATTEMPTS + 3);
    for (const p of bad) assert.equal((await tryLogin('asha', p)).status, 400, JSON.stringify(p));
    assert.equal((await tryLogin('asha', 'cake1234')).status, 200);
  });

  test(`LGN-A-B-02 ${MAX_LOGIN_ATTEMPTS - 1} wrong + many malformed + 1 wrong still locks (malformed attempts do not reset the count)`, async () => {
    await register();
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS - 1; i++) assert.equal((await tryLogin('asha', 'wrong1234')).status, 401);
    for (let i = 0; i < 10; i++) assert.equal((await tryLogin('asha', 'short')).status, 400);
    assert.equal((await tryLogin('asha', 'wrong1234')).status, 401);
    const locked = await tryLogin('asha', 'cake1234');
    assert.equal(locked.status, 429);
    assert.deepEqual(await locked.json(), { errors: { form: lockedMsg(LOCKOUT_MINUTES) } });
  });

  test(`LGN-A-B-03 wrong passwords of exactly ${L.passwordMin} characters count toward the lock; ${L.passwordMin - 1} do not`, async () => {
    await register();
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) assert.equal((await tryLogin('asha', pw(L.passwordMin - 1))).status, 400);
    assert.equal((await tryLogin('asha', 'cake1234')).status, 200);
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) assert.equal((await tryLogin('asha', pw(L.passwordMin))).status, 401);
    assert.equal((await tryLogin('asha', 'cake1234')).status, 429);
  });

  test('LGN-A-B-04 while locked, a malformed attempt gets its field message and does not lengthen the lock', async () => {
    await register();
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) await tryLogin('asha', 'wrong1234');
    later(LOCKOUT_MINUTES * MIN - 1);
    await expectFieldErrors(await tryLogin('asha', 'short'), { password: MSG.passwordLength });
    assert.equal((await tryLogin('asha', 'cake1234')).status, 429);
    later(LOCKOUT_MINUTES * MIN);
    assert.equal((await tryLogin('asha', 'cake1234')).status, 200);
  });

  // ---- edge
  test('LGN-A-E-01 malformed usernames do not lock the real account they look like', async () => {
    await register();
    for (const u of ['asha@', 'asha!', ' .asha', 'as ha', 'ásha', 'asha​']) {
      for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) assert.equal((await tryLogin(u, 'wrong1234')).status, 400, u);
    }
    assert.equal((await tryLogin('asha', 'cake1234')).status, 200);
  });

  test('LGN-A-E-02 the Kelvin sign in the username logs in to the plain "ksha" account', async () => {
    await register('ksha');
    assert.equal((await tryLogin('Ksha', 'cake1234')).status, 200);
  });

  test('LGN-A-E-03 HTML in the username comes back only in the fixed message, never echoed', async () => {
    const res = await tryLogin('<img src=x onerror=alert(1)>', 'cake1234');
    assert.equal(res.status, 400);
    const text = await res.text();
    assert.equal(text.includes('<img'), false);
    assert.deepEqual(JSON.parse(text), { errors: { username: MSG.usernameChars } });
  });
});

// ================================================================ browser: public/js/login.js
/** Pulls `function name(...) { ... }` out of login.js, with `L` (the limits) injected. */
function extractCheckLogin(limits) {
  const start = loginJs.indexOf('function checkLogin(');
  assert.notEqual(start, -1, 'checkLogin not found in login.js');
  let depth = 0;
  for (let i = loginJs.indexOf('{', loginJs.indexOf(')', start)); i < loginJs.length; i++) {
    if (loginJs[i] === '{') depth++;
    else if (loginJs[i] === '}' && --depth === 0) {
      return new Function('L', `${loginJs.slice(start, i + 1)}; return checkLogin;`)(limits);
    }
  }
  throw new Error('unbalanced braces');
}

describe('LGN-UI browser and server give the same answer', () => {
  const checkLogin = extractCheckLogin(L);
  const usernames = [
    '', '  ', 'a', 'ab', 'abc', ' ASHA ', 'Asha.K_99-x', 'a'.repeat(L.usernameMax), 'a'.repeat(L.usernameMax + 1),
    `  ${'a'.repeat(L.usernameMax)}  `, 'asha@', '.asha', 'ásha', 'Ksha', 'İsha', 'as ha', 'a!', '<b>x</b>',
  ];
  const passwords = [
    '', ' ', 'short', pw(L.passwordMin - 1), pw(L.passwordMin), pw(L.passwordMax), pw(L.passwordMax + 1),
    'cakecake', '12345678', ' '.repeat(L.passwordMin), 'केकपासवर्ड१२३', '１２３４!!!!', 'abcdefg１', '😀😀😀a1', '😀😀😀😀1', ' Cake 1234 ',
  ];

  test(`LGN-UI-E-01 checkLogin and validateLogin agree on all ${usernames.length * passwords.length} combinations`, () => {
    for (const username of usernames) {
      for (const password of passwords) {
        const server = validateLogin({ username, password }).errors ?? {};
        assert.deepEqual(checkLogin({ username, password }), server, JSON.stringify({ username, password }));
      }
    }
  });

  test('LGN-UI-E-02 every browser message is one of the expected server messages, word for word', () => {
    const seen = new Set();
    for (const username of usernames) {
      for (const password of passwords) for (const m of Object.values(checkLogin({ username, password }))) seen.add(m);
    }
    assert.deepEqual([...seen].sort(), [
      MSG.usernameMissing, MSG.usernameLength, MSG.usernameChars, MSG.passwordMissing, MSG.passwordLength, MSG.passwordMix,
    ].sort());
  });

  test('LGN-UI-E-03 checkLogin treats missing keys as empty fields', () => {
    assert.deepEqual(checkLogin({}), { username: MSG.usernameMissing, password: MSG.passwordMissing });
  });
});

// ---- tiny fake DOM for the login page
class FakeNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.textContent = '';
    this.className = '';
    this.attrs = {};
    this.parent = null;
    const set = new Set();
    this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  append(...c) { for (const n of c) { if (typeof n === 'object') n.parent = this; this.children.push(n); } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
}

function fakeForm(names, buttonText) {
  const formError = new FakeNode('p');
  formError.classList.add('hidden');
  const button = { textContent: buttonText, disabled: false };
  const fields = {};
  for (const n of names) {
    const field = new FakeNode('div');
    field.classList.add('field');
    field.input = { name: n, value: '', maxLength: -1 };
    field.querySelector = (sel) => (sel === '.error-text' ? field.children.find((c) => c.className === 'error-text') ?? null : null);
    fields[n] = field;
  }
  const form = {
    fields, formError, button, listeners: {},
    addEventListener: (type, fn) => { form.listeners[type] = fn; },
    querySelector(sel) {
      if (sel === 'button[type="submit"]') return button;
      if (sel === '[data-form-error]') return formError;
      const m = sel.match(/^\[data-field="(.*)"\]$/);
      if (m) return fields[m[1]] ?? null;
      throw new Error(`unexpected selector ${sel}`);
    },
    querySelectorAll(sel) {
      assert.equal(sel, '.field');
      return Object.values(fields);
    },
    fill(values) { for (const [k, v] of Object.entries(values)) fields[k].input.value = v; },
    submit: () => form.listeners.submit({ preventDefault() {} }),
    errorOf: (n) => fields[n].children.find((c) => c.className === 'error-text')?.textContent ?? null,
  };
  return form;
}

class FakeFormData {
  constructor(form) { this.entries = Object.values(form.fields).map((f) => [f.input.name, f.input.value]); }
  [Symbol.iterator]() { return this.entries[Symbol.iterator](); }
}

const IMPORT_LINE = "import { el } from '/js/common.js';";
const okJson = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Runs the real login.js. `respond(url, opts)` answers the fake fetch. */
async function runLoginPage({ account = { customer: null, limits: L }, respond = () => okJson({ customer: {} }), search = '?next=%2Forder.html%3Fcake%3D3' } = {}) {
  assert.ok(loginJs.includes(IMPORT_LINE), 'login.js imports something unexpected');
  const loginForm = fakeForm(['username', 'password'], 'Log in');
  const registerForm = fakeForm(['name', 'username', 'password'], 'Create account');
  const byId = {
    'login-form': loginForm, 'register-form': registerForm, 'reg-name': registerForm.fields.name.input,
    who: new FakeNode('strong'), 'logged-in': new FakeNode('div'), forms: new FakeNode('div'),
    'username-hint': new FakeNode('span'), 'password-hint': new FakeNode('span'),
  };
  const inputs = (name) => [loginForm, registerForm].map((f) => f.fields[name].input);
  const calls = [];
  const location = { search, origin: 'https://cake-shop.example', href: 'https://cake-shop.example/login.html' };
  const document = {
    getElementById: (id) => byId[id] ?? null,
    querySelectorAll: (sel) => inputs(sel.match(/^input\[name="(\w+)"\]$/)[1]),
    createElement: (t) => new FakeNode(t),
  };
  const fetch = async (url, opts) => {
    calls.push({ url, opts });
    if (url === '/api/account') return typeof account === 'function' ? account() : okJson(account);
    return respond(url, opts);
  };
  const prevDoc = globalThis.document;
  globalThis.document = document; // el() from common.js uses the global document
  try {
    const run = new Function('document', 'location', 'fetch', 'FormData', 'el',
      `'use strict'; return (async () => { ${loginJs.replace(IMPORT_LINE, '')} })();`);
    await run(document, location, fetch, FakeFormData, el);
  } catch (err) {
    globalThis.document = prevDoc;
    throw err;
  }
  const submit = async (form) => {
    globalThis.document = document;
    try { await form.submit(); } finally { globalThis.document = prevDoc; }
  };
  globalThis.document = prevDoc;
  return { loginForm, registerForm, calls, location, submit, posts: () => calls.filter((c) => c.url !== '/api/account') };
}

describe('LGN-UI login form in the browser (fake DOM)', () => {
  test('LGN-UI-P-01 a well-formed login is sent as JSON and then goes back to the "next" page', async () => {
    const page = await runLoginPage();
    page.loginForm.fill({ username: 'asha', password: 'cake1234' });
    await page.submit(page.loginForm);
    const [post] = page.posts();
    assert.equal(post.url, '/api/account/login');
    assert.equal(post.opts.method, 'POST');
    assert.equal(post.opts.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(post.opts.body), { username: 'asha', password: 'cake1234' });
    assert.equal(page.location.href, '/order.html?cake=3');
  });

  test('LGN-UI-P-02 capitals and spaces in the username pass the browser check and are sent as typed', async () => {
    const page = await runLoginPage();
    page.loginForm.fill({ username: '  ASHA ', password: 'cake1234' });
    await page.submit(page.loginForm);
    assert.deepEqual(JSON.parse(page.posts()[0].opts.body), { username: '  ASHA ', password: 'cake1234' });
  });

  test('LGN-UI-P-03 the login inputs are limited to the maximum lengths from the server', async () => {
    const page = await runLoginPage();
    assert.equal(page.loginForm.fields.username.input.maxLength, L.usernameMax);
    assert.equal(page.loginForm.fields.password.input.maxLength, L.passwordMax);
  });

  test('LGN-UI-N-01 an empty login form is not sent; both messages appear next to their fields', async () => {
    const page = await runLoginPage();
    await page.submit(page.loginForm);
    assert.deepEqual(page.posts(), []);
    assert.equal(page.loginForm.errorOf('username'), MSG.usernameMissing);
    assert.equal(page.loginForm.errorOf('password'), MSG.passwordMissing);
    assert.ok(page.loginForm.fields.username.classList.contains('has-error'));
    assert.ok(page.loginForm.fields.password.classList.contains('has-error'));
    assert.ok(page.loginForm.formError.classList.contains('hidden'), 'nothing at the top of the form');
    assert.deepEqual([page.loginForm.button.disabled, page.loginForm.button.textContent], [false, 'Log in']);
    assert.equal(page.location.href, 'https://cake-shop.example/login.html', 'did not navigate');
  });

  test('LGN-UI-N-02 "asha@" and a short password are not sent; the rule messages are shown', async () => {
    const page = await runLoginPage();
    page.loginForm.fill({ username: 'asha@', password: 'cak12' });
    await page.submit(page.loginForm);
    assert.deepEqual(page.posts(), []);
    assert.equal(page.loginForm.errorOf('username'), MSG.usernameChars);
    assert.equal(page.loginForm.errorOf('password'), MSG.passwordLength);
  });

  test('LGN-UI-N-03 a password without a number is not sent', async () => {
    const page = await runLoginPage();
    page.loginForm.fill({ username: 'asha', password: 'cakecake' });
    await page.submit(page.loginForm);
    assert.deepEqual(page.posts(), []);
    assert.equal(page.loginForm.errorOf('username'), null);
    assert.equal(page.loginForm.errorOf('password'), MSG.passwordMix);
  });

  test('LGN-UI-N-04 a 401 from the server shows "incorrect" at the top and re-enables the button', async () => {
    const page = await runLoginPage({ respond: () => okJson({ errors: { form: MSG.incorrect } }, 401) });
    page.loginForm.fill({ username: 'asha', password: 'wrong1234' });
    await page.submit(page.loginForm);
    assert.equal(page.posts().length, 1);
    assert.equal(page.loginForm.formError.textContent, MSG.incorrect);
    assert.equal(page.loginForm.formError.classList.contains('hidden'), false);
    assert.deepEqual([page.loginForm.button.disabled, page.loginForm.button.textContent], [false, 'Log in']);
  });

  for (const [label, values, sent] of [
    [`username of ${L.usernameMin - 1}`, { username: 'a'.repeat(L.usernameMin - 1), password: 'cake1234' }, false],
    [`username of ${L.usernameMin}`, { username: 'a'.repeat(L.usernameMin), password: 'cake1234' }, true],
    [`username of ${L.usernameMax}`, { username: 'a'.repeat(L.usernameMax), password: 'cake1234' }, true],
    [`username of ${L.usernameMax + 1} (pasted past maxLength)`, { username: 'a'.repeat(L.usernameMax + 1), password: 'cake1234' }, false],
    [`password of ${L.passwordMin - 1}`, { username: 'asha', password: pw(L.passwordMin - 1) }, false],
    [`password of ${L.passwordMin}`, { username: 'asha', password: pw(L.passwordMin) }, true],
    [`password of ${L.passwordMax}`, { username: 'asha', password: pw(L.passwordMax) }, true],
    [`password of ${L.passwordMax + 1}`, { username: 'asha', password: pw(L.passwordMax + 1) }, false],
  ]) {
    test(`LGN-UI-B-01 ${label} characters is ${sent ? 'sent' : 'blocked in the browser'}`, async () => {
      const page = await runLoginPage();
      page.loginForm.fill(values);
      await page.submit(page.loginForm);
      assert.equal(page.posts().length, sent ? 1 : 0);
      if (!sent) {
        const field = Object.keys(values).find((k) => page.loginForm.errorOf(k));
        assert.equal(page.loginForm.errorOf(field), field === 'username' ? MSG.usernameLength : MSG.passwordLength);
      }
    });
  }

  test('LGN-UI-E-04 fixing the mistakes and submitting again clears the old messages and sends', async () => {
    const page = await runLoginPage();
    page.loginForm.fill({ username: 'a', password: 'x' });
    await page.submit(page.loginForm);
    page.loginForm.fill({ username: 'asha', password: 'cake1234' });
    await page.submit(page.loginForm);
    assert.equal(page.loginForm.errorOf('username'), null);
    assert.equal(page.loginForm.errorOf('password'), null);
    assert.equal(page.loginForm.fields.username.classList.contains('has-error'), false);
    assert.equal(page.posts().length, 1);
  });

  test('LGN-UI-E-05 the sign-up form is unchanged: it is sent to the server even with bad values', async () => {
    const page = await runLoginPage({ respond: () => okJson({ errors: { username: 'from server' } }, 400) });
    page.registerForm.fill({ name: '', username: 'a', password: 'x' });
    await page.submit(page.registerForm);
    assert.deepEqual(page.posts().map((c) => c.url), ['/api/account/register']);
    assert.equal(page.registerForm.errorOf('username'), 'from server');
  });

  test('LGN-UI-E-06 HTML typed as a username is never interpreted; the message is plain text', async () => {
    const page = await runLoginPage();
    page.loginForm.fill({ username: '<img src=x onerror=alert(1)>', password: 'cake1234' });
    await page.submit(page.loginForm); // FakeNode throws if innerHTML is used
    assert.equal(page.loginForm.errorOf('username'), MSG.usernameChars);
    assert.deepEqual(page.posts(), []);
  });

  test('LGN-UI-E-07 if the limits could not be loaded, the browser still checks the format and leaves lengths to the server', async () => {
    const page = await runLoginPage({
      account: () => { throw new TypeError('Failed to fetch'); },
      respond: () => okJson({ errors: { username: MSG.usernameLength } }, 400),
    });
    page.loginForm.fill({ username: 'a@', password: 'cake1234' });
    await page.submit(page.loginForm);
    assert.deepEqual(page.posts(), [], 'format rule still blocks');
    page.loginForm.fill({ username: 'ab', password: 'cake1234' });
    await page.submit(page.loginForm);
    assert.equal(page.posts().length, 1, 'length is left to the server');
    assert.equal(page.loginForm.errorOf('username'), MSG.usernameLength, "the server's message is shown next to the field");
  });
});
