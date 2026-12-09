import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { addDays } from '../src/orders.js';
import {
  SIZES,
  ALL_SIZES,
  DELIVERY_FEE_CENTS,
  MIN_LEAD_DAYS,
  MAX_LEAD_DAYS,
  MAX_MESSAGE_LENGTH,
  ORDER_STATUSES,
  STARTER_CAKES,
  CURRENCY,
  LOCALE,
} from '../src/config.js';

const PASSWORD = 'test-secret';
// Local-time constructor so localDate(now()) is '2026-06-15' in every timezone.
const NOW = new Date(2026, 5, 15, 12, 0, 0);
const TODAY = '2026-06-15';

const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
const ADMIN_AUTH = { authorization: basic('owner', PASSWORD) };
const JSON_HEADERS = { 'content-type': 'application/json' };

const validOrder = (overrides = {}) => ({
  cakeId: 1,
  size: '8in',
  message: 'Happy Birthday',
  neededOn: addDays(TODAY, MIN_LEAD_DAYS),
  fulfilment: 'pickup',
  customerName: 'Ada Lovelace',
  email: 'ada@example.com',
  phone: '555-123-4567',
  notes: '',
  ...overrides,
});

/** Starts a fresh app (own in-memory DB) on a random port. */
async function startServer(opts = {}) {
  // Not a default parameter: an explicit `adminPassword: undefined` must stay undefined.
  const adminPassword = Object.hasOwn(opts, 'adminPassword') ? opts.adminPassword : PASSWORD;
  const db = openDb(':memory:');
  const app = createApp({ db, adminPassword, now: () => NOW });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
  return { db, base, close };
}

