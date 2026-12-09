import express from 'express';
import { randomUUID, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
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
  LOGIN_DAYS,
  MAX_LOGIN_ATTEMPTS,
  LOCKOUT_MINUTES,
  SPECIAL_WINDOW_DAYS,
  OCCASIONS,
  SHOP_INFO,
  CUPCAKE_SIZES,
  ALL_SIZES,
  DESIGN_OPTIONS,
  ALLERGENS,
  ALLERGEN_NOTE,
} from './config.js';
import { upcomingOccasions } from './occasions.js';
import { validateOrder, localDate } from './orders.js';
import { validateCake, withoutIgnorable, CAKE_LIMITS } from './cakes.js';
import { validateRegistration, validateLogin, hashPassword, checkPassword, CUSTOMER_LIMITS } from './customers.js';
import { validateReview, REVIEW_LIMITS, REVIEW_STATUSES } from './reviews.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const adminPage = fileURLToPath(new URL('../views/admin.html', import.meta.url));
const adminCakesPage = fileURLToPath(new URL('../views/admin-cakes.html', import.meta.url));
const adminCustomersPage = fileURLToPath(new URL('../views/admin-customers.html', import.meta.url));
const adminReviewsPage = fileURLToPath(new URL('../views/admin-reviews.html', import.meta.url));

const SESSION_COOKIE = 'cake_session';
const DAY_MS = 86_400_000;
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
// Checked when a username doesn't exist, so a wrong username takes as long as a wrong password.
const DUMMY_HASH = hashPassword('not-a-real-password-1');

