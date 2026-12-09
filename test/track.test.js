// "Track your order" page, public/track.html (test cycle 2026-12-07).
// Case IDs (TRK-*) match the "Track your order" section of docs/test-reports/2026-12-04-cake-shop.md.
// Server tests use their own in-memory database on a random port; nothing touches data/cakes.db.
// The page's own inline script is read from the real file and run against a tiny fake DOM,
// so these tests exercise the shipped code rather than a copy.
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { moneyFormatter, formatDate, el, getJson } from '../public/js/common.js';
import { CURRENCY, LOCALE, SIZES, DELIVERY_FEE_CENTS, STARTER_CAKES, ORDER_STATUSES } from '../src/config.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const trackHtml = read('public/track.html');

const PASSWORD = 'track-test-secret';
// Local-time constructor so localDate(now()) is '2026-12-07' in every timezone.
const NOW = new Date(2026, 11, 7, 12, 0, 0);
const ADMIN_AUTH = { authorization: `Basic ${Buffer.from(`owner:${PASSWORD}`).toString('base64')}` };
const JSON_HEADERS = { 'content-type': 'application/json' };
const RED_VELVET_ID = STARTER_CAKES.findIndex((c) => c.name === 'Red Velvet') + 1;

const REF = '3f2b8c1e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const NO_REF_ERROR = 'Please enter your order reference. It looks like 3f2b8c1e-1a2b-4c3d-8e9f-0a1b2c3d4e5f.';
const NOT_FOUND_ERROR = "We couldn't find an order with that reference. Please check it and try again.";
const GENERIC_ERROR = 'Something went wrong. Please try again in a moment.';

// ---------------------------------------------------------------- server helpers
async function startServer() {
  const db = openDb(':memory:');
  const app = createApp({ db, adminPassword: PASSWORD, now: () => NOW });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
  return { db, base, close };
}

const validOrder = (overrides = {}) => ({
  cakeId: RED_VELVET_ID,
  size: '8in',
  message: 'Happy 30th',
  neededOn: '2026-12-10',
  fulfilment: 'pickup',
  customerName: 'Asha Secretname',
  email: 'asha.private@example.com',
  phone: '+91 98765-43210',
  notes: 'Nut allergy (private note)',
  ...overrides,
});

// ---------------------------------------------------------------- fake browser for the page script
class FakeEl {
  constructor(tag, cls = '', id = '') {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this._cls = new Set(cls.split(/\s+/).filter(Boolean));
    this.attrs = {};
    this.children = [];
    this.textContent = '';
    this.value = '';
    this.listeners = {};
    this._disabled = false;
    this.releases = 0; // how many times `disabled` went from true back to false
    const cl = this._cls;
    this.classList = {
      add: (c) => cl.add(c),
      remove: (c) => cl.delete(c),
      contains: (c) => cl.has(c),
      toggle: (c, force) => {
        const on = force === undefined ? !cl.has(c) : Boolean(force);
        if (on) cl.add(c);
        else cl.delete(c);
        return on;
      },
    };
  }
  get className() { return [...this._cls].join(' '); }
  set className(v) {
    this._cls.clear();
    for (const c of String(v).split(/\s+/).filter(Boolean)) this._cls.add(c);
  }
  get disabled() { return this._disabled; }
  set disabled(v) {
    if (this._disabled && !v) this.releases++;
    this._disabled = Boolean(v);
  }
  get hidden() { return this._cls.has('hidden'); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
  get allText() { return [this.textContent, ...this.children.map((c) => (typeof c === 'string' ? c : c.allText))].join(' '); }
}

const PAGE_IDS = ['track-form', 'ref', 'error', 'result', 'find', 'headline', 'explain', 'steps', 'details', 'review-cta', 'review-link'];

/** Builds a fake element for every id the script uses, with the classes written in track.html. */
function pageElements() {
  const els = {};
  for (const id of PAGE_IDS) {
    const tag = trackHtml.match(new RegExp(`<(\\w+)[^>]*\\bid="${id}"[^>]*>`));
    assert.ok(tag, `#${id} not found in track.html`);
    const cls = tag[0].match(/\bclass="([^"]*)"/)?.[1] ?? '';
    els[id] = new FakeEl(tag[1], cls, id);
  }
  return els;
}

