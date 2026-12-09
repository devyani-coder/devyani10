// FAQ page and the three policy pages (test cycle 2026-12-08): public/faq.html, privacy.html, terms.html,
// refunds.html. The FAQ script is read from the real file and run against a tiny fake DOM; the policy
// facts are checked against src/config.js and the running app (in-memory database, random port).
// Case IDs (FAQ-*, POL-*) match docs/test-reports/2026-12-08-reviews-faq-policies.md. Nothing touches data/cakes.db.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { getJson, moneyFormatter } from '../public/js/common.js';
import {
  MIN_LEAD_DAYS, MAX_LEAD_DAYS, DELIVERY_FEE_CENTS, MAX_MESSAGE_LENGTH, SIZES, LOGIN_DAYS,
  SPECIAL_WINDOW_DAYS, CURRENCY, LOCALE,
} from '../src/config.js';
import { REVIEW_LIMITS } from '../src/reviews.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const publicFiles = readdirSync(new URL('../public/', import.meta.url));
const faqHtml = read('public/faq.html');
const POLICIES = ['privacy.html', 'terms.html', 'refunds.html'];
const html = Object.fromEntries([...POLICIES, 'faq.html'].map((p) => [p, read(`public/${p}`)]));
const money = moneyFormatter(CURRENCY, LOCALE);

/** Visible text of <main>, tags removed, entities decoded, spaces collapsed. */
const mainText = (page) => html[page].match(/<main>([\s\S]*?)<\/main>/)[1]
  .replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const mainLinks = (page) => [...html[page].match(/<main>([\s\S]*?)<\/main>/)[1].matchAll(/<a href="([^"]*)"/g)].map((m) => m[1]);

async function withServer(fn) {
  const app = createApp({ db: openDb(':memory:'), adminPassword: 'info-test', now: () => new Date(2026, 11, 8, 12) });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

// ================================================================ FAQ
const FAQ_IMPORT = "import { getJson, moneyFormatter } from '/js/common.js';";
const FAQ_SCRIPT = (() => {
  const src = faqHtml.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(src?.includes(FAQ_IMPORT), 'the FAQ script imports something unexpected');
  return src.replace(FAQ_IMPORT, '');
})();
const FAQ_KEYS = [...faqHtml.matchAll(/<span data-faq="([a-z]+)"><\/span>/g)].map((m) => m[1]);
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete globalThis.document;
});

/** Runs the FAQ script; respond(url) plays the server. Returns { key: text } for every [data-faq] span. */
async function runFaq(respond) {
  const spans = FAQ_KEYS.map((k) => ({ dataset: { faq: k }, textContent: '' }));
  const requests = [];
  globalThis.fetch = async (url) => { requests.push(url); return respond(url); };
  globalThis.document = { querySelectorAll: (sel) => { assert.equal(sel, '[data-faq]'); return spans; } };
  await new (async () => {}).constructor('getJson', 'moneyFormatter', FAQ_SCRIPT)(getJson, moneyFormatter);
  return { values: spans.map((s) => [s.dataset.faq, s.textContent]), requests };
}
const SIZES_TEXT = `${Object.values(SIZES).map((s) => (s.extraCents ? `${s.label} (+${money(s.extraCents)})` : s.label)).join(', ')}.`;

