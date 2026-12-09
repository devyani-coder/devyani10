// Checks on the browser code in public/ and views/ that can run without a browser
// (test cycle 2026-12-04). Case IDs (UI-*) match the test report.
// Helper functions that live inside the pages are read from the real files, so these
// tests exercise the shipped code rather than a copy.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { moneyFormatter, formatDate } from '../public/js/common.js';
import { addDays as serverAddDays } from '../src/orders.js';
import { CURRENCY, LOCALE, SIZES, DELIVERY_FEE_CENTS, STARTER_CAKES } from '../src/config.js';
import { CAKE_LIMITS, validateCake } from '../src/cakes.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

/** Pulls `function name(...) { ... }` (top-level braces only) out of a source file and returns it as a callable. */
function extractFunction(source, name) {
  let start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `function ${name} not found`);
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) {
      return new Function(`${source.slice(start, i + 1)}; return ${name};`)();
    }
  }
  throw new Error(`unbalanced braces in ${name}`);
}

const adminCakesHtml = read('views/admin-cakes.html');
const rupeesToPaise = extractFunction(adminCakesHtml, 'rupeesToPaise');
const clientAddDays = extractFunction(read('public/js/order.js'), 'addDays');

describe('UI-P-01 money and dates as the pages show them', () => {
  const money = moneyFormatter(CURRENCY, LOCALE);
  for (const [cents, shown] of [
    [STARTER_CAKES[0].basePriceCents, '₹850'],
    [85050, '₹850.50'],
    [STARTER_CAKES[0].basePriceCents + SIZES['10in'].extraCents + DELIVERY_FEE_CENTS, '₹1,550'],
    [CAKE_LIMITS.maxPriceCents, '₹1,00,000'],
    [CAKE_LIMITS.minPriceCents, '₹1'],
  ]) {
    test(`${cents} paise is shown as ${shown}`, () => {
      assert.equal(money(cents), shown);
    });
  }

  test('formatDate shows the same calendar day it was given (no timezone shift)', () => {
    assert.equal(formatDate('2026-12-06', LOCALE), 'Sunday, 6 December 2026');
    assert.equal(formatDate('2028-02-29', LOCALE), 'Tuesday, 29 February 2028');
    assert.equal(formatDate('2027-01-01', LOCALE), 'Friday, 1 January 2027');
  });
});

describe('UI-P-02 / UI-N-01 / UI-B-01 price box on the cakes page (rupeesToPaise)', () => {
  for (const [text, paise] of [
    ['850', 85000],
    ['850.50', 85050],
    ['850.5', 85050],
    ['1,050', 105000],
    ['₹ 1,050', 105000],
    [' 999.50 ', 99950],
    ['4.35', 435], // 4.35 * 100 is 434.999... in floating point
    ['0.29', 29], // 0.29 * 100 is 28.999... in floating point
    ['1,00,000', CAKE_LIMITS.maxPriceCents],
    ['1', CAKE_LIMITS.minPriceCents],
  ]) {
    test(`accepts ${JSON.stringify(text)} as ${paise} paise`, () => {
      assert.equal(rupeesToPaise(text), paise);
    });
  }

  for (const text of ['', 'abc', '850.505', '-5', '1e3', '.5', '850.', '8５0', '850 rupees', 'NaN', 'Infinity']) {
    test(`rejects ${JSON.stringify(text)}`, () => {
      assert.ok(Number.isNaN(rupeesToPaise(text)));
    });
  }

  test('the Edit form shows every price in a way that parses back to the same paise', () => {
    // Same expression as startEdit() in views/admin-cakes.html.
    assert.match(adminCakesHtml, /c\.base_price_cents % 100 \? \(c\.base_price_cents \/ 100\)\.toFixed\(2\) : String\(c\.base_price_cents \/ 100\)/);
    const shown = (cents) => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));
    for (let cents = CAKE_LIMITS.minPriceCents; cents <= 200000; cents += 7) {
      assert.equal(rupeesToPaise(shown(cents)), cents, `round trip failed for ${cents}`);
    }
    assert.equal(rupeesToPaise(shown(CAKE_LIMITS.maxPriceCents)), CAKE_LIMITS.maxPriceCents);
  });
});

describe('UI-P-03 the order form computes the same date limits as the server', () => {
  test('client addDays matches server addDays for every day of 2026-2028 and both lead times', () => {
    for (let d = new Date(Date.UTC(2026, 0, 1)); d.getUTCFullYear() < 2029; d.setUTCDate(d.getUTCDate() + 1)) {
      const day = d.toISOString().slice(0, 10);
      for (const n of [2, 90]) assert.equal(clientAddDays(day, n), serverAddDays(day, n), `${day} + ${n}`);
    }
  });
});

describe('UI-P-04 the live price preview uses the server formula', () => {
  // Updated 2026-12-09: design extras are added too (the real totals are checked in design.test.js).
  test('order.js totals base + size extra + design extras + delivery fee, from /api/menu values', () => {
    const src = read('public/js/order.js');
    assert.match(
      src,
      /const total = \(cake\?\.base_price_cents \?\? 0\) \+ \(size\?\.extraCents \?\? 0\) \+ designExtra \+ \(delivery \? menu\.deliveryFeeCents : 0\);/,
    );
  });
});