const SCRIPT = (() => {
  const src = trackHtml.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(src, 'inline module script not found');
  const importLine = "import { getJson, moneyFormatter, formatDate, el } from '/js/common.js';";
  const whatsappImport = "import { setWhatsappMessage } from '/js/whatsapp.js';"; // added 2026-12-09
  assert.ok(src.includes(importLine), 'the page script imports something unexpected');
  assert.ok(src.includes(whatsappImport), 'the page script no longer imports whatsapp.js');
  return src.replace(importLine, '').replace(whatsappImport, '');
})();

const realFetch = globalThis.fetch;
let loaded; // the page loaded in the current test, cleaned up in afterEach

/**
 * Runs track.html's script with `search` as location.search. `respond(url)` plays the server:
 * it returns a Response or throws (network failure).
 */
let whatsappCopies = 0;
async function loadPage({ search = '', respond = () => { throw new Error('unexpected fetch'); } } = {}) {
  const els = pageElements();
  // The real whatsapp.js, a fresh copy per page (it keeps the link and message in module state), with a test
  // number and one link, so page.whatsappHref() shows the chat message the page has set.
  const whatsapp = await import(`../public/js/whatsapp.js?track=${++whatsappCopies}`);
  const waLink = { classList: { toggle() {} }, href: '' };
  whatsapp.setWhatsappChat('https://wa.me/919876543210');
  whatsapp.addWhatsappLink(waLink);
  const replaced = [];
  const fetchCalls = [];
  const page = { els, replaced, fetchCalls, whatsappHref: () => waLink.href };
  globalThis.document = {
    getElementById: (id) => els[id] ?? null,
    createElement: (tag) => new FakeEl(tag),
  };
  const fakeFetch = async (url, opts) => {
    fetchCalls.push({ url, buttonDisabled: els.find.disabled });
    return respond(url, opts);
  };
  const run = new Function(
    'location', 'history', 'fetch', 'getJson', 'moneyFormatter', 'formatDate', 'el', 'setWhatsappMessage',
    `'use strict';${SCRIPT}`,
  );
  run({ search }, { replaceState: (...a) => replaced.push(a) }, fakeFetch, getJson, moneyFormatter, formatDate, el, whatsapp.setWhatsappMessage);
  page.submit = async (value) => {
    els.ref.value = value;
    let prevented = false;
    els['track-form'].listeners.submit({ preventDefault: () => (prevented = true) });
    assert.equal(prevented, true, 'the form must not do a full-page submit');
    await settled(page);
  };
  // Visible text of the result panel and error, as a customer would read it.
  page.text = () => [els.error, els.result, els.headline, els.explain, els.steps, els.details]
    .filter((e) => !e.hidden).map((e) => e.allText).join(' ');
  page.steps = () => els.steps.children.map((li) => ({ label: li.textContent, cls: li.className, current: li.getAttribute('aria-current') }));
  page.details = () => {
    const kids = els.details.children;
    const out = {};
    for (let i = 0; i < kids.length; i += 2) {
      assert.equal(kids[i].tagName, 'DT');
      assert.equal(kids[i + 1].tagName, 'DD');
      out[kids[i].textContent] = kids[i + 1].textContent;
    }
    return out;
  };
  loaded = page;
  await settled(page);
  return page;
}

