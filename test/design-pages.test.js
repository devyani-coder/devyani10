// Pages for cupcakes and "Design your own cake" in a tiny fake DOM (test cycle 2026-12-09,
// docs/test-reports/2026-12-09-cupcakes-design.md). Case IDs: DUI-* order form, DIDX-* menu page,
// DCNF-* confirmation/track, DADMP-* owner's cakes page.
// The order form is built from the real order.html markup and talks to a real in-memory app, so the
// browser's live total is compared with the total the server saves. No browser, no network, no data/.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { addDays } from '../src/orders.js';
import { validateDesign } from '../src/design.js';
import {
  STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES, CUSTOM_CAKE, DESIGN_OPTIONS, SIZES, CUPCAKE_SIZES,
  DELIVERY_FEE_CENTS, MIN_LEAD_DAYS, CURRENCY, LOCALE, ALLERGENS,
} from '../src/config.js';
import { moneyFormatter, formatDate, el, allergenLine } from '../public/js/common.js';
import { drawCakePreview } from '../public/js/cake-preview.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const money = moneyFormatter(CURRENCY, LOCALE);
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const NEEDED = addDays('2026-12-09', MIN_LEAD_DAYS + 1);
const FIRST_CUPCAKE = STARTER_CAKES.length + SPECIAL_CAKES.length + 1;
const VEGAN_CUP = FIRST_CUPCAKE + STARTER_CUPCAKES.findIndex((c) => c.vegan);
const CUSTOM_ID = FIRST_CUPCAKE + STARTER_CUPCAKES.length;