describe('UI-E-01 user text is never inserted as HTML', () => {
  const files = [
    ...readdirSync(new URL('../public/', import.meta.url)).filter((f) => f.endsWith('.html')).map((f) => `public/${f}`),
    ...readdirSync(new URL('../public/js/', import.meta.url)).map((f) => `public/js/${f}`),
    ...readdirSync(new URL('../views/', import.meta.url)).map((f) => `views/${f}`),
  ];
  for (const file of files) {
    test(`${file} uses no innerHTML / outerHTML / insertAdjacentHTML / document.write`, () => {
      const code = read(file).replace(/\/\*\*[\s\S]*?\*\//g, ''); // ignore doc comments that mention innerHTML
      assert.doesNotMatch(code, /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/);
    });
  }
});

describe('UI-E-02 admin pages', () => {
  test('are not inside public/ (so they cannot be served without the login)', () => {
    const publicFiles = readdirSync(new URL('../public/', import.meta.url), { recursive: true }).map(String);
    assert.equal(publicFiles.some((f) => /admin/i.test(f)), false);
  });

  for (const file of ['views/admin.html', 'views/admin-cakes.html']) {
    test(`${file}: every fetch that changes data sends JSON`, () => {
      const src = read(file);
      const calls = [...src.matchAll(/fetch\(([^;]*?)\)\s*;?/gs)].map((m) => m[1]);
      const changing = calls.filter((c) => /method/.test(c));
      assert.ok(changing.length > 0, 'expected at least one changing request');
      for (const call of changing) {
        assert.match(call, /headers:\s*\{\s*'Content-Type':\s*'application\/json'\s*\}/);
        assert.match(call, /body:\s*JSON\.stringify\(/);
      }
    });
  }

  test("views/admin-cakes.html send() really sends a JSON body and header", async () => {
    const send = extractFunction(adminCakesHtml, 'send');
    const calls = [];
    globalThis.fetch = ((orig) => {
      const stub = async (url, opts) => calls.push([url, opts]);
      stub.restore = () => (globalThis.fetch = orig);
      return stub;
    })(globalThis.fetch);
    try {
      await send('PUT', '/api/admin/cakes/3', { name: 'X', available: false });
    } finally {
      globalThis.fetch.restore();
    }
    assert.deepEqual(calls, [[
      '/api/admin/cakes/3',
      { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"name":"X","available":false}' },
    ]]);
  });
});

describe('UI-E-03 page text follows src/config.js', () => {
  test(
    'the menu footer does not hard-code the lead time',
    // Regression for BUG-06 (fixed): the footer used to hard-code "2 days' notice" instead of using minLeadDays.
    () => {
      assert.doesNotMatch(read('public/index.html'), /\b2 days' notice/);
    },
  );
});

// Regression for BUG-07 (found in the browser run, K-06): with an empty or unreadable price the
// cakes form used to stop in the browser and show only the price error, hiding the errors for
// name, flavour and description. It now sends the price as null so the server reports every field.
describe('UI-N-07 cakes form reports every invalid field even when the price is unreadable', () => {
  test('the submit handler does not return early on a bad price', () => {
    assert.doesNotMatch(adminCakesHtml, /return showErrors\(/);
  });

  test('an empty form sent the way the page sends it gets an error for all four fields', () => {
    const body = JSON.parse(JSON.stringify({
      name: '', flavour: '', description: '', basePriceCents: rupeesToPaise(''), available: true,
    }));
    assert.equal(body.basePriceCents, null);
    const { errors } = validateCake(body);
    assert.deepEqual(Object.keys(errors).sort(), ['basePriceCents', 'description', 'flavour', 'name']);
  });
});

// Regression for BUG-05 (confirmed in the browser run, UI-E-04): if the network failed while the
// owner changed an order status or hid/showed a cake, the control stayed disabled and no message
// appeared (the dropdown even kept showing the unsaved status).
describe('UI-E-04 admin controls recover from a network failure', () => {
  test('hide/show: the button is enabled again and the owner is told', async () => {
    const setAvailable = extractFunction(adminCakesHtml, 'setAvailable');
    const alerts = [];
    let loaded = false;
    Object.assign(globalThis, {
      send: () => Promise.reject(new TypeError('Failed to fetch')),
      payloadFrom: (c) => ({ name: c.name }),
      alert: (msg) => alerts.push(msg),
      load: async () => { loaded = true; },
    });
    try {
      const btn = { disabled: false };
      await setAvailable({ id: 1, name: 'X' }, false, btn);
      assert.equal(btn.disabled, false);
      assert.deepEqual(alerts, ['Could not update the cake. Please try again.']);
      assert.equal(loaded, false);
    } finally {
      for (const k of ['send', 'payloadFrom', 'alert', 'load']) delete globalThis[k];
    }
  });

  test('order status: the PATCH failure is caught and the old status is put back', () => {
    const admin = read('views/admin.html');
    assert.match(admin, /method: 'PATCH'[\s\S]*?\}\)\.catch\(\(\) => null\)/);
    assert.match(admin, /if \(!res\?\.ok\) \{\s*select\.value = order\.status;/);
  });
});

describe('UI-E-05 order form phone field does not disagree with the server rule (BUG-02 fix verification)', () => {
  test('the phone input has no pattern and no length limit below the server limit of 20', () => {
    const input = read('public/order.html').match(/<input[^>]*\bid="phone"[^>]*>/)?.[0];
    assert.ok(input, 'phone input not found in order.html');
    assert.match(input, /type="tel"/);
    assert.doesNotMatch(input, /\bpattern=/);
    const max = input.match(/\bmaxlength="(\d+)"/i)?.[1];
    assert.ok(max === undefined || Number(max) >= 20, `maxlength ${max} is below 20`);
    assert.doesNotMatch(input, /\bminlength=/i);
  });

  test('order.js sets no phone pattern or length at run time', () => {
    assert.doesNotMatch(read('public/js/order.js'), /phone\.(pattern|maxLength|minLength)|setCustomValidity/);
  });
});