/** Waits until every lookup started so far has finished (the button is enabled again after each). */
async function settled(page) {
  for (let i = 0; i < 5000 && page.els.find.releases < page.fetchCalls.length; i++) {
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(page.els.find.releases, page.fetchCalls.length, 'lookup did not finish');
}

const jsonResponse = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const sampleOrder = (o = {}) => ({
  ref: REF,
  cake_name: 'Red Velvet',
  size: '8in',
  message: 'Happy 30th',
  needed_on: '2026-12-10',
  fulfilment: 'pickup',
  address: '',
  customer_name: 'Asha Secretname',
  total_cents: STARTER_CAKES[RED_VELVET_ID - 1].basePriceCents + SIZES['8in'].extraCents,
  status: 'new',
  created_at: '2026-12-07 06:30:00',
  ...o,
});
const apiBody = (o) => ({ order: sampleOrder(o), sizes: SIZES, currency: CURRENCY, locale: LOCALE });
const respondWith = (o) => () => jsonResponse(200, apiBody(o));

afterEach(() => {
  delete globalThis.document;
  loaded = undefined;
});

// ================================================================ server-level tests
describe('track page over HTTP', () => {
  let srv;
  beforeEach(async () => {
    srv = await startServer();
  });
  afterEach(async () => {
    await srv.close();
  });

  async function placeOrder(overrides) {
    const res = await realFetch(`${srv.base}/api/orders`, {
      method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(validOrder(overrides)),
    });
    assert.equal(res.status, 201);
    const { ref } = await res.json();
    return { ref, id: srv.db.prepare('SELECT id FROM orders WHERE ref = ?').get(ref).id };
  }

  test('TRK-P-01 /track.html is served as HTML with the anti-framing headers', async () => {
    const res = await realFetch(`${srv.base}/track.html`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/html/);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
    assert.equal(await res.text(), trackHtml);
  });

  test('TRK-P-01b /track.html?ref=<uuid> is the same page (the query string does not change what is served)', async () => {
    const res = await realFetch(`${srv.base}/track.html?ref=${REF}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(await res.text(), trackHtml);
  });

  test('TRK-N-01 /track (no .html) and /track.html/ are 404 with the anti-framing headers', async () => {
    for (const path of ['/track', '/track.html/']) {
      const res = await realFetch(`${srv.base}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 404, path);
      assert.equal(res.headers.get('x-frame-options'), 'DENY', path);
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'", path);
    }
  });

  test('TRK-P-03 the menu and confirmation headers link to /track.html; the confirmation hint does too', async () => {
    for (const page of ['/', '/index.html', '/confirmation.html']) {
      const html = await (await realFetch(`${srv.base}${page}`)).text();
      const header = html.match(/<header class="site-header">([\s\S]*?)<\/header>/)?.[1];
      assert.ok(header, `${page}: header not found`);
      assert.match(header, /<a href="\/track\.html">Track my order<\/a>/, `${page}: header link`);
    }
    const confirmation = await (await realFetch(`${srv.base}/confirmation.html`)).text();
    assert.match(confirmation, /<p class="hint">[^]*?<a href="\/track\.html">Track my order<\/a>[^]*?<\/p>/);
  });

  test('TRK-P-03b the track page marks its own header link as the current page', () => {
    const header = trackHtml.match(/<header class="site-header">([\s\S]*?)<\/header>/)[1];
    assert.match(header, /<a href="\/track\.html" aria-current="page">Track my order<\/a>/);
  });

  test('TRK-P-04 GET /api/orders/:ref returns exactly the fields the page needs, no email/phone/notes/id', async () => {
    const { ref } = await placeOrder({ fulfilment: 'delivery', address: '12 MG Road, Pune' });
    const res = await realFetch(`${srv.base}/api/orders/${ref}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ['currency', 'locale', 'order', 'sizes']);
    assert.deepEqual(Object.keys(body.order).sort(), [
      'address', 'cake_name', 'created_at', 'customer_name', 'design', 'fulfilment', 'message', // design added 2026-12-09 ('' for normal cakes)
      'needed_on', 'ref', 'size', 'status', 'total_cents',
    ]);
    const raw = JSON.stringify(body);
    for (const secret of ['asha.private@example.com', '98765', 'Nut allergy']) {
      assert.equal(raw.includes(secret), false, `response leaks ${secret}`);
    }
    assert.equal(body.order.total_cents,
      STARTER_CAKES[RED_VELVET_ID - 1].basePriceCents + SIZES['8in'].extraCents + DELIVERY_FEE_CENTS);
  });

  for (const status of ORDER_STATUSES) {
    test(`TRK-P-05 after the owner sets "${status}", the lookup shows it and still has no email/phone`, async () => {
      const { ref, id } = await placeOrder();
      const patch = await realFetch(`${srv.base}/api/admin/orders/${id}`, {
        method: 'PATCH', headers: { ...JSON_HEADERS, ...ADMIN_AUTH }, body: JSON.stringify({ status }),
      });
      assert.equal(patch.status, 200);
      const { order } = await (await realFetch(`${srv.base}/api/orders/${ref}`)).json();
      assert.equal(order.status, status);
      assert.equal(Object.hasOwn(order, 'email'), false);
      assert.equal(Object.hasOwn(order, 'phone'), false);
    });
  }

  test('TRK-N-02 an unknown (well-formed) ref is 404 JSON', async () => {
    await placeOrder();
    const res = await realFetch(`${srv.base}/api/orders/${REF}`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Order not found.' });
  });

  test('TRK-E-01 the server matches refs exactly: an upper-case ref is 404 (the page lowercases first)', async () => {
    const { ref } = await placeOrder();
    assert.equal(ref, ref.toLowerCase(), 'refs are stored lower-case');
    const res = await realFetch(`${srv.base}/api/orders/${ref.toUpperCase()}`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Order not found.' });
    assert.equal((await realFetch(`${srv.base}/api/orders/${ref.toLowerCase()}`)).status, 200);
  });

  for (const [label, make] of [
    ['ref with one character missing', (r) => r.slice(0, -1)],
    ['ref with one extra character', (r) => `${r}0`],
    ['ref with braces', (r) => encodeURIComponent(`{${r}}`)],
    ['ref inside a pasted link', (r) => encodeURIComponent(`https://shop.example/confirmation.html?ref=${r}`)],
    ['not a UUID', () => 'hello'],
  ]) {
    test(`TRK-N-03 malformed ref (${label}) is 404 JSON`, async () => {
      const { ref } = await placeOrder();
      const res = await realFetch(`${srv.base}/api/orders/${make(ref)}`);
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), { error: 'Order not found.' });
    });
  }

  test('TRK-P-06 end to end: paste the confirmation link into the page and see the real order', async () => {
    const { ref } = await placeOrder({ fulfilment: 'delivery', address: '12 MG Road, Pune' });
    const page = await loadPage({
      respond: async (url) => {
        const res = await realFetch(`${srv.base}${url}`);
        return new Response(await res.text(), { status: res.status, headers: res.headers });
      },
    });
    await page.submit(`${srv.base}/confirmation.html?ref=${ref}`);
    assert.deepEqual(page.fetchCalls.map((c) => c.url), [`/api/orders/${ref}`]);
    assert.equal(page.els.result.hidden, false);
    assert.equal(page.els.error.hidden, true);
    assert.equal(page.els.headline.textContent, 'Order received');
    assert.deepEqual(page.details(), {
      Cake: 'Red Velvet',
      Size: SIZES['8in'].label,
      Message: 'Happy 30th',
      'Delivery on': 'Thursday, 10 December 2026',
      Total: '₹1,350 (pay on delivery)',
      Reference: ref,
    });
    for (const secret of ['Asha', 'MG Road', 'asha.private@example.com', '98765', 'Nut allergy']) {
      assert.equal(page.text().includes(secret), false, `page shows ${secret}`);
    }
    assert.deepEqual(page.replaced, [[null, '', `?ref=${ref}`]]);
  });
});

