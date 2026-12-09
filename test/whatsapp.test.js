// WhatsApp "Chat to order" (added 2026-12-09): public/js/whatsapp.js (shared link + message), the floating button
// footer.js adds after the site footer, the order form's "Send these choices on WhatsApp" link and message, and the
// order-reference messages on the confirmation and track pages.
// whatsapp.js keeps its state in the module, so each test imports a fresh copy (?copy=N). Every page runs in a small
// fake DOM against a real app with an in-memory database. Phone numbers here are made up.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import {
  SHOP_INFO, SIZES, CUPCAKE_SIZES, DESIGN_OPTIONS, STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES, CURRENCY, LOCALE, MIN_LEAD_DAYS,
} from '../src/config.js';
import { addDays } from '../src/orders.js';
import { moneyFormatter, formatDate, el, allergenLine } from '../public/js/common.js';
import { drawCakePreview } from '../public/js/cake-preview.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const NEEDED = addDays('2026-12-09', MIN_LEAD_DAYS + 3);
const GREETING = "Hi Cake Shop! I'd like to order a cake.";
const CHAT = 'https://wa.me/919876543210'; // made-up number
const money = moneyFormatter(CURRENCY, LOCALE);
const FIRST_CUPCAKE = STARTER_CAKES.length + SPECIAL_CAKES.length + 1;
const CUSTOM_ID = FIRST_CUPCAKE + STARTER_CUPCAKES.length;
let copies = 0;
const freshWhatsapp = () => import(`../public/js/whatsapp.js?copy=${++copies}`);
/** The text a link opens the chat with. */
const textOf = (href) => {
  assert.ok(href.startsWith(`${CHAT}?text=`), href);
  return decodeURIComponent(href.slice(CHAT.length + '?text='.length));
};

