// About us and Contact us (test cycle 2026-12-08): GET /api/shop (contactRows in src/app.js),
// public/about.html and public/contact.html. Case IDs match docs/test-reports/2026-12-08-about-contact.md.
// SHOP_INFO is changed in memory only and restored after every test; src/config.js keeps its empty
// contact details. Each test uses its own in-memory database on a random port; data/cakes.db is never
// touched. The pages' own inline scripts are read from the real files and run against a tiny fake DOM,
// with getJson's requests sent to the real app.
import { describe, test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { SHOP_INFO } from '../src/config.js';
import { el, getJson } from '../public/js/common.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const aboutHtml = read('public/about.html');
const contactHtml = read('public/contact.html');

const ORIGINAL = structuredClone(SHOP_INFO);
const restoreShop = () => {
  for (const k of Object.keys(SHOP_INFO)) delete SHOP_INFO[k];
  Object.assign(SHOP_INFO, structuredClone(ORIGINAL));
};
/** Replaces SHOP_INFO.contact for one test (restored in afterEach). */
const setContact = (contact) => { SHOP_INFO.contact = contact; };

// ---------------------------------------------------------------- server (one per file, fresh in-memory DB)
let server;
let base;
const realFetch = globalThis.fetch;
before(async () => {
  const app = createApp({ db: openDb(':memory:'), adminPassword: 'about-test', now: () => new Date(2026, 11, 8, 12) });
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
beforeEach(restoreShop);
afterEach(() => {
  restoreShop();
  globalThis.fetch = realFetch;
  delete globalThis.document;
});

async function shop() {
  const res = await realFetch(`${base}/api/shop`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  return res.json();
}
/** Rows the API returns for these contact details. */
async function rowsFor(contact) {
  setContact(contact);
  return (await shop()).contact;
}
const only = async (field, value) => rowsFor({ [field]: value });

const FULL = {
  phone: '+91 00000 11111',
  whatsapp: '+91 00000 22222',
  instagram: '@test.cake_shop',
  email: 'hello@example.com',
  address: 'Shop 1, Example Road, Testville',
  hours: 'Tue–Sun, 10 am – 7 pm',
};
const FULL_ROWS = [
  { key: 'phone', label: 'Phone', value: '+91 00000 11111', href: 'tel:+910000011111' },
  { key: 'whatsapp', label: 'WhatsApp', value: '+91 00000 22222', href: 'https://wa.me/910000022222' },
  { key: 'instagram', label: 'Instagram', value: '@test.cake_shop', href: 'https://www.instagram.com/test.cake_shop/' },
  { key: 'email', label: 'Email', value: 'hello@example.com', href: 'mailto:hello@example.com' },
  { key: 'address', label: 'Visit us', value: 'Shop 1, Example Road, Testville', href: null },
  { key: 'hours', label: 'Opening hours', value: 'Tue–Sun, 10 am – 7 pm', href: null },
];

// ================================================================ GET /api/shop
describe('SHOP GET /api/shop', () => {
  test('SHOP-P-01 shipped config: name, tagline, story from SHOP_INFO and no contact rows (details ship empty)', async () => {
    const body = await shop();
    assert.deepEqual(Object.keys(body), ['name', 'tagline', 'story', 'contact', 'reviews']);
    assert.deepEqual(body.reviews, { count: 0, average: null }, 'a new shop has no approved reviews');
    assert.equal(body.name, ORIGINAL.name);
    assert.equal(body.tagline, ORIGINAL.tagline);
    assert.equal(body.story, ORIGINAL.story);
    assert.deepEqual(body.contact, []);
    assert.deepEqual(Object.values(ORIGINAL.contact), ['', '', '', '', '', ''], 'config.js must ship without contact details');
  });

  test('SHOP-P-02 all six details filled in → six rows with exact key, label, value, href, in order', async () => {
    assert.deepEqual(await rowsFor(FULL), FULL_ROWS);
  });

  test('SHOP-P-03 the row order is fixed, whatever order the keys are written in config.js', async () => {
    const reversed = Object.fromEntries(Object.entries(FULL).reverse());
    assert.deepEqual((await rowsFor(reversed)).map((r) => r.key), ['phone', 'whatsapp', 'instagram', 'email', 'address', 'hours']);
  });

  for (const row of FULL_ROWS) {
    test(`SHOP-P-04 only ${row.key} filled in → exactly that one row`, async () => {
      assert.deepEqual(await only(row.key, FULL[row.key]), [row]);
    });
  }

  test('SHOP-P-05 changes to SHOP_INFO show on the next request (read per request, not cached at startup)', async () => {
    SHOP_INFO.tagline = 'Changed tagline';
    SHOP_INFO.story = 'One\nTwo';
    const body = await shop();
    assert.equal(body.tagline, 'Changed tagline');
    assert.equal(body.story, 'One\nTwo');
  });

  test('SHOP-P-06 /api/shop sends the anti-framing headers and no CORS header', async () => {
    const res = await realFetch(`${base}/api/shop`);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    test(`SHOP-N-01 ${method} /api/shop → 404 JSON, SHOP_INFO unchanged`, async () => {
      const res = await realFetch(`${base}/api/shop`, { method, headers: { 'content-type': 'application/json' }, body: '{"tagline":"hacked"}' });
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), { error: 'Not found.' });
      assert.equal(SHOP_INFO.tagline, ORIGINAL.tagline);
    });
  }

  // CFG-BUG-01: contact: null in config.js made every /api/shop request a 500 (About page broken too).
  test('SHOP-E-01 contact missing, null, a string or an array → no rows and no server error', async () => {
    for (const contact of [undefined, null, 'phone: 9876543210', ['+91 00000 11111'], {}]) {
      assert.deepEqual(await rowsFor(contact), [], `contact = ${JSON.stringify(contact)}`);
    }
  });

  test('SHOP-E-02 unknown extra keys (facebook, fax) are ignored', async () => {
    assert.deepEqual(await rowsFor({ facebook: 'cakeshop', fax: '0000011111', hours: '9–5' }),
      [{ key: 'hours', label: 'Opening hours', value: '9–5', href: null }]);
  });

  test('SHOP-E-03 values are trimmed (spaces, tabs, newlines, no-break spaces) in value and href', async () => {
    const rows = await rowsFor({
      phone: '  +91 00000 11111\t',
      whatsapp: '\n+91 00000 22222 ',
      instagram: ' @test.cake_shop ',
      email: ' hello@example.com\n',
      address: '  Shop 1, Example Road, Testville  ',
      hours: '\tTue–Sun, 10 am – 7 pm ',
    });
    assert.deepEqual(rows, FULL_ROWS);
  });

  for (const v of ['', ' ', '\t\n', '   ', null, undefined, 0, 9876543210, true, ['x'], { v: 'x' }]) {
    test(`SHOP-N-02 every field = ${JSON.stringify(v) ?? 'undefined'} (empty, whitespace-only or not a string) → no rows`, async () => {
      const contact = Object.fromEntries(Object.keys(FULL).map((k) => [k, v]));
      assert.deepEqual(await rowsFor(contact), []);
    });
  }
});

// ---------------------------------------------------------------- phone
describe('SHOP-PH phone', () => {
  const ok = [
    ['1234567', '1234567', 'SHOP-PH-B-01 exactly 7 digits'],
    ['123456789012345', '123456789012345', 'SHOP-PH-B-02 exactly 15 digits'],
    ['+1234567', '+1234567', 'SHOP-PH-B-03 + and 7 digits'],
    ['+123456789012345', '+123456789012345', 'SHOP-PH-B-04 + and 15 digits'],
    ['+91 00000 11111', '+910000011111', 'SHOP-PH-P-01 spaces kept in value, removed in href'],
    ['+91-00000-11111', '+910000011111', 'SHOP-PH-P-02 dashes'],
    ['(020) 1234-5678', '02012345678', 'SHOP-PH-P-03 brackets and a dash'],
    ['+91 00000 11111', '+910000011111', 'SHOP-PH-E-01 no-break spaces'],
  ];
  for (const [input, tel, name] of ok) {
    test(`${name}: ${JSON.stringify(input)} → tel:${tel}`, async () => {
      assert.deepEqual(await only('phone', input), [{ key: 'phone', label: 'Phone', value: input.trim(), href: `tel:${tel}` }]);
    });
  }

  const bad = [
    ['123456', 'SHOP-PH-B-05 6 digits'],
    ['+123456', 'SHOP-PH-B-06 + and 6 digits'],
    ['1234567890123456', 'SHOP-PH-B-07 16 digits'],
    ['+1234567890123456', 'SHOP-PH-B-08 + and 16 digits'],
    ['call me', 'SHOP-PH-N-01 words, no digits'],
    ['12', 'SHOP-PH-N-02 too short'],
    ['++911234567', 'SHOP-PH-N-03 two leading +'],
    ['91+1234567', 'SHOP-PH-N-04 + in the middle'],
    ['1234567+', 'SHOP-PH-N-05 + at the end'],
    ['javascript:alert(1)', 'SHOP-PH-N-06 javascript: URL'],
    ['"><script>alert(1)</script>', 'SHOP-PH-N-07 HTML injection'],
    ['tel:+911234567', 'SHOP-PH-N-08 already a tel: link (letters)'],
    // PH-BUG-01: letters were dropped silently, so a note next to the number became extra digits
    // in the tel: link ("00000 11111 (after 5pm)" became tel:00000111115).
    ['00000 11111 (after 5pm)', 'SHOP-PH-N-09 number with a note in words'],
    ['call 0000011111', 'SHOP-PH-N-10 words before the number'],
    ['javascript:alert(1234567)', 'SHOP-PH-N-11 javascript: URL with 7 digits'],
    ['1234567\n<script>', 'SHOP-PH-N-12 newline then HTML'],
    ['１２３４５６７', 'SHOP-PH-E-02 full-width digits'],
  ];
  for (const [input, name] of bad) {
    test(`${name}: ${JSON.stringify(input)} → no phone row`, async () => {
      assert.deepEqual(await only('phone', input), []);
    });
  }
});

// ---------------------------------------------------------------- WhatsApp
describe('SHOP-WA WhatsApp', () => {
  const ok = [
    ['1234567', '1234567', 'SHOP-WA-B-01 exactly 7 digits'],
    ['123456789012345', '123456789012345', 'SHOP-WA-B-02 exactly 15 digits'],
    ['+91 00000 22222', '910000022222', 'SHOP-WA-P-01 leading + and spaces dropped from the link'],
    ['+91-00000-22222', '910000022222', 'SHOP-WA-P-02 dashes'],
    ['+123456789012345', '123456789012345', 'SHOP-WA-B-03 + and 15 digits'],
  ];
  for (const [input, digits, name] of ok) {
    test(`${name}: ${JSON.stringify(input)} → https://wa.me/${digits}`, async () => {
      assert.deepEqual(await only('whatsapp', input),
        [{ key: 'whatsapp', label: 'WhatsApp', value: input.trim(), href: `https://wa.me/${digits}` }]);
    });
  }

  const bad = [
    ['123456', 'SHOP-WA-B-04 6 digits'],
    ['1234567890123456', 'SHOP-WA-B-05 16 digits'],
    ['+1234567890123456', 'SHOP-WA-B-06 + and 16 digits'],
    ['++911234567', 'SHOP-WA-N-01 two leading +'],
    ['91+1234567', 'SHOP-WA-N-02 + in the middle'],
    ['message us', 'SHOP-WA-N-03 words'],
    ['javascript:alert(1)', 'SHOP-WA-N-04 javascript: URL'],
    // PH-BUG-01 (same rule as phone): a pasted link or note turned into digits of a wrong chat link.
    ['https://wa.me/910000022222', 'SHOP-WA-N-05 a wa.me link instead of a number'],
    ['https://evil.example/0000022222', 'SHOP-WA-N-06 another site\'s URL with digits'],
    ['"><img src=x onerror=alert(1234567)>', 'SHOP-WA-N-07 HTML injection with digits'],
  ];
  for (const [input, name] of bad) {
    test(`${name}: ${JSON.stringify(input)} → no WhatsApp row`, async () => {
      assert.deepEqual(await only('whatsapp', input), []);
    });
  }
});

// ---------------------------------------------------------------- Instagram
describe('SHOP-IG Instagram', () => {
  const h30 = 'a'.repeat(28) + '._';
  const ok = [
    ['test.cake_shop', 'test.cake_shop', 'SHOP-IG-P-01 plain handle'],
    ['@test.cake_shop', 'test.cake_shop', 'SHOP-IG-P-02 leading @ dropped'],
    ['Cake_Shop.99', 'Cake_Shop.99', 'SHOP-IG-P-03 capitals, digits, dot and underscore kept as written'],
    ['a', 'a', 'SHOP-IG-B-01 one character'],
    [h30, h30, 'SHOP-IG-B-02 30 characters'],
    [`@${h30}`, h30, 'SHOP-IG-B-03 @ + 30 characters'],
  ];
  for (const [input, handle, name] of ok) {
    test(`${name} → @${handle}`, async () => {
      assert.deepEqual(await only('instagram', input),
        [{ key: 'instagram', label: 'Instagram', value: `@${handle}`, href: `https://www.instagram.com/${handle}/` }]);
    });
  }

  const bad = [
    ['a'.repeat(31), 'SHOP-IG-B-04 31 characters'],
    [`@${'a'.repeat(31)}`, 'SHOP-IG-B-05 @ + 31 characters'],
    ['@', 'SHOP-IG-B-06 only @'],
    ['@@cakeshop', 'SHOP-IG-N-01 two @'],
    ['bad handle!', 'SHOP-IG-N-02 space and !'],
    ['cake-shop', 'SHOP-IG-N-03 dash'],
    ['https://www.instagram.com/cakeshop/', 'SHOP-IG-N-04 a full URL'],
    ['cakeshop/../../evil', 'SHOP-IG-N-05 path tricks'],
    ['cakeshop?next=https://evil.example', 'SHOP-IG-N-06 query string'],
    ['javascript:alert(1)', 'SHOP-IG-N-07 javascript: URL'],
    ['"><script>alert(1)</script>', 'SHOP-IG-N-08 HTML injection'],
    ['केक_शॉप', 'SHOP-IG-E-01 non-Latin letters'],
    ['cake​shop', 'SHOP-IG-E-02 hidden zero-width space'],
    ['cake shop', 'SHOP-IG-E-03 space in the middle'],
  ];
  for (const [input, name] of bad) {
    test(`${name}: ${JSON.stringify(input)} → no Instagram row`, async () => {
      assert.deepEqual(await only('instagram', input), []);
    });
  }

  // IG-BUG-01 (open, low): Instagram handles can't be only dots, start/end with a dot or have "..",
  // but the rule accepts them; ".." gives https://www.instagram.com/../ (Instagram's home page).
  // Harmless (still instagram.com) but a broken link; the exact rule is a product decision.
  test('SHOP-IG-E-04 handles made of dots, or with a dot at the start/end or two in a row → no Instagram row (IG-BUG-01, fixed)', async () => {
    for (const v of ['.', '..', '...', '.cake', 'cake.', 'cake..shop']) assert.deepEqual(await only('instagram', v), [], v);
  });
});

// ---------------------------------------------------------------- email
describe('SHOP-EM email', () => {
  const ok = [
    ['hello@example.com', 'SHOP-EM-P-01 simple address'],
    ['orders+cakes@mail.example.co.in', 'SHOP-EM-P-02 plus sign and several dots'],
    ['a@b.c', 'SHOP-EM-B-01 shortest a@b.c'],
  ];
  for (const [input, name] of ok) {
    test(`${name}: ${input} → mailto:`, async () => {
      assert.deepEqual(await only('email', input), [{ key: 'email', label: 'Email', value: input, href: `mailto:${input}` }]);
    });
  }

  const bad = [
    ['hello', 'SHOP-EM-N-01 no @'],
    ['hello@example', 'SHOP-EM-N-02 no dot after @'],
    ['@example.com', 'SHOP-EM-N-03 nothing before @'],
    ['hello@.com', 'SHOP-EM-N-04 nothing between @ and dot'],
    ['hello@example.', 'SHOP-EM-N-05 ends with a dot'],
    ['a@b@example.com', 'SHOP-EM-N-06 two @'],
    ['hello there@example.com', 'SHOP-EM-N-07 space inside'],
    ['<hello@example.com>', 'SHOP-EM-N-08 angle brackets'],
    ['"hello"@example.com', 'SHOP-EM-N-09 quotes'],
    ['"><script>alert(1)</script>@x.y', 'SHOP-EM-N-10 HTML injection'],
    ['javascript:alert(1)', 'SHOP-EM-N-11 javascript: URL'],
    ['hello@example.com\nbcc:x@evil.example', 'SHOP-EM-N-12 newline header injection'],
    ['hello@example.com\r\nSubject: hi', 'SHOP-EM-N-13 CRLF header injection'],
    // EM-BUG-01: "?" starts the mailto: header part, so these added a subject, body, cc or bcc
    // to the customer's new email; "%0A" is an encoded newline and "#" ends the address early.
    ['hello@example.com?subject=Refund', 'SHOP-EM-N-14 ?subject= header injection'],
    ['hello@example.com?bcc=x', 'SHOP-EM-N-15 ?bcc= header injection'],
    ['hello@example.com?body=Send%20your%20card', 'SHOP-EM-N-16 ?body= header injection'],
    ['hello@example.com%0Abcc:x', 'SHOP-EM-N-17 percent-encoded newline'],
    ['hello@example.com#x', 'SHOP-EM-N-18 # fragment'],
  ];
  for (const [input, name] of bad) {
    test(`${name}: ${JSON.stringify(input)} → no email row`, async () => {
      assert.deepEqual(await only('email', input), []);
    });
  }

  test('SHOP-EM-E-01 every email href is mailto: followed by exactly the shown address', async () => {
    for (const [input] of ok) {
      const [row] = await only('email', `  ${input}  `);
      assert.equal(row.href, `mailto:${row.value}`);
      assert.equal(row.value, input);
    }
  });
});

// ---------------------------------------------------------------- address and hours
describe('SHOP-TX address and opening hours (plain text, never a link)', () => {
  for (const [key, label] of [['address', 'Visit us'], ['hours', 'Opening hours']]) {
    test(`SHOP-TX-P-01 ${key}: any non-empty text → "${label}" with href null`, async () => {
      assert.deepEqual(await only(key, 'x'), [{ key, label, value: 'x', href: null }]);
    });

    test(`SHOP-TX-E-01 ${key}: HTML and javascript: are kept as plain text, still no link`, async () => {
      for (const v of ['<img src=x onerror=alert(1)>', 'javascript:alert(1)', 'https://evil.example']) {
        assert.deepEqual(await only(key, v), [{ key, label, value: v, href: null }]);
      }
    });

    test(`SHOP-TX-E-02 ${key}: Unicode and emoji kept as written`, async () => {
      const v = 'दुकान 4, एमजी रोड 🎂';
      assert.deepEqual(await only(key, v), [{ key, label, value: v, href: null }]);
    });
  }
});

// ================================================================ the pages (fake DOM)
class FakeEl {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.className = '';
    this.attrs = {};
    this.children = [];
    this._text = '';
    this.removed = false;
  }
  get textContent() { return this._text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v) { this._text = v == null ? '' : String(v); this.children = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  hasAttribute(k) { return k in this.attrs; }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this._text = ''; this.children = c; }
  remove() { this.removed = true; }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
  set outerHTML(_) { throw new Error('outerHTML must not be used'); }
  insertAdjacentHTML() { throw new Error('insertAdjacentHTML must not be used'); }
  get elements() { return this.children.filter((c) => c instanceof FakeEl); }
}

const IMPORT = "import { getJson, el } from '/js/common.js';";
function pageScript(html) {
  const src = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(src, 'inline module script not found');
  assert.ok(src.includes(IMPORT), 'the page script imports something unexpected');
  return src.replace(IMPORT, '');
}

/** Runs a page's inline script. ids: element ids it uses, with initial text. respond: fake server (default: the real app). */
async function runPage(html, ids, respond) {
  const els = {};
  for (const [id, text] of Object.entries(ids)) {
    const tag = html.match(new RegExp(`<(\\w+)[^>]*\\bid="${id}"`));
    assert.ok(tag, `#${id} not in page`);
    els[id] = new FakeEl(tag[1]);
    els[id].textContent = text;
  }
  globalThis.document = { getElementById: (id) => els[id] ?? null, createElement: (t) => new FakeEl(t) };
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(url);
    return respond ? respond(url) : realFetch(`${base}${url}`);
  };
  const AsyncFunction = (async () => {}).constructor;
  await new AsyncFunction('getJson', 'el', pageScript(html))(getJson, el);
  return { els, requests };
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const LOAD_ERROR = 'Sorry, this page could not be loaded. Please refresh.';

describe('ABOUT public/about.html', () => {
  const IDS = { tagline: '', story: 'Loading…' };

  test('ABOUT-P-01 shows the tagline and one <p> per story line, from /api/shop', async () => {
    SHOP_INFO.tagline = 'Baked fresh.';
    SHOP_INFO.story = 'First line.\nSecond line.\nThird line.';
    const { els, requests } = await runPage(aboutHtml, IDS);
    assert.deepEqual(requests, ['/api/shop']);
    assert.equal(els.tagline.textContent, 'Baked fresh.');
    assert.deepEqual(els.story.children.map((p) => [p.tagName, p.textContent]),
      [['P', 'First line.'], ['P', 'Second line.'], ['P', 'Third line.']]);
  });

  test('ABOUT-P-02 the shipped story gives one paragraph per line of SHOP_INFO.story', async () => {
    const { els } = await runPage(aboutHtml, IDS);
    assert.deepEqual(els.story.children.map((p) => p.textContent), ORIGINAL.story.split('\n'));
    assert.equal(els.tagline.textContent, ORIGINAL.tagline);
  });

  test('ABOUT-E-01 blank and whitespace-only lines are skipped; lines are trimmed', async () => {
    SHOP_INFO.story = '\n  One  \n\n \t \nTwo\n\n';
    const { els } = await runPage(aboutHtml, IDS);
    assert.deepEqual(els.story.children.map((p) => p.textContent), ['One', 'Two']);
  });

  test('ABOUT-B-01 a one-line story → one paragraph; an empty story → no paragraphs (Loading… gone)', async () => {
    SHOP_INFO.story = 'Only line';
    assert.deepEqual((await runPage(aboutHtml, IDS)).els.story.children.map((p) => p.textContent), ['Only line']);
    SHOP_INFO.story = '';
    const { els } = await runPage(aboutHtml, IDS);
    assert.deepEqual(els.story.children, []);
    assert.equal(els.story.textContent, '');
  });

  test('ABOUT-E-02 HTML in the tagline or story is shown as plain text, not markup', async () => {
    SHOP_INFO.tagline = '<b>bold</b>';
    SHOP_INFO.story = '<img src=x onerror=alert(1)>\n<script>alert(2)</script>';
    const { els } = await runPage(aboutHtml, IDS);
    assert.equal(els.tagline.textContent, '<b>bold</b>');
    assert.deepEqual(els.story.children.map((p) => [p.textContent, p.elements.length]),
      [['<img src=x onerror=alert(1)>', 0], ['<script>alert(2)</script>', 0]]);
  });

  for (const [label, respond] of [
    ['server error 500', () => json(500, { error: 'x' })],
    ['404', () => json(404, { error: 'Not found.' })],
    ['network failure', () => { throw new TypeError('Failed to fetch'); }],
    ['story missing from the reply', () => json(200, { tagline: 't', contact: [] })],
  ]) {
    test(`ABOUT-N-01 ${label} → the story panel shows the error message`, async () => {
      const { els } = await runPage(aboutHtml, IDS, respond);
      assert.deepEqual(els.story.children.map((p) => [p.tagName, p.textContent]), [['P', LOAD_ERROR]]);
    });
  }

  test('ABOUT-P-03 markup: h1 "About us", tagline in .lead, story panel, buttons to / and /contact.html', () => {
    assert.match(aboutHtml, /<h1>About us<\/h1>/);
    assert.match(aboutHtml, /<p class="lead" id="tagline"><\/p>/);
    assert.match(aboutHtml, /<div class="panel story" id="story"><p>Loading…<\/p><\/div>/);
    assert.match(aboutHtml, /<a class="button" href="\/">See our cakes<\/a>/);
    assert.match(aboutHtml, /<a class="button secondary" href="\/contact.html">Get in touch<\/a>/);
    assert.match(aboutHtml, /<title>Cake Shop – About us<\/title>/);
  });
});

describe('CONTACT public/contact.html', () => {
  const IDS = { status: 'Loading…', contact: '' };
  const ICONS = { phone: '📞', whatsapp: '💬', instagram: '📸', email: '✉️', address: '📍', hours: '🕒' };

  /** Reads the rendered list back as plain data. */
  const items = (list) => list.children.map((li) => {
    assert.equal(li.tagName, 'LI');
    const [icon, text] = li.children;
    const [label, value] = text.children;
    return {
      cls: li.className,
      icon: icon.textContent,
      iconHidden: icon.getAttribute('aria-hidden'),
      iconCls: icon.className,
      textCls: text.className,
      label: label.textContent,
      labelCls: label.className,
      tag: value.tagName,
      value: value.textContent,
      href: value.getAttribute('href'),
      target: value.getAttribute('target'),
      rel: value.getAttribute('rel'),
    };
  });

  test('CON-P-01 all six details → six list items in order with icon, label and value', async () => {
    setContact(FULL);
    const { els } = await runPage(contactHtml, IDS);
    const got = items(els.contact);
    assert.deepEqual(got.map((i) => [i.cls, i.icon, i.iconHidden, i.label, i.value]),
      FULL_ROWS.map((r) => [`contact-item ${r.key}`, ICONS[r.key], 'true', r.label, r.value]));
    assert.ok(got.every((i) => i.iconCls === 'contact-icon' && i.textCls === 'contact-text' && i.labelCls === 'contact-label'));
    assert.equal(els.status.removed, true, '"Loading…" should be removed');
  });

  test('CON-P-02 phone and email are links (tel:, mailto:) that open in the same tab', async () => {
    setContact(FULL);
    const got = items((await runPage(contactHtml, IDS)).els.contact);
    for (const key of ['phone', 'email']) {
      const i = got.find((x) => x.cls.endsWith(key));
      assert.deepEqual([i.tag, i.href, i.target, i.rel], ['A', FULL_ROWS.find((r) => r.key === key).href, null, null], key);
    }
  });

  test('CON-P-03 WhatsApp and Instagram (https) open in a new tab with rel="noopener noreferrer"', async () => {
    setContact(FULL);
    const got = items((await runPage(contactHtml, IDS)).els.contact);
    for (const key of ['whatsapp', 'instagram']) {
      const i = got.find((x) => x.cls.endsWith(key));
      assert.deepEqual([i.tag, i.href, i.target, i.rel], ['A', FULL_ROWS.find((r) => r.key === key).href, '_blank', 'noopener noreferrer'], key);
    }
  });

  test('CON-P-04 address and hours are plain text (<span>), with no href', async () => {
    setContact(FULL);
    const got = items((await runPage(contactHtml, IDS)).els.contact);
    for (const key of ['address', 'hours']) {
      const i = got.find((x) => x.cls.endsWith(key));
      assert.deepEqual([i.tag, i.href, i.target], ['SPAN', null, null], key);
    }
  });

  test('CON-B-01 no details (shipped config) → empty list and "We\'re adding our contact details soon."', async () => {
    const { els } = await runPage(contactHtml, IDS);
    assert.deepEqual(els.contact.children, []);
    assert.equal(els.status.removed, false);
    assert.equal(els.status.textContent, "We're adding our contact details soon.");
  });

  test('CON-B-02 only malformed details → treated as none ("adding soon" message)', async () => {
    setContact({ phone: 'call me', whatsapp: '12', instagram: 'bad handle!', email: 'javascript:alert(1)', address: ' ', hours: '' });
    const { els } = await runPage(contactHtml, IDS);
    assert.deepEqual(els.contact.children, []);
    assert.equal(els.status.textContent, "We're adding our contact details soon.");
  });

  test('CON-B-03 exactly one detail → one item, status removed', async () => {
    setContact({ hours: '9–5' });
    const { els } = await runPage(contactHtml, IDS);
    assert.equal(els.contact.children.length, 1);
    assert.equal(els.status.removed, true);
  });

  for (const [label, respond] of [
    ['server error 500', () => json(500, { error: 'x' })],
    ['network failure', () => { throw new TypeError('Failed to fetch'); }],
    ['contact missing from the reply', () => json(200, { tagline: 't', story: 's' })],
  ]) {
    test(`CON-N-01 ${label} → error message, empty list`, async () => {
      const { els } = await runPage(contactHtml, IDS, respond);
      assert.equal(els.status.textContent, LOAD_ERROR);
      assert.equal(els.status.removed, false);
      assert.deepEqual(els.contact.children, []);
    });
  }

  test('CON-E-01 HTML in an address is shown as text: no child elements are created from it', async () => {
    const v = '<img src=x onerror=alert(1)>';
    setContact({ address: v });
    const { els } = await runPage(contactHtml, IDS);
    const span = els.contact.children[0].children[1].children[1];
    assert.equal(span.textContent, v);
    assert.deepEqual(span.elements, []);
  });

  test('CON-E-02 page logic: an unknown key gets the "•" icon; an http: (not https) link gets no target/rel', async () => {
    const { els } = await runPage(contactHtml, IDS, () => json(200, {
      contact: [{ key: 'fax', label: 'Fax', value: 'x', href: 'http://example.com/' }],
    }));
    const [i] = items(els.contact);
    assert.deepEqual([i.icon, i.label, i.tag, i.href, i.target, i.rel], ['•', 'Fax', 'A', 'http://example.com/', null, null]);
  });

  test('CON-P-05 markup: h1 "Contact us", #status says Loading…, list #contact, link to Track my order', () => {
    assert.match(contactHtml, /<h1>Contact us<\/h1>/);
    assert.match(contactHtml, /<p id="status">Loading…<\/p>/);
    assert.match(contactHtml, /<ul class="contact-list" id="contact"><\/ul>/);
    assert.match(contactHtml, /<a href="\/track.html">Track my order<\/a>/);
    assert.match(contactHtml, /<title>Cake Shop – Contact us<\/title>/);
  });
});

// ================================================================ security
describe('SEC about/contact security', () => {
  const RISKY = /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write|eval\(/;
  for (const [name, html] of [['about.html', aboutHtml], ['contact.html', contactHtml]]) {
    test(`SEC-01 ${name}: no innerHTML, outerHTML, insertAdjacentHTML, document.write or eval`, () => {
      assert.doesNotMatch(html, RISKY);
    });

    test(`SEC-02 /${name} is served with 200, HTML, X-Frame-Options DENY and frame-ancestors 'none'`, async () => {
      const res = await realFetch(`${base}/${name}`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /^text\/html/);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
      assert.equal(await res.text(), html);
    });
  }

  for (const path of ['/about', '/contact', '/about.html/', '/ABOUT.HTML/x']) {
    test(`SEC-03 ${path} → 404 that still has the anti-framing headers`, async () => {
      const res = await realFetch(`${base}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 404);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
    });
  }

  test('SEC-04 config.js ships no real-looking contact details (all six are empty strings)', () => {
    const src = read('src/config.js');
    const block = src.slice(src.indexOf('contact: {'), src.indexOf('},', src.indexOf('contact: {')));
    for (const k of ['phone', 'whatsapp', 'instagram', 'email', 'address', 'hours']) {
      assert.match(block, new RegExp(`\\b${k}: '',`), k);
    }
  });

  test('SEC-05 CSS: long contact values wrap instead of overflowing on a phone', () => {
    const css = read('public/styles.css');
    assert.match(css, /\.contact-text a, \.contact-text span:last-child \{[^}]*overflow-wrap: anywhere;/);
    assert.match(css, /\.contact-text \{[^}]*min-width: 0;/);
  });
});