// ================================================================ page markup
describe('track.html markup', () => {
  test('TRK-P-02 has the form, input, button, error, result and progress elements', () => {
    assert.match(trackHtml, /<form id="track-form"[^>]*\bnovalidate\b/);
    assert.match(trackHtml, /<label for="ref">Order reference<\/label>/);
    assert.match(trackHtml, /<input type="text" id="ref" name="ref"/);
    assert.match(trackHtml, /<p id="error" class="form-error hidden" role="alert"><\/p>/);
    assert.match(trackHtml, /<button class="button" type="submit" id="find">Check status<\/button>/);
    assert.match(trackHtml, /<section id="result" class="panel hidden" aria-live="polite">/);
    assert.match(trackHtml, /<ol id="steps" class="steps"><\/ol>/);
    assert.match(trackHtml, /<dl id="details"><\/dl>/);
    assert.match(trackHtml, /<link rel="stylesheet" href="\/styles.css">/);
  });

  test('TRK-E-02 inserts text only via el()/textContent: no innerHTML and friends', () => {
    assert.doesNotMatch(trackHtml, /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/);
  });

  test('TRK-E-03 the script never reads the private fields of the order', () => {
    assert.doesNotMatch(SCRIPT, /customer_name|\.address\b|email|phone|notes/);
  });

  test('TRK-P-02b styles.css has the .track and .steps rules the page relies on', () => {
    const css = read('public/styles.css');
    for (const sel of ['.track ', '.steps ', '.steps li.done', '.steps li.current', '.hidden ']) {
      assert.ok(css.includes(sel), `missing ${sel}`);
    }
  });
});

