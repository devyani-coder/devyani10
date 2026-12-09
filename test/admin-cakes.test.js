import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { addDays } from '../src/orders.js';
import { CAKE_LIMITS } from '../src/cakes.js';
import { SIZES, MIN_LEAD_DAYS, ORDER_STATUSES, STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES, CUSTOM_CAKE, OCCASIONS, CURRENCY, LOCALE } from '../src/config.js';

const PASSWORD = 'test-secret';
// Local-time constructor so localDate(now()) is '2026-06-15' in every timezone.
const NOW = new Date(2026, 5, 15, 12, 0, 0);
const TODAY = '2026-06-15';

const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
const ADMIN_AUTH = { authorization: basic('owner', PASSWORD) };
const JSON_HEADERS = { 'content-type': 'application/json' };

// Seeded ids follow STARTER_CAKES order (1-based).
const RED_VELVET_ID = STARTER_CAKES.findIndex((c) => c.name === 'Red Velvet') + 1;
const CHOCOLATE_ID = 1;

// Every new database seeds the starter cakes, then the special-occasion cakes (ids continue).
// Starter cakes, specials, cupcakes and the "Design your own cake" item.
const SEEDED_CAKES = STARTER_CAKES.length + SPECIAL_CAKES.length + STARTER_CUPCAKES.length + 1;

const MSG_NAME_TAKEN = 'Another cake already has this name.';

const validCake = (overrides = {}) => ({
  name: 'Mango Delight',
  description: 'Mango sponge with fresh mango cream.',
  flavour: 'Mango',
  basePriceCents: 87500,
  available: true,
  ...overrides,
});

/** The body PUT needs to keep a seeded cake as it is, with some fields overridden. */
const starterCake = (id, overrides = {}) => {
  const c = STARTER_CAKES[id - 1];
  return validCake({
    name: c.name,
    description: c.description,
    flavour: c.flavour,
    basePriceCents: c.basePriceCents,
    available: true,
    ...overrides,
  });
};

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
async function startServer({ adminPassword = PASSWORD } = {}) {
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

const postOrder = (base, body) =>
  fetch(`${base}/api/orders`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });

const postCake = (base, body, headers = ADMIN_AUTH) =>
  fetch(`${base}/api/admin/cakes`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(body),
  });

const putCake = (base, id, body, headers = ADMIN_AUTH) =>
  fetch(`${base}/api/admin/cakes/${id}`, {
    method: 'PUT',
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(body),
  });

let srv;
beforeEach(async () => {
  srv = await startServer();
});
afterEach(async () => {
  await srv.close();
});

const cakeCount = () => srv.db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n;
const cakeRow = (id) =>
  srv.db
    .prepare('SELECT name, description, flavour, recipe, base_price_cents, available, image_url FROM cakes WHERE id = ?')
    .get(id);
const menuCakes = async () => (await (await fetch(`${srv.base}/api/menu`)).json()).cakes;
const adminCakes = async () =>
  (await (await fetch(`${srv.base}/api/admin/cakes`, { headers: ADMIN_AUTH })).json()).cakes;

describe('GET /admin/cakes', () => {
  test('returns 401 with a Basic challenge without credentials', async () => {
    const res = await fetch(`${srv.base}/admin/cakes`);
    assert.equal(res.status, 401);
    assert.match(res.headers.get('www-authenticate'), /^Basic realm="Cake orders"/);
  });

  test('serves the manage-cakes HTML page with credentials', async () => {
    const res = await fetch(`${srv.base}/admin/cakes`, { headers: ADMIN_AUTH });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(await res.text(), /<title>[^<]*Manage cakes<\/title>/);
  });

  test('the cakes page is not served as a static file', async () => {
    const res = await fetch(`${srv.base}/admin-cakes.html`);
    assert.equal(res.status, 404);
  });
});