function postOrder(base, body) {
  return fetch(`${base}/api/orders`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
}

function patchStatus(base, id, body, headers = ADMIN_AUTH) {
  return fetch(`${base}/api/admin/orders/${id}`, {
    method: 'PATCH',
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(body),
  });
}

let srv;
beforeEach(async () => {
  srv = await startServer();
});
afterEach(async () => {
  await srv.close();
});

describe('GET /api/menu', () => {
  test('returns all available starter cakes and shop settings', async () => {
    const res = await fetch(`${srv.base}/api/menu`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(
      body.cakes.map((c) => [c.name, c.base_price_cents]),
      STARTER_CAKES.map((c) => [c.name, c.basePriceCents]),
    );
    assert.deepEqual(
      {
        sizes: body.sizes,
        deliveryFeeCents: body.deliveryFeeCents,
        minLeadDays: body.minLeadDays,
        maxLeadDays: body.maxLeadDays,
        maxMessageLength: body.maxMessageLength,
        today: body.today,
        currency: body.currency,
        locale: body.locale,
      },
      {
        sizes: SIZES,
        deliveryFeeCents: DELIVERY_FEE_CENTS,
        minLeadDays: MIN_LEAD_DAYS,
        maxLeadDays: MAX_LEAD_DAYS,
        maxMessageLength: MAX_MESSAGE_LENGTH,
        today: TODAY,
        currency: CURRENCY,
        locale: LOCALE,
      },
    );
  });

  test('does not expose the internal "available" flag', async () => {
    const body = await (await fetch(`${srv.base}/api/menu`)).json();
    assert.equal(Object.hasOwn(body.cakes[0], 'available'), false);
  });

  test('omits cakes marked unavailable', async () => {
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id = 2').run();
    const body = await (await fetch(`${srv.base}/api/menu`)).json();
    assert.equal(body.cakes.length, STARTER_CAKES.length - 1);
    assert.equal(body.cakes.some((c) => c.id === 2), false);
  });
});

describe('POST /api/orders', () => {
  test('creates an order and returns 201 with a UUID ref', async () => {
    const res = await postOrder(srv.base, validOrder());
    assert.equal(res.status, 201);
    const { ref } = await res.json();
    assert.match(ref, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test('stores the server-computed total, ignoring any client total', async () => {
    const res = await postOrder(
      srv.base,
      validOrder({ size: '10in', fulfilment: 'delivery', address: '1 Cake Lane', totalCents: 1 }),
    );
    const { ref } = await res.json();
    const row = srv.db.prepare('SELECT total_cents, status FROM orders WHERE ref = ?').get(ref);
    assert.equal(row.total_cents, STARTER_CAKES[0].basePriceCents + SIZES['10in'].extraCents + DELIVERY_FEE_CENTS);
    assert.equal(row.status, 'new');
  });

  test('two orders get different refs', async () => {
    const a = await (await postOrder(srv.base, validOrder())).json();
    const b = await (await postOrder(srv.base, validOrder())).json();
    assert.notEqual(a.ref, b.ref);
  });

  test('returns 400 with field errors and saves nothing for invalid input', async () => {
    const res = await postOrder(srv.base, validOrder({ size: 'huge', email: 'nope' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), {
      errors: { size: 'Please choose a size.', email: 'Please enter a valid email address.' },
    });
    assert.equal(srv.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
  });

  test('uses the injected clock: a date MIN_LEAD_DAYS - 1 after "now" is rejected', async () => {
    const res = await postOrder(srv.base, validOrder({ neededOn: addDays(TODAY, MIN_LEAD_DAYS - 1) }));
    assert.equal(res.status, 400);
    const { errors } = await res.json();
    assert.match(errors.neededOn, new RegExp(addDays(TODAY, MIN_LEAD_DAYS)));
  });

  test('rejects an order for an unavailable cake', async () => {
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id = 1').run();
    const res = await postOrder(srv.base, validOrder({ cakeId: 1 }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { cakeId: 'Please choose a cake from the menu.' } });
  });

  test('malformed JSON returns a 400 JSON error without a stack trace', async () => {
    const res = await fetch(`${srv.base}/api/orders`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: '{"cakeId": 1,',
    });
    assert.equal(res.status, 400);
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await res.json(), { error: 'Bad request.' });
  });

  test('a body over the 10kb limit returns 413 JSON', async () => {
    const res = await postOrder(srv.base, validOrder({ notes: 'a'.repeat(11 * 1024) }));
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { error: 'Bad request.' });
  });

  test('a non-JSON body is treated as empty and fails validation', async () => {
    const res = await fetch(`${srv.base}/api/orders`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'hello',
    });
    assert.equal(res.status, 400);
    const { errors } = await res.json();
    assert.equal(errors.cakeId, 'Please choose a cake from the menu.');
  });
});

describe('GET /api/orders/:ref', () => {
  test('returns the order by ref without private contact details', async () => {
    const { ref } = await (
      await postOrder(srv.base, validOrder({ fulfilment: 'delivery', address: '1 Cake Lane' }))
    ).json();
    const res = await fetch(`${srv.base}/api/orders/${ref}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.order.ref, ref);
    assert.equal(body.order.cake_name, STARTER_CAKES[0].name);
    assert.equal(body.order.needed_on, addDays(TODAY, MIN_LEAD_DAYS));
    assert.equal(body.order.address, '1 Cake Lane');
    assert.equal(body.order.status, 'new');
    assert.equal(body.order.total_cents, STARTER_CAKES[0].basePriceCents + SIZES['8in'].extraCents + DELIVERY_FEE_CENTS);
    assert.equal(Object.hasOwn(body.order, 'email'), false);
    assert.equal(Object.hasOwn(body.order, 'phone'), false);
    assert.equal(Object.hasOwn(body.order, 'id'), false);
    assert.deepEqual(body.sizes, ALL_SIZES); // cake sizes and cupcake boxes (2026-12-09), so any order's size has a label
  });

  test('returns 404 JSON for an unknown ref', async () => {
    const res = await fetch(`${srv.base}/api/orders/00000000-0000-4000-8000-000000000000`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Order not found.' });
  });

  test('cannot look an order up by its numeric id', async () => {
    await postOrder(srv.base, validOrder());
    const res = await fetch(`${srv.base}/api/orders/1`);
    assert.equal(res.status, 404);
  });
});

describe('unknown API routes', () => {
  test('return 404 JSON', async () => {
    const res = await fetch(`${srv.base}/api/nope`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Not found.' });
  });
});

describe('admin authentication', () => {
  const protectedPaths = [
    '/admin',
    '/admin/',
    '/ADMIN',
    '/Admin',
    '/api/admin/orders',
    '/API/admin/orders',
    '/api/ADMIN/orders',
    '/api/admin/ORDERS',
  ];

  for (const path of protectedPaths) {
    test(`${path} without credentials returns 401 with a Basic challenge`, async () => {
      const res = await fetch(`${srv.base}${path}`);
      assert.equal(res.status, 401);
      assert.match(res.headers.get('www-authenticate'), /^Basic realm="Cake orders"/);
      assert.equal(await res.text(), 'Login required.');
    });
  }

  for (const path of ['/ADMIN', '/API/admin/orders']) {
    test(`${path} with a wrong password returns 401`, async () => {
      const res = await fetch(`${srv.base}${path}`, { headers: { authorization: basic('owner', 'wrong') } });
      assert.equal(res.status, 401);
    });
  }

  const badHeaders = [
    ['a wrong password', basic('owner', 'wrong')],
    ['an empty password', basic('owner', '')],
    ['the password as username', basic(PASSWORD, '')],
    ['a password prefix', basic('owner', PASSWORD.slice(0, -1))],
    ['a non-Basic scheme', `Bearer ${PASSWORD}`],
    ['Basic with no credentials', 'Basic'],
  ];
  for (const [label, authorization] of badHeaders) {
    test(`rejects ${label}`, async () => {
      const res = await fetch(`${srv.base}/api/admin/orders`, { headers: { authorization } });
      assert.equal(res.status, 401);
    });
  }

  test('the right password with any username opens /admin', async () => {
    const res = await fetch(`${srv.base}/admin`, { headers: { authorization: basic('anyone', PASSWORD) } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    // Strengthened 2026-12-04: make sure it is the orders page, not some other HTML.
    assert.match(await res.text(), /<title>[^<]*Orders<\/title>/);
  });

  test('the right password opens /api/admin/orders and lists orders with contact details', async () => {
    const { ref } = await (await postOrder(srv.base, validOrder())).json();
    const res = await fetch(`${srv.base}/api/admin/orders`, { headers: ADMIN_AUTH });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.orders.length, 1);
    assert.equal(body.orders[0].ref, ref);
    assert.equal(body.orders[0].email, 'ada@example.com');
    assert.equal(body.orders[0].phone, '555-123-4567');
    assert.deepEqual(body.statuses, ORDER_STATUSES);
  });

  test('lists orders sorted by needed-on date', async () => {
    await postOrder(srv.base, validOrder({ customerName: 'Later', neededOn: addDays(TODAY, MIN_LEAD_DAYS + 5) }));
    await postOrder(srv.base, validOrder({ customerName: 'Sooner', neededOn: addDays(TODAY, MIN_LEAD_DAYS) }));
    const body = await (await fetch(`${srv.base}/api/admin/orders`, { headers: ADMIN_AUTH })).json();
    assert.deepEqual(body.orders.map((o) => o.customer_name), ['Sooner', 'Later']);
  });

  test('a password containing a colon is accepted', async () => {
    await srv.close();
    srv = await startServer({ adminPassword: 'pa:ss' });
    const res = await fetch(`${srv.base}/api/admin/orders`, { headers: { authorization: basic('owner', 'pa:ss') } });
    assert.equal(res.status, 200);
  });

  const encodedPaths = ['/%61dmin', '/admin%2F', '/api/%61dmin/orders', '/api//admin/orders', '/api/admin%2Forders'];
  for (const path of encodedPaths) {
    test(`${path} (encoded/odd path) never serves admin content without credentials`, async () => {
      const res = await fetch(`${srv.base}${path}`);
      assert.ok([401, 404].includes(res.status), `unexpected status ${res.status}`);
    });
  }

  test('the admin page is not served as a static file', async () => {
    const res = await fetch(`${srv.base}/admin.html`);
    assert.equal(res.status, 404);
  });
});

describe('admin disabled (no adminPassword)', () => {
  const cases = [
    ['unset', undefined],
    ['empty string', ''],
  ];
  for (const [label, adminPassword] of cases) {
    for (const path of ['/admin', '/api/admin/orders', '/API/ADMIN/orders']) {
      test(`${path} returns 503 when the password is ${label}`, async () => {
        await srv.close();
        srv = await startServer({ adminPassword });
        const res = await fetch(`${srv.base}${path}`, { headers: { authorization: basic('owner', '') } });
        assert.equal(res.status, 503);
        assert.match(await res.text(), /disabled/);
      });
    }
  }
});

describe('PATCH /api/admin/orders/:id', () => {
  let orderId;
  beforeEach(async () => {
    const { ref } = await (await postOrder(srv.base, validOrder())).json();
    orderId = srv.db.prepare('SELECT id FROM orders WHERE ref = ?').get(ref).id;
  });

  const statusOf = (id) => srv.db.prepare('SELECT status FROM orders WHERE id = ?').get(id).status;

  for (const status of ORDER_STATUSES) {
    test(`sets status to "${status}"`, async () => {
      const res = await patchStatus(srv.base, orderId, { status });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true });
      assert.equal(statusOf(orderId), status);
    });
  }

  const badStatuses = [
    ['an unknown status', { status: 'shipped' }],
    ['wrong case', { status: 'CONFIRMED' }],
    ['a missing status', {}],
    ['a non-string status', { status: 1 }],
  ];
  for (const [label, body] of badStatuses) {
    test(`returns 400 and leaves the order unchanged for ${label}`, async () => {
      const res = await patchStatus(srv.base, orderId, body);
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { error: 'Invalid status.' });
      assert.equal(statusOf(orderId), 'new');
    });
  }

  test('returns 404 for an unknown id', async () => {
    const res = await patchStatus(srv.base, 9999, { status: 'confirmed' });
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Order not found.' });
  });

  test('returns 400 for a non-numeric id', async () => {
    const res = await patchStatus(srv.base, 'abc', { status: 'confirmed' });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Invalid order id.' });
  });

  test('requires admin auth and leaves the order unchanged without it', async () => {
    const res = await patchStatus(srv.base, orderId, { status: 'cancelled' }, {});
    assert.equal(res.status, 401);
    assert.equal(statusOf(orderId), 'new');
  });

  test('PATCH via an upper-case path still requires auth', async () => {
    const res = await fetch(`${srv.base}/API/ADMIN/orders/${orderId}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(res.status, 401);
    assert.equal(statusOf(orderId), 'new');
  });
});