// ================================================================ page behaviour (fake DOM)
describe('track page: finding the reference in what the customer typed', () => {
  for (const [label, typed] of [
    ['a bare reference', REF],
    ['the whole confirmation link', `https://cakes.example/confirmation.html?ref=${REF}`],
    ['a relative link', `/confirmation.html?ref=${REF}`],
    ['a track link', `https://cakes.example/track.html?ref=${REF}#top`],
    ['the reference with spaces and a new line around it', `  \n${REF}\t `],
    ['the reference inside a sentence', `My order is ${REF}, thanks`],
  ]) {
    test(`TRK-P-07 ${label} -> looks up ${REF}`, async () => {
      const page = await loadPage({ respond: respondWith() });
      await page.submit(typed);
      assert.deepEqual(page.fetchCalls.map((c) => c.url), [`/api/orders/${REF}`]);
      assert.equal(page.els.result.hidden, false);
    });
  }

  test('TRK-E-04 an upper-case reference is lowercased for the lookup and the URL', async () => {
    const page = await loadPage({ respond: respondWith() });
    await page.submit(REF.toUpperCase());
    assert.deepEqual(page.fetchCalls.map((c) => c.url), [`/api/orders/${REF}`]);
    assert.deepEqual(page.replaced, [[null, '', `?ref=${REF}`]]);
  });

  test('TRK-E-05 two references pasted: the first one is used', async () => {
    const other = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const page = await loadPage({ respond: respondWith() });
    await page.submit(`${REF} ${other}`);
    assert.deepEqual(page.fetchCalls.map((c) => c.url), [`/api/orders/${REF}`]);
  });

  for (const [label, typed] of [
    ['an empty box', ''],
    ['only spaces', '   '],
    ['plain words', 'my cake order'],
    ['the numeric order id', '42'],
    ['a reference without dashes', REF.replaceAll('-', '')],
    ['a link without a reference', 'https://cakes.example/confirmation.html'],
    ['non-hex letters in the reference', REF.replace('3f2b', '3g2b')],
  ]) {
    test(`TRK-N-04 ${label} -> inline error, no request`, async () => {
      const page = await loadPage();
      await page.submit(typed);
      assert.equal(page.fetchCalls.length, 0);
      assert.equal(page.els.error.hidden, false);
      assert.equal(page.els.error.textContent, NO_REF_ERROR);
      assert.equal(page.els.result.hidden, true);
      assert.equal(page.els.find.disabled, false);
      assert.deepEqual(page.replaced, []);
    });
  }

  test('TRK-B-01 one character short in the last group -> inline error, no request', async () => {
    const page = await loadPage();
    await page.submit(REF.slice(0, -1));
    assert.equal(page.fetchCalls.length, 0);
    assert.equal(page.els.error.textContent, NO_REF_ERROR);
  });

  test('TRK-B-02 one character too many in the last group -> the first 36 characters are looked up', async () => {
    const page = await loadPage({ respond: () => jsonResponse(404, { error: 'Order not found.' }) });
    await page.submit(`${REF}0`);
    assert.deepEqual(page.fetchCalls.map((c) => c.url), [`/api/orders/${REF}`]);
    assert.equal(page.els.error.textContent, NOT_FOUND_ERROR);
  });

  for (const ref of ['00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff']) {
    test(`TRK-B-03 the extreme reference ${ref} is accepted and looked up`, async () => {
      const page = await loadPage({ respond: () => jsonResponse(404, { error: 'Order not found.' }) });
      await page.submit(ref);
      assert.deepEqual(page.fetchCalls.map((c) => c.url), [`/api/orders/${ref}`]);
    });
  }
});