// ================================================================ fake DOM
class FakeEl {
  constructor(tag, ns = null) {
    this.tagName = tag.toUpperCase();
    this.ns = ns;
    this.attrs = {};
    this.childNodes = [];
    this.parentNode = null;
    this.className = '';
    this.listeners = {};
    this.disabled = false;
    this._checked = false;
    this.href = '';
  }
  setAttribute(k, v) {
    if (k === 'class') this.className = String(v);
    else if (k === 'checked' && !this.ns) this._checked = true;
    else if (k === 'disabled' && !this.ns) this.disabled = true;
    else if (k === 'href') this.href = String(v);
    else this.attrs[k] = String(v);
  }
  getAttribute(k) { return k === 'class' ? this.className : (this.attrs[k] ?? null); }
  get id() { return this.attrs.id ?? ''; }
  get name() { return this.attrs.name; }
  get type() { return this.attrs.type; }
  get value() { return this._value ?? this.attrs.value ?? ''; }
  set value(v) { this._value = String(v); }
  get checked() { return this._checked; }
  set checked(on) {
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
  append(...nodes) { for (const n of nodes) { if (n instanceof FakeEl) n.parentNode = this; this.childNodes.push(n); } }
  replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
  after(...nodes) {
    const kids = this.parentNode.childNodes;
    for (const n of nodes) if (n instanceof FakeEl) n.parentNode = this.parentNode;
    kids.splice(kids.indexOf(this) + 1, 0, ...nodes);
  }
  remove() { this.removed = true; if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this); }
  get classList() {
    const list = () => this.className.split(/\s+/).filter(Boolean);
    const set = (c, on) => { const s = new Set(list()); if (on) s.add(c); else s.delete(c); this.className = [...s].join(' '); };
    return { add: (c) => set(c, true), remove: (c) => set(c, false), toggle: (c, on) => set(c, on), contains: (c) => list().includes(c) };
  }
  hasClass(c) { return this.classList.contains(c); }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  scrollIntoView() {}
  descendants(out = []) { for (const c of this.children) { out.push(c); c.descendants(out); } return out; }
  querySelectorAll(sel) {
    let m;
    let pred;
    if ((m = sel.match(/^input\[name="([^"]+)"\](:checked)?$/))) pred = (n) => n.tagName === 'INPUT' && n.name === m[1] && (!m[2] || n.checked);
    else if (sel === 'input') pred = (n) => n.tagName === 'INPUT';
    else if (sel === '.field') pred = (n) => n.hasClass('field');
    else if ((m = sel.match(/^\[data-field="([^"]+)"\]$/))) pred = (n) => n.attrs['data-field'] === m[1];
    else if ((m = sel.match(/^option\[value="(.*)"\]$/))) pred = (n) => n.tagName === 'OPTION' && n.attrs.value === m[1];
    else if (sel === '.site-footer') pred = (n) => n.hasClass('site-footer');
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
const baseDocument = { createElement: make, createElementNS: (ns, tag) => new FakeEl(tag, ns), getElementById: () => null };
globalThis.document = baseDocument;
const anchor = () => new FakeEl('a');
const shown = (a) => !a.hasClass('hidden');

// ================================================================ app
const cleanups = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()();
  globalThis.document = baseDocument;
});
async function startApp() {
  const db = openDb(':memory:');
  const app = createApp({ db, adminPassword: 'x', now: () => NOW });
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  cleanups.push(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }).then(() => db.close()));
  const base = `http://127.0.0.1:${s.address().port}`;
  return {
    base,
    getJson: async (url) => { const res = await fetch(`${base}${url}`); if (!res.ok) throw new Error(String(res.status)); return res.json(); },
    async place(body) {
      const res = await fetch(`${base}/api/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      assert.equal(res.status, 201);
      return (await res.json()).ref;
    },
  };
}
const ORDER = { cakeId: 3, size: '8in', message: 'Happy 30th', neededOn: NEEDED, fulfilment: 'delivery', address: '12 Secret Lane, Pune',
  customerName: 'Asha Privatename', email: 'asha.private@example.com', phone: '98765 01234', notes: 'Nut allergy in the family' };
const PERSONAL = [ORDER.customerName, 'Privatename', ORDER.email, ORDER.phone, '9876501234', ORDER.address, 'Secret Lane', ORDER.notes];

// ================================================================ whatsapp.js on its own
describe('WA whatsapp.js', () => {
  test('WA-P-01 a valid chat link shows the link, opening the chat with the greeting', async () => {
    const wa = await freshWhatsapp();
    const a = wa.addWhatsappLink(anchor());
    wa.setWhatsappChat(CHAT);
    assert.equal(shown(a), true);
    assert.equal(a.href, `${CHAT}?text=${encodeURIComponent(GREETING)}`);
    assert.equal(textOf(a.href), GREETING);
  });

  test('WA-P-02 addWhatsappLink opens in a new tab safely and returns the same link', async () => {
    const wa = await freshWhatsapp();
    const a = anchor();
    assert.equal(wa.addWhatsappLink(a), a);
    assert.deepEqual([a.target, a.rel], ['_blank', 'noopener noreferrer']);
  });

  test('WA-N-03 no number yet: the link is hidden and gets no href', async () => {
    const wa = await freshWhatsapp();
    const a = wa.addWhatsappLink(anchor());
    assert.equal(shown(a), false);
    assert.equal(a.href, '');
    wa.setWhatsappMessage('Hello');
    assert.deepEqual([shown(a), a.href], [false, '']);
  });

  for (const [what, digits, ok] of [
    ['7 digits (shortest allowed)', '1234567', true],
    ['15 digits (longest allowed)', '123456789012345', true],
    ['6 digits', '123456', false],
    ['16 digits', '1234567890123456', false],
  ]) {
    test(`WA-B-04 ${what}: ${ok ? 'shown' : 'hidden'}`, async () => {
      const wa = await freshWhatsapp();
      const a = wa.addWhatsappLink(anchor());
      wa.setWhatsappChat(`https://wa.me/${digits}`);
      assert.equal(shown(a), ok);
    });
  }

  for (const [what, url] of [
    ['http:// instead of https://', 'http://wa.me/919876543210'],
    ['an extra path', 'https://wa.me/919876543210/extra'],
    ['a trailing slash', 'https://wa.me/919876543210/'],
    ['letters in the number', 'https://wa.me/91987654321a'],
    ['a + in the number', 'https://wa.me/+919876543210'],
    ['spaces in the number', 'https://wa.me/91 98765 43210'],
    ['its own ?text=', 'https://wa.me/919876543210?text=hi'],
    ['a #fragment', 'https://wa.me/919876543210#x'],
    ['another host', 'https://evil.example/919876543210'],
    ['a look-alike host', 'https://wa.me.evil.example/919876543210'],
    ['user info before the host', 'https://evil.example@wa.me/919876543210'],
    ['api.whatsapp.com', 'https://api.whatsapp.com/send?phone=919876543210'],
    ['upper-case scheme and host', 'HTTPS://WA.ME/919876543210'],
    ['a leading space', ' https://wa.me/919876543210'],
    ['a trailing newline', 'https://wa.me/919876543210\n'],
    ['Arabic-Indic digits', 'https://wa.me/٩١٩٨٧٦٥٤٣٢١٠'],
    ['a javascript: link', 'javascript:alert(1)//https://wa.me/919876543210'],
    ['an empty string', ''],
  ]) {
    test(`WA-N-05 rejected chat link: ${what}`, async () => {
      const wa = await freshWhatsapp();
      const a = wa.addWhatsappLink(anchor());
      wa.setWhatsappChat(url);
      assert.deepEqual([shown(a), a.href], [false, '']);
    });
  }

  for (const [what, value] of [['undefined', undefined], ['null', null], ['a number', 919876543210], ['an object', { href: CHAT }], ['a URL object', new URL(CHAT)]]) {
    test(`WA-N-06 chat link given as ${what}: hidden`, async () => {
      const wa = await freshWhatsapp();
      const a = wa.addWhatsappLink(anchor());
      wa.setWhatsappChat(value);
      assert.equal(shown(a), false);
    });
  }

  test('WA-E-07 a valid number replaced by an invalid one hides the link again', async () => {
    const wa = await freshWhatsapp();
    const a = wa.addWhatsappLink(anchor());
    wa.setWhatsappChat(CHAT);
    wa.setWhatsappChat('http://wa.me/919876543210');
    assert.equal(shown(a), false);
  });

  test('WA-E-08 links added before and after the number is known are all kept up to date', async () => {
    const wa = await freshWhatsapp();
    const early = wa.addWhatsappLink(anchor());
    wa.setWhatsappChat(CHAT);
    const late = wa.addWhatsappLink(anchor());
    wa.setWhatsappMessage('About my cake');
    assert.deepEqual([early, late].map((a) => [shown(a), textOf(a.href)]), [[true, 'About my cake'], [true, 'About my cake']]);
  });

  test('WA-E-09 a message set before the number arrives is used once it does', async () => {
    const wa = await freshWhatsapp();
    const a = wa.addWhatsappLink(anchor());
    wa.setWhatsappMessage('Order: Red Velvet');
    wa.setWhatsappChat(CHAT);
    assert.equal(textOf(a.href), 'Order: Red Velvet');
  });

  for (const [what, value] of [['empty', ''], ['only spaces and newlines', '  \n\t '], ['null', null], ['undefined', undefined], ['a number', 42]]) {
    test(`WA-N-10 message ${what}: back to the greeting`, async () => {
      const wa = await freshWhatsapp();
      const a = wa.addWhatsappLink(anchor());
      wa.setWhatsappChat(CHAT);
      wa.setWhatsappMessage('Something');
      wa.setWhatsappMessage(value);
      assert.equal(textOf(a.href), GREETING);
    });
  }

  test('WA-P-11 the message is trimmed', async () => {
    const wa = await freshWhatsapp();
    const a = wa.addWhatsappLink(anchor());
    wa.setWhatsappChat(CHAT);
    wa.setWhatsappMessage('\n  Hello there  \n');
    assert.equal(textOf(a.href), 'Hello there');
  });

  test('WA-E-12 quotes, newlines, emoji, &, #, ?, +, % and = are encoded and come back exactly', async () => {
    const wa = await freshWhatsapp();
    const a = wa.addWhatsappLink(anchor());
    wa.setWhatsappChat(CHAT);
    const text = 'Mum\'s "Best" cake 🎂\nLine 2 & more #1? 50% + tax = ok\r\nजन्मदिन';
    wa.setWhatsappMessage(text);
    assert.equal(textOf(a.href), text);
    const query = a.href.slice(a.href.indexOf('?text=') + 6);
    assert.doesNotMatch(query, /[&#?\s"+=]/); // nothing that could end the text or start a new parameter
    assert.match(query, /%0A/);
    assert.match(query, /%26/);
    assert.match(query, /%23/);
    assert.equal(a.href.split('?').length, 2);
  });

  test('WA-E-13 a very long message (2,000 characters) is kept whole', async () => {
    const wa = await freshWhatsapp();
    const a = wa.addWhatsappLink(anchor());
    wa.setWhatsappChat(CHAT);
    wa.setWhatsappMessage('x'.repeat(2000));
    assert.equal(textOf(a.href).length, 2000);
  });

  test('WA-E-14 one shared state per page: two imports of the same module see the same link and message', async () => {
    const url = `../public/js/whatsapp.js?copy=${++copies}`;
    const [one, two] = [await import(url), await import(url)];
    const a = one.addWhatsappLink(anchor());
    two.setWhatsappChat(CHAT);
    two.setWhatsappMessage('Shared');
    assert.equal(textOf(a.href), 'Shared');
  });

  test('WA-E-15 the module never uses innerHTML and only builds https://wa.me links', () => {
    const code = read('public/js/whatsapp.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML/);
    assert.match(code, /encodeURIComponent\(message\)/);
  });
});

// ================================================================ the floating button (footer.js)
const FOOTER_IMPORTS = ["import { getJson, el } from '/js/common.js';", "import { addWhatsappLink, setWhatsappChat } from '/js/whatsapp.js';"];
const ORIGINAL_CONTACT = structuredClone(SHOP_INFO.contact);
/** Runs the real footer.js under a page body with a .site-footer; `getJson` plays the server. */
async function runFooter(getJson, { withFooter = true } = {}) {
  const body = new FakeEl('body');
  const footer = new FakeEl('footer');
  if (withFooter) footer.className = 'site-footer';
  body.append(new FakeEl('main'), footer);
  globalThis.document = { ...baseDocument, querySelector: (sel) => body.querySelector(sel) };
  const src = FOOTER_IMPORTS.reduce((s, line) => { assert.ok(s.includes(line), `footer.js import changed: ${line}`); return s.replace(line, ''); }, read('public/js/footer.js'));
  const wa = await freshWhatsapp();
  await new (async () => {}).constructor('getJson', 'el', 'addWhatsappLink', 'setWhatsappChat', src)(getJson, el, wa.addWhatsappLink, wa.setWhatsappChat);
  return { body, footer, wa, float: body.find((n) => n.hasClass('whatsapp-float')) };
}
const withContact = async (contact, fn) => {
  SHOP_INFO.contact = { ...ORIGINAL_CONTACT, ...contact };
  try { return await fn(); } finally { SHOP_INFO.contact = structuredClone(ORIGINAL_CONTACT); }
};

describe('WA-FTR floating "Chat to order" button', () => {
  test('WA-FTR-P-01 the shop ships with no WhatsApp number, so the real site shows no WhatsApp button', async () => {
    assert.equal(ORIGINAL_CONTACT.whatsapp, '');
    const srv = await startApp();
    const shop = await srv.getJson('/api/shop');
    assert.equal(shop.contact.some((c) => c.key === 'whatsapp'), false);
    const { float } = await runFooter(srv.getJson);
    assert.ok(float);
    assert.deepEqual([float.className, float.href], ['whatsapp-float hidden', '']);
  });

  test('WA-FTR-P-02 the button sits right after the footer, opens in a new tab and has a clear label', async () => {
    const srv = await startApp();
    const { body, footer, float } = await runFooter(srv.getJson);
    assert.equal(body.children.indexOf(float), body.children.indexOf(footer) + 1);
    assert.deepEqual([float.tagName, float.target, float.rel, float.getAttribute('aria-label')],
      ['A', '_blank', 'noopener noreferrer', 'Chat to order on WhatsApp (opens WhatsApp)']);
    assert.deepEqual(float.children.map((c) => [c.className, c.textContent, c.getAttribute('aria-hidden')]),
      [['whatsapp-icon', '💬', 'true'], ['whatsapp-text', 'Chat to order', null]]);
  });

  test('WA-FTR-P-03 with a number filled in, the button shows and opens a chat with the greeting', async () => {
    const srv = await startApp();
    await withContact({ whatsapp: '+91 98765 43210' }, async () => {
      const { float } = await runFooter(srv.getJson);
      assert.equal(shown(float), true);
      assert.equal(float.href, `${CHAT}?text=${encodeURIComponent(GREETING)}`);
    });
  });

  for (const [what, value] of [['words, no number', 'ask in the shop'], ['too few digits', '12345'], ['too many digits', '1234567890123456789']]) {
    test(`WA-FTR-N-04 a malformed number (${what}) is dropped by the server, so the button stays hidden`, async () => {
      const srv = await startApp();
      await withContact({ whatsapp: value }, async () => {
        const { float } = await runFooter(srv.getJson);
        assert.equal(shown(float), false);
      });
    });
  }

  test('WA-FTR-N-05 /api/shop fails: the button stays hidden and nothing throws', async () => {
    const { float } = await runFooter(async () => { throw new Error('500'); });
    assert.deepEqual([shown(float), float.href], [false, '']);
  });

  test('WA-FTR-E-06 a page without the site footer gets no floating button', async () => {
    const srv = await startApp();
    const { body } = await runFooter(srv.getJson, { withFooter: false });
    assert.equal(body.find((n) => n.hasClass('whatsapp-float')), null);
  });

  test('WA-FTR-P-07 styles: deep green with white text at least 4.5:1, icon-only under 480px, hidden in print, room under the footer', () => {
    const css = read('public/styles.css');
    const rule = css.match(/\.whatsapp-float \{([^}]*)\}/)[1];
    assert.match(rule, /background: #0f6e56/);
    assert.match(rule, /color: #fff/);
    const lum = (hex) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (1 + 0.05) / (lum('#0f6e56') + 0.05);
    assert.ok(ratio >= 4.5, `contrast ${ratio.toFixed(2)}`);
    assert.equal(ratio.toFixed(1), '6.2');
    assert.match(css, /@media \(max-width: 480px\) \{[^@]*\.whatsapp-text \{[^}]*clip-path: inset\(50%\)/);
    assert.match(css, /@media print \{ \.whatsapp-float, \.whatsapp-inline \{ display: none !important; \} \}/);
    assert.match(css, /\.hidden \{ display: none !important; \}/); // beats .whatsapp-float's display
    assert.match(css, /body:has\(\.whatsapp-float:not\(\.hidden\)\) \.site-footer \{ padding-bottom: 72px; \}/);
  });

  test('WA-FTR-E-08 every customer page with the site footer loads footer.js (so the button is on all of them)', () => {
    for (const page of ['index.html', 'specials.html', 'order.html', 'confirmation.html', 'track.html', 'login.html', 'about.html',
      'contact.html', 'reviews.html', 'faq.html', 'privacy.html', 'terms.html', 'refunds.html']) {
      const html = read(`public/${page}`);
      assert.match(html, /<footer class="site-footer">/, page);
      assert.match(html, /<script type="module" src="\/js\/footer.js"><\/script>/, page);
    }
  });
});

// ================================================================ confirmation and track pages
const pageScript = (file) => read(file).match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const COMMON_IMPORT = "import { getJson, moneyFormatter, formatDate, el } from '/js/common.js';";
const WA_IMPORT = "import { setWhatsappMessage } from '/js/whatsapp.js';";
const stripImports = (src) => {
  for (const line of [COMMON_IMPORT, WA_IMPORT]) assert.ok(src.includes(line), `import changed: ${line}`);
  return src.replace(COMMON_IMPORT, '').replace(WA_IMPORT, '');
};
async function pageWhatsapp() {
  const wa = await freshWhatsapp();
  const a = wa.addWhatsappLink(anchor());
  wa.setWhatsappChat(CHAT);
  return { wa, text: () => textOf(a.href) };
}

describe('WA-CNF confirmation page message', () => {
  async function openConfirmation(search, getJson) {
    const ids = Object.fromEntries(['loading', 'name', 'ref', 'details', 'content'].map((id) => [id, new FakeEl('div')]));
    globalThis.document = { ...baseDocument, getElementById: (id) => ids[id] ?? null };
    const { wa, text } = await pageWhatsapp();
    await new (async () => {}).constructor('getJson', 'moneyFormatter', 'formatDate', 'el', 'setWhatsappMessage', 'location', stripImports(pageScript('public/confirmation.html')))(
      getJson, moneyFormatter, formatDate, el, wa.setWhatsappMessage, { search });
    return { ids, text };
  }

  test('WA-CNF-P-01 the chat is about this order: reference and cake name', async () => {
    const srv = await startApp();
    const ref = await srv.place(ORDER);
    const { text, ids } = await openConfirmation(`?ref=${ref}`, srv.getJson);
    assert.equal(ids.loading.removed, true);
    assert.equal(text(), `Hi Cake Shop! I have a question about my order ${ref} (${STARTER_CAKES[2].name}).`);
  });

  test('WA-CNF-N-02 it never includes the name, email, phone, address or notes', async () => {
    const srv = await startApp();
    const ref = await srv.place(ORDER);
    const { text } = await openConfirmation(`?ref=${ref}`, srv.getJson);
    for (const p of PERSONAL) assert.equal(text().includes(p), false, p);
  });

  test('WA-CNF-N-03 an unknown or missing reference keeps the plain greeting', async () => {
    const srv = await startApp();
    assert.equal((await openConfirmation('?ref=00000000-0000-4000-8000-000000000000', srv.getJson)).text(), GREETING);
    assert.equal((await openConfirmation('', srv.getJson)).text(), GREETING);
  });

  test('WA-CNF-E-04 a cake name with quotes, & , # and emoji comes through exactly', async () => {
    const srv = await startApp();
    const ref = await srv.place(ORDER);
    const api = await srv.getJson(`/api/orders/${ref}`);
    api.order.cake_name = 'Mum\'s "Best" Cake & Co #1 🎂';
    const { text } = await openConfirmation(`?ref=${ref}`, async () => api);
    assert.equal(text(), `Hi Cake Shop! I have a question about my order ${ref} (Mum's "Best" Cake & Co #1 🎂).`);
  });
});

describe('WA-TRK track page message', () => {
  const IDS = ['track-form', 'ref', 'error', 'result', 'find', 'headline', 'explain', 'review-cta', 'review-link', 'steps', 'details'];
  async function openTrack(srv, search = '') {
    const ids = Object.fromEntries(IDS.map((id) => [id, new FakeEl(id === 'track-form' ? 'form' : 'div')]));
    ids.result.className = 'hidden';
    ids.error.className = 'hidden';
    globalThis.document = { ...baseDocument, getElementById: (id) => ids[id] ?? null };
    const { wa, text } = await pageWhatsapp();
    const pending = [];
    const fakeFetch = (url) => { const p = fetch(`${srv.base}${url}`); pending.push(p); return p; };
    const settle = async () => { await Promise.allSettled(pending); for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
    new Function('getJson', 'moneyFormatter', 'formatDate', 'el', 'setWhatsappMessage', 'location', 'history', 'fetch', stripImports(pageScript('public/track.html')))(
      srv.getJson, moneyFormatter, formatDate, el, wa.setWhatsappMessage, { search }, { replaceState() {} }, fakeFetch);
    await settle();
    return {
      ids, text,
      async lookup(value) {
        ids.ref.value = value;
        for (const fn of ids['track-form'].listeners.submit) fn({ preventDefault() {} });
        await settle();
      },
    };
  }

  test('WA-TRK-P-01 after a lookup the chat is about that order (reference only)', async () => {
    const srv = await startApp();
    const ref = await srv.place(ORDER);
    const p = await openTrack(srv);
    assert.equal(p.text(), GREETING);
    await p.lookup(`My link: http://localhost/confirmation.html?ref=${ref}`);
    assert.equal(p.text(), `Hi Cake Shop! I have a question about my order ${ref}.`);
    for (const x of PERSONAL) assert.equal(p.text().includes(x), false, x);
  });

  test('WA-TRK-E-02 opened with ?ref= in capitals: the message uses the lower-case reference', async () => {
    const srv = await startApp();
    const ref = await srv.place(ORDER);
    const p = await openTrack(srv, `?ref=${ref.toUpperCase()}`);
    assert.equal(p.text(), `Hi Cake Shop! I have a question about my order ${ref}.`);
  });

  test('WA-TRK-N-03 an unknown reference keeps the greeting', async () => {
    const srv = await startApp();
    const p = await openTrack(srv);
    await p.lookup('00000000-0000-4000-8000-000000000000');
    assert.equal(p.text(), GREETING);
  });

  // WA-BUG-01: after looking up order A, a lookup that fails (unknown reference, typo, network error) showed the
  // error but the WhatsApp button still opened a chat "about my order A". Each new lookup now starts from the greeting.
  test('WA-TRK-E-04 (WA-BUG-01) order A found, then an unknown reference: the chat no longer mentions order A', async () => {
    const srv = await startApp();
    const ref = await srv.place(ORDER);
    const p = await openTrack(srv);
    await p.lookup(ref);
    assert.match(p.text(), new RegExp(ref));
    await p.lookup('00000000-0000-4000-8000-000000000000');
    assert.equal(p.ids.result.hasClass('hidden'), true);
    assert.equal(p.text(), GREETING);
  });

  test('WA-TRK-E-05 (WA-BUG-01) order A found, then text with no reference: back to the greeting', async () => {
    const srv = await startApp();
    const ref = await srv.place(ORDER);
    const p = await openTrack(srv);
    await p.lookup(ref);
    await p.lookup('not a reference');
    assert.equal(p.text(), GREETING);
  });
});

// ================================================================ order form message
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
const VOID = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK']);
function parseInto(parent, markup) {
  let cur = parent;
  for (const [, close, tag, attrs, text] of markup.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (text !== undefined) { if (text.trim()) cur.append(decode(text.replace(/\s+/g, ' '))); continue; }
    if (close) { assert.equal(cur.tagName, tag.toUpperCase(), `unbalanced </${tag}>`); cur = cur.parentNode; continue; }
    const node = tag.toLowerCase() === 'svg' ? new FakeEl(tag, 'http://www.w3.org/2000/svg') : make(tag);
    for (const [, k, v] of attrs.matchAll(/([a-z-]+)(?:="([^"]*)")?/gi)) node.setAttribute(k, decode(v ?? ''));
    cur.append(node);
    if (!VOID.has(node.tagName)) cur = node;
  }
  assert.equal(cur, parent, 'unclosed tag');
}
class FakeFormData {
  constructor(form) {
    this.entries = form.descendants()
      .filter((n) => n.name && !n.disabled && ['INPUT', 'SELECT', 'TEXTAREA'].includes(n.tagName))
      .filter((n) => n.type !== 'radio' || n.checked)
      .map((n) => [n.name, n.value]);
  }
  [Symbol.iterator]() { return this.entries[Symbol.iterator](); }
}
function fire(node, type) {
  const event = { type, target: node, preventDefault() {} };
  const out = [];
  for (let n = node; n; n = n.parentNode) for (const fn of n.listeners[type] ?? []) out.push(fn(event));
  return Promise.all(out);
}
const ORDER_HTML = read('public/order.html');
const ORDER_IMPORTS = [
  "import { getJson, moneyFormatter, el, allergenLine } from '/js/common.js';",
  "import { account } from '/js/account.js';",
  "import { drawCakePreview } from '/js/cake-preview.js';",
  "import { addWhatsappLink, setWhatsappMessage } from '/js/whatsapp.js';",
];
async function openOrderForm({ search = '', edit, chat = CHAT } = {}) {
  const srv = await startApp();
  const root = new FakeEl('div');
  parseInto(root, ORDER_HTML.slice(ORDER_HTML.indexOf('<form id="order-form"'), ORDER_HTML.indexOf('</aside>') + '</aside>'.length));
  const form = root.find((n) => n.id === 'order-form');
  for (const n of form.descendants()) if (n.name && n.type !== 'radio') form[n.name] = n;
  const byId = (id) => root.find((n) => n.id === id);
  const getJson = async (url) => { const data = await srv.getJson(url); return url === '/api/menu' && edit ? edit(data) ?? data : data; };
  const src = ORDER_IMPORTS.reduce((s, line) => { assert.ok(s.includes(line), `order.js import changed: ${line}`); return s.replace(line, ''); }, read('public/js/order.js'));
  const wa = await freshWhatsapp();
  if (chat) wa.setWhatsappChat(chat); // what footer.js does once /api/shop has answered
  await new (async () => {}).constructor('getJson', 'moneyFormatter', 'el', 'allergenLine', 'account', 'drawCakePreview', 'addWhatsappLink', 'setWhatsappMessage',
    'document', 'location', 'CSS', 'FormData', 'fetch', src)(
    getJson, moneyFormatter, el, allergenLine, Promise.resolve(null), drawCakePreview, wa.addWhatsappLink, wa.setWhatsappMessage,
    { getElementById: byId, createElement: make }, { search, href: '' }, { escape: (s) => s }, FakeFormData, async () => { throw new Error('no submit here'); });
  const link = byId('whatsapp-order');
  const p = {
    form, byId, link, wa,
    message: () => textOf(link.href),
    lines: () => textOf(link.href).split('\n'),
    async pick(name, value) {
      const r = form.querySelectorAll(`input[name="${name}"]`).find((x) => x.value === value);
      assert.ok(r && !r.disabled, `${name}=${value}`);
      r.checked = true;
      await fire(r, 'change');
    },
    async chooseCake(id) { form.cakeId.value = String(id); await fire(form.cakeId, 'change'); },
    async type(name, value) { form[name].value = value; await fire(form[name], 'input'); },
    total: () => byId('total').textContent,
  };
  return p;
}
const dayMonth = (d) => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' }); };

describe('WA-ORD order form: "Send these choices on WhatsApp"', () => {
  test('WA-ORD-P-01 order.html has the link in the summary, hidden until there is a number', () => {
    const aside = ORDER_HTML.slice(ORDER_HTML.indexOf('<aside'), ORDER_HTML.indexOf('</aside>'));
    assert.match(aside, /<a class="button secondary whatsapp-inline hidden" id="whatsapp-order">💬 Send these choices on WhatsApp<\/a>/);
  });

  test('WA-ORD-N-02 with the shipped config (no number) the link stays hidden', async () => {
    const p = await openOrderForm({ search: '?cake=1', chat: null });
    assert.deepEqual([shown(p.link), p.link.href, p.link.target, p.link.rel], [false, '', '_blank', 'noopener noreferrer']);
  });

  test('WA-ORD-P-03 a regular cake: cake, size, pickup and the total shown on the page', async () => {
    const p = await openOrderForm({ search: '?cake=1' });
    assert.equal(shown(p.link), true);
    assert.deepEqual(p.lines(), [
      "Hi Cake Shop! I'd like to order:",
      `• ${STARTER_CAKES[0].name}`,
      `• Size: ${SIZES['6in'].label}`,
      '• Pickup from the shop',
      `Total shown on the website: ${money(STARTER_CAKES[0].basePriceCents)}`,
    ]);
  });

  test('WA-ORD-P-04 size, message, date and delivery all appear, and the total matches the page', async () => {
    const p = await openOrderForm({ search: '?cake=3' });
    await p.pick('size', '10in');
    await p.type('message', '  Happy 30th Asha  ');
    await p.type('neededOn', NEEDED);
    await p.pick('fulfilment', 'delivery');
    assert.deepEqual(p.lines(), [
      "Hi Cake Shop! I'd like to order:",
      `• ${STARTER_CAKES[2].name}`,
      `• Size: ${SIZES['10in'].label}`,
      '• Message on the cake: "Happy 30th Asha"',
      `• Date needed: ${dayMonth(NEEDED)}`,
      '• Delivery',
      `Total shown on the website: ${p.total()}`,
    ]);
    assert.equal(p.total(), money(STARTER_CAKES[2].basePriceCents + SIZES['10in'].extraCents + 10000));
  });

  test('WA-ORD-P-05 the design item lists every design choice', async () => {
    const p = await openOrderForm({ search: `?cake=${CUSTOM_ID}` });
    for (const [g, v] of Object.entries({ diet: 'vegan', sponge: 'chocolate', flour: 'ragi', filling: 'strawberry-compote', topping: 'fresh-fruit' })) {
      await p.pick(`design-${g}`, v);
    }
    const label = (g, k) => DESIGN_OPTIONS[g].choices.find((c) => c.key === k).label;
    assert.deepEqual(p.lines().slice(2, 8), [
      `• Size: ${SIZES['6in'].label}`,
      `• ${DESIGN_OPTIONS.diet.label}: ${label('diet', 'vegan')}`,
      `• ${DESIGN_OPTIONS.sponge.label}: ${label('sponge', 'chocolate')}`,
      `• ${DESIGN_OPTIONS.flour.label}: ${label('flour', 'ragi')}`,
      `• ${DESIGN_OPTIONS.filling.label}: ${label('filling', 'strawberry-compote')}`,
      `• ${DESIGN_OPTIONS.topping.label}: ${label('topping', 'fresh-fruit')}`,
    ]);
    assert.equal(p.lines().at(-1), `Total shown on the website: ${p.total()}`);
  });

  test('WA-ORD-P-06 cupcakes: "Box", and no message line even if one was typed before', async () => {
    const p = await openOrderForm({ search: '?cake=1' });
    await p.type('message', 'Typed for the cake');
    await p.chooseCake(FIRST_CUPCAKE);
    await p.pick('size', 'box12');
    assert.deepEqual(p.lines(), [
      "Hi Cake Shop! I'd like to order:",
      `• ${STARTER_CUPCAKES[0].name}`,
      `• Box: ${CUPCAKE_SIZES.box12.label}`,
      '• Pickup from the shop',
      `Total shown on the website: ${money(STARTER_CUPCAKES[0].basePriceCents + CUPCAKE_SIZES.box12.extraCents)}`,
    ]);
  });

  test('WA-ORD-N-07 never the name, email, phone, address or notes typed on the form', async () => {
    const p = await openOrderForm({ search: '?cake=3' });
    await p.pick('fulfilment', 'delivery');
    for (const k of ['customerName', 'email', 'phone', 'address', 'notes']) await p.type(k, ORDER[k]);
    for (const x of PERSONAL) assert.equal(p.message().includes(x), false, x);
  });

  for (const [what, value] of [['empty', ''], ['not a date', 'tomorrow'], ['another format', '25/12/2026']]) {
    test(`WA-ORD-B-08 date ${what}: no "Date needed" line`, async () => {
      const p = await openOrderForm({ search: '?cake=1' });
      await p.type('neededOn', value);
      assert.equal(p.lines().some((l) => l.startsWith('• Date needed')), false);
    });
  }

  test('WA-ORD-E-09 a message with quotes, &, # and emoji comes through exactly in the chat text', async () => {
    const p = await openOrderForm({ search: '?cake=1' });
    await p.type('message', 'Happy "30th" & #1 🎂');
    assert.ok(p.lines().includes('• Message on the cake: "Happy "30th" & #1 🎂"'));
    assert.equal(p.link.href.split('#').length, 1);
    assert.equal(p.link.href.split('&').length, 1);
  });

  test('WA-ORD-N-10 a message of only spaces adds no message line', async () => {
    const p = await openOrderForm({ search: '?cake=1' });
    await p.type('message', '    ');
    assert.equal(p.lines().some((l) => l.includes('Message on the cake')), false);
  });

  test('WA-ORD-E-11 no cake to choose (empty menu): the plain greeting', async () => {
    const p = await openOrderForm({ edit: (m) => ({ ...m, cakes: [], cupcakes: [], specials: [], customCake: null }) });
    assert.equal(p.message(), GREETING);
  });

  test('WA-ORD-E-12 the message follows each change (cake switched → old cake gone)', async () => {
    const p = await openOrderForm({ search: '?cake=1' });
    await p.chooseCake(2);
    assert.equal(p.lines()[1], `• ${STARTER_CAKES[1].name}`);
    assert.equal(p.message().includes(STARTER_CAKES[0].name), false);
  });
});