describe('FAQ public/faq.html', () => {
  test('FAQ-P-01 eleven questions, each a <details class="faq"> with one <summary> and an answer; no duplicates', () => {
    const items = [...faqHtml.matchAll(/<details class="faq">\s*<summary>([^<]+)<\/summary>\s*<p>[\s\S]*?<\/p>\s*<\/details>/g)].map((m) => m[1]);
    assert.equal(items.length, 11);
    assert.equal((faqHtml.match(/<details\b/g) ?? []).length, 11);
    assert.equal(new Set(items).size, 11);
    for (const q of items) assert.match(q, /\?$/, q);
    assert.match(faqHtml, /<h1>FAQs<\/h1>/);
  });

  test('FAQ-P-02 the numbers come from the real /api/menu: lead, max, sizes, delivery fee, message length', async () => {
    assert.deepEqual(FAQ_KEYS, ['lead', 'max', 'sizes', 'delivery', 'message']);
    await withServer(async (base) => {
      const { values, requests } = await runFaq((url) => realFetch(`${base}${url}`));
      assert.deepEqual(requests, ['/api/menu']);
      assert.deepEqual(values, [
        ['lead', String(MIN_LEAD_DAYS)],
        ['max', String(MAX_LEAD_DAYS)],
        ['sizes', SIZES_TEXT],
        ['delivery', money(DELIVERY_FEE_CENTS)],
        ['message', String(MAX_MESSAGE_LENGTH)],
      ]);
      assert.equal(SIZES_TEXT, '6" (serves 8), 8" (serves 12) (+₹300), 10" (serves 20) (+₹600).');
    });
  });

  test('FAQ-P-03 changed settings show without editing the page (lead 3, max 60, ₹150.50 delivery, one size)', async () => {
    const menu = {
      minLeadDays: 3, maxLeadDays: 60, deliveryFeeCents: 15050, maxMessageLength: 25,
      sizes: { '6in': { label: '6" (serves 8)', extraCents: 0 } }, currency: CURRENCY, locale: LOCALE,
    };
    const { values } = await runFaq(() => Response.json(menu));
    assert.deepEqual(Object.fromEntries(values), { lead: '3', max: '60', sizes: '6" (serves 8).', delivery: '₹150.50', message: '25' });
  });

  for (const [label, respond] of [
    ['500', () => new Response('{}', { status: 500 })],
    ['network failure', () => { throw new TypeError('offline'); }],
    ['HTML instead of JSON', () => new Response('<html>', { status: 200 })],
    ['JSON without sizes', () => Response.json({ minLeadDays: 2, currency: CURRENCY, locale: LOCALE })],
  ]) {
    test(`FAQ-N-01 menu ${label} → every number shows "…", nothing thrown`, async () => {
      const { values } = await runFaq(respond);
      assert.deepEqual(values.map(([, t]) => t), FAQ_KEYS.map(() => '…'));
    });
  }

  test('FAQ-E-01 the answers state the same rules as the code (pay on pickup/delivery, guest orders, reviews after completion, specials window)', () => {
    const text = mainText('faq.html');
    assert.match(text, /You pay when you pick up your cake or when it's delivered\. We don't take payment online\./);
    assert.match(text, /You can order as a guest/);
    assert.match(text, /Once your order is completed, open it on Track my order and choose "Leave a review"/);
    assert.match(text, new RegExp(`ordered for the ${SPECIAL_WINDOW_DAYS} days before the occasion or the day itself`));
  });

  test('FAQ-E-02 every link in the answers opens a page that exists (same site)', () => {
    for (const href of mainLinks('faq.html')) {
      assert.match(href, /^\/[a-z]+\.html(#[a-z]+)?$/, href);
      assert.ok(publicFiles.includes(href.slice(1).split('#')[0]), href);
    }
    assert.ok(mainLinks('faq.html').includes('/reviews.html#write'));
    assert.match(read('public/reviews.html'), /id="write"/, 'the #write anchor exists');
  });

  test('FAQ-E-03 the FAQ script only writes text (no innerHTML)', () => {
    assert.doesNotMatch(faqHtml, /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/);
    assert.match(FAQ_SCRIPT, /span\.textContent = /);
  });
});

// ================================================================ policy pages
describe('POL privacy, terms and refunds pages', () => {
  for (const page of POLICIES) {
    test(`POL-P-01 ${page}: one h1, "Last updated 8 December 2026", a contact link, policy styling`, () => {
      assert.equal((html[page].match(/<h1>/g) ?? []).length, 1);
      assert.match(html[page], /<p class="hint">Last updated 8 December 2026<\/p>/);
      assert.ok(mainLinks(page).includes('/contact.html'));
      assert.match(html[page], /<article class="info-page policy">/);
      for (const href of mainLinks(page)) assert.ok(publicFiles.includes(href.slice(1)), href);
    });

    test(`POL-N-01 ${page}: no real-looking contact details (no email address, phone number or street address)`, () => {
      const text = mainText(page);
      assert.doesNotMatch(text, /@|\d{5,}|\+\d|\bwww\.|https?:/);
      // The only off-site URLs allowed are the shared Google Fonts <link>s in <head> (logo font); its
      // `wght@1,600` is not an email. Everything else, head or body, is still checked.
      const withoutFontLinks = html[page].replace(/<link rel="(?:preconnect|stylesheet)" href="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^"]*"(?: crossorigin)?>/g, '');
      assert.doesNotMatch(withoutFontLinks, /href="(mailto|tel|https?):|[\w.+-]+@[\w-]+\.[\w.]+/);
    });

    test(`POL-N-02 ${page}: no scripts other than the shared header/footer ones, no innerHTML`, () => {
      const scripts = [...html[page].matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
      assert.deepEqual(scripts, ['/js/account.js', '/js/nav.js', '/js/footer.js'].map((s) => `<script type="module" src="${s}">`));
      assert.doesNotMatch(html[page], /\.innerHTML\b/);
    });
  }

  test('POL-P-02 terms: notice, how far ahead and the delivery fee match config.js', () => {
    const text = mainText('terms.html');
    assert.match(text, new RegExp(`at least ${MIN_LEAD_DAYS} days' notice and can be placed up to ${MAX_LEAD_DAYS} days ahead`));
    assert.ok(text.includes(`${money(DELIVERY_FEE_CENTS)} for delivery`), text);
    assert.match(text, /you pay when you pick up your cake or when it's delivered/);
  });

  // Regression for POL-BUG-02: terms said specials could be ordered "for the week before their occasion",
  // but the code (SPECIAL_WINDOW_DAYS, specialDateError) also accepts the occasion day itself.
  test('POL-P-03 terms: the special-occasion window says the 7 days before or the day itself', () => {
    assert.match(mainText('terms.html'), new RegExp(`only be ordered for the ${SPECIAL_WINDOW_DAYS} days before their occasion or the day itself`));
  });

  test(`POL-P-04 privacy: one login cookie for up to ${LOGIN_DAYS} days, removed on log out, no tracking cookies`, () => {
    const text = mainText('privacy.html');
    assert.match(text, new RegExp(`We use one cookie, and only if you log in: it keeps you logged in on that browser for up to ${LOGIN_DAYS} days and is removed when you log out`));
    assert.match(text, /We don't use advertising or tracking cookies/);
    const appJs = read('src/app.js');
    assert.equal((appJs.match(/res\.cookie\(/g) ?? []).length, 1, 'the app sets exactly one cookie');
  });

  test('POL-P-05 privacy: guests get no cookie at all; a login sets only cake_session, for LOGIN_DAYS, and log out clears it', async () => {
    await withServer(async (base) => {
      for (const path of ['/', '/api/menu', '/reviews.html', '/api/reviews', '/api/shop']) {
        assert.deepEqual((await realFetch(`${base}${path}`)).headers.getSetCookie(), [], path);
      }
      const reg = await realFetch(`${base}/api/account/register`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Test', username: 'policy.test', password: 'cake1234' }),
      });
      const cookies = reg.headers.getSetCookie();
      assert.equal(cookies.length, 1);
      assert.match(cookies[0], /^cake_session=[0-9a-f]{64}; Max-Age=(\d+);/);
      assert.equal(Number(cookies[0].match(/Max-Age=(\d+)/)[1]), LOGIN_DAYS * 86400);
      const out = await realFetch(`${base}/api/account/logout`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: cookies[0].split(';')[0] }, body: '{}',
      });
      assert.match(out.headers.getSetCookie()[0], /^cake_session=;.*Expires=Thu, 01 Jan 1970/);
    });
  });

  // Regression for POL-BUG-01: privacy said the order page never shows the address, but the confirmation
  // page shows the customer's name and, for delivery, the address (track.html shows neither).
  test('POL-P-06 privacy: what the order and track pages show matches the pages (no email/phone anywhere; address only on the order page)', () => {
    const text = mainText('privacy.html');
    assert.doesNotMatch(text, /never show your email, phone or address/);
    assert.match(text, /Your order page and the track page never show your email or phone number\. The order page shows your name and delivery address, so keep its link to yourself; the track page doesn't\./);
    const confirmation = read('public/confirmation.html');
    assert.match(confirmation, /order\.address/);
    assert.match(confirmation, /order\.customer_name/);
    assert.doesNotMatch(confirmation, /\.email\b|\.phone\b/);
    assert.doesNotMatch(read('public/track.html').match(/<script type="module">([\s\S]*?)<\/script>/)[1], /customer_name|\.address\b|email|phone/);
  });

  test('POL-P-07 privacy: published reviews show what the review API sends (name, rating, comment, cake, month)', async () => {
    assert.match(mainText('privacy.html'), /Published reviews show only the name you chose, the rating, the comment, the cake and the month it was written/);
    assert.deepEqual(REVIEW_LIMITS, { nameMax: 60, commentMin: 10, commentMax: 600 });
    await withServer(async (base) => {
      const body = await (await realFetch(`${base}/api/reviews`)).json();
      assert.deepEqual(body.reviews, []);
    });
    // The fields themselves are pinned in REV-PUB-P-02 (test/reviews.test.js): name, rating, comment, created_at, cake_name.
    assert.match(read('src/app.js'), /SELECT r\.name, r\.rating, r\.comment, r\.created_at, c\.name AS cake_name\s+FROM reviews r/);
  });

  test('POL-P-08 privacy: what we collect matches the order, account and review forms', () => {
    const text = mainText('privacy.html');
    for (const item of ['your name, email, phone number', 'delivery address', 'notes', 'your name and username', 'the name you choose to show, your rating and your comment']) {
      assert.ok(text.includes(item), item);
    }
    assert.match(text, /Your password is never stored, only a scrambled version of it/);
  });

  test('POL-P-09 refunds: nothing is paid in advance (no online payment exists), so cancelling costs nothing', () => {
    const text = mainText('refunds.html');
    assert.match(text, /Because you pay on pickup or delivery, nothing is charged in advance/);
    assert.match(text, /As nothing has been paid yet, there's nothing to refund\./);
    assert.doesNotMatch(read('src/app.js'), /razorpay|stripe|payment/i, 'no online payment in the app');
  });

  test('POL-E-01 every policy page is served with the anti-framing headers', async () => {
    await withServer(async (base) => {
      for (const page of [...POLICIES, 'faq.html', 'reviews.html']) {
        const res = await realFetch(`${base}/${page}`);
        assert.equal(res.status, 200, page);
        assert.equal(res.headers.get('x-frame-options'), 'DENY');
        assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
        assert.equal(await res.text(), read(`public/${page}`));
      }
    });
  });
});
