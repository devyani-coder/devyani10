// Extra HTTP edge cases for src/app.js (test cycle 2026-12-04).
// Case IDs (API-*, ADM-*, CAK-*) match docs/test-reports/2026-12-04-cake-shop.md.
// Every test gets its own in-memory database and a random port; nothing touches data/cakes.db.
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES, SIZES, DELIVERY_FEE_CENTS, MAX_MESSAGE_LENGTH } from '../src/config.js';

const PASSWORD = 'edge-test-secret';
// Local-time constructor so localDate(now()) is '2026-12-04' in every timezone.
const NOW = new Date(2026, 11, 4, 12, 0, 0);

const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
const ADMIN_AUTH = { authorization: basic('owner', PASSWORD) };
const JSON_HEADERS = { 'content-type': 'application/json' };
const RED_VELVET_ID = STARTER_CAKES.findIndex((c) => c.name === 'Red Velvet') + 1;
const LEMON_ID = STARTER_CAKES.findIndex((c) => c.name === 'Lemon Drizzle') + 1;

const validOrder = (overrides = {}) => ({
  cakeId: 1,
  size: '6in',
  message: '',
  neededOn: '2026-12-06',
  fulfilment: 'pickup',
  customerName: 'Asha',
  email: 'asha@example.com',
  phone: '+91 98765-43210',
  notes: '',
  ...overrides,
});

const validCake = (overrides = {}) => ({
  name: 'Mango Delight',
  description: 'Mango sponge with fresh mango cream.',
  flavour: 'Mango',
  basePriceCents: 87500,
  available: true,
  ...overrides,
});

async function startServer({ adminPassword = PASSWORD, now = NOW } = {}) {
  const db = openDb(':memory:');
  const app = createApp({ db, adminPassword, now: () => now });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
  return { db, port, base: `http://127.0.0.1:${port}`, close };
}

/** Raw request so odd paths (../, %2e) reach the server exactly as written. */
function rawRequest(port, method, path, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const postOrder = (base, body) =>
  fetch(`${base}/api/orders`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
const postCake = (base, body, headers = {}) =>
  fetch(`${base}/api/admin/cakes`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...ADMIN_AUTH, ...headers },
    body: JSON.stringify(body),
  });

let srv;
beforeEach(async () => {
  srv = await startServer();
});
afterEach(async () => {
  await srv.close();
});

const orderCount = () => srv.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
// Every new database seeds the starter cakes, then the special-occasion cakes (ids continue).
const SEEDED_CAKES = STARTER_CAKES.length + SPECIAL_CAKES.length + STARTER_CUPCAKES.length + 1; // + cupcakes + "Design your own cake"
const cakeCount = () => srv.db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n;
const statusOf = (id) => srv.db.prepare('SELECT status FROM orders WHERE id = ?').get(id).status;
async function placeOrder(overrides) {
  const res = await postOrder(srv.base, validOrder(overrides));
  assert.equal(res.status, 201);
  const { ref } = await res.json();
  return { ref, id: srv.db.prepare('SELECT id FROM orders WHERE ref = ?').get(ref).id };
}

// ---------------------------------------------------------------- orders: dates with the fixed clock
describe('ORD-B-04 POST /api/orders with the clock at 2026-12-04 12:00', () => {
  test('/api/menu reports today as 2026-12-04', async () => {
    assert.equal((await (await fetch(`${srv.base}/api/menu`)).json()).today, '2026-12-04');
  });
  for (const [neededOn, status] of [
    ['2026-12-05', 400],
    ['2026-12-06', 201],
    ['2027-03-04', 201],
    ['2027-03-05', 400],
  ]) {
    test(`${neededOn} -> ${status}`, async () => {
      const res = await postOrder(srv.base, validOrder({ neededOn }));
      assert.equal(res.status, status);
      assert.equal(orderCount(), status === 201 ? 1 : 0);
    });
  }
});

