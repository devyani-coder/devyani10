// Owner's customers page (test cycle 2026-12-07): GET /admin/customers and GET /api/admin/customers
// in src/app.js, views/admin-customers.html, and the Orders / Cakes / Customers nav on all three
// admin pages. Case IDs (CUS-*) match docs/test-reports/2026-12-07-admin-customers.md.
// Server tests use their own in-memory database on a random port and a fixed clock; the page
// script is read from the real file and run against a tiny fake DOM. Nothing touches data/cakes.db.
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { el } from '../public/js/common.js';
import { LOCALE, STARTER_CAKES } from '../src/config.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const PASSWORD = 'cus-test-secret';
const NOW = new Date(2026, 11, 7, 12, 0, 0); // local time, so the shop's date is 2026-12-07 everywhere
const JSON_HEADERS = { 'content-type': 'application/json' };
const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
const ADMIN_AUTH = { authorization: basic('owner', PASSWORD) };
const RED_VELVET_ID = STARTER_CAKES.findIndex((c) => c.name === 'Red Velvet') + 1;
const FIELDS = ['id', 'username', 'name', 'created_at', 'order_count', 'last_order_at'];

// Pass { adminPassword: undefined } to test an unset password (a default value would hide it).
async function startServer(opts = {}) {
  const adminPassword = 'adminPassword' in opts ? opts.adminPassword : PASSWORD;
  const db = openDb(':memory:');
  const app = createApp({ db, adminPassword, now: () => NOW });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  });
  return { db, base, close };
}

const tokenOf = (res) =>
  res.headers.getSetCookie().find((c) => c.startsWith('cake_session='))?.match(/^cake_session=([^;]*)/)[1] ?? null;

const validOrder = (o = {}) => ({
  cakeId: RED_VELVET_ID, size: '6in', message: '', neededOn: '2026-12-10', fulfilment: 'pickup',
  customerName: 'Asha', email: 'asha@example.com', phone: '98765 43210', notes: '', ...o,
});

