// Customer reviews (test cycle 2026-12-08): validateReview in src/reviews.js, the reviews table in
// src/db.js, POST/GET /api/reviews, the owner's /admin/reviews page and API, public/reviews.html and
// views/admin-reviews.html. Case IDs (REV-*) match docs/test-reports/2026-12-08-reviews-faq-policies.md.
// Every server test gets its own in-memory database on a random port and a fixed clock; the old-database
// test uses a temporary file that is deleted afterwards. Nothing touches data/cakes.db.
// The page scripts are read from the real files and run against a small fake DOM.
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { validateReview, REVIEW_LIMITS, REVIEW_STATUSES } from '../src/reviews.js';
import { LOCALE, STARTER_CAKES, ORDER_STATUSES } from '../src/config.js';
import { el, getJson } from '../public/js/common.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const reviewsHtml = read('public/reviews.html');
const adminHtml = read('views/admin-reviews.html');

const PASSWORD = 'rev-test-secret';
const NOW = new Date(2026, 11, 8, 12, 0, 0); // local time: the shop's date is 2026-12-08 everywhere
const JSON_HEADERS = { 'content-type': 'application/json' };
const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
const ADMIN_AUTH = { authorization: basic('owner', PASSWORD) };
const RED_VELVET_ID = STARTER_CAKES.findIndex((c) => c.name === 'Red Velvet') + 1;
const L = REVIEW_LIMITS;

const REF = '3f2b8c1e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const MSG = {
  ref: 'Please enter the order reference from your confirmation page.',
  nameEmpty: 'Please enter the name to show with your review.',
  nameLong: `Name can be at most ${L.nameMax} characters.`,
  rating: 'Please choose a rating from 1 to 5 stars.',
  short: `Please write at least ${L.commentMin} characters.`,
  long: `Reviews can be at most ${L.commentMax} characters.`,
  notFound: "We couldn't find an order with that reference. Please check it and try again.",
  notDone: 'You can review this order once it has been picked up or delivered.',
  already: 'This order has already been reviewed. Thank you!',
};
const COMMENT = 'Lovely cake, moist and not too sweet.';
const good = (o = {}) => ({ ref: REF, name: 'Asha K.', rating: 5, comment: COMMENT, ...o });

// ================================================================ validateReview (pure)
describe('REV-V validateReview', () => {
  test('REV-V-P-01 a valid review comes back trimmed, with a number rating', () => {
    assert.deepEqual(validateReview({ ref: ` ${REF} `, name: '  Asha K. ', rating: '4', comment: `  ${COMMENT}\n ` }), {
      review: { ref: REF, name: 'Asha K.', rating: 4, comment: COMMENT },
    });
  });

  for (const r of [1, 2, 3, 4, 5]) {
    test(`REV-V-P-02 rating ${r} (number) and "${r}" (string) are accepted as the number ${r}`, () => {
      assert.equal(validateReview(good({ rating: r })).review.rating, r);
      assert.equal(validateReview(good({ rating: String(r) })).review.rating, r);
    });
  }

  for (const [label, ref] of [
    ['the whole confirmation link', `https://cake-shop.example/confirmation.html?ref=${REF}`],
    ['a track link with a #hash', `https://cake-shop.example/track.html?ref=${REF}#write`],
    ['a sentence', `my order was ${REF}, thanks`],
    ['upper case', REF.toUpperCase()],
    ['an upper-case link', `HTTPS://CAKE-SHOP.EXAMPLE/CONFIRMATION.HTML?REF=${REF.toUpperCase()}`],
  ]) {
    test(`REV-V-P-03 ref inside ${label} → the bare lower-case reference`, () => {
      assert.equal(validateReview(good({ ref })).review.ref, REF);
    });
  }

  test('REV-V-E-01 two references pasted → the first one is used', () => {
    const other = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    assert.equal(validateReview(good({ ref: `${other} ${REF}` })).review.ref, other);
  });

  test('REV-V-N-01 empty object → all four errors at once, exact messages', () => {
    assert.deepEqual(validateReview({}), {
      errors: { ref: MSG.ref, name: MSG.nameEmpty, rating: MSG.rating, comment: MSG.short },
    });
  });

  for (const input of [null, undefined, 'text', 42, [], [good()]]) {
    test(`REV-V-N-02 not an object (${JSON.stringify(input)}) → the four errors, no exception`, () => {
      assert.deepEqual(Object.keys(validateReview(input).errors), ['ref', 'name', 'rating', 'comment']);
    });
  }

  for (const ref of ['', '   ', 'hello', REF.slice(0, -1), REF.replace(/-/g, ''), 12345, null, [REF], { ref: REF }]) {
    test(`REV-V-N-03 ref ${JSON.stringify(ref)} → ref error only`, () => {
      assert.deepEqual(validateReview(good({ ref })), { errors: { ref: MSG.ref } });
    });
  }

  for (const name of ['', '   ', '\t\n', null, 123, ['Asha']]) {
    test(`REV-V-N-04 name ${JSON.stringify(name)} → "Please enter the name…"`, () => {
      assert.deepEqual(validateReview(good({ name })), { errors: { name: MSG.nameEmpty } });
    });
  }

  test(`REV-V-B-01 name of ${L.nameMax - 1} and ${L.nameMax} characters is accepted, ${L.nameMax + 1} is rejected`, () => {
    assert.equal(validateReview(good({ name: 'a'.repeat(L.nameMax - 1) })).review.name.length, L.nameMax - 1);
    assert.equal(validateReview(good({ name: 'a'.repeat(L.nameMax) })).review.name.length, L.nameMax);
    assert.deepEqual(validateReview(good({ name: 'a'.repeat(L.nameMax + 1) })), { errors: { name: MSG.nameLong } });
  });

  test(`REV-V-B-02 a ${L.nameMax}-character name with spaces around it is accepted (length counted after trimming)`, () => {
    assert.equal(validateReview(good({ name: `   ${'a'.repeat(L.nameMax)}   ` })).review.name, 'a'.repeat(L.nameMax));
  });

  test(`REV-V-B-03 comment of ${L.commentMin - 1} → error; ${L.commentMin} and ${L.commentMax} → ok; ${L.commentMax + 1} → error`, () => {
    assert.deepEqual(validateReview(good({ comment: 'x'.repeat(L.commentMin - 1) })), { errors: { comment: MSG.short } });
    assert.equal(validateReview(good({ comment: 'x'.repeat(L.commentMin) })).review.comment.length, L.commentMin);
    assert.equal(validateReview(good({ comment: 'x'.repeat(L.commentMax) })).review.comment.length, L.commentMax);
    assert.deepEqual(validateReview(good({ comment: 'x'.repeat(L.commentMax + 1) })), { errors: { comment: MSG.long } });
  });

  test('REV-V-B-04 spaces around the comment do not count towards the minimum', () => {
    assert.deepEqual(validateReview(good({ comment: `     ${'x'.repeat(L.commentMin - 1)}     ` })), { errors: { comment: MSG.short } });
    assert.deepEqual(validateReview(good({ comment: ' '.repeat(50) })), { errors: { comment: MSG.short } });
  });

  for (const rating of [0, 6, -1, 4.5, '0', '6', '5.0', '4.5', '', ' ', '+5', '-1', 'five', '５', true, false, null, undefined, [5], ['5'], { v: 5 }, Number.MAX_SAFE_INTEGER, '99999999999999999999']) {
    test(`REV-V-N-05 rating ${JSON.stringify(rating) ?? 'undefined'} → rating error only`, () => {
      assert.deepEqual(validateReview(good({ rating })), { errors: { rating: MSG.rating } });
    });
  }

  test('REV-V-E-02 digit strings with spaces or leading zeros ("  5 ", "05") still mean 5 (digits-only string)', () => {
    assert.equal(validateReview(good({ rating: '  5 ' })).review.rating, 5);
    assert.equal(validateReview(good({ rating: '05' })).review.rating, 5);
  });

  test('REV-V-E-03 Unicode, emoji, HTML and new lines are kept exactly as typed (shown with textContent)', () => {
    const name = 'आशा 🎂 <b>';
    const comment = '<script>alert(1)</script>\nबहुत स्वादिष्ट केक! 🎉';
    assert.deepEqual(validateReview(good({ name, comment })).review, { ref: REF, name, rating: 5, comment });
  });

  test('REV-V-E-04 extra fields (status, id, order_id) are not passed through', () => {
    assert.deepEqual(Object.keys(validateReview(good({ status: 'approved', id: 1, order_id: 2 })).review), ['ref', 'name', 'rating', 'comment']);
  });

  test('REV-V-E-05 REVIEW_LIMITS and REVIEW_STATUSES have the agreed values', () => {
    assert.deepEqual(REVIEW_LIMITS, { nameMax: 60, commentMin: 10, commentMax: 600 });
    assert.deepEqual(REVIEW_STATUSES, ['pending', 'approved', 'hidden']);
  });

  // REV-BUG-01 (open, needs a product decision): cake names drop invisible characters (CLAUDE.md), reviews don't,
  // so a name or comment made only of zero-width spaces passes and shows as blank. The owner still has to approve it.
  test('REV-V-E-06 a name or comment made only of invisible characters is rejected (REV-BUG-01, fixed)', () => {
    const zw = '​';
    assert.deepEqual(validateReview(good({ name: zw.repeat(3) })), { errors: { name: MSG.nameEmpty } });
    assert.deepEqual(validateReview(good({ comment: zw.repeat(20) })), { errors: { comment: MSG.short } });
  });
});