function readCookie(req, name) {
  for (const part of (req.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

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
  app.set('trust proxy', 1); // Render's proxy says whether the visit was https (for the Secure cookie flag)

  // Never let another website show these pages inside a frame (clickjacking defence).
  app.use((req, res, next) => {
    res.set('X-Frame-Options', 'DENY');
    res.set('Content-Security-Policy', "frame-ancestors 'none'");
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  // Allergens are stored as 'gluten,milk' ('' = none of them, NULL = not set yet) and sent as a list (or null).
  const withAllergens = (c) => ({ ...c, allergens: c.allergens == null ? null : c.allergens.split(',').filter(Boolean) });

  const q = {
    cakes: db.prepare(
      "SELECT id, name, description, flavour, base_price_cents, image_url, recipe, vegan, allergens FROM cakes WHERE available = 1 AND occasion IS NULL AND category = 'cake' ORDER BY id",
    ),
    cupcakes: db.prepare(
      "SELECT id, name, description, flavour, base_price_cents, image_url, recipe, vegan, allergens FROM cakes WHERE available = 1 AND occasion IS NULL AND category = 'cupcake' ORDER BY id",
    ),
    customCake: db.prepare(
      "SELECT id, name, description, flavour, base_price_cents, image_url FROM cakes WHERE available = 1 AND category = 'custom' ORDER BY id LIMIT 1",
    ),
    specials: db.prepare(
      'SELECT id, name, description, flavour, base_price_cents, image_url, recipe, occasion, vegan, allergens FROM cakes WHERE available = 1 AND occasion IS NOT NULL ORDER BY id',
    ),
    cakeById: db.prepare('SELECT id, base_price_cents, available, occasion, category FROM cakes WHERE id = ?'),
    cakeKind: db.prepare('SELECT category, vegan, occasion, allergens FROM cakes WHERE id = ?'),
    insertOrder: db.prepare(`
      INSERT INTO orders (ref, cake_id, size, message, needed_on, fulfilment, address,
                          customer_name, email, phone, notes, total_cents, customer_id, design)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    orderByRef: db.prepare(`
      SELECT o.ref, c.name AS cake_name, o.size, o.message, o.needed_on, o.fulfilment,
             o.address, o.customer_name, o.total_cents, o.status, o.created_at, o.design
      FROM orders o JOIN cakes c ON c.id = o.cake_id
      WHERE o.ref = ?`),
    allOrders: db.prepare(`
      SELECT o.id, o.ref, c.name AS cake_name, o.size, o.message, o.needed_on, o.fulfilment,
             o.address, o.customer_name, o.email, o.phone, o.notes, o.total_cents, o.status,
             o.created_at, o.design
      FROM orders o JOIN cakes c ON c.id = o.cake_id
      ORDER BY o.needed_on ASC, o.id ASC`),
    setStatus: db.prepare('UPDATE orders SET status = ? WHERE id = ?'),
    allCakes: db.prepare(`
      SELECT c.id, c.name, c.description, c.flavour, c.base_price_cents, c.image_url, c.recipe, c.available, c.occasion, c.category, c.vegan, c.allergens,
             (SELECT COUNT(*) FROM orders o WHERE o.cake_id = c.id) AS order_count
      FROM cakes c ORDER BY c.id`),
    otherCakeNames: db.prepare('SELECT name FROM cakes WHERE id IS NOT ?'),
    insertCake: db.prepare(
      'INSERT INTO cakes (name, description, flavour, recipe, base_price_cents, available, category, vegan, allergens) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    updateCake: db.prepare(
      'UPDATE cakes SET name = ?, description = ?, flavour = ?, recipe = ?, base_price_cents = ?, available = ?, category = ?, vegan = ?, allergens = ? WHERE id = ?',
    ),
    customerByUsername: db.prepare('SELECT id, username, password_hash, name FROM customers WHERE username = ?'),
    insertCustomer: db.prepare('INSERT INTO customers (username, password_hash, name) VALUES (?, ?, ?)'),
    insertSession: db.prepare('INSERT INTO customer_sessions (token_hash, customer_id, expires_at) VALUES (?, ?, ?)'),
    sessionCustomer: db.prepare(`
      SELECT c.id, c.username, c.name FROM customer_sessions s JOIN customers c ON c.id = s.customer_id
      WHERE s.token_hash = ? AND s.expires_at > ?`),
    deleteSession: db.prepare('DELETE FROM customer_sessions WHERE token_hash = ?'),
    deleteExpiredSessions: db.prepare('DELETE FROM customer_sessions WHERE expires_at <= ?'),
    lastOrderContact: db.prepare('SELECT email, phone FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 1'),
    // Owner's customers page. Never includes password hashes or sessions.
    allCustomers: db.prepare(`
      SELECT c.id, c.username, c.name, c.created_at,
             (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS order_count,
             (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order_at
      FROM customers c ORDER BY c.id DESC`),
    // Reviews. The public only ever sees approved ones, without order details.
    approvedReviews: db.prepare(`
      SELECT r.name, r.rating, r.comment, r.created_at, c.name AS cake_name
      FROM reviews r JOIN orders o ON o.id = r.order_id JOIN cakes c ON c.id = o.cake_id
      WHERE r.status = 'approved' ORDER BY r.id DESC`),
    reviewSummary: db.prepare(
      "SELECT COUNT(*) AS count, ROUND(AVG(rating), 1) AS average FROM reviews WHERE status = 'approved'",
    ),
    orderForReview: db.prepare(`
      SELECT o.id, o.status, (SELECT 1 FROM reviews r WHERE r.order_id = o.id) AS reviewed
      FROM orders o WHERE o.ref = ?`),
    insertReview: db.prepare('INSERT INTO reviews (order_id, name, rating, comment) VALUES (?, ?, ?, ?)'),
    allReviews: db.prepare(`
      SELECT r.id, r.name, r.rating, r.comment, r.status, r.created_at,
             o.ref, o.customer_name, c.name AS cake_name
      FROM reviews r JOIN orders o ON o.id = r.order_id JOIN cakes c ON c.id = o.cake_id
      ORDER BY (r.status = 'pending') DESC, r.id DESC`),
    setReviewStatus: db.prepare('UPDATE reviews SET status = ? WHERE id = ?'),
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
  app.get('/admin/customers', requireAdmin, (req, res) => res.sendFile(adminCustomersPage));
  app.get('/admin/reviews', requireAdmin, (req, res) => res.sendFile(adminReviewsPage));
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
      sizes: ALL_SIZES,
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
  const cakeRow = (c) => withAllergens({ ...c, available: c.available === 1, vegan: c.vegan === 1 });

  // Compared in JavaScript because SQLite's lower() only handles A–Z, so "CRÈME" ≠ "crème" there.
  const foldName = (s) => withoutIgnorable(s).trim().normalize('NFC').toLocaleLowerCase('en-IN');
  const nameTakenExcept = (excludeId) => (name) => {
    const wanted = foldName(name);
    return q.otherCakeNames.all(excludeId).some((row) => foldName(row.name) === wanted);
  };

  app.get('/api/admin/customers', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ customers: q.allCustomers.all(), locale: LOCALE });
  });

  app.get('/api/admin/reviews', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ reviews: q.allReviews.all(), statuses: REVIEW_STATUSES, locale: LOCALE });
  });

  app.patch('/api/admin/reviews/:id', (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status;
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid review id.' });
    if (!REVIEW_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
    const { changes } = q.setReviewStatus.run(status, id);
    if (changes === 0) return res.status(404).json({ error: 'Review not found.' });
    res.json({ ok: true });
  });

  app.get('/api/admin/cakes', (req, res) => {
    res.json({
      cakes: q.allCakes.all().map(cakeRow),
      occasions: OCCASIONS.map(({ key, name, emoji }) => ({ key, name, emoji })),
      limits: CAKE_LIMITS,
      allergens: ALLERGENS,
      currency: CURRENCY,
      locale: LOCALE,
    });
  });

  app.post('/api/admin/cakes', (req, res) => {
    const result = validateCake(req.body, { nameTaken: nameTakenExcept(null) });
    if (result.errors) return res.status(400).json({ errors: result.errors });
    const c = result.cake;
    const { lastInsertRowid } = q.insertCake.run(c.name, c.description, c.flavour, c.recipe, c.basePriceCents, c.available ? 1 : 0, c.category, c.vegan ? 1 : 0, c.allergens ? c.allergens.join(',') : null); // null or left out: not checked yet
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  app.put('/api/admin/cakes/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid cake id.' });
    const stored = q.cakeKind.get(id);
    // An edit that leaves out category or vegan keeps the saved values instead of resetting them (DES-BUG-02).
    const body = req.body && typeof req.body === 'object' ? { ...req.body } : req.body;
    if (stored && body && typeof body === 'object') {
      if (body.category === undefined) body.category = stored.category === 'cupcake' ? 'cupcake' : 'cake';
      if (body.vegan === undefined) body.vegan = stored.vegan === 1;
    }
    const result = validateCake(body, { nameTaken: nameTakenExcept(id) });
    if (result.errors) return res.status(400).json({ errors: result.errors });
    const c = result.cake;
    // "Design your own cake" always stays custom (its category isn't offered on the form), and special-occasion
    // cakes stay cakes: they are sold by size on /specials.html, so as cupcakes they couldn't be ordered (DES-BUG-01).
    const category = stored?.category === 'custom' || stored?.occasion ? stored.category : c.category;
    const { changes } = q.updateCake.run(c.name, c.description, c.flavour, c.recipe, c.basePriceCents, c.available ? 1 : 0, category, c.vegan ? 1 : 0,
      c.allergens === undefined ? stored?.allergens ?? null // left out: keep the saved allergens
        : c.allergens === null ? null : c.allergens.join(','), id);
    if (changes === 0) return res.status(404).json({ error: 'Cake not found.' });
    res.json({ ok: true });
  });

  // ---- Customer accounts (repeat customers log in; ordering without an account still works) ----
  // Changes must be JSON, like the admin API, so other websites can't post plain forms here.
  app.use('/api/account', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !req.is('application/json')) {
      return res.status(415).json({ error: 'Send JSON.' });
    }
    next();
  });

  function currentCustomer(req) {
    const token = readCookie(req, SESSION_COOKIE);
    if (!/^[0-9a-f]{64}$/.test(token)) return null;
    return q.sessionCustomer.get(sha256(token), now().toISOString()) ?? null;
  }

  function startSession(req, res, customerId) {
    const token = randomBytes(32).toString('hex');
    q.deleteExpiredSessions.run(now().toISOString());
    q.insertSession.run(sha256(token), customerId, new Date(now().getTime() + LOGIN_DAYS * DAY_MS).toISOString());
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/', maxAge: LOGIN_DAYS * DAY_MS,
    });
  }

  // Wrong passwords in a row per username; after MAX_LOGIN_ATTEMPTS the username is locked for a while.
  const failedLogins = new Map(); // username -> { count, lockedUntil }
  function lockedMinutes(username) {
    const f = failedLogins.get(username);
    const left = f ? f.lockedUntil - now().getTime() : 0;
    return left > 0 ? Math.ceil(left / 60_000) : 0;
  }
  function recordFailedLogin(username) {
    const f = failedLogins.get(username) ?? { count: 0, lockedUntil: 0 };
    if (f.lockedUntil) f.count = 0; // an earlier lock has run out: start counting again
    f.count += 1;
    f.lockedUntil = f.count >= MAX_LOGIN_ATTEMPTS ? now().getTime() + LOCKOUT_MINUTES * 60_000 : 0;
    failedLogins.set(username, f);
  }

  // Name from the account; email and phone from the customer's latest order, to fill the order form.
  const accountInfo = (c) => {
    const last = q.lastOrderContact.get(c.id);
    return { username: c.username, name: c.name, email: last?.email ?? '', phone: last?.phone ?? '' };
  };
  const USERNAME_TAKEN = 'That username is already taken. Please choose another, or log in.';

  app.get('/api/account', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const c = currentCustomer(req);
    res.json({ customer: c ? accountInfo(c) : null, limits: CUSTOMER_LIMITS });
  });

  app.post('/api/account/register', (req, res) => {
    const result = validateRegistration(req.body, { usernameTaken: (u) => !!q.customerByUsername.get(u) });
    if (result.errors) return res.status(400).json({ errors: result.errors });
    const { username, password, name } = result.customer;
    let id;
    try {
      id = Number(q.insertCustomer.run(username, hashPassword(password), name).lastInsertRowid);
    } catch (err) {
      // Two sign-ups with the same username at once: the UNIQUE index stops the second.
      if (/UNIQUE/.test(err.message)) return res.status(400).json({ errors: { username: USERNAME_TAKEN } });
      throw err;
    }
    startSession(req, res, id);
    res.status(201).json({ customer: { username, name, email: '', phone: '' } });
  });

  app.post('/api/account/login', (req, res) => {
    const result = validateLogin(req.body);
    if (result.errors) return res.status(400).json({ errors: result.errors });
    const { username, password } = result;

    const minutes = lockedMinutes(username);
    if (minutes) {
      const unit = minutes === 1 ? 'minute' : 'minutes';
      return res.status(429).json({ errors: { form: `Too many wrong passwords. Please try again in ${minutes} ${unit}.` } });
    }

    const customer = q.customerByUsername.get(username);
    const passwordOk = checkPassword(password, customer?.password_hash ?? DUMMY_HASH);
    if (!customer || !passwordOk) {
      recordFailedLogin(username);
      return res.status(401).json({ errors: { form: 'Username or password is incorrect.' } });
    }
    failedLogins.delete(username);
    startSession(req, res, customer.id);
    res.json({ customer: accountInfo(customer) });
  });

  app.post('/api/account/logout', (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) q.deleteSession.run(sha256(token));
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });
    res.status(204).end();
  });

  // ---- About us / Contact us (/about.html, /contact.html), from SHOP_INFO in config.js ----
  // Each filled-in contact detail becomes { label, value, href }; empty or malformed ones are left out,
  // so a typo in config.js can never turn into a broken or unsafe link.
  function contactRows(contact) {
    const c = contact ?? {};
    const text = (v) => (typeof v === 'string' ? v.trim() : '');
    // Numbers may only contain digits, spaces, + ( ) - (as on the order form); anything else, such as
    // "(after 5pm)" or a pasted link, would otherwise add stray digits to the tel:/wa.me link.
    const digits = (v) => (/^[\d\s+()-]+$/.test(text(v)) ? text(v).replace(/[^\d+]/g, '') : '');
    const rows = [];
    const phone = digits(c.phone);
    if (/^\+?\d{7,15}$/.test(phone)) rows.push({ key: 'phone', label: 'Phone', value: text(c.phone), href: `tel:${phone}` });
    const wa = digits(c.whatsapp).replace(/^\+/, '');
    if (/^\d{7,15}$/.test(wa)) rows.push({ key: 'whatsapp', label: 'WhatsApp', value: text(c.whatsapp), href: `https://wa.me/${wa}` });
    // Instagram rules: letters, numbers, . and _; no dot at the start or end, no two dots in a row.
    const ig = text(c.instagram).replace(/^@/, '');
    if (/^(?!\.)(?!.*\.\.)(?!.*\.$)[A-Za-z0-9._]{1,30}$/.test(ig)) rows.push({ key: 'instagram', label: 'Instagram', value: `@${ig}`, href: `https://www.instagram.com/${ig}/` });
    const email = text(c.email);
    // No ? % #: in a mailto: link they would add a subject, body, cc/bcc or encoded newline.
    if (/^[^\s@<>"?%#]+@[^\s@<>"?%#]+\.[^\s@<>"?%#]+$/.test(email)) rows.push({ key: 'email', label: 'Email', value: email, href: `mailto:${email}` });
    if (text(c.address)) rows.push({ key: 'address', label: 'Visit us', value: text(c.address), href: null });
    if (text(c.hours)) rows.push({ key: 'hours', label: 'Opening hours', value: text(c.hours), href: null });
    return rows;
  }

  app.get('/api/shop', (req, res) => {
    res.json({
      name: SHOP_INFO.name,
      tagline: SHOP_INFO.tagline,
      story: SHOP_INFO.story,
      contact: contactRows(SHOP_INFO.contact),
      reviews: q.reviewSummary.get(), // { count, average } of approved reviews, for the footer
    });
  });

  // ---- Reviews (/reviews.html) ----
  app.get('/api/reviews', (req, res) => {
    res.json({ reviews: q.approvedReviews.all(), ...q.reviewSummary.get(), limits: REVIEW_LIMITS, locale: LOCALE });
  });

  // Changes must be JSON, like the account and admin APIs, so other websites can't post plain forms.
  app.post('/api/reviews', (req, res) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Send JSON.' });
    const result = validateReview(req.body);
    if (result.errors) return res.status(400).json({ errors: result.errors });
    const r = result.review;
    const order = q.orderForReview.get(r.ref);
    if (!order) {
      return res.status(400).json({ errors: { ref: "We couldn't find an order with that reference. Please check it and try again." } });
    }
    if (order.status !== 'completed') {
      return res.status(400).json({ errors: { ref: 'You can review this order once it has been picked up or delivered.' } });
    }
    const already = { errors: { ref: 'This order has already been reviewed. Thank you!' } };
    if (order.reviewed) return res.status(400).json(already);
    try {
      q.insertReview.run(order.id, r.name, r.rating, r.comment);
    } catch (err) {
      if (/UNIQUE/.test(err.message)) return res.status(400).json(already); // two at once
      throw err;
    }
    res.status(201).json({ ok: true });
  });

  // ---- Public API ----
  app.get('/api/menu', (req, res) => {
    res.json({
      cakes: q.cakes.all().map(withAllergens),
      cupcakes: q.cupcakes.all().map(withAllergens), // "Cupcakes" section on the menu, ordered by the box
      customCake: q.customCake.get() ?? null, // "Design your own cake" (null if the owner hid it)
      designOptions: DESIGN_OPTIONS,
      allergens: ALLERGENS, // "Contains: …" labels, in order
      allergenNote: ALLERGEN_NOTE,
      specials: q.specials.all().map(withAllergens), // special-occasion cakes, shown on /specials.html
      occasions: upcomingOccasions(localDate(now())),
      specialWindowDays: SPECIAL_WINDOW_DAYS,
      sizes: SIZES,
      cupcakeSizes: CUPCAKE_SIZES,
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
      o.customerName, o.email, o.phone, o.notes, o.totalCents, currentCustomer(req)?.id ?? null, o.design,
    );
    res.status(201).json({ ref });
  });

  app.get('/api/orders/:ref', (req, res) => {
    const order = q.orderByRef.get(req.params.ref);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    res.json({ order, sizes: ALL_SIZES, currency: CURRENCY, locale: LOCALE });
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