describe('track page: status headline, explanation and progress bar', () => {
  const cases = [
    ['new', 'pickup', 'Order received', "We've got your order and will contact you soon to confirm it.",
      ['current', '', '', ''], 0],
    ['confirmed', 'delivery', 'Order confirmed', "Your order is confirmed and we'll bake it fresh for the day you need it.",
      ['done', 'current', '', ''], 1],
    ['ready', 'pickup', 'Ready for pickup', 'Your cake is ready. Please collect it and pay at the shop.',
      ['done', 'done', 'current', ''], 2],
    ['ready', 'delivery', 'Ready for delivery', 'Your cake is ready and will be delivered soon. Please pay on delivery.',
      ['done', 'done', 'current', ''], 2],
    ['completed', 'pickup', 'Completed', 'Your cake has been picked up. Enjoy!',
      ['done', 'done', 'done', 'done'], 3],
    ['completed', 'delivery', 'Completed', 'Your cake has been delivered. Enjoy!',
      ['done', 'done', 'done', 'done'], 3],
  ];
  for (const [status, fulfilment, headline, explain, classes, currentAt] of cases) {
    test(`TRK-P-08 ${status} (${fulfilment}): "${headline}"`, async () => {
      const page = await loadPage({ respond: respondWith({ status, fulfilment, address: fulfilment === 'delivery' ? '1 Road' : '' }) });
      await page.submit(REF);
      assert.equal(page.els.headline.textContent, headline);
      assert.equal(page.els.explain.textContent, explain);
      assert.equal(page.els.steps.hidden, false);
      assert.deepEqual(page.steps(), ['Received', 'Confirmed', 'Ready', 'Completed'].map((label, i) => ({
        label, cls: classes[i], current: i === currentAt ? 'step' : null,
      })));
    });
  }

  for (const fulfilment of ['pickup', 'delivery']) {
    test(`TRK-P-09 cancelled (${fulfilment}): headline and explanation, progress bar hidden`, async () => {
      const page = await loadPage({ respond: respondWith({ status: 'cancelled', fulfilment }) });
      await page.submit(REF);
      assert.equal(page.els.headline.textContent, 'Order cancelled');
      assert.equal(page.els.explain.textContent,
        'This order was cancelled. If you did not expect this, please contact the shop.');
      assert.equal(page.els.steps.hidden, true);
      assert.equal(page.els.result.hidden, false);
    });
  }

  test('TRK-E-06 a cancelled lookup followed by an active one shows the progress bar again', async () => {
    let status = 'cancelled';
    const page = await loadPage({ respond: () => jsonResponse(200, apiBody({ status })) });
    await page.submit(REF);
    assert.equal(page.els.steps.hidden, true);
    status = 'ready';
    await page.submit(REF);
    assert.equal(page.els.steps.hidden, false);
    assert.equal(page.els.headline.textContent, 'Ready for pickup');
  });

  test('TRK-E-07 an unknown future status shows a neutral headline and no step as current', async () => {
    const page = await loadPage({ respond: respondWith({ status: 'baking' }) });
    await page.submit(REF);
    assert.equal(page.els.headline.textContent, 'Order status');
    assert.equal(page.els.explain.textContent, 'baking');
    assert.deepEqual(page.steps().map((s) => [s.cls, s.current]), Array(4).fill(['', null]));
  });

  test('TRK-P-14 every status the owner can set has its own wording (none falls through to the default)', async () => {
    for (const status of ORDER_STATUSES) {
      const page = await loadPage({ respond: respondWith({ status }) });
      await page.submit(REF);
      assert.notEqual(page.els.headline.textContent, 'Order status', status);
    }
  });
});

describe('track page: order details', () => {
  test('TRK-P-10 pickup order: cake, size label, message, date, total and reference', async () => {
    const page = await loadPage({ respond: respondWith() });
    await page.submit(REF);
    assert.deepEqual(page.details(), {
      Cake: 'Red Velvet',
      Size: SIZES['8in'].label,
      Message: 'Happy 30th',
      'Pickup on': 'Thursday, 10 December 2026',
      Total: '₹1,250 (pay on pickup)',
      Reference: REF,
    });
    assert.equal(page.els.details.children.at(-1).className, 'ref');
  });

  test('TRK-N-05 the page never shows name, address, email or phone even if the API sent them', async () => {
    const page = await loadPage({
      respond: respondWith({
        fulfilment: 'delivery', address: '12 MG Road, Pune', customer_name: 'Asha Secretname',
        email: 'asha.private@example.com', phone: '+91 98765-43210', notes: 'Nut allergy',
      }),
    });
    await page.submit(REF);
    const text = page.text();
    assert.match(text, /Red Velvet/);
    for (const secret of ['Asha', 'MG Road', 'asha.private@example.com', '98765', 'Nut allergy']) {
      assert.equal(text.includes(secret), false, `page shows ${secret}`);
    }
    assert.deepEqual(Object.keys(page.details()), ['Cake', 'Size', 'Message', 'Delivery on', 'Total', 'Reference']);
  });

  test('TRK-B-04 no message on the cake is shown as a dash', async () => {
    const page = await loadPage({ respond: respondWith({ message: '' }) });
    await page.submit(REF);
    assert.equal(page.details().Message, '—');
  });

  test('TRK-B-05 paise are shown when the total is not whole rupees; whole rupees without decimals', async () => {
    const page = await loadPage({ respond: respondWith({ total_cents: 85050 }) });
    await page.submit(REF);
    assert.equal(page.details().Total, '₹850.50 (pay on pickup)');
  });

  test('TRK-E-08 a size the page does not know is shown as stored', async () => {
    const page = await loadPage({ respond: respondWith({ size: '12in' }) });
    await page.submit(REF);
    assert.equal(page.details().Size, '12in');
  });

  test('TRK-E-09 HTML in the cake name and message is shown as plain text', async () => {
    const cake_name = '<img src=x onerror=alert(1)>';
    const message = '<script>alert(1)</script>';
    const page = await loadPage({ respond: respondWith({ cake_name, message }) });
    await page.submit(REF);
    assert.equal(page.details().Cake, cake_name);
    assert.equal(page.details().Message, message);
  });

  test('TRK-E-10 leap day and year-end dates are shown on the right day', async () => {
    for (const [needed_on, shown] of [['2028-02-29', 'Tuesday, 29 February 2028'], ['2026-12-31', 'Thursday, 31 December 2026']]) {
      const page = await loadPage({ respond: respondWith({ needed_on }) });
      await page.submit(REF);
      assert.equal(page.details()['Pickup on'], shown);
    }
  });
});