describe('ORD-B-05 the shop day changes exactly at local midnight', () => {
  test('at 23:59:59 on 4 Dec, 6 Dec is still allowed', async () => {
    await srv.close();
    srv = await startServer({ now: new Date(2026, 11, 4, 23, 59, 59) });
    assert.equal((await postOrder(srv.base, validOrder({ neededOn: '2026-12-06' }))).status, 201);
  });
  test('at 00:00:00 on 5 Dec, 6 Dec is too soon and 7 Dec is the earliest', async () => {
    await srv.close();
    srv = await startServer({ now: new Date(2026, 11, 5, 0, 0, 0) });
    const res = await postOrder(srv.base, validOrder({ neededOn: '2026-12-06' }));
    assert.equal(res.status, 400);
    assert.match((await res.json()).errors.neededOn, /The earliest date is 2026-12-07\./);
  });
});

// ---------------------------------------------------------------- orders: bodies
describe('API-N-03 top-level JSON that is not an object', () => {
  for (const body of ['"hello"', 'null', '42', 'true']) {
    test(`${body} returns 400 Bad request and saves nothing`, async () => {
      const res = await fetch(`${srv.base}/api/orders`, { method: 'POST', headers: JSON_HEADERS, body });
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { error: 'Bad request.' });
      assert.equal(orderCount(), 0);
    });
  }
  test('an empty JSON array gets the normal field errors', async () => {
    const res = await fetch(`${srv.base}/api/orders`, { method: 'POST', headers: JSON_HEADERS, body: '[]' });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).errors.cakeId, 'Please choose a cake from the menu.');
  });
});

describe('ORD-N-03 (HTTP) cakeId of the wrong type', () => {
  // Regression (BUG-01): these used to create orders for cake 1 and cake 3.
  for (const [label, cakeId] of [
    ['true', true],
    ['[3]', [3]],
  ]) {
    test(`cakeId ${label} is rejected and nothing is saved`, async () => {
      const res = await postOrder(srv.base, validOrder({ cakeId }));
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { errors: { cakeId: 'Please choose a cake from the menu.' } });
      assert.equal(orderCount(), 0);
    });
  }
});

describe('API-B-01 the 10kb body limit', () => {
  const LIMIT = 10 * 1024;
  const bodyOfSize = (bytes) => {
    const base = JSON.stringify(validOrder({ notes: '' }));
    const body = JSON.stringify(validOrder({ notes: 'a'.repeat(bytes - Buffer.byteLength(base)) }));
    assert.equal(Buffer.byteLength(body), bytes);
    return body;
  };
  test('exactly 10240 bytes is parsed (then rejected only for the long notes)', async () => {
    const res = await fetch(`${srv.base}/api/orders`, { method: 'POST', headers: JSON_HEADERS, body: bodyOfSize(LIMIT) });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { notes: 'Notes can be at most 500 characters.' } });
  });
  test('10241 bytes returns 413', async () => {
    const res = await fetch(`${srv.base}/api/orders`, { method: 'POST', headers: JSON_HEADERS, body: bodyOfSize(LIMIT + 1) });
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { error: 'Bad request.' });
  });
});

describe('API-E-04 a maximal valid order in Hindi script fits under the body limit', () => {
  test('every text field at its limit in Devanagari is accepted and stored exactly', async () => {
    const order = validOrder({
      fulfilment: 'delivery',
      size: '10in',
      message: 'क'.repeat(MAX_MESSAGE_LENGTH),
      address: 'प'.repeat(300),
      customerName: 'आ'.repeat(100),
      email: `${'a'.repeat(200 - '@example.com'.length)}@example.com`,
      phone: '+91 (98765) 43210 00',
      notes: 'न'.repeat(500),
    });
    const { ref } = await placeOrder(order);
    const row = srv.db.prepare('SELECT message, address, customer_name, notes, total_cents FROM orders WHERE ref = ?').get(ref);
    assert.deepEqual(
      { ...row },
      {
        message: order.message,
        address: order.address,
        customer_name: order.customerName,
        notes: order.notes,
        total_cents: STARTER_CAKES[0].basePriceCents + SIZES['10in'].extraCents + DELIVERY_FEE_CENTS,
      },
    );
  });
});

