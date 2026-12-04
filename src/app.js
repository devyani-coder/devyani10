import express from 'express';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  CURRENCY,
  LOCALE,
  SIZES,
  DELIVERY_FEE_CENTS,
  MIN_LEAD_DAYS,
  MAX_LEAD_DAYS,
  MAX_MESSAGE_LENGTH,
  ORDER_STATUSES,
} from './config.js';
import { validateOrder, localDate } from './orders.js';
import { validateCake, withoutIgnorable, CAKE_LIMITS } from './cakes.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const adminPage = fileURLToPath(new URL('../views/admin.html', import.meta.url));
const adminCakesPage = fileURLToPath(new URL('../views/admin-cakes.html', import.meta.url));

function sameSecret(a, b) {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Builds the Express app.
 * @param {object} opts
 * @param {import('node:sqlite').DatabaseSync} opts.db
 * @param {string} [opts.adminPassword] - required to open /admin; if empty, /admin is disabled
 * @param {() => Date} [opts.now] - clock, overridable in tests
 */
export function createApp({ db, adminPassword, now = () => new Date() }) {
  const app = express();
  app.disable('x-powered-by');

  // Never let another website show these pages inside a frame (clickjacking defence).
  app.use((req, res, next) => {
    res.set('X-Frame-Options', 'DENY');
    res.set('Content-Security-Policy', "frame-ancestors 'none'");
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  const q = {
    cakes: db.prepare(
      'SELECT id, name, description, flavour, base_price_cents, image_url, recipe FROM cakes WHERE available = 1 ORDER BY id',
    ),
    cakeById: db.prepare('SELECT id, base_price_cents, available FROM cakes WHERE id = ?'),
    insertOrder: db.prepare(`
      INSERT INTO orders (ref, cake_id, size, message, needed_on, fulfilment, address,
                          customer_name, email, phone, notes, total_cents)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    orderByRef: db.prepare(`
      SELECT o.ref, c.name AS cake_name, o.size, o.message, o.needed_on, o.fulfilment,
             o.address, o.customer_name, o.total_cents, o.status, o.created_at
      FROM orders o JOIN cakes c ON c.id = o.cake_id
      WHERE o.ref = ?`),
    allOrders: db.prepare(`
      SELECT o.id, o.ref, c.name AS cake_name, o.size, o.message, o.needed_on, o.fulfilment,
             o.address, o.customer_name, o.email, o.phone, o.notes, o.total_cents, o.status,
             o.created_at
      FROM orders o JOIN cakes c ON c.id = o.cake_id
      ORDER BY o.needed_on ASC, o.id ASC`),
    setStatus: db.prepare('UPDATE orders SET status = ? WHERE id = ?'),
    allCakes: db.prepare(`
      SELECT c.id, c.name, c.description, c.flavour, c.base_price_cents, c.image_url, c.recipe, c.available,
             (SELECT COUNT(*) FROM orders o WHERE o.cake_id = c.id) AS order_count
      FROM cakes c ORDER BY c.id`),
    otherCakeNames: db.prepare('SELECT name FROM cakes WHERE id IS NOT ?'),
    insertCake: db.prepare(
      'INSERT INTO cakes (name, description, flavour, recipe, base_price_cents, available) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    updateCake: db.prepare(
      'UPDATE cakes SET name = ?, description = ?, flavour = ?, recipe = ?, base_price_cents = ?, available = ? WHERE id = ?',
    ),
  };

  // ---- Owner-only routes (HTTP Basic auth; any username, password = ADMIN_PASSWORD) ----
  function requireAdmin(req, res, next) {
    if (!adminPassword) {
      return res.status(503).type('text').send('Orders page is disabled. Set ADMIN_PASSWORD in .env.');
    }
    const [scheme, encoded] = (req.get('authorization') || '').split(' ');
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const password = decoded.slice(decoded.indexOf(':') + 1);
      if (sameSecret(password, adminPassword)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="Cake orders", charset="UTF-8"');
    res.status(401).type('text').send('Login required.');
  }

  app.get('/admin', requireAdmin, (req, res) => res.sendFile(adminPage));
  app.get('/admin/cakes', requireAdmin, (req, res) => res.sendFile(adminCakesPage));
  app.use('/api/admin', requireAdmin);

  // Browsers send Basic-auth credentials automatically, even on requests started by
  // other websites. Requiring a JSON body on changes means another site can't
  // submit them with a plain HTML form (cross-site JSON needs a CORS preflight, which we never allow).
  app.use('/api/admin', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !req.is('application/json')) {
      return res.status(415).json({ error: 'Send JSON.' });
    }
    next();
  });

  app.get('/api/admin/orders', (req, res) => {
    res.json({
      orders: q.allOrders.all(),
      statuses: ORDER_STATUSES,
      sizes: SIZES,
      currency: CURRENCY,
      locale: LOCALE,
    });
  });

  app.patch('/api/admin/orders/:id', (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status;
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid order id.' });
    if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
    const result = q.setStatus.run(status, id);
    if (result.changes === 0) return res.status(404).json({ error: 'Order not found.' });
    res.json({ ok: true });
  });

  // Cakes can't be deleted (old orders point at them); mark them unavailable instead.
  const cakeRow = (c) => ({ ...c, available: c.available === 1 });

  // Compared in JavaScript because SQLite's lower() only handles A–Z, so "CRÈME" ≠ "crème" there.
  const foldName = (s) => withoutIgnorable(s).trim().normalize('NFC').toLocaleLowerCase('en-IN');
  const nameTakenExcept = (excludeId) => (name) => {
    const wanted = foldName(name);
    return q.otherCakeNames.all(excludeId).some((row) => foldName(row.name) === wanted);
  };

  app.get('/api/admin/cakes', (req, res) => {
    res.json({ cakes: q.allCakes.all().map(cakeRow), limits: CAKE_LIMITS, currency: CURRENCY, locale: LOCALE });
  });

  app.post('/api/admin/cakes', (req, res) => {
    const result = validateCake(req.body, { nameTaken: nameTakenExcept(null) });
    if (result.errors) return res.status(400).json({ errors: result.errors });
    const c = result.cake;
    const { lastInsertRowid } = q.insertCake.run(c.name, c.description, c.flavour, c.recipe, c.basePriceCents, c.available ? 1 : 0);
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  app.put('/api/admin/cakes/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid cake id.' });
    const result = validateCake(req.body, { nameTaken: nameTakenExcept(id) });
    if (result.errors) return res.status(400).json({ errors: result.errors });
    const c = result.cake;
    const { changes } = q.updateCake.run(c.name, c.description, c.flavour, c.recipe, c.basePriceCents, c.available ? 1 : 0, id);
    if (changes === 0) return res.status(404).json({ error: 'Cake not found.' });
    res.json({ ok: true });
  });

  // ---- Public API ----
  app.get('/api/menu', (req, res) => {
    res.json({
      cakes: q.cakes.all(),
      sizes: SIZES,
      deliveryFeeCents: DELIVERY_FEE_CENTS,
      minLeadDays: MIN_LEAD_DAYS,
      maxLeadDays: MAX_LEAD_DAYS,
      maxMessageLength: MAX_MESSAGE_LENGTH,
      today: localDate(now()),
      currency: CURRENCY,
      locale: LOCALE,
    });
  });

  app.post('/api/orders', (req, res) => {
    const result = validateOrder(req.body, {
      findCake: (id) => q.cakeById.get(id),
      today: localDate(now()),
    });
    if (result.errors) return res.status(400).json({ errors: result.errors });

    const o = result.order;
    const ref = randomUUID();
    q.insertOrder.run(
      ref, o.cakeId, o.size, o.message, o.neededOn, o.fulfilment, o.address,
      o.customerName, o.email, o.phone, o.notes, o.totalCents,
    );
    res.status(201).json({ ref });
  });

  app.get('/api/orders/:ref', (req, res) => {
    const order = q.orderByRef.get(req.params.ref);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    res.json({ order, sizes: SIZES, currency: CURRENCY, locale: LOCALE });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // No folder redirects, and our own 404: Express's built-in redirect and 404 replace the
  // Content-Security-Policy header with "default-src 'none'", which drops frame-ancestors.
  app.use(express.static(publicDir, { redirect: false }));
  app.use((req, res) => res.status(404).type('text').send('Not found.'));

  // Bad JSON and other errors -> JSON response, no stack traces to the browser.
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong.' : 'Bad request.' });
  });

  return app;
}