describe('track page: errors, button and URL', () => {
  test('TRK-N-06 404 -> "couldn\'t find" error, result hidden, URL unchanged', async () => {
    const page = await loadPage({ respond: () => jsonResponse(404, { error: 'Order not found.' }) });
    await page.submit(REF);
    assert.equal(page.els.error.textContent, NOT_FOUND_ERROR);
    assert.equal(page.els.error.hidden, false);
    assert.equal(page.els.result.hidden, true);
    assert.deepEqual(page.replaced, []);
  });

  for (const [label, respond] of [
    ['500 from the server', () => jsonResponse(500, { error: 'Something went wrong.' })],
    ['400 from the server', () => jsonResponse(400, { error: 'Bad request.' })],
    ['network failure', () => { throw new TypeError('Failed to fetch'); }],
    ['200 with an HTML body (e.g. a proxy page)', () => new Response('<html>oops</html>', { status: 200 })],
    ['200 with JSON missing the order', () => jsonResponse(200, { sizes: SIZES, currency: CURRENCY, locale: LOCALE })],
  ]) {
    test(`TRK-N-07 ${label} -> generic error, button enabled again, URL unchanged`, async () => {
      const page = await loadPage({ respond });
      await page.submit(REF);
      assert.equal(page.els.error.textContent, GENERIC_ERROR);
      assert.equal(page.els.error.hidden, false);
      assert.equal(page.els.result.hidden, true);
      assert.equal(page.els.find.disabled, false);
      assert.deepEqual(page.replaced, []);
    });
  }

  test('TRK-P-11 the button is disabled while the lookup runs and enabled afterwards', async () => {
    const page = await loadPage({ respond: respondWith() });
    await page.submit(REF);
    assert.deepEqual(page.fetchCalls.map((c) => c.buttonDisabled), [true]);
    assert.equal(page.els.find.disabled, false);
  });

  test('TRK-P-12 a successful lookup replaces the URL with ?ref=<uuid> (bookmarkable)', async () => {
    const page = await loadPage({ respond: respondWith() });
    await page.submit(`https://cakes.example/confirmation.html?ref=${REF.toUpperCase()}`);
    assert.deepEqual(page.replaced, [[null, '', `?ref=${REF}`]]);
  });

  test('TRK-E-11 an error after a successful lookup hides the old result and clears on the next success', async () => {
    let found = true;
    const page = await loadPage({
      respond: () => (found ? jsonResponse(200, apiBody()) : jsonResponse(404, { error: 'Order not found.' })),
    });
    await page.submit(REF);
    assert.equal(page.els.result.hidden, false);
    found = false;
    await page.submit(REF);
    assert.equal(page.els.result.hidden, true);
    assert.equal(page.els.error.textContent, NOT_FOUND_ERROR);
    await page.submit('nonsense');
    assert.equal(page.els.error.textContent, NO_REF_ERROR);
    found = true;
    await page.submit(REF);
    assert.equal(page.els.error.hidden, true);
    assert.equal(page.els.result.hidden, false);
  });
});