describe('API-E-01 XSS strings are stored and returned verbatim as JSON', () => {
  test('order message and notes', async () => {
    const message = '<script>alert(1)</script>';
    const notes = '<img src=x onerror=alert(1)> & "quotes"';
    const { ref } = await placeOrder({ message, notes });
    const res = await fetch(`${srv.base}/api/orders/${ref}`);
    assert.match(res.headers.get('content-type'), /^application\/json/);
    assert.equal((await res.json()).order.message, message);
    const admin = await (await fetch(`${srv.base}/api/admin/orders`, { headers: ADMIN_AUTH })).json();
    assert.equal(admin.orders[0].notes, notes);
  });
  test('cake name on the menu', async () => {
    const name = '<b onmouseover=alert(1)>Bold</b>';
    assert.equal((await postCake(srv.base, validCake({ name }))).status, 201);
    const menu = await (await fetch(`${srv.base}/api/menu`)).json();
    assert.equal(menu.cakes.at(-1).name, name);
  });
});

describe('API-E-08 control characters', () => {
  test('a NUL character inside the name round-trips unchanged (no 500)', async () => {
    const { ref } = await placeOrder({ customerName: 'A\u0000B' });
    const { order } = await (await fetch(`${srv.base}/api/orders/${ref}`)).json();
    assert.equal(order.customer_name, 'A\u0000B');
  });
});

describe('API-E-03 concurrent orders', () => {
  test('10 orders sent at once are all saved with distinct refs', async () => {
    const responses = await Promise.all(Array.from({ length: 10 }, () => postOrder(srv.base, validOrder())));
    assert.deepEqual(responses.map((r) => r.status), Array(10).fill(201));
    const refs = await Promise.all(responses.map(async (r) => (await r.json()).ref));
    assert.equal(new Set(refs).size, 10);
    assert.equal(orderCount(), 10);
  });
});

describe('API-E-07 every cake hidden', () => {
  test('the menu is empty and no order can be placed', async () => {
    srv.db.prepare('UPDATE cakes SET available = 0').run();
    const menu = await (await fetch(`${srv.base}/api/menu`)).json();
    assert.deepEqual(menu.cakes, []);
    assert.equal((await postOrder(srv.base, validOrder())).status, 400);
  });
});

// ---------------------------------------------------------------- order lookups
describe('API-E-02 order lookups with bad refs', () => {
  let ref;
  beforeEach(async () => {
    ({ ref } = await placeOrder());
  });

  const variants = [
    ['upper-case ref', (r) => r.toUpperCase()],
    ['ref with a trailing space', (r) => `${r}%20`],
    ['first 8 characters only', (r) => r.slice(0, 8)],
    ['ref without dashes', (r) => r.replaceAll('-', '')],
    ['SQL injection', () => encodeURIComponent("' OR '1'='1")],
    ['LIKE wildcard', () => '%25'],
    ['very long ref', () => 'a'.repeat(4000)],
  ];
  for (const [label, make] of variants) {
    test(`${label} returns 404 JSON`, async () => {
      const res = await fetch(`${srv.base}/api/orders/${make(ref)}`);
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), { error: 'Order not found.' });
    });
  }

  test('broken percent-encoding returns 400 JSON', async () => {
    const res = await rawRequest(srv.port, 'GET', '/api/orders/%E0%A4%A');
    assert.equal(res.status, 400);
    assert.deepEqual(JSON.parse(res.text), { error: 'Bad request.' });
  });

  test('API-N-04 GET /api/orders without a ref does not list orders', async () => {
    const res = await fetch(`${srv.base}/api/orders`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Not found.' });
  });
});