// ================================================================ HTTP
describe('CUS admin customers over HTTP', () => {
  let srv;
  beforeEach(async () => { srv = await startServer(); });
  afterEach(async () => { await srv.close(); });

  const post = (path, body, headers = {}) =>
    fetch(`${srv.base}${path}`, { method: 'POST', headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify(body) });
  /** Signs up a customer and returns their session token. */
  const register = async (username, name = 'Asha K', password = 'cake1234') => {
    const res = await post('/api/account/register', { username, password, name });
    assert.equal(res.status, 201);
    return tokenOf(res);
  };
  const order = async (token, o) => {
    const res = await post('/api/orders', validOrder(o), token ? { cookie: `cake_session=${token}` } : {});
    assert.equal(res.status, 201);
    return (await res.json()).ref;
  };
  const list = async () => {
    const res = await fetch(`${srv.base}/api/admin/customers`, { headers: ADMIN_AUTH });
    assert.equal(res.status, 200);
    return res.json();
  };
  const setCreated = (table, where, value) => srv.db.prepare(`UPDATE ${table} SET created_at = ? WHERE ${where}`).run(value);

  // ---- positive
  test('CUS-P-01 /admin/customers with the login serves the customers page with the no-framing headers', async () => {
    const res = await fetch(`${srv.base}/admin/customers`, { headers: ADMIN_AUTH });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
    const html = await res.text();
    assert.match(html, /<title>Cake Shop – Customers<\/title>/);
    assert.match(html, /<meta name="robots" content="noindex">/);
  });

  test('CUS-P-02 no customers yet: exactly { customers: [], locale } and never cached', async () => {
    const res = await fetch(`${srv.base}/api/admin/customers`, { headers: ADMIN_AUTH });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.deepEqual(await res.json(), { customers: [], locale: LOCALE });
    assert.equal(LOCALE, 'en-IN');
  });

  test('CUS-P-03 each customer has exactly the six listed fields, newest customer first', async () => {
    await register('asha', 'Asha K');
    await register('  Ravi ', 'Ravi S');
    await register('meera', 'Meera P');
    const { customers } = await list();
    assert.deepEqual(customers.map((c) => c.username), ['meera', 'ravi', 'asha']);
    assert.deepEqual(customers.map((c) => c.name), ['Meera P', 'Ravi S', 'Asha K']);
    assert.deepEqual(customers.map((c) => c.id), [3, 2, 1]);
    for (const c of customers) {
      assert.deepEqual(Object.keys(c).sort(), [...FIELDS].sort());
      assert.match(c.created_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      assert.equal(c.order_count, 0);
      assert.equal(c.last_order_at, null);
    }
  });

  test('CUS-P-04 order counts: only orders placed while logged in count; guests never do', async () => {
    const asha = await register('asha', 'Asha K');
    const ravi = await register('ravi', 'Ravi S');
    await register('meera', 'Meera P');
    const a1 = await order(asha);
    const a2 = await order(asha);
    const r1 = await order(ravi);
    await order(null); // guest
    await order(null, { customerName: 'Meera P', email: 'meera@example.com' }); // same name as a customer, but a guest
    setCreated('orders', `ref = '${a1}'`, '2026-12-01 09:00:00');
    setCreated('orders', `ref = '${a2}'`, '2026-12-06 17:45:10');
    setCreated('orders', `ref = '${r1}'`, '2026-11-30 23:59:59');
    const byName = Object.fromEntries((await list()).customers.map((c) => [c.username, c]));
    assert.equal(byName.asha.order_count, 2);
    assert.equal(byName.asha.last_order_at, '2026-12-06 17:45:10');
    assert.equal(byName.ravi.order_count, 1);
    assert.equal(byName.ravi.last_order_at, '2026-11-30 23:59:59');
    assert.equal(byName.meera.order_count, 0);
    assert.equal(byName.meera.last_order_at, null);
  });

  test('CUS-P-05 last order is the latest by time, not the latest by id', async () => {
    const asha = await register('asha');
    const first = await order(asha);
    const second = await order(asha);
    setCreated('orders', `ref = '${first}'`, '2026-12-07 08:00:00');
    setCreated('orders', `ref = '${second}'`, '2026-12-02 08:00:00');
    assert.equal((await list()).customers[0].last_order_at, '2026-12-07 08:00:00');
  });

  // ---- negative
  for (const path of ['/admin/customers', '/api/admin/customers', '/ADMIN/Customers', '/API/admin/CUSTOMERS', '/admin/customers/']) {
    test(`CUS-N-01 ${path} without a login: 401 with a Basic challenge and the no-framing headers`, async () => {
      const res = await fetch(`${srv.base}${path}`);
      assert.equal(res.status, 401);
      assert.match(res.headers.get('www-authenticate'), /^Basic realm="Cake orders"/);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
      assert.doesNotMatch(await res.text(), /Customers|customers"/);
    });

    for (const [label, auth] of [
      ['a wrong password', basic('owner', 'wrong')],
      ['the password with different case', basic('owner', PASSWORD.toUpperCase())],
      ['an empty password', basic('owner', '')],
      ['a Bearer token', `Bearer ${PASSWORD}`],
    ]) {
      test(`CUS-N-02 ${path} with ${label}: 401`, async () => {
        const res = await fetch(`${srv.base}${path}`, { headers: { authorization: auth } });
        assert.equal(res.status, 401);
      });
    }
  }

  test('CUS-N-03 a customer login cookie does not open the customers API or page', async () => {
    const token = await register('asha');
    for (const path of ['/api/admin/customers', '/admin/customers']) {
      const res = await fetch(`${srv.base}${path}`, { headers: { cookie: `cake_session=${token}` } });
      assert.equal(res.status, 401, path);
    }
  });

  test('CUS-N-04 the response never contains password hashes, session tokens, email or phone', async () => {
    const asha = await register('asha', 'Asha K', 'secretpass99');
    await order(asha, { email: 'asha.private@example.com', phone: '+91 99999 11111' });
    const res = await fetch(`${srv.base}/api/admin/customers`, { headers: ADMIN_AUTH });
    const text = await res.text();
    const { password_hash } = srv.db.prepare('SELECT password_hash FROM customers').get();
    const { token_hash } = srv.db.prepare('SELECT token_hash FROM customer_sessions').get();
    for (const secret of [password_hash, password_hash.split(':')[0], password_hash.split(':')[1], token_hash, asha,
      'secretpass99', 'asha.private@example.com', '99999 11111']) {
      assert.equal(text.includes(secret), false, `response contains ${secret}`);
    }
    assert.doesNotMatch(text, /password|token|hash|email|phone|expires/i);
    assert.deepEqual(Object.keys(JSON.parse(text).customers[0]).sort(), [...FIELDS].sort());
  });

  test('CUS-N-05 the admin page is not served as a static file', async () => {
    for (const path of ['/admin-customers.html', '/views/admin-customers.html']) {
      const res = await fetch(`${srv.base}${path}`, { headers: ADMIN_AUTH });
      assert.equal(res.status, 404, path);
    }
  });

  test('CUS-N-06 changes are not possible: POST/PUT/DELETE without JSON get 415, with JSON 404; nothing changes', async () => {
    await register('asha');
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const form = await fetch(`${srv.base}/api/admin/customers`, {
        method, headers: { ...ADMIN_AUTH, 'content-type': 'application/x-www-form-urlencoded' }, body: 'username=x',
      });
      assert.equal(form.status, 415, `${method} form`);
      const json = await fetch(`${srv.base}/api/admin/customers`, {
        method, headers: { ...ADMIN_AUTH, ...JSON_HEADERS }, body: JSON.stringify({ username: 'x', name: 'x' }),
      });
      assert.equal(json.status, 404, `${method} json`);
    }
    assert.deepEqual(srv.db.prepare('SELECT username FROM customers').all().map((r) => r.username), ['asha']);
  });

  for (const adminPassword of [undefined, '']) {
    test(`CUS-N-07 both routes return 503 when ADMIN_PASSWORD is ${JSON.stringify(adminPassword) ?? 'unset'}`, async () => {
      await srv.close();
      srv = await startServer({ adminPassword });
      for (const path of ['/admin/customers', '/api/admin/customers']) {
        const res = await fetch(`${srv.base}${path}`, { headers: { authorization: basic('owner', '') } });
        assert.equal(res.status, 503, path);
        assert.match(await res.text(), /disabled/);
      }
    });
  }

  // ---- boundary
  test('CUS-B-01 a customer with exactly one order: count 1, last order is that order', async () => {
    const asha = await register('asha');
    const ref = await order(asha);
    const { created_at } = srv.db.prepare('SELECT created_at FROM orders WHERE ref = ?').get(ref);
    const [c] = (await list()).customers;
    assert.equal(c.order_count, 1);
    assert.equal(c.last_order_at, created_at);
  });

  test('CUS-B-02 two customers who joined in the same second are still newest (highest id) first', async () => {
    await register('asha');
    await register('ravi');
    srv.db.prepare("UPDATE customers SET created_at = '2026-12-07 06:30:00'").run();
    assert.deepEqual((await list()).customers.map((c) => c.username), ['ravi', 'asha']);
  });

  // ---- edge
  test('CUS-E-01 HTML and Unicode in names come back verbatim as JSON data', async () => {
    await register('x-1', '<img src=x onerror=alert(1)>');
    await register('asha', 'आशा कुलकर्णी 🎂');
    const res = await fetch(`${srv.base}/api/admin/customers`, { headers: ADMIN_AUTH });
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.deepEqual((await res.json()).customers.map((c) => c.name), ['आशा कुलकर्णी 🎂', '<img src=x onerror=alert(1)>']);
  });

  test('CUS-E-02 cancelled and completed orders still count (counts are all linked orders)', async () => {
    const asha = await register('asha');
    await order(asha);
    await order(asha);
    srv.db.prepare("UPDATE orders SET status = 'cancelled' WHERE id = 1").run();
    srv.db.prepare("UPDATE orders SET status = 'completed' WHERE id = 2").run();
    assert.equal((await list()).customers[0].order_count, 2);
  });

  test('CUS-E-03 a logged-out customer is still listed, and their later guest order does not count', async () => {
    const asha = await register('asha');
    await order(asha);
    assert.equal((await post('/api/account/logout', {}, { cookie: `cake_session=${asha}` })).status, 204);
    await order(null);
    const { customers } = await list();
    assert.equal(customers.length, 1);
    assert.equal(customers[0].order_count, 1);
  });

  test('CUS-E-04 HEAD without a login is refused too', async () => {
    const res = await fetch(`${srv.base}/api/admin/customers`, { method: 'HEAD' });
    assert.equal(res.status, 401);
  });
});

// ================================================================ page script (fake DOM)
const PAGE = read('views/admin-customers.html');

const PAGE_SCRIPT = (() => {
  const m = PAGE.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(m, 'module script not found');
  const imp = "import { el } from '/js/common.js';";
  assert.ok(m[1].includes(imp), 'admin-customers.html imports something unexpected');
  return m[1].replace(imp, '');
})();

class FakeEl {
  constructor(tag, id) {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.attrs = {};
    this.children = [];
    this.textContent = '';
    this.className = '';
    const classes = new Set();
    this.classList = {
      add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c),
    };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
  insertAdjacentHTML() { throw new Error('insertAdjacentHTML must not be used'); }
}

async function runPage(respond) {
  const els = { status: new FakeEl('p', 'status'), rows: new FakeEl('tbody', 'rows'), 'table-wrap': new FakeEl('div', 'table-wrap') };
  els.status.textContent = 'Loading customers…';
  els['table-wrap'].classList.add('hidden');
  const calls = [];
  const prevDoc = globalThis.document;
  globalThis.document = { getElementById: (id) => els[id] ?? null, createElement: (t) => new FakeEl(t) };
  try {
    const run = new Function('fetch', 'el', `'use strict'; return (async () => { ${PAGE_SCRIPT} })();`);
    await run(async (url, opts) => { calls.push({ url, opts }); return respond(url, opts); }, el);
  } finally {
    globalThis.document = prevDoc;
  }
  return {
    calls,
    status: els.status.textContent,
    tableShown: !els['table-wrap'].classList.contains('hidden'),
    rows: els.rows.children.map((tr) => tr.children.map((td) => td.textContent)),
    cells: els.rows.children.map((tr) => tr.children),
  };
}

const okJson = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const customer = (o) => ({ id: 1, username: 'asha', name: 'Asha K', created_at: '2026-12-05 06:00:00', order_count: 0, last_order_at: null, ...o });

/** Runs fn with the process time zone set to tz (Node re-reads TZ when it is assigned). */
async function inTimeZone(tz, fn) {
  const prev = process.env.TZ;
  process.env.TZ = tz;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
}

describe('CUS-UI customers page script (fake DOM)', () => {
  test('CUS-UI-P-01 two customers: one row each in API order, dates as local dates, table shown, count line', async () => {
    const page = await inTimeZone('Asia/Kolkata', () => runPage(() => okJson({
      locale: LOCALE,
      customers: [
        customer({ id: 2, username: 'ravi', name: 'Ravi S', created_at: '2026-12-06 10:00:00', order_count: 3, last_order_at: '2026-12-07 05:15:00' }),
        customer(),
      ],
    })));
    assert.deepEqual(page.calls.map((c) => c.url), ['/api/admin/customers']);
    assert.equal(page.calls[0].opts.cache, 'no-store');
    assert.deepEqual(page.rows, [
      ['Ravi S', 'ravi', '6 Dec 2026', '3', '7 Dec 2026'],
      ['Asha K', 'asha', '5 Dec 2026', '0', '—'],
    ]);
    assert.equal(page.cells[0][3].className, 'num');
    assert.equal(page.status, '2 customers');
    assert.equal(page.tableShown, true);
  });

  test('CUS-UI-P-02 no customers: the empty message and the table stays hidden', async () => {
    const page = await runPage(() => okJson({ customers: [], locale: LOCALE }));
    assert.equal(page.status, 'No customers have made an account yet.');
    assert.equal(page.tableShown, false);
    assert.deepEqual(page.rows, []);
  });

  for (const [label, respond] of [
    ['a network failure', () => { throw new TypeError('Failed to fetch'); }],
    ['a 401 answer', () => new Response('Login required.', { status: 401 })],
    ['a 500 answer', () => new Response('oops', { status: 500 })],
    ['a 200 answer that is not JSON', () => new Response('<html>', { status: 200 })],
    ['a 200 answer without a customers list', () => okJson({ locale: LOCALE })],
  ]) {
    test(`CUS-UI-N-01 ${label}: the error message, no table`, async () => {
      const page = await runPage(respond);
      assert.equal(page.status, 'Sorry, the customers could not be loaded. Please refresh the page.');
      assert.equal(page.tableShown, false);
      assert.deepEqual(page.rows, []);
    });
  }

  test('CUS-UI-B-01 exactly one customer: "1 customer" (singular)', async () => {
    const page = await runPage(() => okJson({ customers: [customer()], locale: LOCALE }));
    assert.equal(page.status, '1 customer');
    assert.equal(page.tableShown, true);
    assert.equal(page.rows.length, 1);
  });

  // The stored time is UTC; India is UTC+5:30, so 18:30 UTC is already the next day in the shop.
  for (const [stored, shown] of [
    ['2026-12-04 18:29:59', '4 Dec 2026'],
    ['2026-12-04 18:30:00', '5 Dec 2026'],
    ['2026-12-31 18:30:00', '1 Jan 2027'],
    ['2028-02-28 20:00:00', '29 Feb 2028'],
  ]) {
    test(`CUS-UI-B-02 in India, UTC ${stored} shows as ${shown}`, async () => {
      const page = await inTimeZone('Asia/Kolkata', () => runPage(() => okJson({
        customers: [customer({ created_at: stored, order_count: 1, last_order_at: stored })], locale: LOCALE,
      })));
      assert.deepEqual(page.rows[0].slice(2), [shown, '1', shown]);
    });
  }

  test('CUS-UI-E-01 a browser west of UTC shows the earlier local day', async () => {
    const page = await inTimeZone('America/Los_Angeles', () => runPage(() => okJson({
      customers: [customer({ created_at: '2026-12-05 03:00:00' })], locale: LOCALE,
    })));
    assert.equal(page.rows[0][2], '4 Dec 2026');
  });

  test('CUS-UI-E-02 names and usernames with HTML are shown as text, never parsed', async () => {
    const name = '<img src=x onerror=alert(1)>';
    const username = '<script>alert(1)</script>';
    const page = await runPage(() => okJson({ customers: [customer({ name, username })], locale: LOCALE }));
    assert.deepEqual(page.rows[0].slice(0, 2), [name, username]);
    assert.deepEqual(page.cells[0][0].children, []);
    assert.doesNotMatch(PAGE_SCRIPT, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
  });

  test('CUS-UI-E-03 Unicode names and an order count of 0 are shown as they are', async () => {
    const page = await runPage(() => okJson({ customers: [customer({ name: 'आशा कुलकर्णी 🎂', order_count: 0 })], locale: LOCALE }));
    assert.equal(page.rows[0][0], 'आशा कुलकर्णी 🎂');
    assert.equal(page.rows[0][3], '0');
  });
});

// ================================================================ page markup and nav
describe('CUS-NAV admin navigation', () => {
  const pages = [
    ['views/admin.html', '/admin'],
    ['views/admin-cakes.html', '/admin/cakes'],
    ['views/admin-customers.html', '/admin/customers'],
    ['views/admin-reviews.html', '/admin/reviews'],
  ];
  for (const [file, current] of pages) {
    test(`CUS-NAV-P-01 ${file}: Orders / Cakes / Customers / Reviews in that order, aria-current only on ${current}`, () => {
      const nav = read(file).match(/<nav class="admin-nav">([\s\S]*?)<\/nav>/)?.[1];
      assert.ok(nav, 'admin nav not found');
      const links = [...nav.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(([, attrs, text]) => ({
        href: attrs.match(/href="([^"]*)"/)?.[1], text, current: /aria-current="page"/.test(attrs),
      }));
      assert.deepEqual(links, [
        { href: '/admin', text: 'Orders', current: current === '/admin' },
        { href: '/admin/cakes', text: 'Cakes', current: current === '/admin/cakes' },
        { href: '/admin/customers', text: 'Customers', current: current === '/admin/customers' },
        { href: '/admin/reviews', text: 'Reviews', current: current === '/admin/reviews' },
      ]);
    });
  }

  test('CUS-NAV-P-02 every nav link opens its page with the login', async () => {
    const srv = await startServer();
    try {
      for (const [path, title] of [['/admin', 'Orders'], ['/admin/cakes', 'Manage cakes'], ['/admin/customers', 'Customers'], ['/admin/reviews', 'Reviews']]) {
        const res = await fetch(`${srv.base}${path}`, { headers: ADMIN_AUTH });
        assert.equal(res.status, 200, path);
        assert.match(await res.text(), new RegExp(`<title>[^<]*${title}</title>`), path);
      }
    } finally {
      await srv.close();
    }
  });

  test('CUS-UI-P-03 the page starts with "Loading", a hidden table and the five column headings', () => {
    assert.match(PAGE, /<p id="status">Loading customers…<\/p>/);
    assert.match(PAGE, /<div class="table-wrap hidden" id="table-wrap">/);
    const heads = [...PAGE.matchAll(/<th>([^<]*)<\/th>/g)].map((m) => m[1]);
    assert.deepEqual(heads, ['Name', 'Username', 'Joined', 'Orders', 'Last order']);
  });

  test('CUS-UI-E-04 the page text does not claim passwords are never stored (they are stored as a hash)', () => {
    // Regression for CUS-BUG-01: the intro said "Passwords are never stored or shown."
    assert.doesNotMatch(PAGE, /never stored/i);
    assert.match(PAGE, /Passwords are never shown/);
  });
});