describe('admin cakes authentication', () => {
  const requests = [
    ['GET', '/admin/cakes'],
    ['GET', '/ADMIN/cakes'],
    ['GET', '/Admin/Cakes'],
    ['GET', '/admin/cakes/'],
    ['GET', '/api/admin/cakes'],
    ['GET', '/API/admin/cakes'],
    ['GET', '/api/ADMIN/CAKES'],
    ['POST', '/api/admin/cakes'],
    ['POST', '/API/admin/cakes'],
    ['PUT', `/api/admin/cakes/${CHOCOLATE_ID}`],
    ['PUT', `/API/ADMIN/cakes/${CHOCOLATE_ID}`],
  ];
  for (const [method, path] of requests) {
    test(`${method} ${path} without credentials returns 401 and changes nothing`, async () => {
      const res = await fetch(`${srv.base}${path}`, {
        method,
        headers: JSON_HEADERS,
        body: method === 'GET' ? undefined : JSON.stringify(validCake()),
      });
      assert.equal(res.status, 401);
      assert.equal(await res.text(), 'Login required.');
      assert.equal(cakeCount(), SEEDED_CAKES);
      assert.equal(cakeRow(CHOCOLATE_ID).name, STARTER_CAKES[0].name);
    });
  }

  for (const [method, path] of [
    ['GET', '/ADMIN/cakes'],
    ['POST', '/API/admin/cakes'],
  ]) {
    test(`${method} ${path} with a wrong password returns 401`, async () => {
      const res = await fetch(`${srv.base}${path}`, {
        method,
        headers: { ...JSON_HEADERS, authorization: basic('owner', 'wrong') },
        body: method === 'GET' ? undefined : JSON.stringify(validCake()),
      });
      assert.equal(res.status, 401);
      assert.equal(cakeCount(), SEEDED_CAKES);
    });
  }

  test('upper-case paths work with credentials', async () => {
    const page = await fetch(`${srv.base}/ADMIN/cakes`, { headers: ADMIN_AUTH });
    assert.equal(page.status, 200);
    const api = await fetch(`${srv.base}/API/admin/cakes`, { headers: ADMIN_AUTH });
    assert.equal(api.status, 200);
  });

  test('returns 503 for the new routes when admin is disabled', async () => {
    await srv.close();
    srv = await startServer({ adminPassword: '' });
    const { base } = srv;
    const page = await fetch(`${base}/admin/cakes`, { headers: { authorization: basic('owner', '') } });
    const api = await fetch(`${base}/api/admin/cakes`, { headers: { authorization: basic('owner', '') } });
    assert.deepEqual([page.status, api.status], [503, 503]);
  });
});