// ================================================================ fake DOM
class FakeEl {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.childNodes = [];
    this.parentNode = null;
    this.className = '';
    this.listeners = {};
    this.disabled = false;
    this._checked = false;
  }
  setAttribute(k, v) {
    if (k === 'class') this.className = String(v);
    else if (k === 'checked') this._checked = true;
    else if (k === 'disabled') this.disabled = true;
    else this.attrs[k] = String(v);
  }
  getAttribute(k) { return this.attrs[k] ?? null; }
  get id() { return this.attrs.id ?? ''; }
  get name() { return this.attrs.name; }
  get type() { return this.attrs.type; }
  get value() { return this._value ?? this.attrs.value ?? (this.tagName === 'TEXTAREA' ? this.textContent : ''); }
  set value(v) { this._value = String(v); }
  get checked() { return this._checked; }
  set checked(on) {
    // Like a real radio group: checking one unchecks the others with the same name.
    if (on && this.type === 'radio') {
      let root = this;
      while (root.parentNode) root = root.parentNode;
      for (const r of root.querySelectorAll(`input[name="${this.name}"]`)) r._checked = false;
    }
    this._checked = Boolean(on);
  }
  get children() { return this.childNodes.filter((c) => c instanceof FakeEl); }
  get textContent() { return this.childNodes.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v) { this.childNodes = v === '' ? [] : [String(v)]; }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
  set outerHTML(_) { throw new Error('outerHTML must not be used'); }
  insertAdjacentHTML() { throw new Error('insertAdjacentHTML must not be used'); }
  append(...nodes) {
    for (const n of nodes) {
      if (n instanceof FakeEl) n.parentNode = this;
      this.childNodes.push(n);
    }
  }
  replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
  before(...nodes) { (this.insertedBefore ??= []).push(...nodes); }
  after(...nodes) { (this.insertedAfter ??= []).push(...nodes); }
  remove() {
    this.removed = true;
    if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this);
  }
  get classList() {
    const list = () => this.className.split(/\s+/).filter(Boolean);
    const set = (c, on) => { const s = new Set(list()); if (on) s.add(c); else s.delete(c); this.className = [...s].join(' '); };
    return { add: (c) => set(c, true), remove: (c) => set(c, false), toggle: (c, on) => set(c, on), contains: (c) => list().includes(c) };
  }
  hasClass(c) { return this.classList.contains(c); }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  scrollIntoView() {}
  focus() {}
  descendants(out = []) { for (const c of this.children) { out.push(c); c.descendants(out); } return out; }
  querySelectorAll(sel) {
    let m;
    let pred;
    if ((m = sel.match(/^input\[name="([^"]+)"\](:checked)?$/))) pred = (n) => n.tagName === 'INPUT' && n.name === m[1] && (!m[2] || n.checked);
    else if (sel === 'input') pred = (n) => n.tagName === 'INPUT';
    else if (sel === '.field') pred = (n) => n.hasClass('field');
    else if (sel === '.error-text') pred = (n) => n.hasClass('error-text');
    else if ((m = sel.match(/^\[data-field="([^"]+)"\]$/))) pred = (n) => n.attrs['data-field'] === m[1];
    else if ((m = sel.match(/^option\[value="(.*)"\]$/))) pred = (n) => n.tagName === 'OPTION' && n.attrs.value === m[1];
    else throw new Error(`unexpected selector ${sel}`);
    return this.descendants().filter(pred);
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  find(pred) { return this.descendants().find(pred) ?? null; }
}
class FakeSelect extends FakeEl {
  get options() { return this.descendants().filter((n) => n.tagName === 'OPTION'); }
  get value() { return this._chosen ?? this.options[0]?.attrs.value ?? ''; }
  set value(v) { this._chosen = this.options.some((o) => o.attrs.value === String(v)) ? String(v) : ''; }
}
const make = (tag) => (tag.toLowerCase() === 'select' ? new FakeSelect(tag) : new FakeEl(tag));
const byTag = (t) => (n) => n.tagName === t;
const byClass = (c) => (n) => n.hasClass(c);

/** Fires an event on node and lets it bubble to the form, like a browser; returns the handlers' promises. */
function fire(node, type) {
  const event = { type, target: node, preventDefault() {} };
  const out = [];
  for (let n = node; n; n = n.parentNode) for (const fn of n.listeners[type] ?? []) out.push(fn(event));
  return Promise.all(out);
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
const VOID = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK']);
/** Parses simple, attribute-quoted markup (like our pages) into parent. */
function parseInto(parent, markup) {
  let cur = parent;
  for (const [, close, tag, attrs, text] of markup.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (text !== undefined) { if (text.trim()) cur.append(decode(text.replace(/\s+/g, ' '))); continue; }
    if (close) { assert.equal(cur.tagName, tag.toUpperCase(), `unbalanced </${tag}>`); cur = cur.parentNode; continue; }
    const node = make(tag);
    for (const [, k, v] of attrs.matchAll(/([a-z-]+)(?:="([^"]*)")?/gi)) node.setAttribute(k, decode(v ?? ''));
    cur.append(node);
    if (!VOID.has(node.tagName)) cur = node;
  }
  assert.equal(cur, parent, 'unclosed tag');
}

/** The browser's FormData: named, enabled controls; radios only when checked. */
class FakeFormData {
  constructor(form) {
    this.entries = form.descendants()
      .filter((n) => n.name && !n.disabled && ['INPUT', 'SELECT', 'TEXTAREA'].includes(n.tagName))
      .filter((n) => n.type !== 'radio' || n.checked)
      .map((n) => [n.name, n.value]);
  }
  [Symbol.iterator]() { return this.entries[Symbol.iterator](); }
}

// ================================================================ app + order form
const servers = [];
afterEach(async () => { while (servers.length) await servers.pop()(); });
async function startApp(change) {
  const db = openDb(':memory:');
  if (change) change(db);
  const app = createApp({ db, adminPassword: 'x', now: () => NOW });
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  servers.push(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }).then(() => db.close()));
  return { db, base: `http://127.0.0.1:${s.address().port}` };
}

const ORDER_HTML = read('public/order.html');
const ORDER_JS = read('public/js/order.js');
const ORDER_IMPORTS = [
  "import { getJson, moneyFormatter, el, allergenLine } from '/js/common.js';",
  "import { account } from '/js/account.js';",
  "import { drawCakePreview } from '/js/cake-preview.js';",
  "import { addWhatsappLink, setWhatsappMessage } from '/js/whatsapp.js';",
];
// whatsapp.js keeps its link and message in module state, so every page run gets its own copy of the real module.
let whatsappCopies = 0;
const freshWhatsapp = () => import(`../public/js/whatsapp.js?copy=${++whatsappCopies}`);

/** Runs public/js/order.js on the real order.html markup against a real app. `menu` replaces /api/menu if given. */
async function openOrderForm({ search = '', menu, respond } = {}) {
  const srv = await startApp();
  const root = new FakeEl('div');
  const markup = ORDER_HTML.slice(ORDER_HTML.indexOf('<form id="order-form"'), ORDER_HTML.indexOf('</aside>') + '</aside>'.length);
  parseInto(root, markup);
  const form = root.find((n) => n.id === 'order-form');
  for (const n of form.descendants()) if (n.name && n.type !== 'radio') form[n.name] = n;
  const byId = (id) => root.find((n) => n.id === id);
  const location = { search, href: '' };
  const sent = [];
  const realGet = async (url) => {
    if (url === '/api/menu' && menu) return menu;
    const res = await fetch(`${srv.base}${url}`);
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  };
  const fakeFetch = async (url, opts) => {
    sent.push(JSON.parse(opts.body));
    if (respond) return respond(opts);
    return fetch(`${srv.base}${url}`, opts);
  };
  const src = ORDER_IMPORTS.reduce((s, line) => { assert.ok(s.includes(line), `order.js import changed: ${line}`); return s.replace(line, ''); }, ORDER_JS);
  const AsyncFunction = (async () => {}).constructor;
  const document = { getElementById: byId, createElement: make };
  const whatsapp = await freshWhatsapp();
  await new AsyncFunction('getJson', 'moneyFormatter', 'el', 'allergenLine', 'account', 'drawCakePreview', 'addWhatsappLink', 'setWhatsappMessage',
    'document', 'location', 'CSS', 'FormData', 'fetch', src)(
    realGet, moneyFormatter, el, allergenLine, Promise.resolve(null), drawCakePreview, whatsapp.addWhatsappLink, whatsapp.setWhatsappMessage,
    document, location, { escape: (s) => s }, FakeFormData, fakeFetch,
  );
  const page = {
    srv, form, byId, location, sent, whatsapp,
    select: form.cakeId,
    radios: (name) => form.querySelectorAll(`input[name="${name}"]`),
    radio: (name, value) => form.querySelectorAll(`input[name="${name}"]`).find((r) => r.value === value),
    async pick(name, value) {
      const r = page.radio(name, value);
      assert.ok(r, `${name}=${value} not on the form`);
      assert.equal(r.disabled, false, `${name}=${value} is disabled`);
      r.checked = true;
      await fire(r, 'change');
    },
    async chooseCake(id) { page.select.value = String(id); await fire(page.select, 'change'); },
    async type(name, value) { form[name].value = value; await fire(form[name], 'input'); },
    total: () => byId('total').textContent,
    summary: () => {
      const items = byId('summary').children.map((n) => n.textContent);
      const pairs = [];
      for (let i = 0; i < items.length; i += 2) pairs.push([items[i], items[i + 1]]);
      return pairs;
    },
    hidden: (id) => byId(id).hasClass('hidden'),
    async submit() { await fire(form, 'submit'); },
  };
  return page;
}

// Every test needs the global document for el(); set once for the file.
// createElementNS: the cake preview (public/js/cake-preview.js) draws SVG elements.
globalThis.document = { createElement: make, createElementNS: (ns, tag) => make(tag), getElementById: () => null };

async function fillDetails(p, extra = {}) {
  const values = { neededOn: NEEDED, customerName: 'Asha', email: 'asha@example.com', phone: '98765 43210', ...extra };
  for (const [k, v] of Object.entries(values)) await p.type(k, v);
}
async function placed(p) {
  await p.submit();
  const m = p.location.href.match(/^\/confirmation\.html\?ref=(.+)$/);
  assert.ok(m, `not placed: ${JSON.stringify(p.byId('form-error').textContent)}`);
  return (await (await fetch(`${p.srv.base}/api/orders/${decodeURIComponent(m[1])}`)).json()).order;
}

// ================================================================ order form: designer
describe('DUI order form: "Design your own cake"', () => {
  test('DUI-P-01 ?cake=<design item>: designer shown with one radio group per design group, first choice ticked', async () => {
    const p = await openOrderForm({ search: `?cake=${CUSTOM_ID}` });
    assert.equal(p.select.value, String(CUSTOM_ID));
    assert.equal(p.hidden('designer'), false);
    assert.equal(p.hidden('message-field'), false);
    const groups = p.byId('design-groups').children;
    assert.deepEqual(groups.map((g) => [g.attrs['data-field'], g.find(byClass('label')).textContent]),
      Object.entries(DESIGN_OPTIONS).map(([g, o]) => [`design-${g}`, o.label]));
    for (const [g, o] of Object.entries(DESIGN_OPTIONS)) {
      assert.deepEqual(p.radios(`design-${g}`).map((r) => [r.value, r.checked, r.disabled]),
        o.choices.map((c, i) => [c.key, i === 0, false]), g);
    }
  });

  test('DUI-P-02 choice labels show the note and the extra; 🌱 marks only vegan fillings and toppings', async () => {
    const p = await openOrderForm({ search: `?cake=${CUSTOM_ID}` });
    const labelOf = (g, key) => p.radio(`design-${g}`, key).parentNode;
    assert.equal(labelOf('flour', 'almond').textContent, 'Almond flour (contains nuts) +₹200');
    assert.equal(labelOf('diet', 'regular').textContent, 'Regular');
    assert.equal(labelOf('filling', 'strawberry-compote').textContent, 'Strawberry compote +₹50🌱');
    assert.equal(labelOf('filling', 'cream-cheese').find(byClass('vegan-tag')), null);
    assert.equal(labelOf('sponge', 'chocolate').find(byClass('vegan-tag')), null); // all sponges are vegan; not marked
    const tagged = (g) => p.radios(`design-${g}`).filter((r) => r.parentNode.find(byClass('vegan-tag'))).map((r) => r.value);
    assert.deepEqual(tagged('filling'), DESIGN_OPTIONS.filling.choices.filter((c) => c.vegan).map((c) => c.key));
    assert.deepEqual(tagged('topping'), DESIGN_OPTIONS.topping.choices.filter((c) => c.vegan).map((c) => c.key));
  });

  test('DUI-P-03 summary lists each design choice and the 6" total is the base price', async () => {
    const p = await openOrderForm({ search: `?cake=${CUSTOM_ID}` });
    assert.deepEqual(p.summary(), [
      [CUSTOM_CAKE.name, '₹700'], [SIZES['6in'].label, 'included'],
      ['Recipe: Regular', 'included'], ['Sponge: Vanilla', 'included'], ['Flour: Regular (refined wheat)', 'included'],
      ['Filling: Vanilla buttercream', 'included'], ['Topping: No topping', 'included'],
    ]);
    assert.equal(p.total(), '₹700');
  });

  test('DUI-P-04 choosing Vegan disables non-vegan fillings/toppings and swaps a ticked one for the first vegan one', async () => {
    const p = await openOrderForm({ search: `?cake=${CUSTOM_ID}` });
    await p.pick('design-topping', 'sprinkles');
    await p.pick('design-diet', 'vegan');
    for (const g of ['filling', 'topping']) {
      assert.deepEqual(p.radios(`design-${g}`).map((r) => [r.value, r.disabled]),
        DESIGN_OPTIONS[g].choices.map((c) => [c.key, !c.vegan]), g);
    }
    assert.equal(p.radios('design-filling').find((r) => r.checked).value, 'strawberry-compote');
    assert.equal(p.radios('design-topping').find((r) => r.checked).value, 'none');
    for (const g of ['sponge', 'flour']) assert.equal(p.radios(`design-${g}`).some((r) => r.disabled), false);
    assert.ok(p.summary().some(([k]) => k === 'Filling: Strawberry compote'));
  });

  test('DUI-E-05 back to Regular: everything is enabled again and the vegan choices stay ticked', async () => {
    const p = await openOrderForm({ search: `?cake=${CUSTOM_ID}` });
    await p.pick('design-diet', 'vegan');
    await p.pick('design-diet', 'regular');
    assert.equal([...p.radios('design-filling'), ...p.radios('design-topping')].some((r) => r.disabled), false);
    assert.equal(p.radios('design-filling').find((r) => r.checked).value, 'strawberry-compote');
  });

  const COMBOS = [
    { name: 'vegan/chocolate/ragi/strawberry/fruit at 8" (₹1,400, checked in a browser)', size: '8in', fulfilment: 'pickup',
      design: { diet: 'vegan', sponge: 'chocolate', flour: 'ragi', filling: 'strawberry-compote', topping: 'fresh-fruit' }, shown: '₹1,400' },
    { name: 'eggless/red velvet/almond/cream cheese/toasted almonds at 10" with delivery', size: '10in', fulfilment: 'delivery',
      design: { diet: 'eggless', sponge: 'red-velvet', flour: 'almond', filling: 'cream-cheese', topping: 'toasted-almonds' } },
    { name: 'regular/coffee/oat/salted caramel/sprinkles at 6"', size: '6in', fulfilment: 'pickup',
      design: { diet: 'regular', sponge: 'coffee', flour: 'oat', filling: 'salted-caramel', topping: 'sprinkles' } },
  ];
  for (const c of COMBOS) {
    test(`DUI-P-06 ${c.name}: the live total equals the total the server saves`, async () => {
      const p = await openOrderForm({ search: `?cake=${CUSTOM_ID}` });
      for (const [g, key] of Object.entries(c.design)) await p.pick(`design-${g}`, key);
      await p.pick('size', c.size);
      await p.pick('fulfilment', c.fulfilment);
      await fillDetails(p, c.fulfilment === 'delivery' ? { address: '12 MG Road, Pune' } : {});
      const shown = p.total();
      const o = await placed(p);
      assert.equal(shown, money(o.total_cents));
      if (c.shown) assert.equal(shown, c.shown);
      assert.equal(o.design, validateDesign(c.design).design.summary);
      // Sent as { design: {...} }; the radio names are not sent as separate fields.
      assert.deepEqual(p.sent[0].design, c.design);
      assert.equal(Object.keys(p.sent[0]).some((k) => k.startsWith('design-')), false);
    });
  }

  test('DUI-N-07 server errors for design groups appear next to that group', async () => {
    const errors = { 'design-filling': "Cream cheese isn't vegan. Please choose one marked Vegan.", 'design-topping': 'Please choose a topping.' };
    const p = await openOrderForm({ search: `?cake=${CUSTOM_ID}`, respond: async () => ({ status: 400, json: async () => ({ errors }) }) });
    await p.submit();
    for (const [field, msg] of Object.entries(errors)) {
      const box = p.form.querySelector(`[data-field="${field}"]`);
      assert.ok(box.hasClass('has-error'), field);
      assert.equal(box.find(byClass('error-text')).textContent, msg);
    }
    assert.equal(p.byId('form-error').textContent, 'Please check the highlighted fields.');
  });

  test('DUI-E-08 a regular cake hides the designer and sends no design', async () => {
    const p = await openOrderForm({ search: `?cake=${CUSTOM_ID}` });
    await p.chooseCake(1);
    assert.equal(p.hidden('designer'), true);
    assert.equal(p.summary().some(([k]) => k.startsWith('Recipe:')), false);
    await fillDetails(p);
    const o = await placed(p);
    assert.equal('design' in p.sent[0], false);
    assert.deepEqual([o.design, o.total_cents], ['', STARTER_CAKES[0].basePriceCents]);
  });

  test('DUI-E-09 the dropdown offers "🎨 Design your own cake" after the cakes and a "🧁 Cupcakes" group with "(vegan)"', async () => {
    const p = await openOrderForm();
    const top = p.select.children;
    assert.equal(top[STARTER_CAKES.length].textContent, `🎨 ${CUSTOM_CAKE.name}`);
    const group = top[STARTER_CAKES.length + 1];
    assert.equal(group.attrs.label, '🧁 Cupcakes');
    assert.deepEqual(group.children.map((o) => o.textContent), STARTER_CUPCAKES.map((c) => (c.vegan ? `${c.name} (vegan)` : c.name)));
  });

  test('DUI-E-10 an older /api/menu without cupcakes or design options still builds the form', async () => {
    const full = await (await fetch(`${(await startApp()).base}/api/menu`)).json();
    const { cupcakes, customCake, designOptions, cupcakeSizes, ...old } = full;
    const p = await openOrderForm({ menu: old, search: `?cake=${CUSTOM_ID}` });
    assert.equal(p.select.value, '1');
    assert.equal(p.byId('design-groups').children.length, 0);
    assert.equal(p.hidden('designer'), true);
    assert.deepEqual(p.radios('size').map((r) => r.value), Object.keys(SIZES));
  });
});

// ================================================================ order form: cupcakes
describe('DUI order form: cupcakes', () => {
  test('DUI-P-11 ?cake=<cupcakes>: "Box" sizes, message hidden, designer hidden', async () => {
    const p = await openOrderForm({ search: `?cake=${VEGAN_CUP}` });
    assert.equal(p.byId('size-label').textContent, 'Box');
    assert.deepEqual(p.radios('size').map((r) => [r.value, r.checked, r.parentNode.textContent]),
      [['box6', true, 'Box of 6'], ['box12', false, 'Box of 12 (+₹400)']]);
    assert.deepEqual([p.hidden('message-field'), p.hidden('designer')], [true, true]);
    assert.deepEqual(p.summary(), [['Vegan Chocolate Cupcakes', '₹550'], ['Box of 6', 'included']]);
  });

  for (const [size, fulfilment] of [['box6', 'pickup'], ['box12', 'pickup'], ['box12', 'delivery']]) {
    test(`DUI-P-12 cupcakes ${size} ${fulfilment}: live total equals the saved total; a typed message is not saved`, async () => {
      const p = await openOrderForm({ search: `?cake=${VEGAN_CUP}` });
      await p.type('message', 'Hi'); // typed before it was hidden
      await p.pick('size', size);
      await p.pick('fulfilment', fulfilment);
      await fillDetails(p, fulfilment === 'delivery' ? { address: '12 MG Road' } : {});
      const shown = p.total();
      const o = await placed(p);
      const expected = 55000 + CUPCAKE_SIZES[size].extraCents + (fulfilment === 'delivery' ? DELIVERY_FEE_CENTS : 0);
      assert.deepEqual([shown, o.total_cents, o.size, o.message], [money(expected), expected, size, '']);
    });
  }

  test('DUI-E-13 cupcakes → cake: cake sizes and the message come back; position kept (Box of 12 → 8")', async () => {
    const p = await openOrderForm({ search: `?cake=${VEGAN_CUP}` });
    await p.pick('size', 'box12');
    await p.chooseCake(2);
    assert.equal(p.byId('size-label').textContent, 'Size');
    assert.deepEqual(p.radios('size').map((r) => [r.value, r.checked]), [['6in', false], ['8in', true], ['10in', false]]);
    assert.equal(p.hidden('message-field'), false);
  });

  test('DUI-E-14 cake → design-your-own keeps the chosen size; 10" → cupcakes picks the last box', async () => {
    const p = await openOrderForm({ search: '?cake=1' });
    await p.pick('size', '10in');
    await p.chooseCake(CUSTOM_ID);
    assert.equal(p.radios('size').find((r) => r.checked).value, '10in');
    await p.chooseCake(VEGAN_CUP);
    assert.equal(p.radios('size').find((r) => r.checked).value, 'box12');
  });
});

describe('DUI-E-15 no HTML injection in the new page code', () => {
  test('order.js and the menu, confirmation, track and admin pages never use innerHTML', () => {
    for (const f of ['public/js/order.js', 'public/index.html', 'public/confirmation.html', 'public/track.html', 'views/admin.html', 'views/admin-cakes.html']) {
      assert.doesNotMatch(read(f), /innerHTML|outerHTML|insertAdjacentHTML/, f);
    }
  });
});

// ================================================================ menu page
const INDEX_IMPORT = "import { getJson, moneyFormatter, el, allergenLine } from '/js/common.js';";
async function renderIndex(menu) {
  const html = read('public/index.html');
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  assert.ok(script.includes(INDEX_IMPORT));
  const ids = {
    status: new FakeEl('p'), menu: new FakeEl('div'), footer: new FakeEl('p'), cupcakes: new FakeEl('div'),
    'cupcakes-section': Object.assign(new FakeEl('section'), { className: 'menu-section hidden' }),
  };
  const prev = globalThis.document;
  globalThis.document = { createElement: make, getElementById: (id) => ids[id] ?? null };
  try {
    const AsyncFunction = (async () => {}).constructor;
    await new AsyncFunction('getJson', 'moneyFormatter', 'el', 'allergenLine', script.replace(INDEX_IMPORT, ''))(async () => menu, moneyFormatter, el, allergenLine);
  } finally {
    globalThis.document = prev;
  }
  assert.equal(ids.status.removed, true, `menu failed: ${ids.status.textContent}`);
  return ids;
}
const menuOf = async (change) => (await fetch(`${(await startApp(change)).base}/api/menu`)).json();

describe('DIDX menu page', () => {
  test('DIDX-P-01 a "Design your own cake" banner: heading, "From ₹700" and "Customise your cake" to its order page', async () => {
    const page = await renderIndex(await menuOf());
    const banner = page.menu.insertedBefore.find(byClass('design-banner'));
    assert.equal(banner.find(byTag('H2')).textContent, '🎨 Design your own cake');
    assert.equal(banner.find(byClass('price')).textContent, 'From ₹700');
    const a = banner.find(byTag('A'));
    assert.deepEqual([a.attrs.href, a.textContent], [`/order.html?cake=${CUSTOM_ID}`, 'Customise your cake']);
  });

  test('DIDX-P-02 the Cupcakes section is shown with h3 cards, the owner photos (alt = name, no 🧁), "Order cupcakes" and a Vegan badge only on vegan ones', async () => {
    const page = await renderIndex(await menuOf());
    assert.equal(page['cupcakes-section'].hasClass('hidden'), false);
    const cards = page.cupcakes.children;
    assert.deepEqual(cards.map((c) => c.find(byTag('H3')).textContent), STARTER_CUPCAKES.map((c) => c.name));
    for (const [i, c] of cards.entries()) {
      // Since 2026-12-09 each starter cupcake has the owner's photo instead of the 🧁 placeholder.
      const photo = c.find(byClass('cake-photo'));
      assert.equal(photo.children.length, 1);
      const img = photo.children[0];
      assert.equal(img.tagName, 'IMG');
      assert.deepEqual([img.attrs.src, img.attrs.alt, img.attrs.loading], [STARTER_CUPCAKES[i].imageUrl, STARTER_CUPCAKES[i].name, 'lazy']);
      assert.equal(photo.textContent.includes('🧁'), false);
      const a = c.find(byTag('A'));
      assert.deepEqual([a.attrs.href, a.textContent], [`/order.html?cake=${FIRST_CUPCAKE + i}`, 'Order cupcakes']);
      assert.equal(c.find(byClass('vegan-badge'))?.textContent ?? null, STARTER_CUPCAKES[i].vegan ? '🌱 Vegan' : null);
    }
    assert.equal(page.menu.children.some((c) => c.find(byClass('vegan-badge'))), false);
    assert.equal(page.menu.children.some((c) => c.find(byTag('H3'))), false); // cakes keep h2
  });

  test('DIDX-N-03 design item and cupcakes hidden: no banner and the section stays hidden', async () => {
    const page = await renderIndex(await menuOf((db) => db.exec("UPDATE cakes SET available = 0 WHERE category IN ('cupcake', 'custom')")));
    assert.equal((page.menu.insertedBefore ?? []).some(byClass('design-banner')), false);
    assert.equal(page['cupcakes-section'].hasClass('hidden'), true);
    assert.equal(page.cupcakes.children.length, 0);
    assert.equal(page.menu.children.length, STARTER_CAKES.length);
  });

  test('DIDX-E-04 an older /api/menu without cupcakes/customCake still renders the cakes', async () => {
    const { cupcakes, customCake, ...old } = await menuOf();
    const page = await renderIndex(old);
    assert.equal(page.menu.children.length, STARTER_CAKES.length);
    assert.equal(page['cupcakes-section'].hasClass('hidden'), true);
  });

  test('DIDX-E-05 a cake the owner marks vegan gets the badge; a cupcake name with HTML stays text (only in alt, no extra element)', async () => {
    const page = await renderIndex(await menuOf((db) => {
      db.exec('UPDATE cakes SET vegan = 1 WHERE id = 1');
      db.prepare('UPDATE cakes SET name = ? WHERE id = ?').run('<img src=x onerror=alert(1)>', FIRST_CUPCAKE);
    }));
    assert.equal(page.menu.children[0].find(byClass('vegan-badge')).textContent, '🌱 Vegan');
    assert.equal(page.cupcakes.children[0].find(byTag('H3')).textContent, '<img src=x onerror=alert(1)>');
    // The only image is the cupcake photo; the name is just its alt text, not parsed as HTML.
    const imgs = page.cupcakes.children[0].descendants().filter(byTag('IMG'));
    assert.equal(imgs.length, 1);
    assert.deepEqual([imgs[0].attrs.src, imgs[0].attrs.alt], [STARTER_CUPCAKES[0].imageUrl, '<img src=x onerror=alert(1)>']);
  });

  test('DIDX-E-06 a cupcake without a photo (image_url NULL, e.g. one the owner added) still shows the 🧁 placeholder and no image', async () => {
    const page = await renderIndex(await menuOf((db) => db.prepare('UPDATE cakes SET image_url = NULL WHERE id = ?').run(FIRST_CUPCAKE + 1)));
    const [withPhoto, without] = page.cupcakes.children;
    assert.equal(without.find(byClass('cake-photo')).textContent, '🧁');
    assert.equal(without.find(byTag('IMG')), null);
    assert.equal(withPhoto.find(byTag('IMG')).attrs.src, STARTER_CUPCAKES[0].imageUrl);
  });
});

// ================================================================ confirmation and track
describe('DCNF confirmation and track pages show the design', () => {
  async function confirmationRows(api) {
    const html = read('public/confirmation.html');
    const imp = "import { getJson, moneyFormatter, formatDate, el } from '/js/common.js';";
    const impWa = "import { setWhatsappMessage } from '/js/whatsapp.js';";
    const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
    assert.ok(script.includes(imp));
    assert.ok(script.includes(impWa));
    const ids = Object.fromEntries(['loading', 'name', 'ref', 'details', 'content'].map((id) => [id, new FakeEl('div')]));
    const prev = globalThis.document;
    globalThis.document = { createElement: make, getElementById: (id) => ids[id] };
    try {
      const { setWhatsappMessage } = await freshWhatsapp();
      await new (async () => {}).constructor('getJson', 'moneyFormatter', 'formatDate', 'el', 'setWhatsappMessage', 'location', script.replace(imp, '').replace(impWa, ''))(
        async () => api, moneyFormatter, formatDate, el, setWhatsappMessage, { search: '?ref=abc' });
    } finally {
      globalThis.document = prev;
    }
    const items = ids.details.children.map((n) => n.textContent);
    return Object.fromEntries(items.flatMap((t, i) => (i % 2 ? [] : [[t, items[i + 1]]])));
  }
  const place = async (srv, body) => {
    const res = await fetch(`${srv.base}/api/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const { ref } = await res.json();
    return (await fetch(`${srv.base}/api/orders/${ref}`)).json();
  };
  const base = { size: '8in', neededOn: NEEDED, fulfilment: 'pickup', customerName: 'Asha', email: 'a@b.co', phone: '9876543210' };

  test('DCNF-P-01 a designed cake shows "Your design" after the size', async () => {
    const srv = await startApp();
    const design = { diet: 'vegan', sponge: 'chocolate', flour: 'ragi', filling: 'strawberry-compote', topping: 'fresh-fruit' };
    const rows = await confirmationRows(await place(srv, { ...base, cakeId: CUSTOM_ID, design }));
    assert.deepEqual(Object.keys(rows).slice(0, 3), ['Cake', 'Size', 'Your design']);
    assert.equal(rows['Your design'], validateDesign(design).design.summary);
    assert.equal(rows.Total, '₹1,400 (pay on pickup)');
  });

  test('DCNF-P-02 cupcakes show the box; a regular cake has no "Your design" row', async () => {
    const srv = await startApp();
    const cup = await confirmationRows(await place(srv, { ...base, cakeId: VEGAN_CUP, size: 'box12' }));
    assert.deepEqual([cup.Size, cup.Message, 'Your design' in cup], ['Box of 12', '—', false]);
    const cake = await confirmationRows(await place(srv, { ...base, cakeId: 1 }));
    assert.equal('Your design' in cake, false);
  });

  test('DCNF-P-03 the track page uses the same "Your design" row', () => {
    assert.match(read('public/track.html'), /\.\.\.\(order\.design \? \[\['Your design', order\.design\]\] : \[\]\),/);
  });
});

// ================================================================ owner's pages
describe('DADMP owner\'s pages', () => {
  const html = read('views/admin-cakes.html');
  const slice = (start, endMark) => {
    const s = html.indexOf(start);
    const e = html.indexOf(endMark, s) + endMark.length;
    assert.ok(s > 0 && e > s, start);
    return html.slice(s, e);
  };

  test('DADMP-P-01 the cakes list badges cupcakes, the design item and vegan cakes', async () => {
    const srv = await startApp((db) => db.exec('UPDATE cakes SET vegan = 1 WHERE id = 1'));
    const { cakes, occasions } = await (await fetch(`${srv.base}/api/admin/cakes`, { headers: { authorization: `Basic ${Buffer.from('o:x').toString('base64')}` } })).json();
    const rowsEl = new FakeEl('tbody');
    // allergenSummary is sliced from the page too (the real one), with the allergen list the API sends.
    const render = new Function('rowsEl', 'cakes', 'occasionByKey', 'el', 'money', 'editingId', 'setAvailable', 'startEdit', 'allergenList',
      `${slice('    function allergenSummary(c) {', '\n    }\n')} ${slice('    function render() {', '\n    }\n')}; return render;`)(
      rowsEl, cakes, new Map(occasions.map((o) => [o.key, o])), el, money, null, () => {}, () => {}, ALLERGENS);
    render();
    const badges = (id) => rowsEl.children[id - 1].descendants().filter(byClass('badge')).filter((b) => !b.hasClass('on') && !b.hasClass('off')).map((b) => b.textContent);
    assert.deepEqual(badges(1), ['🌱 Vegan']);
    assert.deepEqual(badges(2), []);
    assert.deepEqual(badges(VEGAN_CUP), ['🧁 Cupcakes', '🌱 Vegan']);
    assert.deepEqual(badges(FIRST_CUPCAKE), ['🧁 Cupcakes']);
    assert.deepEqual(badges(CUSTOM_ID), ['🎨 Design your own']);
  });

  // DES-BUG-01: the Type select is locked for specials too, like for the design item.
  for (const [what, c, value, disabled] of [
    ['a cake', { category: 'cake', occasion: null, vegan: false }, 'cake', false],
    ['cupcakes', { category: 'cupcake', occasion: null, vegan: true }, 'cupcake', false],
    ['the design item', { category: 'custom', occasion: null, vegan: false }, 'cake', true],
    ['a special', { category: 'cake', occasion: 'christmas', vegan: false }, 'cake', true],
  ]) {
    test(`DADMP-P-02 editing ${what}: Type shows "${value}"${disabled ? ' and is locked' : ''}; Vegan ticked as saved`, () => {
      const fields = ['name', 'flavour', 'description', 'recipe', 'price', 'available', 'category', 'vegan'];
      const form = Object.fromEntries(fields.map((f) => [f, { value: '', checked: false, disabled: false, focus() {} }]));
      form.scrollIntoView = () => {};
      const allergensSet = [];
      const startEdit = new Function('form', 'document', 'saveBtn', 'cancelBtn', 'clearMessages', 'updateCounters', 'render', 'setAllergens',
        `let editingId; ${slice('    function startEdit(c) {', '\n    }\n')}; return startEdit;`)(
        form, { getElementById: () => ({}) }, {}, { classList: { remove() {} } }, () => {}, () => {}, () => {}, (keys) => allergensSet.push(keys));
      startEdit({ id: 1, name: 'X', flavour: 'Y', description: 'Z', recipe: '', base_price_cents: 85000, available: true, allergens: ['milk'], ...c });
      assert.deepEqual([form.category.value, form.category.disabled, form.vegan.checked], [value, disabled, c.vegan]);
      assert.deepEqual(allergensSet, [['milk']]); // the allergen tick boxes are set from the saved allergens
    });
  }

  test('DADMP-P-03 the orders page shows "Design: …" under the cake', () => {
    assert.match(read('views/admin.html'), /o\.design && \[`Design: \$\{o\.design\}`, 'sub'\],/);
  });
});