// ---------------------------------------------------------------- static files
describe('API-E-06 path tricks never serve server files or admin pages', () => {
  const paths = [
    '/../views/admin.html',
    '/..%2fviews%2fadmin.html',
    '/%2e%2e/views/admin.html',
    '/js/..%2f..%2fsrc%2fconfig.js',
    '/%2e%2e/.env',
    '/views/admin.html',
    '/src/config.js',
    '/.env',
    '/package.json',
  ];
  for (const path of paths) {
    test(`${path} is refused`, async () => {
      const res = await rawRequest(srv.port, 'GET', path);
      assert.ok([400, 403, 404].includes(res.status), `status ${res.status}`);
      assert.doesNotMatch(res.text, /Cake Shop – Orders|STARTER_CAKES|ADMIN_PASSWORD|"name": "cake-orders"/);
    });
  }

  test('API-E-05 the 404 page does not reflect a raw <script> tag', async () => {
    const res = await rawRequest(srv.port, 'GET', '/%3Cscript%3Ealert(1)%3C/script%3E');
    assert.equal(res.status, 404);
    assert.doesNotMatch(res.text, /<script>/i);
  });
});

// ---------------------------------------------------------------- admin auth tricks
describe('ADM auth header tricks', () => {
  test('ADM-P-05 a non-ASCII admin password works (UTF-8 Basic credentials)', async () => {
    await srv.close();
    srv = await startServer({ adminPassword: 'पासवर्ड-pässwörd-🎂' });
    const ok = await fetch(`${srv.base}/api/admin/orders`, { headers: { authorization: basic('owner', 'पासवर्ड-pässwörd-🎂') } });
    assert.equal(ok.status, 200);
    const latin1 = `Basic ${Buffer.from('owner:pässwörd', 'latin1').toString('base64')}`;
    const bad = await fetch(`${srv.base}/api/admin/orders`, { headers: { authorization: latin1 } });
    assert.equal(bad.status, 401);
  });

  for (const [label, authorization] of [
    ['ADM-N-02 a trailing newline after the password', basic('owner', `${PASSWORD}\n`)],
    ['ADM-N-02 a leading space before the password', basic('owner', ` ${PASSWORD}`)],
    ['ADM-N-02 the password in upper case', basic('owner', PASSWORD.toUpperCase())],
    ['ADM-E-02 a username containing a colon (splits at the first colon)', basic('own:er', PASSWORD)],
    ['ADM-N-02 base64 that is not valid', 'Basic !!!!'],
    ['ADM-N-02 two spaces after Basic', `Basic  ${Buffer.from(`owner:${PASSWORD}`).toString('base64')}`],
  ]) {
    test(`${label} is rejected`, async () => {
      const res = await fetch(`${srv.base}/api/admin/orders`, { headers: { authorization } });
      assert.equal(res.status, 401);
    });
  }

  test('ADM-E-02 an empty username with the right password is accepted', async () => {
    const res = await fetch(`${srv.base}/api/admin/orders`, { headers: { authorization: basic('', PASSWORD) } });
    assert.equal(res.status, 200);
  });

  test('ADM-N-09 a cross-site preflight gets no CORS permission', async () => {
    const res = await rawRequest(srv.port, 'OPTIONS', '/api/admin/cakes', {
      origin: 'https://evil.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    assert.equal(res.headers['access-control-allow-credentials'], undefined);
    assert.notEqual(res.status, 204);
  });

  test('ADM-N-09 an authorised GET with an Origin header gets no CORS headers', async () => {
    const res = await fetch(`${srv.base}/api/admin/orders`, { headers: { ...ADMIN_AUTH, origin: 'https://evil.example' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });

  test(
    'ADM-E-04 admin pages tell browsers not to show them inside another site\'s frame',
    // Regression: BUG-04 (pages could be framed by another site).
    async () => {
      for (const path of ['/admin', '/admin/cakes', '/', '/order.html']) {
        const res = await fetch(`${srv.base}${path}`, { headers: ADMIN_AUTH });
        // Both headers, not either one (the old check passed if only one was sent).
        assert.equal(res.headers.get('x-frame-options'), 'DENY', `${path} X-Frame-Options`);
        assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'", `${path} CSP`);
      }
    },
  );
});

// ---------------------------------------------------------------- admin content-type tricks
describe('ADM content-type tricks', () => {
  test('ADM-P-06 PATCH with application/json; charset=utf-8 works', async () => {
    const { id } = await placeOrder();
    const res = await fetch(`${srv.base}/api/admin/orders/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json; charset=utf-8', ...ADMIN_AUTH },
      body: JSON.stringify({ status: 'confirmed' }),
    });
    assert.equal(res.status, 200);
    assert.equal(statusOf(id), 'confirmed');
  });

  test('ADM-P-07 an upper-case Application/JSON content type is accepted', async () => {
    const res = await postCake(srv.base, validCake(), { 'content-type': 'Application/JSON' });
    assert.equal(res.status, 201);
  });

  for (const contentType of ['application/vnd.api+json', 'text/plain; x=application/json', 'application/jsonp']) {
    test(`ADM-N-05 POST with "${contentType}" returns 415 and saves nothing`, async () => {
      const res = await postCake(srv.base, validCake(), { 'content-type': contentType });
      assert.equal(res.status, 415);
      assert.deepEqual(await res.json(), { error: 'Send JSON.' });
      assert.equal(cakeCount(), SEEDED_CAKES);
    });
  }

  test('ADM-N-06 PATCH with no body and no content type returns 415', async () => {
    const { id } = await placeOrder();
    const res = await fetch(`${srv.base}/api/admin/orders/${id}`, { method: 'PATCH', headers: ADMIN_AUTH });
    assert.equal(res.status, 415);
    assert.equal(statusOf(id), 'new');
  });

  test('ADM-N-07 DELETE on a cake never deletes it', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes/1`, { method: 'DELETE', headers: ADMIN_AUTH });
    assert.ok(res.status >= 400, `status ${res.status}`);
    assert.equal(cakeCount(), SEEDED_CAKES);
  });
});

// ---------------------------------------------------------------- admin ids and ordering
describe('ADM-B-01 odd order ids on PATCH', () => {
  let id;
  beforeEach(async () => {
    ({ id } = await placeOrder());
  });
  for (const bad of ['-1', '0', '1e300', '9007199254740993']) {
    test(`id ${bad} -> 404 and the real order is unchanged`, async () => {
      const res = await fetch(`${srv.base}/api/admin/orders/${bad}`, {
        method: 'PATCH',
        headers: { ...JSON_HEADERS, ...ADMIN_AUTH },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      assert.equal(res.status, 404);
      assert.equal(statusOf(id), 'new');
    });
  }
  test('id Infinity -> 400 Invalid order id.', async () => {
    const res = await fetch(`${srv.base}/api/admin/orders/Infinity`, {
      method: 'PATCH',
      headers: { ...JSON_HEADERS, ...ADMIN_AUTH },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Invalid order id.' });
  });
  test('PUT /api/admin/cakes/1e300 -> 404 and nothing created', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes/1e300`, {
      method: 'PUT',
      headers: { ...JSON_HEADERS, ...ADMIN_AUTH },
      body: JSON.stringify(validCake()),
    });
    assert.equal(res.status, 404);
    assert.equal(cakeCount(), SEEDED_CAKES);
  });
});

describe('ADM-E-03 orders on the same date', () => {
  test('are listed in the order they were placed, after earlier dates', async () => {
    await placeOrder({ customerName: 'First', neededOn: '2026-12-10' });
    await placeOrder({ customerName: 'Second', neededOn: '2026-12-10' });
    await placeOrder({ customerName: 'Earliest', neededOn: '2026-12-06' });
    const { orders } = await (await fetch(`${srv.base}/api/admin/orders`, { headers: ADMIN_AUTH })).json();
    assert.deepEqual(orders.map((o) => o.customer_name), ['Earliest', 'First', 'Second']);
  });
});

// ---------------------------------------------------------------- cake names
describe('CAK edge cases over HTTP', () => {
  test('CAK-E-02 a decomposed (NFD) spelling of an existing name is a duplicate', async () => {
    assert.equal((await postCake(srv.base, validCake({ name: 'Crème Brûlée' }))).status, 201);
    const res = await postCake(srv.base, validCake({ name: 'Crème Brûlée' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { name: 'Another cake already has this name.' } });
  });

  test('CAK-E-03 non-breaking spaces around a name are trimmed before the duplicate check', async () => {
    const res = await postCake(srv.base, validCake({ name: '\u00A0Red Velvet\u00A0' }));
    assert.equal(res.status, 400);
    assert.equal(cakeCount(), SEEDED_CAKES);
  });

  test('CAK-E-04 a double space inside a name is a different name (rule only ignores case)', async () => {
    const res = await postCake(srv.base, validCake({ name: 'Red  Velvet' }));
    assert.equal(res.status, 201);
  });

  test(
    'CAK-E-05 a name made only of invisible characters is treated as empty',
    // Regression: BUG-03 (zero-width characters survived trim()).
    async () => {
      const res = await postCake(srv.base, validCake({ name: '\u200B\u200B' }));
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { errors: { name: 'Please enter a name.' } });
    },
  );

  test('CAK-E-05b a hidden zero-width character does not get past the duplicate-name check', async () => {
    const res = await postCake(srv.base, validCake({ name: 'Red Velvet\u200B' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { name: 'Another cake already has this name.' } });
  });

  test('CAK-E-05c zero-width spaces are removed before saving; a joiner is kept (BUG-12)', async () => {
    const res = await postCake(srv.base, validCake({ name: 'Mango\u200D Delight\uFEFF\u200B' }));
    assert.equal(res.status, 201);
    const { id } = await res.json();
    assert.equal(srv.db.prepare('SELECT name FROM cakes WHERE id = ?').get(id).name, 'Mango\u200D Delight');
  });

  test('CAK-E-05d a saved name with a direction mark still blocks the same name typed without it (BUG-10)', async () => {
    srv.db.prepare('UPDATE cakes SET name = ? WHERE id = ?').run('Lemon Drizzle\u200F', LEMON_ID);
    const res = await postCake(srv.base, validCake({ name: 'lemon drizzle' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { name: 'Another cake already has this name.' } });
  });

  test('CAK-E-06 two identical names sent at the same time create only one cake', async () => {
    const results = await Promise.all([postCake(srv.base, validCake()), postCake(srv.base, validCake({ name: 'MANGO DELIGHT' }))]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
    assert.equal(cakeCount(), SEEDED_CAKES + 1);
  });

  test("CAK-E-07 a hidden cake cannot be renamed to another hidden cake's name", async () => {
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id IN (?, ?)').run(RED_VELVET_ID, LEMON_ID);
    const c = STARTER_CAKES[LEMON_ID - 1];
    const res = await fetch(`${srv.base}/api/admin/cakes/${LEMON_ID}`, {
      method: 'PUT',
      headers: { ...JSON_HEADERS, ...ADMIN_AUTH },
      body: JSON.stringify({ name: 'red velvet', description: c.description, flavour: c.flavour, basePriceCents: c.basePriceCents, available: false }),
    });
    assert.equal(res.status, 400);
    assert.equal(srv.db.prepare('SELECT name FROM cakes WHERE id = ?').get(LEMON_ID).name, c.name);
  });

  test('CAK-E-08 a "__proto__" key in the body does not supply missing fields', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, ...ADMIN_AUTH },
      body: '{"__proto__":{"available":true},"name":"Proto","description":"d","flavour":"f","basePriceCents":100}',
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { available: 'Please choose whether the cake is available.' } });
    assert.equal(cakeCount(), SEEDED_CAKES);
  });
});

// ---------------------------------------------------------------- fix verification 2026-12-04: BUG-03 over HTTP
describe('Fix verification (BUG-03): invisible characters over POST and PUT', () => {
  const putCake = (id, body) =>
    fetch(`${srv.base}/api/admin/cakes/${id}`, {
      method: 'PUT',
      headers: { ...JSON_HEADERS, ...ADMIN_AUTH },
      body: JSON.stringify(body),
    });
  const lemon = (overrides = {}) => {
    const c = STARTER_CAKES[LEMON_ID - 1];
    return { name: c.name, description: c.description, flavour: c.flavour, basePriceCents: c.basePriceCents, available: true, ...overrides };
  };
  const nameOf = (id) => srv.db.prepare('SELECT name FROM cakes WHERE id = ?').get(id).name;

  test('CAK-E-11c POST "Red Velvet" with a soft hyphen is a duplicate (regression: BUG-09)', async () => {
    const res = await postCake(srv.base, validCake({ name: 'Red\u00AD Velvet' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { name: 'Another cake already has this name.' } });
    assert.equal(cakeCount(), SEEDED_CAKES);
  });

  test('CAK-E-12 PUT renaming a cake to "Red Velvet" plus a zero-width space is a duplicate', async () => {
    const res = await putCake(LEMON_ID, lemon({ name: 'red velvet\u200B' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { name: 'Another cake already has this name.' } });
    assert.equal(nameOf(LEMON_ID), STARTER_CAKES[LEMON_ID - 1].name);
  });

  test('CAK-E-12b PUT with a name of only invisible characters is rejected and nothing changes', async () => {
    const res = await putCake(LEMON_ID, lemon({ name: '\u200B\uFEFF\u00AD' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { name: 'Please enter a name.' } });
    assert.equal(nameOf(LEMON_ID), STARTER_CAKES[LEMON_ID - 1].name);
  });

  test('CAK-E-12c PUT keeping its own name plus hidden characters is allowed and saves the clean name', async () => {
    const res = await putCake(LEMON_ID, lemon({ name: '\u2060Lemon Drizzle\u200B', flavour: 'Lemon\uFEFF' }));
    assert.equal(res.status, 200);
    const row = srv.db.prepare('SELECT name, flavour FROM cakes WHERE id = ?').get(LEMON_ID);
    assert.deepEqual({ ...row }, { name: 'Lemon Drizzle', flavour: 'Lemon' });
  });

  test('CAK-E-12d PUT with a 60-character name plus zero-width characters saves 60 characters', async () => {
    const name = `\u200B${'L'.repeat(60)}\u2060`;
    assert.equal((await putCake(LEMON_ID, lemon({ name }))).status, 200);
    assert.equal(nameOf(LEMON_ID), 'L'.repeat(60));
  });
});

// ---------------------------------------------------------------- fix verification 2026-12-04: BUG-04 frame headers
describe('Fix verification (BUG-04): frame headers on every kind of response', () => {
  function assertNoFraming(res, label) {
    const get = (h) => (typeof res.headers.get === 'function' ? res.headers.get(h) : res.headers[h]);
    assert.equal(get('x-frame-options'), 'DENY', `${label}: X-Frame-Options`);
    assert.equal(get('content-security-policy'), "frame-ancestors 'none'", `${label}: CSP`);
  }

  for (const path of ['/', '/index.html', '/order.html', '/confirmation.html', '/styles.css', '/js/order.js', '/js/common.js']) {
    test(`HDR-P-01 static file ${path} (200)`, async () => {
      const res = await fetch(`${srv.base}${path}`);
      assert.equal(res.status, 200);
      assertNoFraming(res, path);
    });
  }

  for (const path of ['/nope.html', '/images/missing.png', '/admin.html']) {
    test(`HDR-N-01 unknown page ${path} (404) (regression: BUG-08)`, async () => {
      const res = await fetch(`${srv.base}${path}`);
      assert.equal(res.status, 404);
      assertNoFraming(res, path);
    });
  }

  test('HDR-N-02 a folder name without a slash, /js (regression: BUG-08)', async () => {
    const res = await fetch(`${srv.base}/js`, { redirect: 'manual' });
    assert.ok([301, 404].includes(res.status), `status ${res.status}`);
    assertNoFraming(res, '/js');
  });

  test('HDR-N-03 broken URL encoding /% (regression: BUG-08)', async () => {
    const res = await rawRequest(srv.port, 'GET', '/%');
    assert.ok(res.status === 400 || res.status === 404, `status ${res.status}`);
    assertNoFraming(res, '/%');
  });

  for (const path of ['/admin', '/admin/cakes', '/api/admin/orders']) {
    test(`HDR-N-04 ${path} without a login (401)`, async () => {
      const res = await fetch(`${srv.base}${path}`);
      assert.equal(res.status, 401);
      assertNoFraming(res, path);
    });

    test(`HDR-N-05 ${path} with admin turned off (503)`, async () => {
      await srv.close();
      srv = await startServer({ adminPassword: '' });
      const res = await fetch(`${srv.base}${path}`);
      assert.equal(res.status, 503);
      assertNoFraming(res, path);
    });
  }

  test('HDR-N-06 admin change sent as a form (415)', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes`, {
      method: 'POST',
      headers: { ...ADMIN_AUTH, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'name=x',
    });
    assert.equal(res.status, 415);
    assertNoFraming(res, '415');
  });

  test('HDR-N-07 order with field errors (400 JSON)', async () => {
    const res = await postOrder(srv.base, validOrder({ phone: '-------' }));
    assert.equal(res.status, 400);
    assertNoFraming(res, '400 field errors');
  });

  test('HDR-N-08 broken JSON (400 from the error handler)', async () => {
    const res = await fetch(`${srv.base}/api/orders`, { method: 'POST', headers: JSON_HEADERS, body: '{"cakeId":' });
    assert.equal(res.status, 400);
    assertNoFraming(res, '400 bad JSON');
  });

  test('HDR-N-09 body over 10 KB (413)', async () => {
    const res = await fetch(`${srv.base}/api/orders`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ notes: 'a'.repeat(11 * 1024) }),
    });
    assert.equal(res.status, 413);
    assertNoFraming(res, '413');
  });

  test('HDR-N-10 unknown API route (404 JSON)', async () => {
    const res = await fetch(`${srv.base}/api/nope`);
    assert.equal(res.status, 404);
    assertNoFraming(res, '/api/nope');
  });

  test('HDR-N-11 server error (500 JSON)', async (t) => {
    t.mock.method(console, 'error', () => {});
    srv.db.close();
    const res = await fetch(`${srv.base}/api/menu`);
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'Something went wrong.' });
    assertNoFraming(res, '500');
  });

  for (const [path, status] of [['/', 200], ['/api/menu', 200], ['/nope.html', 404], ['/admin', 401]]) {
    test(`HDR-E-01 HEAD ${path} (${status})`, async () => {
      const res = await fetch(`${srv.base}${path}`, { method: 'HEAD' });
      assert.equal(res.status, status);
      assertNoFraming(res, `HEAD ${path}`);
    });
  }

  test('HDR-E-02 an unsupported method on a page (PUT /)', async () => {
    const res = await fetch(`${srv.base}/`, { method: 'PUT' });
    assert.equal(res.status, 404);
    assertNoFraming(res, 'PUT /');
  });
});