describe('GET /api/admin/cakes', () => {
  test('lists every starter, special, cupcake and the design-your-own item with available/vegan as booleans, occasion, category and limits/currency/locale', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes`, { headers: ADMIN_AUTH });
    assert.equal(res.status, 200);
    const body = await res.json();
    const cupStart = STARTER_CAKES.length + SPECIAL_CAKES.length + 1;
    assert.deepEqual(
      body.cakes.map((c) => [c.id, c.name, c.description, c.flavour, c.base_price_cents, c.available, c.order_count, c.occasion, c.category, c.vegan]),
      [
        ...STARTER_CAKES.map((c, i) => [i + 1, c.name, c.description, c.flavour, c.basePriceCents, true, 0, null, 'cake', false]),
        ...SPECIAL_CAKES.map((c, i) => [STARTER_CAKES.length + i + 1, c.name, c.description, c.flavour, c.basePriceCents, true, 0, c.occasion, 'cake', false]),
        ...STARTER_CUPCAKES.map((c, i) => [cupStart + i, c.name, c.description, c.flavour, c.basePriceCents, true, 0, null, 'cupcake', c.vegan]),
        [SEEDED_CAKES, CUSTOM_CAKE.name, CUSTOM_CAKE.description, CUSTOM_CAKE.flavour, CUSTOM_CAKE.basePriceCents, true, 0, null, 'custom', false],
      ],
    );
    assert.deepEqual(body.occasions, OCCASIONS.map(({ key, name, emoji }) => ({ key, name, emoji })));
    assert.deepEqual(body.limits, CAKE_LIMITS);
    assert.equal(body.currency, CURRENCY);
    assert.equal(body.locale, LOCALE);
  });

  test('includes unavailable cakes with available: false', async () => {
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id = ?').run(RED_VELVET_ID);
    const cakes = await adminCakes();
    assert.equal(cakes.length, SEEDED_CAKES);
    const redVelvet = cakes.find((c) => c.id === RED_VELVET_ID);
    assert.equal(redVelvet.available, false);
    assert.equal(cakes.find((c) => c.id === CHOCOLATE_ID).available, true);
  });

  test('counts orders per cake, including cancelled ones', async () => {
    await postOrder(srv.base, validOrder({ cakeId: CHOCOLATE_ID }));
    await postOrder(srv.base, validOrder({ cakeId: CHOCOLATE_ID }));
    await postOrder(srv.base, validOrder({ cakeId: RED_VELVET_ID }));
    srv.db.prepare("UPDATE orders SET status = 'cancelled' WHERE cake_id = ?").run(RED_VELVET_ID);
    const cakes = await adminCakes();
    const counts = Object.fromEntries(cakes.map((c) => [c.id, c.order_count]));
    assert.equal(counts[CHOCOLATE_ID], 2);
    assert.equal(counts[RED_VELVET_ID], 1);
    assert.equal(counts[2], 0);
  });
});

describe('POST /api/admin/cakes', () => {
  test('creates a cake and returns 201 with the new id', async () => {
    const res = await postCake(srv.base, validCake({ name: '  Mango Delight  ' }));
    assert.equal(res.status, 201);
    const { id } = await res.json();
    assert.equal(id, SEEDED_CAKES + 1);
    assert.deepEqual(
      { ...cakeRow(id) },
      {
        name: 'Mango Delight',
        description: 'Mango sponge with fresh mango cream.',
        flavour: 'Mango',
        recipe: '',
        base_price_cents: 87500,
        available: 1,
        image_url: null,
      },
    );
  });

  test('stores available: false as 0 and lists it as false', async () => {
    const { id } = await (await postCake(srv.base, validCake({ available: false }))).json();
    assert.equal(cakeRow(id).available, 0);
    const listed = (await adminCakes()).find((c) => c.id === id);
    assert.equal(listed.available, false);
    assert.equal(listed.order_count, 0);
  });

  test('returns 400 with field errors and saves nothing for invalid input', async () => {
    const res = await postCake(srv.base, validCake({ name: '', basePriceCents: '850' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), {
      errors: { name: 'Please enter a name.', basePriceCents: 'Please enter a price between ₹1 and ₹1,00,000.' },
    });
    assert.equal(cakeCount(), SEEDED_CAKES);
  });

  const duplicates = ['Red Velvet', 'red velvet', 'RED VELVET', '  rEd VeLvEt  '];
  for (const name of duplicates) {
    test(`rejects duplicate name "${name}" of a seeded cake`, async () => {
      const res = await postCake(srv.base, validCake({ name }));
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { errors: { name: MSG_NAME_TAKEN } });
      assert.equal(cakeCount(), SEEDED_CAKES);
    });
  }

  test('rejects a duplicate of an unavailable cake', async () => {
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id = ?').run(RED_VELVET_ID);
    const res = await postCake(srv.base, validCake({ name: 'red velvet' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { name: MSG_NAME_TAKEN } });
  });

  test('rejects a duplicate of a cake added earlier through the API', async () => {
    await postCake(srv.base, validCake());
    const res = await postCake(srv.base, validCake({ name: 'MANGO DELIGHT' }));
    assert.equal(res.status, 400);
    assert.equal(cakeCount(), SEEDED_CAKES + 1);
  });

  // Regression: SQLite's lower() only folds A–Z, so names are compared in JavaScript instead.
  test('rejects a duplicate non-ASCII name in a different case', async () => {
    await postCake(srv.base, validCake({ name: 'Crème Brûlée' }));
    const res = await postCake(srv.base, validCake({ name: 'CRÈME BRÛLÉE' }));
    assert.equal(res.status, 400);
    assert.equal(cakeCount(), SEEDED_CAKES + 1);
  });

  test('accepts a name that only contains a seeded name', async () => {
    const res = await postCake(srv.base, validCake({ name: 'Red Velvet Deluxe' }));
    assert.equal(res.status, 201);
  });

  test('ignores a client-sent id and order_count', async () => {
    const res = await postCake(srv.base, validCake({ id: CHOCOLATE_ID, order_count: 99 }));
    const { id } = await res.json();
    assert.equal(id, SEEDED_CAKES + 1);
    assert.equal(cakeRow(CHOCOLATE_ID).name, STARTER_CAKES[0].name);
  });

  test('malformed JSON returns 400 JSON and saves nothing', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, ...ADMIN_AUTH },
      body: '{"name": ',
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Bad request.' });
    assert.equal(cakeCount(), SEEDED_CAKES);
  });

  test('accepts application/json with a charset parameter', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', ...ADMIN_AUTH },
      body: JSON.stringify(validCake()),
    });
    assert.equal(res.status, 201);
  });
});

describe('PUT /api/admin/cakes/:id', () => {
  test('updates every field and returns { ok: true }', async () => {
    const body = validCake({
      name: 'Dark Chocolate',
      recipe: ['Ingredients: dark chocolate.', '1. Melt.'].join('\n'),
      basePriceCents: CAKE_LIMITS.maxPriceCents,
      available: false,
    });
    const res = await putCake(srv.base, CHOCOLATE_ID, body);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.deepEqual(
      { ...cakeRow(CHOCOLATE_ID) },
      {
        name: 'Dark Chocolate',
        description: body.description,
        flavour: body.flavour,
        recipe: body.recipe,
        base_price_cents: CAKE_LIMITS.maxPriceCents,
        available: 0,
        // The seeded photo is not part of the form, so PUT keeps it.
        image_url: STARTER_CAKES[0].imageUrl,
      },
    );
  });

  test('does not touch other cakes', async () => {
    await putCake(srv.base, CHOCOLATE_ID, validCake());
    assert.equal(cakeRow(2).name, STARTER_CAKES[1].name);
    assert.equal(cakeCount(), SEEDED_CAKES);
  });

  test('keeps an existing image_url (it is not part of the form)', async () => {
    srv.db.prepare("UPDATE cakes SET image_url = '/images/choc.jpg' WHERE id = ?").run(CHOCOLATE_ID);
    await putCake(srv.base, CHOCOLATE_ID, starterCake(CHOCOLATE_ID, { basePriceCents: 90000 }));
    assert.equal(cakeRow(CHOCOLATE_ID).image_url, '/images/choc.jpg');
  });

  test('allows saving a cake with its own current name', async () => {
    const res = await putCake(srv.base, RED_VELVET_ID, starterCake(RED_VELVET_ID, { basePriceCents: 99900 }));
    assert.equal(res.status, 200);
    assert.equal(cakeRow(RED_VELVET_ID).base_price_cents, 99900);
  });

  test('allows changing only the case of its own name', async () => {
    const res = await putCake(srv.base, RED_VELVET_ID, starterCake(RED_VELVET_ID, { name: 'RED VELVET' }));
    assert.equal(res.status, 200);
    assert.equal(cakeRow(RED_VELVET_ID).name, 'RED VELVET');
  });

  test("rejects renaming to another cake's name (any case) and leaves it unchanged", async () => {
    const res = await putCake(srv.base, CHOCOLATE_ID, starterCake(CHOCOLATE_ID, { name: 'red velvet' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { name: MSG_NAME_TAKEN } });
    assert.equal(cakeRow(CHOCOLATE_ID).name, STARTER_CAKES[0].name);
  });

  test('returns 400 with field errors and leaves the cake unchanged', async () => {
    const res = await putCake(srv.base, CHOCOLATE_ID, validCake({ available: 'yes', flavour: '' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), {
      errors: { flavour: 'Please enter a flavour.', available: 'Please choose whether the cake is available.' },
    });
    assert.deepEqual(
      [cakeRow(CHOCOLATE_ID).name, cakeRow(CHOCOLATE_ID).available],
      [STARTER_CAKES[0].name, 1],
    );
  });

  test('returns 404 for an unknown id and creates nothing', async () => {
    const res = await putCake(srv.base, 9999, validCake());
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Cake not found.' });
    assert.equal(cakeCount(), SEEDED_CAKES);
  });

  for (const id of ['abc', '1.5', 'NaN']) {
    test(`returns 400 "Invalid cake id." for id "${id}"`, async () => {
      const res = await putCake(srv.base, id, validCake());
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { error: 'Invalid cake id.' });
      assert.equal(cakeCount(), SEEDED_CAKES);
    });
  }
});

describe('admin API requires a JSON content type for changes', () => {
  const cakeForm = new URLSearchParams({
    name: 'Form Cake',
    description: 'Sent by a cross-site form.',
    flavour: 'Vanilla',
    basePriceCents: '1000',
    available: 'true',
  }).toString();

  const bodies = [
    ['form-encoded', 'application/x-www-form-urlencoded', cakeForm],
    ['text/plain', 'text/plain', JSON.stringify(validCake())],
    ['multipart', 'multipart/form-data; boundary=x', '--x\r\nContent-Disposition: form-data; name="a"\r\n\r\nb\r\n--x--'],
  ];

  for (const [label, contentType, body] of bodies) {
    test(`POST /api/admin/cakes with ${label} returns 415 and saves nothing`, async () => {
      const res = await fetch(`${srv.base}/api/admin/cakes`, {
        method: 'POST',
        headers: { 'content-type': contentType, ...ADMIN_AUTH },
        body,
      });
      assert.equal(res.status, 415);
      assert.deepEqual(await res.json(), { error: 'Send JSON.' });
      assert.equal(cakeCount(), SEEDED_CAKES);
    });

    test(`PUT /api/admin/cakes/:id with ${label} returns 415 and changes nothing`, async () => {
      const res = await fetch(`${srv.base}/api/admin/cakes/${CHOCOLATE_ID}`, {
        method: 'PUT',
        headers: { 'content-type': contentType, ...ADMIN_AUTH },
        body,
      });
      assert.equal(res.status, 415);
      assert.deepEqual(await res.json(), { error: 'Send JSON.' });
      assert.equal(cakeRow(CHOCOLATE_ID).name, STARTER_CAKES[0].name);
    });
  }

  test('POST with no content type returns 415', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes`, {
      method: 'POST',
      headers: ADMIN_AUTH,
      body: new Uint8Array(Buffer.from(JSON.stringify(validCake()))),
    });
    assert.equal(res.status, 415);
    assert.equal(cakeCount(), SEEDED_CAKES);
  });

  test('the 415 check runs after auth: a form post without credentials gets 401', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: cakeForm,
    });
    assert.equal(res.status, 401);
  });

  describe('PATCH /api/admin/orders/:id', () => {
    let orderId;
    beforeEach(async () => {
      const { ref } = await (await postOrder(srv.base, validOrder())).json();
      orderId = srv.db.prepare('SELECT id FROM orders WHERE ref = ?').get(ref).id;
    });
    const statusOf = (id) => srv.db.prepare('SELECT status FROM orders WHERE id = ?').get(id).status;

    for (const [label, contentType, body] of [
      ['form-encoded', 'application/x-www-form-urlencoded', 'status=cancelled'],
      ['text/plain', 'text/plain', JSON.stringify({ status: 'cancelled' })],
    ]) {
      test(`with ${label} returns 415 and leaves the status unchanged`, async () => {
        const res = await fetch(`${srv.base}/api/admin/orders/${orderId}`, {
          method: 'PATCH',
          headers: { 'content-type': contentType, ...ADMIN_AUTH },
          body,
        });
        assert.equal(res.status, 415);
        assert.deepEqual(await res.json(), { error: 'Send JSON.' });
        assert.equal(statusOf(orderId), 'new');
      });
    }

    test('with JSON still works', async () => {
      const res = await fetch(`${srv.base}/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { ...JSON_HEADERS, ...ADMIN_AUTH },
        body: JSON.stringify({ status: ORDER_STATUSES[1] }),
      });
      assert.equal(res.status, 200);
      assert.equal(statusOf(orderId), ORDER_STATUSES[1]);
    });
  });

  test('GET requests need no content type', async () => {
    const res = await fetch(`${srv.base}/api/admin/cakes`, { headers: ADMIN_AUTH });
    assert.equal(res.status, 200);
  });
});

describe('cake changes and the shop', () => {
  test('a cake marked unavailable disappears from the menu but stays in the admin list', async () => {
    await putCake(srv.base, RED_VELVET_ID, starterCake(RED_VELVET_ID, { available: false }));
    const menu = await menuCakes();
    assert.equal(menu.length, STARTER_CAKES.length - 1);
    assert.equal(menu.some((c) => c.id === RED_VELVET_ID), false);
    assert.equal((await adminCakes()).length, SEEDED_CAKES);
  });

  test('new orders for an unavailable cake get a cakeId error', async () => {
    await putCake(srv.base, RED_VELVET_ID, starterCake(RED_VELVET_ID, { available: false }));
    const res = await postOrder(srv.base, validOrder({ cakeId: RED_VELVET_ID }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { cakeId: 'Please choose a cake from the menu.' } });
    assert.equal(srv.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
  });

  test('existing orders for a cake marked unavailable can still be looked up', async () => {
    const { ref } = await (await postOrder(srv.base, validOrder({ cakeId: RED_VELVET_ID }))).json();
    await putCake(srv.base, RED_VELVET_ID, starterCake(RED_VELVET_ID, { available: false }));
    const res = await fetch(`${srv.base}/api/orders/${ref}`);
    assert.equal(res.status, 200);
    const { order } = await res.json();
    assert.equal(order.cake_name, 'Red Velvet');
    const admin = await (await fetch(`${srv.base}/api/admin/orders`, { headers: ADMIN_AUTH })).json();
    assert.deepEqual(admin.orders.map((o) => o.ref), [ref]);
  });

  test('showing a hidden cake again puts it back on the menu and allows orders', async () => {
    await putCake(srv.base, RED_VELVET_ID, starterCake(RED_VELVET_ID, { available: false }));
    await putCake(srv.base, RED_VELVET_ID, starterCake(RED_VELVET_ID, { available: true }));
    assert.equal((await menuCakes()).some((c) => c.id === RED_VELVET_ID), true);
    const res = await postOrder(srv.base, validOrder({ cakeId: RED_VELVET_ID }));
    assert.equal(res.status, 201);
  });

  test('a price change applies to new orders but not existing ones', async () => {
    const oldBase = STARTER_CAKES[0].basePriceCents;
    const newBase = oldBase + 12300;
    const before = await (await postOrder(srv.base, validOrder({ cakeId: CHOCOLATE_ID }))).json();
    const putRes = await putCake(srv.base, CHOCOLATE_ID, starterCake(CHOCOLATE_ID, { basePriceCents: newBase }));
    assert.equal(putRes.status, 200);
    const after = await (await postOrder(srv.base, validOrder({ cakeId: CHOCOLATE_ID }))).json();

    const totalOf = async (ref) => (await (await fetch(`${srv.base}/api/orders/${ref}`)).json()).order.total_cents;
    assert.equal(await totalOf(before.ref), oldBase + SIZES['8in'].extraCents);
    assert.equal(await totalOf(after.ref), newBase + SIZES['8in'].extraCents);
    assert.equal((await menuCakes()).find((c) => c.id === CHOCOLATE_ID).base_price_cents, newBase);
  });

  test('a renamed cake shows its new name on past orders', async () => {
    const { ref } = await (await postOrder(srv.base, validOrder({ cakeId: CHOCOLATE_ID }))).json();
    await putCake(srv.base, CHOCOLATE_ID, starterCake(CHOCOLATE_ID, { name: 'Double Chocolate' }));
    const { order } = await (await fetch(`${srv.base}/api/orders/${ref}`)).json();
    assert.equal(order.cake_name, 'Double Chocolate');
  });

  test('a newly added available cake appears on the menu and can be ordered at its price', async () => {
    const { id } = await (await postCake(srv.base, validCake({ basePriceCents: 87500 }))).json();
    const listed = (await menuCakes()).find((c) => c.id === id);
    assert.deepEqual(
      { name: listed.name, base_price_cents: listed.base_price_cents },
      { name: 'Mango Delight', base_price_cents: 87500 },
    );
    const res = await postOrder(srv.base, validOrder({ cakeId: id, size: '6in' }));
    assert.equal(res.status, 201);
    const { ref } = await res.json();
    const { order } = await (await fetch(`${srv.base}/api/orders/${ref}`)).json();
    assert.equal(order.total_cents, 87500 + SIZES['6in'].extraCents);
    assert.equal((await adminCakes()).find((c) => c.id === id).order_count, 1);
  });

  test('a newly added unavailable cake is not on the menu and cannot be ordered', async () => {
    const { id } = await (await postCake(srv.base, validCake({ available: false }))).json();
    assert.equal((await menuCakes()).some((c) => c.id === id), false);
    const res = await postOrder(srv.base, validOrder({ cakeId: id }));
    assert.equal(res.status, 400);
  });
});