describe('track page: opened with ?ref= in the address', () => {
  test('TRK-P-13 /track.html?ref=<uuid> fills the box and looks the order up straight away', async () => {
    const page = await loadPage({ search: `?ref=${REF}`, respond: respondWith({ status: 'ready' }) });
    assert.equal(page.els.ref.value, REF);
    assert.deepEqual(page.fetchCalls.map((c) => c.url), [`/api/orders/${REF}`]);
    assert.equal(page.els.headline.textContent, 'Ready for pickup');
    assert.deepEqual(page.replaced, [[null, '', `?ref=${REF}`]]);
  });

  test('TRK-E-12 ?ref= holding a whole (encoded) confirmation link still finds the reference', async () => {
    const link = encodeURIComponent(`https://cakes.example/confirmation.html?ref=${REF}`);
    const page = await loadPage({ search: `?ref=${link}`, respond: respondWith() });
    assert.deepEqual(page.fetchCalls.map((c) => c.url), [`/api/orders/${REF}`]);
    assert.deepEqual(page.replaced, [[null, '', `?ref=${REF}`]]);
  });

  for (const search of ['', '?ref=', '?other=1']) {
    test(`TRK-B-06 "${search}" -> no lookup and no error on load`, async () => {
      const page = await loadPage({ search });
      assert.equal(page.fetchCalls.length, 0);
      assert.equal(page.els.error.hidden, true);
      assert.equal(page.els.result.hidden, true);
      assert.equal(page.els.ref.value, '');
    });
  }

  test('TRK-N-08 ?ref=<garbage> on load -> inline error, no request', async () => {
    const page = await loadPage({ search: '?ref=%3Cscript%3E' });
    assert.equal(page.fetchCalls.length, 0);
    assert.equal(page.els.ref.value, '<script>');
    assert.equal(page.els.error.textContent, NO_REF_ERROR);
  });
});

// ================================================================ "Leave a review" button (2026-12-08)
// Case IDs TRK-REV-* match docs/test-reports/2026-12-08-reviews-faq-policies.md.
describe('track page: Leave a review button', () => {
  test('TRK-REV-P-00 markup: hidden by default, a button linking to /reviews.html (works as a plain link)', () => {
    assert.match(trackHtml, /<p id="review-cta" class="review-cta hidden"><a class="button" id="review-link" href="\/reviews.html">Leave a review<\/a><\/p>/);
    const at = trackHtml.indexOf('id="review-cta"');
    assert.ok(at > trackHtml.indexOf('<dl id="details">') && at < trackHtml.indexOf('</section>', trackHtml.indexOf('id="result"')),
      'inside the result panel, after the details');
  });

  for (const fulfilment of ['pickup', 'delivery']) {
    test(`TRK-REV-P-01 completed (${fulfilment}) → button shown, linking to /reviews.html?ref=<ref>#write`, async () => {
      const page = await loadPage({ respond: respondWith({ status: 'completed', fulfilment }) });
      await page.submit(REF);
      assert.equal(page.els['review-cta'].hidden, false);
      assert.equal(page.els['review-link'].href, `/reviews.html?ref=${REF}#write`);
    });
  }

  for (const status of [...ORDER_STATUSES.filter((s) => s !== 'completed'), 'baking']) {
    test(`TRK-REV-N-01 status "${status}" → no review button`, async () => {
      const page = await loadPage({ respond: respondWith({ status }) });
      await page.submit(REF);
      assert.equal(page.els.result.hidden, false);
      assert.equal(page.els['review-cta'].hidden, true);
    });
  }

  test('TRK-REV-E-01 a completed lookup followed by a ready one hides the button again', async () => {
    let status = 'completed';
    const page = await loadPage({ respond: () => jsonResponse(200, apiBody({ status })) });
    await page.submit(REF);
    assert.equal(page.els['review-cta'].hidden, false);
    status = 'ready';
    await page.submit(REF);
    assert.equal(page.els['review-cta'].hidden, true);
  });

  test('TRK-REV-E-02 the reference in the link is URL-encoded (whatever the API sends cannot add parameters)', async () => {
    const odd = `${REF}&x=1#y`;
    const page = await loadPage({ respond: respondWith({ status: 'completed', ref: odd }) });
    await page.submit(REF);
    assert.equal(page.els['review-link'].href, `/reviews.html?ref=${encodeURIComponent(odd)}#write`);
  });

  test('TRK-REV-E-03 opened with ?ref= for a completed order → the button shows straight away', async () => {
    const page = await loadPage({ search: `?ref=${REF}`, respond: respondWith({ status: 'completed' }) });
    assert.equal(page.els['review-cta'].hidden, false);
  });
});