// ================================================================ server helpers
// Pass { adminPassword: undefined } to test an unset password.
async function startServer(opts = {}) {
  const adminPassword = 'adminPassword' in opts ? opts.adminPassword : PASSWORD;
  const db = opts.db ?? openDb(':memory:');
  const app = createApp({ db: opts.wrapDb ? opts.wrapDb(db) : db, adminPassword, now: () => NOW });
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

const SECRETS = {
  customerName: 'Asha Secretname',
  email: 'asha.private@example.com',
  phone: '+91 98765 43210',
  notes: 'Nut allergy secret-note',
  address: '12 Hidden Lane, Pune',
};
const validOrder = (o = {}) => ({
  cakeId: RED_VELVET_ID, size: '6in', message: '', neededOn: '2026-12-12', fulfilment: 'delivery',
  ...SECRETS, ...o,
});

function api(srv) {
  const call = (method, path, body, headers = {}) => realFetch(`${srv.base}${path}`, {
    method, headers: { ...JSON_HEADERS, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const a = {
    call,
    async order(status = 'completed', o = {}) {
      const res = await call('POST', '/api/orders', validOrder(o));
      assert.equal(res.status, 201);
      const { ref } = await res.json();
      const { id } = srv.db.prepare('SELECT id FROM orders WHERE ref = ?').get(ref);
      if (status !== 'new') assert.equal((await call('PATCH', `/api/admin/orders/${id}`, { status }, ADMIN_AUTH)).status, 200);
      return { ref, id };
    },
    review: (body, headers) => call('POST', '/api/reviews', body, headers),
    async adminList() {
      const res = await call('GET', '/api/admin/reviews', undefined, ADMIN_AUTH);
      assert.equal(res.status, 200);
      return (await res.json()).reviews;
    },
    setStatus: (id, status) => call('PATCH', `/api/admin/reviews/${id}`, { status }, ADMIN_AUTH),
    async publicList() {
      const res = await call('GET', '/api/reviews');
      assert.equal(res.status, 200);
      return res.json();
    },
    /** One completed order per rating, each reviewed and approved. Returns the review ids, oldest first. */
    async approved(ratings, extra = {}) {
      const ids = [];
      for (const [i, rating] of ratings.entries()) {
        const { ref } = await a.order();
        assert.equal((await a.review(good({ ref, rating, name: `Reviewer ${i + 1}`, ...extra }))).status, 201);
        const { id } = srv.db.prepare('SELECT MAX(id) AS id FROM reviews').get();
        assert.equal((await a.setStatus(id, 'approved')).status, 200);
        ids.push(id);
      }
      return ids;
    },
  };
  return a;
}
const rowsIn = (db) => db.prepare('SELECT order_id, name, rating, comment, status FROM reviews ORDER BY id').all().map((r) => ({ ...r }));

// ================================================================ POST /api/reviews
describe('REV-API POST /api/reviews', () => {
  let srv;
  let a;
  beforeEach(async () => { srv = await startServer(); a = api(srv); });
  afterEach(async () => { await srv.close(); });

  test('REV-API-P-01 completed order → 201 {ok:true}, saved once as pending with the trimmed values', async () => {
    const { ref, id } = await a.order();
    const res = await a.review(good({ ref, name: '  Asha K. ', rating: '4', comment: `  ${COMMENT}  ` }));
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { ok: true });
    assert.deepEqual(rowsIn(srv.db), [{ order_id: id, name: 'Asha K.', rating: 4, comment: COMMENT, status: 'pending' }]);
    assert.equal(srv.db.prepare('SELECT typeof(rating) AS t FROM reviews').get().t, 'integer');
  });

  test('REV-API-P-02 the whole confirmation link in upper case finds the order', async () => {
    const { ref, id } = await a.order();
    const res = await a.review(good({ ref: `https://cake-shop.example/confirmation.html?ref=${ref.toUpperCase()}` }));
    assert.equal(res.status, 201);
    assert.equal(rowsIn(srv.db)[0].order_id, id);
  });

  for (const status of ORDER_STATUSES.filter((s) => s !== 'completed')) {
    test(`REV-API-N-01 order "${status}" → 400 "${MSG.notDone}", nothing saved`, async () => {
      const { ref } = await a.order(status);
      const res = await a.review(good({ ref }));
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { errors: { ref: MSG.notDone } });
      assert.deepEqual(rowsIn(srv.db), []);
    });
  }

  test('REV-API-P-03 ORDER_STATUSES still has exactly one status that allows a review: completed', () => {
    assert.deepEqual(ORDER_STATUSES, ['new', 'confirmed', 'ready', 'completed', 'cancelled']);
  });

  test('REV-API-N-02 well-formed but unknown reference → 400 not-found message on ref', async () => {
    await a.order();
    const res = await a.review(good({ ref: REF }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { ref: MSG.notFound } });
    assert.deepEqual(rowsIn(srv.db), []);
  });

  test('REV-API-N-03 invalid fields → 400 with every field error, before any order lookup', async () => {
    const res = await a.review({ ref: 'nope', name: '', rating: 9, comment: 'short' });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { ref: MSG.ref, name: MSG.nameEmpty, rating: MSG.rating, comment: MSG.short } });
  });

  test('REV-API-N-04 a valid unknown ref with a bad name reports only the name (lookup waits for valid input)', async () => {
    const res = await a.review(good({ name: '' }));
    assert.deepEqual(await res.json(), { errors: { name: MSG.nameEmpty } });
  });

  test('REV-API-N-05 second review for the same order → 400 "already reviewed", first one unchanged', async () => {
    const { ref } = await a.order();
    assert.equal((await a.review(good({ ref, rating: 5 }))).status, 201);
    const res = await a.review(good({ ref, rating: 1, comment: 'Changed my mind, terrible.' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { ref: MSG.already } });
    assert.deepEqual(rowsIn(srv.db).map((r) => [r.rating, r.comment]), [[5, COMMENT]]);
  });

  test('REV-API-N-06 "already reviewed" also applies once the first review is approved or hidden', async () => {
    const { ref } = await a.order();
    await a.review(good({ ref }));
    for (const status of ['approved', 'hidden']) {
      await a.setStatus(1, status);
      assert.deepEqual(await (await a.review(good({ ref }))).json(), { errors: { ref: MSG.already } }, status);
    }
  });

  test('REV-API-E-01 five submissions of the same review at once → exactly one 201, four "already reviewed", one row', async () => {
    const { ref } = await a.order();
    const results = await Promise.all(Array.from({ length: 5 }, () => a.review(good({ ref }))));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 400, 400, 400, 400]);
    for (const r of results.filter((x) => x.status === 400)) assert.deepEqual(await r.json(), { errors: { ref: MSG.already } });
    assert.equal(rowsIn(srv.db).length, 1);
  });

  test('REV-API-E-02 if the "already reviewed" check misses (a race), the UNIQUE index still answers "already reviewed", not 500', async () => {
    await srv.close();
    // The pre-check query is made to always say "not reviewed yet", as if two requests had passed it together.
    const wrapDb = (db) => new Proxy(db, {
      get(target, key) {
        if (key === 'prepare') {
          return (sql) => {
            const st = target.prepare(sql);
            return /AS reviewed/.test(sql) ? { get: (...args) => ({ ...st.get(...args), reviewed: null }) } : st;
          };
        }
        const v = target[key];
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    srv = await startServer({ wrapDb });
    a = api(srv);
    const { ref } = await a.order();
    assert.equal((await a.review(good({ ref }))).status, 201);
    const res = await a.review(good({ ref }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { ref: MSG.already } });
    assert.equal(rowsIn(srv.db).length, 1);
  });

  test('REV-API-E-03 a customer cannot approve their own review: status, id and order_id in the body are ignored', async () => {
    const first = await a.order();
    const second = await a.order();
    const res = await a.review(good({ ref: second.ref, status: 'approved', id: 99, order_id: first.id }));
    assert.equal(res.status, 201);
    assert.deepEqual(rowsIn(srv.db).map((r) => [r.order_id, r.status]), [[second.id, 'pending']]);
    assert.deepEqual((await a.publicList()).reviews, []);
  });

  test('REV-API-E-04 Unicode, emoji, HTML and new lines are stored and returned exactly', async () => {
    const name = 'आशा 🎂 <img src=x onerror=alert(1)>';
    const comment = '<script>alert("x")</script>\nबहुत स्वादिष्ट! 🎉';
    await a.approved([5], { name, comment });
    const [r] = (await a.publicList()).reviews;
    assert.equal(r.name, name);
    assert.equal(r.comment, comment);
  });

  test(`REV-API-B-01 name of ${L.nameMax} and comment of ${L.commentMax} characters are accepted and stored in full`, async () => {
    const { ref } = await a.order();
    assert.equal((await a.review(good({ ref, name: 'n'.repeat(L.nameMax), comment: 'c'.repeat(L.commentMax) }))).status, 201);
    const [row] = rowsIn(srv.db);
    assert.equal(row.name.length, L.nameMax);
    assert.equal(row.comment.length, L.commentMax);
  });

  for (const [label, headers, body] of [
    ['text/plain', { 'content-type': 'text/plain' }, null],
    ['a form post', { 'content-type': 'application/x-www-form-urlencoded' }, `ref=${REF}&name=A&rating=5&comment=${encodeURIComponent(COMMENT)}`],
    ['multipart', { 'content-type': 'multipart/form-data; boundary=x' }, '--x--'],
    ['no content type', {}, null],
  ]) {
    test(`REV-API-N-07 ${label} → 415 {error:"Send JSON."}, nothing saved`, async () => {
      const { ref } = await a.order();
      const res = await fetch(`${srv.base}/api/reviews`, {
        method: 'POST', headers, body: body ?? JSON.stringify(good({ ref })),
      });
      assert.equal(res.status, 415);
      assert.deepEqual(await res.json(), { error: 'Send JSON.' });
      assert.deepEqual(rowsIn(srv.db), []);
    });
  }

  test('REV-API-N-08 broken JSON → 400 {error:"Bad request."} without a stack trace', async () => {
    const res = await fetch(`${srv.base}/api/reviews`, { method: 'POST', headers: JSON_HEADERS, body: '{"ref": ' });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Bad request.' });
  });

  test('REV-API-B-02 a body over the 10 kB JSON limit is refused (413) and nothing is saved', async () => {
    const { ref } = await a.order();
    const res = await a.review(good({ ref, comment: 'x'.repeat(20_000) }));
    assert.equal(res.status, 413);
    assert.deepEqual(rowsIn(srv.db), []);
  });

  test('REV-API-N-09 PUT, PATCH and DELETE /api/reviews → 404 JSON (only GET and POST exist)', async () => {
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const res = await a.call(method, '/api/reviews', {});
      assert.equal(res.status, 404, method);
      assert.deepEqual(await res.json(), { error: 'Not found.' });
    }
  });

  test('REV-API-E-05 the review API sends the anti-framing headers and no CORS header', async () => {
    for (const res of [await a.call('GET', '/api/reviews'), await a.review({})]) {
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
      assert.equal(res.headers.get('access-control-allow-origin'), null);
    }
  });
});

// ================================================================ GET /api/reviews and /api/shop
describe('REV-PUB public review list and summary', () => {
  let srv;
  let a;
  beforeEach(async () => { srv = await startServer(); a = api(srv); });
  afterEach(async () => { await srv.close(); });

  test('REV-PUB-B-01 no reviews → empty list, count 0, average null, limits and locale', async () => {
    assert.deepEqual(await a.publicList(), { reviews: [], count: 0, average: null, limits: REVIEW_LIMITS, locale: LOCALE });
  });

  test('REV-PUB-P-01 only approved reviews are listed and counted; pending and hidden are not', async () => {
    const [r1, r2, r3] = await a.approved([5, 4, 1]);
    await a.setStatus(r3, 'hidden');
    const { ref } = await a.order();
    await a.review(good({ ref, rating: 2, name: 'Still pending' }));
    const body = await a.publicList();
    assert.deepEqual(body.reviews.map((r) => r.name), ['Reviewer 2', 'Reviewer 1'], 'newest first');
    assert.equal(body.count, 2);
    assert.equal(body.average, 4.5);
    assert.ok(r1 && r2);
  });

  test('REV-PUB-P-02 each public review has exactly name, rating, comment, created_at, cake_name', async () => {
    await a.approved([4]);
    const [r] = (await a.publicList()).reviews;
    assert.deepEqual(r, { name: 'Reviewer 1', rating: 4, comment: COMMENT, created_at: r.created_at, cake_name: 'Red Velvet' });
    assert.match(r.created_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  test('REV-PUB-N-01 nothing private leaks: no ref, order or review id, status, customer name, email, phone, address or notes', async () => {
    await a.approved([5]);
    const { ref } = srv.db.prepare('SELECT ref FROM orders').get();
    for (const path of ['/api/reviews', '/api/shop']) {
      const text = await (await a.call('GET', path)).text();
      for (const secret of [ref, ref.toUpperCase(), 'Secretname', SECRETS.email, '98765', 'secret-note', 'Hidden Lane', '"status"', 'approved', 'pending', 'order_id', '"id"', '"ref"', 'customer']) {
        assert.equal(text.includes(secret), false, `${path} contains ${secret}`);
      }
    }
  });

  test('REV-PUB-P-03 /api/shop.reviews is {count, average} of approved reviews only', async () => {
    const [, second] = await a.approved([5, 4, 4]);
    await a.setStatus(second, 'hidden');
    const shop = await (await a.call('GET', '/api/shop')).json();
    assert.deepEqual(shop.reviews, { count: 2, average: 4.5 });
  });

  for (const [ratings, average] of [
    [[5], 5],
    [[1], 1],
    [[4, 5], 4.5],
    [[4, 4, 5], 4.3], // 4.333…
    [[4, 5, 5], 4.7], // 4.666…
    [[4, 4, 4, 5], 4.3], // exactly 4.25 rounds half up
    [[4, 5, 5, 5], 4.8], // exactly 4.75
    [[1, 2], 1.5],
    [[1, 5, 5, 5, 5, 5], 4.3], // 4.333…
  ]) {
    test(`REV-PUB-B-02 ratings ${ratings.join(',')} → average ${average} (1 decimal)`, async () => {
      await a.approved(ratings);
      const body = await a.publicList();
      assert.equal(body.count, ratings.length);
      assert.equal(body.average, average);
    });
  }

  test('REV-PUB-E-01 a hidden cake still shows its name on its reviews; a renamed cake shows the new name', async () => {
    await a.approved([5]);
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id = ?').run(RED_VELVET_ID);
    assert.equal((await a.publicList()).reviews[0].cake_name, 'Red Velvet');
    srv.db.prepare("UPDATE cakes SET name = 'Velvet Royale' WHERE id = ?").run(RED_VELVET_ID);
    assert.equal((await a.publicList()).reviews[0].cake_name, 'Velvet Royale');
  });

  test('REV-PUB-E-02 approve → shown, hide → gone, approve again → back (with the same text)', async () => {
    const [id] = await a.approved([3]);
    assert.equal((await a.publicList()).count, 1);
    await a.setStatus(id, 'hidden');
    assert.deepEqual((await a.publicList()).reviews, []);
    await a.setStatus(id, 'approved');
    assert.equal((await a.publicList()).reviews[0].rating, 3);
  });

  test('REV-PUB-E-03 an order moved back from completed after its review was approved keeps the review', async () => {
    await a.approved([5]);
    const { id } = srv.db.prepare('SELECT id FROM orders').get();
    await a.call('PATCH', `/api/admin/orders/${id}`, { status: 'ready' }, ADMIN_AUTH);
    assert.equal((await a.publicList()).count, 1);
  });
});

// ================================================================ admin
describe('REV-ADM owner reviews page and API', () => {
  let srv;
  let a;
  beforeEach(async () => { srv = await startServer(); a = api(srv); });
  afterEach(async () => { await srv.close(); });

  // The pending reviews are the oldest and the newest, so plain newest-first order would not pass.
  test('REV-ADM-P-01 list: pending first (newest first among them), then the rest newest first, with ref, customer name, cake and status', async () => {
    const old = await a.order();
    await a.review(good({ ref: old.ref, name: 'Oldest pending', rating: 3 }));
    const [r1, r2] = await a.approved([5, 4]);
    await a.setStatus(r1, 'hidden');
    const { ref } = await a.order();
    await a.review(good({ ref, name: 'Newest pending', rating: 2 }));
    const list = await a.adminList();
    assert.deepEqual(list.map((r) => [r.name, r.status]), [
      ['Newest pending', 'pending'], ['Oldest pending', 'pending'], ['Reviewer 2', 'approved'], ['Reviewer 1', 'hidden'],
    ]);
    assert.deepEqual(Object.keys(list[0]), ['id', 'name', 'rating', 'comment', 'status', 'created_at', 'ref', 'customer_name', 'cake_name']);
    assert.equal(list[0].ref, ref);
    assert.equal(list[0].customer_name, SECRETS.customerName);
    assert.equal(list[0].cake_name, 'Red Velvet');
    assert.ok(r2);
  });

  test('REV-ADM-P-02 GET /api/admin/reviews sends statuses, locale and Cache-Control: no-store; no email/phone/notes', async () => {
    await a.approved([5]);
    const res = await a.call('GET', '/api/admin/reviews', undefined, ADMIN_AUTH);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const text = await res.text();
    const body = JSON.parse(text);
    assert.deepEqual(body.statuses, REVIEW_STATUSES);
    assert.equal(body.locale, LOCALE);
    for (const secret of [SECRETS.email, '98765', 'secret-note', 'Hidden Lane']) assert.equal(text.includes(secret), false, secret);
  });

  for (const status of REVIEW_STATUSES) {
    test(`REV-ADM-P-03 PATCH status "${status}" → 200 {ok:true} and saved`, async () => {
      const { ref } = await a.order();
      await a.review(good({ ref }));
      const res = await a.setStatus(1, status);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true });
      assert.equal(rowsIn(srv.db)[0].status, status);
    });
  }

  test('REV-ADM-P-04 GET /admin/reviews with the password → the page from views/, anti-framing headers', async () => {
    const res = await a.call('GET', '/admin/reviews', undefined, ADMIN_AUTH);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/html/);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
    assert.equal(await res.text(), adminHtml);
  });

  for (const [label, headers] of [['no login', {}], ['wrong password', { authorization: basic('owner', 'wrong') }], ['not Basic', { authorization: `Bearer ${PASSWORD}` }]]) {
    test(`REV-ADM-N-01 ${label} → 401 with WWW-Authenticate on the page, the list and PATCH; nothing changes`, async () => {
      const { ref } = await a.order();
      await a.review(good({ ref }));
      for (const [method, path, body] of [['GET', '/admin/reviews'], ['GET', '/api/admin/reviews'], ['PATCH', '/api/admin/reviews/1', { status: 'approved' }]]) {
        const res = await fetch(`${srv.base}${path}`, { method, headers: { ...JSON_HEADERS, ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
        assert.equal(res.status, 401, `${method} ${path}`);
        assert.match(res.headers.get('www-authenticate'), /^Basic /);
        assert.doesNotMatch(await res.text(), /Asha|Lovely/);
      }
      assert.equal(rowsIn(srv.db)[0].status, 'pending');
    });
  }

  test('REV-ADM-N-02 ADMIN_PASSWORD not set → 503 for the page and the API', async () => {
    await srv.close();
    srv = await startServer({ adminPassword: undefined });
    for (const path of ['/admin/reviews', '/api/admin/reviews']) {
      const res = await fetch(`${srv.base}${path}`, { headers: ADMIN_AUTH });
      assert.equal(res.status, 503, path);
    }
  });

  test('REV-ADM-N-03 the admin page is not served from public/ or views/ paths', async () => {
    for (const path of ['/admin-reviews.html', '/views/admin-reviews.html', '/admin/reviews.html', '/admin-reviews', '/js/../views/admin-reviews.html']) {
      const res = await fetch(`${srv.base}${path}`, { headers: ADMIN_AUTH });
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(await res.text(), /Waiting for approval/);
    }
  });

  for (const [label, headers, body] of [
    ['text/plain', { 'content-type': 'text/plain' }, '{"status":"approved"}'],
    ['a form post', { 'content-type': 'application/x-www-form-urlencoded' }, 'status=approved'],
    ['no content type', {}, undefined],
  ]) {
    test(`REV-ADM-N-04 PATCH as ${label} → 415, status unchanged`, async () => {
      const { ref } = await a.order();
      await a.review(good({ ref }));
      const res = await fetch(`${srv.base}/api/admin/reviews/1`, { method: 'PATCH', headers: { ...ADMIN_AUTH, ...headers }, body });
      assert.equal(res.status, 415);
      assert.deepEqual(await res.json(), { error: 'Send JSON.' });
      assert.equal(rowsIn(srv.db)[0].status, 'pending');
    });
  }

  for (const [id, status, code, error] of [
    ['abc', 'approved', 400, 'Invalid review id.'],
    ['1.5', 'approved', 400, 'Invalid review id.'],
    ['1', 'deleted', 400, 'Invalid status.'],
    ['1', 'Approved', 400, 'Invalid status.'],
    ['1', '', 400, 'Invalid status.'],
    ['1', undefined, 400, 'Invalid status.'],
    ['1', ['approved'], 400, 'Invalid status.'],
    ['999', 'approved', 404, 'Review not found.'],
    ['0', 'approved', 404, 'Review not found.'],
    ['-1', 'approved', 404, 'Review not found.'],
  ]) {
    test(`REV-ADM-N-05 PATCH /api/admin/reviews/${id} {status: ${JSON.stringify(status)}} → ${code} "${error}"`, async () => {
      const { ref } = await a.order();
      await a.review(good({ ref }));
      const res = await a.call('PATCH', `/api/admin/reviews/${id}`, { status }, ADMIN_AUTH);
      assert.equal(res.status, code);
      assert.deepEqual(await res.json(), { error });
      assert.equal(rowsIn(srv.db)[0].status, 'pending');
    });
  }
});

// ================================================================ database
describe('REV-DB reviews table', () => {
  test('REV-DB-P-01 a new database has the reviews table with the agreed columns', () => {
    const db = openDb(':memory:');
    assert.deepEqual(db.prepare('PRAGMA table_info(reviews)').all().map((c) => c.name),
      ['id', 'order_id', 'name', 'rating', 'comment', 'status', 'created_at']);
  });

  test('REV-DB-P-02 a database made before reviews existed gets the table on startup; orders are kept', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cake-reviews-'));
    const file = join(dir, 'old.db');
    try {
      let db = openDb(file);
      db.exec('DROP TABLE reviews');
      db.prepare("INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents, status) VALUES (?, 1, '6in', '2026-12-12', 'pickup', 'Old', 'o@example.com', '1234567', 85000, 'completed')").run(REF);
      db.close();
      db = openDb(file);
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'reviews'").get().n, 1);
      assert.equal(db.prepare('SELECT ref FROM orders').get().ref, REF);
      db.prepare('INSERT INTO reviews (order_id, name, rating, comment) VALUES (1, ?, 5, ?)').run('Old', COMMENT);
      assert.equal(db.prepare('SELECT status FROM reviews').get().status, 'pending', 'default status');
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('REV-DB-N-01 the table itself refuses ratings 0 and 6, unknown statuses, a second review and an unknown order', () => {
    const db = openDb(':memory:');
    db.prepare("INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents) VALUES (?, 1, '6in', '2026-12-12', 'pickup', 'A', 'a@example.com', '1234567', 85000)").run(REF);
    const ins = db.prepare('INSERT INTO reviews (order_id, name, rating, comment, status) VALUES (?, ?, ?, ?, ?)');
    assert.throws(() => ins.run(1, 'A', 0, COMMENT, 'pending'), /CHECK/);
    assert.throws(() => ins.run(1, 'A', 6, COMMENT, 'pending'), /CHECK/);
    assert.throws(() => ins.run(1, 'A', 5, COMMENT, 'deleted'), /CHECK/);
    assert.throws(() => ins.run(999, 'A', 5, COMMENT, 'pending'), /FOREIGN KEY/);
    ins.run(1, 'A', 5, COMMENT, 'pending');
    assert.throws(() => ins.run(1, 'B', 4, COMMENT, 'pending'), /UNIQUE/);
  });
});

// ================================================================ fake DOM for the two pages
class FakeEl {
  constructor(tag, { id = '', cls = '', attrs = {} } = {}) {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.attrs = { ...attrs };
    this._cls = new Set(cls.split(/\s+/).filter(Boolean));
    this.children = [];
    this.parent = null;
    this.listeners = {};
    this.value = '';
    this._text = '';
    this.disabled = false;
    const c = this._cls;
    this.classList = {
      add: (x) => c.add(x), remove: (x) => c.delete(x), contains: (x) => c.has(x),
      toggle: (x, f) => { const on = f === undefined ? !c.has(x) : !!f; if (on) c.add(x); else c.delete(x); return on; },
    };
  }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls.clear(); for (const x of String(v).split(/\s+/).filter(Boolean)) this._cls.add(x); }
  get hidden() { return this._cls.has('hidden'); }
  get textContent() { return this._text + this.children.map((ch) => (typeof ch === 'string' ? ch : ch.textContent)).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
  set outerHTML(_) { throw new Error('outerHTML must not be used'); }
  insertAdjacentHTML() { throw new Error('insertAdjacentHTML must not be used'); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  append(...nodes) { for (const n of nodes) { if (n instanceof FakeEl) n.parent = this; this.children.push(n); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((x) => x !== this); this.parent = null; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  all() { return this.children.filter((x) => x instanceof FakeEl).flatMap((x) => [x, ...x.all()]); }
  matches(sel) {
    if (sel.startsWith('.')) return this._cls.has(sel.slice(1));
    const m = sel.match(/^\[([a-z-]+)="([^"]*)"\]$/);
    if (m) return this.attrs[m[1]] === m[2];
    throw new Error(`selector not supported by the fake DOM: ${sel}`);
  }
  querySelector(sel) { return this.all().find((x) => x.matches(sel)) ?? null; }
  querySelectorAll(sel) { return this.all().filter((x) => x.matches(sel)); }
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const flush = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
const AsyncFunction = (async () => {}).constructor;
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete globalThis.document;
});

/** The page's own inline module script, with its import line checked and removed. */
function inlineScript(html, importLine) {
  const src = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(src, 'inline module script not found');
  assert.ok(src.includes(importLine), 'the page script imports something unexpected');
  return src.replace(importLine, '');
}
const REVIEWS_SCRIPT = inlineScript(reviewsHtml, "import { getJson, el } from '/js/common.js';");
const ADMIN_SCRIPT = inlineScript(adminHtml, "import { el } from '/js/common.js';");

const FIELDS = ['ref', 'name', 'rating', 'comment'];

/** Runs public/reviews.html's script. respond(url, opts) plays the server. */
async function loadReviewsPage({ search = '', respond }) {
  const ids = {};
  const make = (tag, id, cls = '', attrs = {}) => {
    const htmlTag = reviewsHtml.match(new RegExp(`<(\\w+)[^>]*\\bid="${id}"[^>]*>`));
    assert.ok(htmlTag, `#${id} not in reviews.html`);
    assert.equal(htmlTag[1].toUpperCase(), tag.toUpperCase(), `#${id} tag`);
    return (ids[id] = new FakeEl(tag, { id, cls: htmlTag[0].match(/\bclass="([^"]*)"/)?.[1] ?? cls, attrs }));
  };
  make('p', 'summary');
  make('ul', 'reviews');
  const form = make('form', 'review-form');
  form.append(make('p', 'form-error'), make('p', 'thanks'));
  const inputs = {};
  for (const f of FIELDS) {
    const field = new FakeEl('div', { cls: 'field', attrs: { 'data-field': f } });
    if (f !== 'rating') field.append((inputs[f] = make(f === 'comment' ? 'textarea' : 'input', f)));
    form.append(field);
  }
  form.append(make('button', 'send'));
  form.ref = inputs.ref;
  form.comment = inputs.comment;
  form.name = 'the form\'s own name'; // like a real <form>: form.name is not the input
  form.rating = null; // checked radio value, or null
  form.elements = { namedItem: (n) => inputs[n] ?? null };
  form.reset = () => { for (const i of Object.values(inputs)) i.value = ''; form.rating = null; };
  class FakeFormData {
    constructor(f) {
      assert.equal(f, form);
      this.entries = [['ref', inputs.ref.value], ['name', inputs.name.value], ...(form.rating ? [['rating', form.rating]] : []), ['comment', inputs.comment.value]];
    }
    [Symbol.iterator]() { return this.entries[Symbol.iterator](); }
  }
  const calls = [];
  globalThis.fetch = async (url, opts) => { calls.push({ url, opts }); return respond(url, opts); };
  globalThis.document = { getElementById: (id) => ids[id] ?? null, createElement: (t) => new FakeEl(t) };
  await new AsyncFunction('getJson', 'el', 'location', 'FormData', REVIEWS_SCRIPT)(getJson, el, { search }, FakeFormData);
  const page = { ids, form, inputs, calls };
  page.fieldOf = (f) => form.querySelector(`[data-field="${f}"]`);
  page.errorOf = (f) => page.fieldOf(f).querySelector('.error-text')?.textContent ?? null;
  page.submit = async () => {
    let prevented = false;
    await form.listeners.submit({ preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true, 'no full-page submit');
  };
  page.items = () => ids.reviews.children.map((li) => ({
    cls: li.className,
    stars: li.children[0].textContent,
    label: li.children[0].getAttribute('aria-label'),
    text: li.children[1].textContent,
    meta: li.children[2].textContent,
  }));
  return page;
}
const listBody = (reviews, count = reviews.length, average = null) => ({ reviews, count, average, limits: REVIEW_LIMITS, locale: LOCALE });
const sample = (o = {}) => ({ name: 'Asha K.', rating: 4, comment: COMMENT, created_at: '2026-12-08 06:30:00', cake_name: 'Red Velvet', ...o });

describe('REV-UI public/reviews.html (fake DOM)', () => {
  test('REV-UI-P-01 markup: the four fields, rating radios 5…1, hidden error and thanks, #write heading, shared header and footer', () => {
    const markup = reviewsHtml.slice(0, reviewsHtml.indexOf('<script'));
    assert.deepEqual([...markup.matchAll(/data-field="([^"]*)"/g)].map((m) => m[1]), FIELDS);
    assert.deepEqual([...markup.matchAll(/<input type="radio" name="rating" value="(\d)">/g)].map((m) => m[1]), ['5', '4', '3', '2', '1']);
    assert.match(reviewsHtml, /<p class="form-error hidden" id="form-error" role="alert"><\/p>/);
    assert.match(reviewsHtml, /<p class="flash hidden" id="thanks" role="status">Thank you! Your review will appear once we've read it.<\/p>/);
    assert.match(reviewsHtml, /<h2 id="write">Write a review<\/h2>/);
    assert.match(reviewsHtml, /<form id="review-form" class="panel" novalidate>/);
  });

  test('REV-UI-P-02 two reviews → "★ 4.5 out of 5 from 2 reviews", list in server order with stars, text and "name · cake · Month Year"', async () => {
    const page = await loadReviewsPage({ respond: () => json(200, listBody([sample({ rating: 5 }), sample({ name: 'Ravi', rating: 4, comment: 'Great!\nWill order again.', created_at: '2026-11-15 09:00:00', cake_name: 'Lemon Drizzle' })], 2, 4.5)) });
    assert.equal(page.ids.summary.textContent, '★ 4.5 out of 5 from 2 reviews');
    assert.deepEqual(page.items(), [
      { cls: 'review', stars: '★★★★★', label: '5 out of 5 stars', text: COMMENT, meta: 'Asha K. · Red Velvet · December 2026' },
      { cls: 'review', stars: '★★★★☆', label: '4 out of 5 stars', text: 'Great!\nWill order again.', meta: 'Ravi · Lemon Drizzle · November 2026' },
    ]);
    assert.deepEqual(page.calls.map((c) => c.url), ['/api/reviews']);
  });

  test('REV-UI-B-01 one review → singular "from 1 review", whole average shown with one decimal (5.0)', async () => {
    const page = await loadReviewsPage({ respond: () => json(200, listBody([sample({ rating: 5 })], 1, 5)) });
    assert.equal(page.ids.summary.textContent, '★ 5.0 out of 5 from 1 review');
  });

  test('REV-UI-B-02 rating 1 → "★☆☆☆☆"', async () => {
    const page = await loadReviewsPage({ respond: () => json(200, listBody([sample({ rating: 1 })], 1, 1)) });
    assert.equal(page.items()[0].stars, '★☆☆☆☆');
  });

  test('REV-UI-B-03 no reviews → the "be the first" line and an empty list', async () => {
    const page = await loadReviewsPage({ respond: () => json(200, listBody([], 0, null)) });
    assert.equal(page.ids.summary.textContent, 'No reviews yet. Be the first to tell us how your cake was!');
    assert.deepEqual(page.ids.reviews.children, []);
  });

  test('REV-UI-P-03 the name and comment boxes get maxLength from the server limits (the input, not form.name)', async () => {
    const page = await loadReviewsPage({ respond: () => json(200, listBody([])) });
    assert.equal(page.inputs.name.maxLength, L.nameMax);
    assert.equal(page.inputs.comment.maxLength, L.commentMax);
    // form.name is the <form>'s own name attribute, not the input (only mentioned in a comment).
    assert.doesNotMatch(REVIEWS_SCRIPT.replace(/\/\/.*$/gm, ''), /form\.name\b/);
  });

  for (const [label, respond] of [['500', () => json(500, { error: 'x' })], ['network error', () => { throw new TypeError('offline'); }]]) {
    test(`REV-UI-N-01 reviews fail to load (${label}) → sorry message; the form still works`, async () => {
      let first = true;
      const page = await loadReviewsPage({
        respond: (url, opts) => {
          if (first) { first = false; return respond(); }
          return json(201, { ok: true });
        },
      });
      assert.equal(page.ids.summary.textContent, 'Sorry, reviews could not be loaded. Please refresh the page.');
      page.inputs.ref.value = REF;
      await page.submit();
      assert.equal(page.ids.thanks.hidden, false);
    });
  }

  test('REV-UI-P-04 ?ref= fills the reference box (a link from the track page)', async () => {
    const page = await loadReviewsPage({ search: `?ref=${REF}`, respond: () => json(200, listBody([])) });
    assert.equal(page.inputs.ref.value, REF);
  });

  test('REV-UI-P-05 sending: POST /api/reviews as JSON with the four fields; on 201 the form is reset and thanks shown', async () => {
    const p = await loadReviewsPage({ respond: (url, opts) => (opts?.method === 'POST' ? json(201, { ok: true }) : json(200, listBody([]))) });
    p.inputs.ref.value = REF;
    p.inputs.name.value = 'Asha';
    p.form.rating = '4';
    p.inputs.comment.value = COMMENT;
    await p.submit();
    const post = p.calls.at(-1);
    assert.equal(post.url, '/api/reviews');
    assert.equal(post.opts.method, 'POST');
    assert.deepEqual(post.opts.headers, { 'Content-Type': 'application/json' });
    assert.deepEqual(JSON.parse(post.opts.body), { ref: REF, name: 'Asha', rating: '4', comment: COMMENT });
    assert.equal(p.ids.thanks.hidden, false);
    assert.equal(p.ids['form-error'].hidden, true);
    assert.deepEqual([p.inputs.ref.value, p.inputs.name.value, p.inputs.comment.value, p.form.rating], ['', '', '', null]);
    assert.equal(p.ids.send.disabled, false);
  });

  test('REV-UI-N-02 400 errors → each message under its own field, "Please check the highlighted fields."; thanks hidden', async () => {
    const errors = { ref: MSG.notDone, rating: MSG.rating, comment: MSG.short };
    const p = await loadReviewsPage({ respond: (url, opts) => (opts?.method === 'POST' ? json(400, { errors }) : json(200, listBody([]))) });
    p.inputs.name.value = 'Asha';
    await p.submit();
    assert.equal(JSON.parse(p.calls.at(-1).opts.body).rating, undefined, 'no rating chosen → no rating sent');
    for (const f of FIELDS) {
      assert.equal(p.errorOf(f), errors[f] ?? null, f);
      assert.equal(p.fieldOf(f).classList.contains('has-error'), f in errors, f);
    }
    assert.equal(p.ids['form-error'].textContent, 'Please check the highlighted fields.');
    assert.equal(p.ids['form-error'].hidden, false);
    assert.equal(p.ids.thanks.hidden, true);
    assert.equal(p.inputs.name.value, 'Asha', 'what was typed is kept');
    assert.equal(p.ids.send.disabled, false);
  });

  test('REV-UI-E-01 a second try clears the old field errors before showing new ones (no duplicates)', async () => {
    let n = 0;
    const p = await loadReviewsPage({
      respond: (url, opts) => {
        if (opts?.method !== 'POST') return json(200, listBody([]));
        n += 1;
        return n === 1 ? json(400, { errors: { ref: MSG.ref, name: MSG.nameEmpty } }) : json(400, { errors: { ref: MSG.already } });
      },
    });
    await p.submit();
    await p.submit();
    assert.equal(p.fieldOf('ref').querySelectorAll('.error-text').length, 1);
    assert.equal(p.errorOf('ref'), MSG.already);
    assert.equal(p.errorOf('name'), null);
    assert.equal(p.fieldOf('name').classList.contains('has-error'), false);
  });

  for (const [label, respond] of [
    ['415 {error}', () => json(415, { error: 'Send JSON.' })],
    ['500 not JSON', () => new Response('oops', { status: 500 })],
    ['network failure', () => { throw new TypeError('offline'); }],
  ]) {
    test(`REV-UI-N-03 ${label} on send → "Sorry, something went wrong. Please try again."; button enabled again`, async () => {
      const p = await loadReviewsPage({ respond: (url, opts) => (opts?.method === 'POST' ? respond() : json(200, listBody([]))) });
      p.inputs.comment.value = COMMENT;
      await p.submit();
      assert.equal(p.ids['form-error'].textContent, 'Sorry, something went wrong. Please try again.');
      assert.equal(p.ids['form-error'].hidden, false);
      assert.equal(p.ids.thanks.hidden, true);
      assert.equal(p.inputs.comment.value, COMMENT, 'nothing is lost');
      assert.equal(p.ids.send.disabled, false);
    });
  }

  test('REV-UI-E-02 HTML in a review is shown as text (no innerHTML anywhere in the page)', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    const p = await loadReviewsPage({ respond: () => json(200, listBody([sample({ name: evil, comment: evil, cake_name: evil })], 1, 4)) });
    assert.equal(p.items()[0].text, evil);
    assert.ok(p.items()[0].meta.startsWith(evil));
    assert.doesNotMatch(reviewsHtml, /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/);
  });

  test('REV-UI-E-03 end to end against the real app: write, approve, then the page lists it', async () => {
    const srv = await startServer();
    try {
      const a = api(srv);
      const { ref } = await a.order();
      const viaApp = (url, opts) => realFetch(`${srv.base}${url}`, opts);
      const p = await loadReviewsPage({ search: `?ref=${encodeURIComponent(`https://x.example/track.html?ref=${ref}`)}`, respond: viaApp });
      p.inputs.name.value = 'Asha K.';
      p.form.rating = '5';
      p.inputs.comment.value = COMMENT;
      await p.submit();
      assert.equal(p.ids.thanks.hidden, false);
      assert.equal((await a.setStatus(1, 'approved')).status, 200);
      const again = await loadReviewsPage({ respond: viaApp });
      assert.equal(again.ids.summary.textContent, '★ 5.0 out of 5 from 1 review');
      assert.equal(again.items()[0].text, COMMENT);
      assert.match(again.items()[0].meta, /^Asha K\. · Red Velvet · \w+ \d{4}$/);
    } finally {
      await srv.close();
    }
  });
});

// ================================================================ views/admin-reviews.html
async function loadAdminPage(respond) {
  const ids = {
    status: new FakeEl('p', { id: 'status' }),
    rows: new FakeEl('tbody', { id: 'rows' }),
    'table-wrap': new FakeEl('div', { id: 'table-wrap', cls: 'table-wrap hidden' }),
  };
  for (const id of Object.keys(ids)) assert.match(adminHtml, new RegExp(`id="${id}"`));
  const calls = [];
  const alerts = [];
  globalThis.fetch = async (url, opts) => { calls.push({ url, opts }); return respond(url, opts); };
  globalThis.document = { getElementById: (id) => ids[id] ?? null, createElement: (t) => new FakeEl(t) };
  const rejections = [];
  const onRejection = (e) => rejections.push(e);
  process.on('unhandledRejection', onRejection);
  await new AsyncFunction('el', 'alert', ADMIN_SCRIPT)(el, (m) => alerts.push(m));
  await flush();
  const page = {
    ids, calls, alerts, rejections,
    done: () => process.off('unhandledRejection', onRejection),
    rows: () => ids.rows.children.map((tr) => ({
      cls: tr.className,
      cells: tr.children.map((td) => td.textContent),
      select: tr.children[4].children[0],
    })),
    async change(i, value) {
      const select = page.rows()[i].select;
      select.value = value;
      await select.listeners.change();
      await flush();
      return select;
    },
  };
  return page;
}
const adminRow = (o = {}) => ({
  id: 1, name: 'Asha K.', rating: 4, comment: COMMENT, status: 'pending', created_at: '2026-12-08 06:30:00',
  ref: REF, customer_name: 'Asha Kulkarni', cake_name: 'Red Velvet', ...o,
});
const adminBody = (reviews) => ({ reviews, statuses: REVIEW_STATUSES, locale: LOCALE });

describe('REV-AUI views/admin-reviews.html (fake DOM)', () => {
  test('REV-AUI-P-01 rows: name + comment, stars, cake + "by <customer>", date, status select with friendly labels', async () => {
    const p = await loadAdminPage(() => json(200, adminBody([adminRow(), adminRow({ id: 2, status: 'approved', rating: 5, name: 'Ravi' })])));
    try {
      const [r1, r2] = p.rows();
      assert.equal(r1.cls, 'pending');
      assert.deepEqual(r1.cells.slice(0, 4), [`Asha K.${COMMENT}`, '★★★★☆', 'Red Velvetby Asha Kulkarni', '8 Dec 2026']);
      assert.deepEqual(r1.select.children.map((o) => [o.attrs.value, o.textContent, !!o.selected]),
        [['pending', 'Waiting for approval', true], ['approved', 'Approved (shown)', false], ['hidden', 'Hidden', false]]);
      assert.equal(r1.select.getAttribute('aria-label'), 'Status for review 1');
      assert.equal(r2.cls, 'approved');
      assert.equal(p.ids.status.textContent, '2 reviews, 1 waiting for approval');
      assert.equal(p.ids['table-wrap'].hidden, false);
    } finally { p.done(); }
  });

  test('REV-AUI-B-01 one review → singular "1 review, 0 waiting for approval"; none → the empty message, table hidden', async () => {
    const one = await loadAdminPage(() => json(200, adminBody([adminRow({ status: 'hidden' })])));
    one.done();
    assert.equal(one.ids.status.textContent, '1 review, 0 waiting for approval');
    const none = await loadAdminPage(() => json(200, adminBody([])));
    none.done();
    assert.equal(none.ids.status.textContent, 'No reviews yet. Customers can write one once their order is completed.');
    assert.equal(none.ids['table-wrap'].hidden, true);
  });

  test('REV-AUI-N-01 list fails (401) → "Sorry, the reviews could not be loaded."', async () => {
    const p = await loadAdminPage(() => json(401, { error: 'x' }));
    p.done();
    assert.equal(p.ids.status.textContent, 'Sorry, the reviews could not be loaded. Please refresh the page.');
  });

  test('REV-AUI-P-02 changing the select sends PATCH /api/admin/reviews/<id> as JSON, then reloads the list', async () => {
    let status = 'pending';
    const p = await loadAdminPage((url, opts) => {
      if (opts?.method === 'PATCH') { status = JSON.parse(opts.body).status; return json(200, { ok: true }); }
      return json(200, adminBody([adminRow({ status })]));
    });
    try {
      await p.change(0, 'approved');
      const patch = p.calls.find((c) => c.opts?.method === 'PATCH');
      assert.equal(patch.url, '/api/admin/reviews/1');
      assert.deepEqual(patch.opts.headers, { 'Content-Type': 'application/json' });
      assert.deepEqual(JSON.parse(patch.opts.body), { status: 'approved' });
      assert.equal(p.calls.filter((c) => c.url === '/api/admin/reviews').length, 2, 'reloaded');
      assert.equal(p.rows()[0].cls, 'approved');
      assert.deepEqual(p.alerts, []);
    } finally { p.done(); }
  });

  test('REV-AUI-N-02 PATCH answered 400 → alert once, the list is reloaded with the saved status', async () => {
    const p = await loadAdminPage((url, opts) => (opts?.method === 'PATCH' ? json(400, { error: 'Invalid status.' }) : json(200, adminBody([adminRow()]))));
    try {
      await p.change(0, 'hidden');
      assert.deepEqual(p.alerts, ['Could not change the status. Please try again.']);
      assert.equal(p.rows()[0].select.children.find((o) => o.selected).attrs.value, 'pending');
    } finally { p.done(); }
  });

  // Regression for REV-BUG-02: a network failure on the PATCH threw inside the change handler, so there was
  // no message, the select stayed disabled and the promise was rejected (unhandled in the browser).
  test('REV-AUI-N-03 PATCH network failure → alert, the select is usable again with the saved value, nothing thrown', async () => {
    let online = true;
    const p = await loadAdminPage((url, opts) => {
      if (opts?.method === 'PATCH' || !online) throw new TypeError('Failed to fetch');
      return json(200, adminBody([adminRow()]));
    });
    try {
      online = false; // the reload fails too, so the old row (and its select) stays on screen
      const select = await p.change(0, 'approved');
      assert.deepEqual(p.alerts, ['Could not change the status. Please try again.']);
      assert.equal(select.disabled, false, 'select stays disabled');
      assert.equal(select.value, 'pending', 'shows the status that is really saved');
      assert.deepEqual(p.rejections, []);
    } finally { p.done(); }
  });

  test('REV-AUI-E-01 HTML in names, comments and cake names is shown as text; the page uses no innerHTML', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    const p = await loadAdminPage(() => json(200, adminBody([adminRow({ name: evil, comment: evil, customer_name: evil, cake_name: evil })])));
    p.done();
    assert.equal(p.rows()[0].cells[0], `${evil}${evil}`);
    assert.doesNotMatch(adminHtml, /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/);
  });

  test('REV-AUI-E-02 markup: noindex, not linked from public pages, every change request sends JSON', () => {
    assert.match(adminHtml, /<meta name="robots" content="noindex">/);
    const calls = [...adminHtml.matchAll(/fetch\(([^;]*?)\)(?:\.catch\([^)]*\)[^)]*\))?\s*;/gs)].map((m) => m[1]).filter((c) => /method/.test(c));
    assert.equal(calls.length, 1);
    assert.match(calls[0], /headers:\s*\{\s*'Content-Type':\s*'application\/json'\s*\}/);
    assert.match(calls[0], /body:\s*JSON\.stringify\(/);
  });
});
