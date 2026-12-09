// Live cake preview in "Design your own cake" (added 2026-12-09): drawCakePreview() in public/js/cake-preview.js,
// hooked into public/js/order.js (updatePreview), plus the designer's allergen line, which the same updatePreview()
// draws (union of the chosen options' allergens and the kitchen note).
// The SVG is drawn into a small fake DOM; order.js runs on the real order.html markup against a real app
// (in-memory database).
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { DESIGN_OPTIONS, ALLERGENS, ALLERGEN_NOTE, STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES } from '../src/config.js';
import { moneyFormatter, el, allergenLine } from '../public/js/common.js';
import { drawCakePreview } from '../public/js/cake-preview.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const CUSTOM_ID = STARTER_CAKES.length + SPECIAL_CAKES.length + STARTER_CUPCAKES.length + 1;
const FIRST_CUPCAKE = STARTER_CAKES.length + SPECIAL_CAKES.length + 1;
const keysOf = (group) => DESIGN_OPTIONS[group].choices.map((c) => c.key);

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
  }
  setAttribute(k, v) {
    if (k === 'class') this.className = String(v);
    else if (k === 'checked' && !this.ns) this._checked = true;
    else if (k === 'disabled' && !this.ns) this.disabled = true;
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
  set outerHTML(_) { throw new Error('outerHTML must not be used'); }
  insertAdjacentHTML() { throw new Error('insertAdjacentHTML must not be used'); }
  append(...nodes) { for (const n of nodes) { if (n instanceof FakeEl) n.parentNode = this; this.childNodes.push(n); } }
  replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
  remove() { if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this); }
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
    else throw new Error(`unexpected selector ${sel}`);
    return this.descendants().filter(pred);
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  find(pred) { return this.descendants().find(pred) ?? null; }
  findAll(pred) { return this.descendants().filter(pred); }
}
class FakeSelect extends FakeEl {
  get options() { return this.descendants().filter((n) => n.tagName === 'OPTION'); }
  get value() { return this._chosen ?? this.options[0]?.attrs.value ?? ''; }
  set value(v) { this._chosen = this.options.some((o) => o.attrs.value === String(v)) ? String(v) : ''; }
}
const make = (tag) => (tag.toLowerCase() === 'select' ? new FakeSelect(tag) : new FakeEl(tag));
const SVG_NS = 'http://www.w3.org/2000/svg';
// drawCakePreview and el() use the global document.
globalThis.document = {
  createElement: make,
  createElementNS: (ns, tag) => { assert.equal(ns, SVG_NS); return new FakeEl(tag, ns); },
  getElementById: () => null,
};
const byClass = (c) => (n) => n.hasClass(c);
const byTag = (t) => (n) => n.tagName === t.toUpperCase();

// ================================================================ drawCakePreview on its own
const BASE = { diet: 'regular', sponge: 'vanilla', flour: 'regular', filling: 'vanilla-buttercream', topping: 'none', size: '6in', message: '', labels: '' };
function draw(choices = {}) {
  const svg = new FakeEl('svg', SVG_NS);
  drawCakePreview(svg, { ...BASE, ...choices });
  return svg;
}
const fills = (svg, cls) => [...new Set(svg.findAll(byClass(cls)).map((n) => n.attrs.fill))];
const fillOf = (svg, cls) => { const f = fills(svg, cls); assert.equal(f.length, 1, `${cls}: ${f}`); return f[0]; };
const spongeWidth = (svg) => Number(svg.find((n) => n.tagName === 'RECT' && n.hasClass('preview-sponge')).attrs.width);
const message = (svg) => svg.find(byClass('preview-message'));
const diet = (svg) => svg.find(byClass('preview-diet'));
const luminance = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

describe('PRV drawCakePreview()', () => {
  test('PRV-P-01 every sponge gets its own colour, on all three layers and the rounded bottom', () => {
    const colours = keysOf('sponge').map((sponge) => {
      const svg = draw({ sponge });
      assert.equal(svg.findAll(byClass('preview-sponge')).length, 4, sponge); // 3 layers + bottom edge
      return fillOf(svg, 'preview-sponge');
    });
    assert.equal(new Set(colours).size, keysOf('sponge').length);
    for (const c of colours) assert.match(c, /^#[0-9a-f]{6}$/);
    const of = (k) => colours[keysOf('sponge').indexOf(k)];
    assert.ok(luminance(of('chocolate')) < luminance(of('vanilla')), 'chocolate darker than vanilla');
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(of('red-velvet').slice(i, i + 2), 16));
    assert.ok(r > g + b, 'red velvet is red');
  });

  test('PRV-P-02 the filling colour is between the layers (2 bands), on top and in the drip', () => {
    const colours = keysOf('filling').map((filling) => {
      const svg = draw({ filling });
      assert.equal(svg.findAll((n) => n.tagName === 'RECT' && n.hasClass('preview-filling')).length, 2, filling);
      const c = fillOf(svg, 'preview-filling');
      assert.equal(fillOf(svg, 'preview-top'), c, filling);
      assert.equal(svg.find(byClass('preview-drip')).attrs.fill, c, filling);
      return c;
    });
    assert.equal(new Set(colours).size, keysOf('filling').length);
  });

  test('PRV-P-03 speckles for whole wheat, ragi, oat and almond (each its own colour); none for regular flour', () => {
    assert.equal(draw({ flour: 'regular' }).find(byClass('preview-flour')), null);
    const colours = ['whole-wheat', 'ragi', 'oat', 'almond'].map((flour) => {
      const g = draw({ flour }).find(byClass('preview-flour'));
      assert.ok(g, flour);
      assert.equal(g.children.length, 50, flour); // round(150 / 3) on a 6" cake
      assert.ok(g.children.every((c) => c.tagName === 'CIRCLE'));
      return g.attrs.fill;
    });
    assert.equal(new Set(colours).size, 4);
    assert.equal(draw({ flour: 'ragi', size: '10in' }).find(byClass('preview-flour')).children.length, 70); // more on a bigger cake
  });

  test('PRV-P-04 each topping draws its shapes on top; "none" draws nothing', () => {
    const shapes = (topping) => {
      const g = draw({ topping }).find(byClass('preview-topping'));
      assert.ok(g.hasClass(`preview-topping-${topping}`), topping);
      return g.children.map((c) => c.tagName);
    };
    assert.deepEqual(shapes('none'), []);
    const fruit = shapes('fresh-fruit');
    assert.deepEqual([fruit.filter((t) => t === 'CIRCLE').length, fruit.filter((t) => t === 'PATH').length], [24, 1]); // 12 berries + shine, 1 leaf
    assert.deepEqual(shapes('dark-chocolate'), Array(16).fill('RECT'));
    assert.deepEqual(shapes('sprinkles'), Array(34).fill('RECT'));
    assert.deepEqual(shapes('toasted-almonds'), Array(14).fill('ELLIPSE'));
    const sprinkleColours = new Set(draw({ topping: 'sprinkles' }).find(byClass('preview-topping')).children.map((c) => c.attrs.fill));
    assert.equal(sprinkleColours.size, 5);
    for (const t of keysOf('topping')) shapes(t); // every configured topping key is handled without error
  });

  test('PRV-P-05 width by size: 6" 150, 8" 180, 10" 210; every size fits the picture', () => {
    assert.deepEqual(['6in', '8in', '10in'].map((size) => spongeWidth(draw({ size }))), [150, 180, 210]);
    for (const size of ['6in', '8in', '10in']) {
      const plate = draw({ size }).findAll(byTag('ellipse'))[1];
      const [cx, rx] = [Number(plate.attrs.cx), Number(plate.attrs.rx)];
      assert.ok(cx - rx >= 0 && cx + rx <= 320, `${size} plate inside the 320-wide viewBox`);
    }
  });

  test('PRV-P-06 the message is shown on a topper, trimmed, as text', () => {
    const svg = draw({ message: '  Happy Birthday Asha  ' });
    assert.equal(message(svg).tagName, 'TEXT');
    assert.equal(message(svg).textContent, 'Happy Birthday Asha');
    assert.deepEqual(message(svg).childNodes, ['Happy Birthday Asha']);
    assert.equal(svg.findAll(byTag('line')).length, 2); // the topper's two sticks
  });

  for (const [what, text, shown] of [
    ['21 characters: whole', 'a'.repeat(21), 'a'.repeat(21)],
    ['22 characters (the limit): whole', 'b'.repeat(22), 'b'.repeat(22)],
    ['23 characters: 21 + "…"', 'c'.repeat(23), `${'c'.repeat(21)}…`],
    ['40 characters (the order form maximum): 21 + "…"', 'd'.repeat(40), `${'d'.repeat(21)}…`],
    ['1 character', 'x', 'x'],
  ]) {
    test(`PRV-B-07 message of ${what}`, () => {
      assert.equal(message(draw({ message: text })).textContent, shown);
    });
  }

  test('PRV-B-08 the topper sign width is capped at 240 for long messages', () => {
    const sign = draw({ message: 'W'.repeat(40) }).find((n) => n.tagName === 'RECT' && n.attrs.stroke === '#c2546f');
    assert.equal(Number(sign.attrs.width), 24 + 22 * 7.2);
    assert.ok(Number(sign.attrs.width) <= 240);
  });

  for (const [what, value] of [['empty', ''], ['only spaces', '   '], ['only a tab and newline', '\t\n'], ['left out', undefined]]) {
    test(`PRV-N-09 message ${what}: no topper, no sticks`, () => {
      const svg = draw({ message: value });
      assert.equal(message(svg), null);
      assert.equal(svg.findAll(byTag('line')).length, 0);
    });
  }

  test('PRV-E-10 HTML in the message stays text (textContent only, no element made from it)', () => {
    const svg = draw({ message: '<b>Hi</b><img src=x>' });
    assert.deepEqual(message(svg).childNodes, ['<b>Hi</b><img src=x>']); // 20 characters: not cut
    assert.equal(svg.find(byTag('b')), null);
    assert.equal(svg.find(byTag('img')), null);
  });

  // PRV-BUG-01: the cut at 21 counted UTF-16 units, so an emoji at the cut was split in half and the topper
  // showed a broken character (a lone surrogate). Characters are counted as code points now.
  test('PRV-E-11 (PRV-BUG-01) an emoji at the cut is never split in half', () => {
    const shown = message(draw({ message: `${'a'.repeat(20)}🎂🎉🎈` })).textContent;
    assert.equal(shown.isWellFormed(), true);
    assert.equal(shown, `${'a'.repeat(20)}🎂…`);
  });

  test('PRV-E-12 (PRV-BUG-01) 22 emoji-or-letters fit whole; Devanagari and other scripts are kept', () => {
    assert.equal(message(draw({ message: `${'a'.repeat(20)}🎂🎉` })).textContent, `${'a'.repeat(20)}🎂🎉`);
    assert.equal(message(draw({ message: 'जन्मदिन मुबारक' })).textContent, 'जन्मदिन मुबारक');
  });

  test('PRV-P-13 vegan shows "🌱 Vegan" and eggless "Eggless" under the plate; regular shows nothing', () => {
    assert.equal(diet(draw({ diet: 'vegan' })).textContent, '🌱 Vegan');
    assert.equal(diet(draw({ diet: 'eggless' })).textContent, 'Eggless');
    assert.equal(diet(draw({ diet: 'regular' })), null);
    assert.equal(diet(draw({ diet: 'keto' })), null);
    assert.notEqual(diet(draw({ diet: 'vegan' })).attrs.fill, diet(draw({ diet: 'eggless' })).attrs.fill);
  });

  test('PRV-P-14 role="img" and aria-label "Preview of your cake: <labels>"; viewBox 0 0 320 250', () => {
    const svg = draw({ labels: 'Recipe: Vegan (no eggs or dairy), Sponge: Chocolate' });
    assert.deepEqual([svg.attrs.role, svg.attrs['aria-label'], svg.attrs.viewBox],
      ['img', 'Preview of your cake: Recipe: Vegan (no eggs or dairy), Sponge: Chocolate', '0 0 320 250']);
    assert.equal(draw({ labels: '' }).attrs['aria-label'], 'Preview of your cake:');
    assert.equal(draw({ labels: undefined }).attrs['aria-label'], 'Preview of your cake:');
  });

  test('PRV-N-15 unknown keys fall back to vanilla sponge, vanilla buttercream, 150 wide; no speckles or topping', () => {
    const odd = draw({ sponge: 'durian', filling: 'mystery', flour: 'sawdust', topping: 'glitter', size: '12in' });
    const plain = draw();
    assert.equal(fillOf(odd, 'preview-sponge'), fillOf(plain, 'preview-sponge'));
    assert.equal(fillOf(odd, 'preview-filling'), fillOf(plain, 'preview-filling'));
    assert.equal(spongeWidth(odd), 150);
    assert.equal(odd.find(byClass('preview-flour')), null);
    assert.deepEqual(odd.find(byClass('preview-topping')).children, []);
  });

  test('PRV-N-16 keys that only look like object properties ("constructor", "__proto__") also fall back', () => {
    const svg = draw({ sponge: 'constructor', filling: '__proto__', flour: 'toString', size: 'constructor' });
    assert.equal(fillOf(svg, 'preview-sponge'), fillOf(draw(), 'preview-sponge'));
    assert.equal(fillOf(svg, 'preview-filling'), fillOf(draw(), 'preview-filling'));
    assert.equal(svg.find(byClass('preview-flour')), null);
    assert.equal(spongeWidth(svg), 150);
  });

  test('PRV-E-17 drawing again replaces the picture (no pile-up), and the same choices draw the same picture', () => {
    const svg = new FakeEl('svg', SVG_NS);
    drawCakePreview(svg, { ...BASE, message: 'Hi', topping: 'sprinkles', flour: 'oat', diet: 'vegan' });
    const once = JSON.stringify(svg.descendants().map((n) => [n.tagName, n.attrs, n.className, n.textContent]));
    drawCakePreview(svg, { ...BASE, message: 'Hi', topping: 'sprinkles', flour: 'oat', diet: 'vegan' });
    assert.equal(JSON.stringify(svg.descendants().map((n) => [n.tagName, n.attrs, n.className, n.textContent])), once);
    drawCakePreview(svg, BASE);
    assert.equal(message(svg), null);
    assert.equal(diet(svg), null);
  });

  test('PRV-E-18 only SVG elements are created (createElementNS), never innerHTML', () => {
    const svg = draw({ message: 'Hi', topping: 'fresh-fruit', flour: 'almond', diet: 'eggless' });
    assert.ok(svg.descendants().every((n) => n.ns === SVG_NS));
    const code = read('public/js/cake-preview.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''); // comments may mention it
    assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML/);
  });
});

// ================================================================ the designer on the real order form
const servers = [];
afterEach(async () => { while (servers.length) await servers.pop()(); });
async function startApp() {
  const db = openDb(':memory:');
  const app = createApp({ db, adminPassword: 'x', now: () => NOW });
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  servers.push(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }).then(() => db.close()));
  return `http://127.0.0.1:${s.address().port}`;
}
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
const VOID = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK']);
function parseInto(parent, markup) {
  let cur = parent;
  for (const [, close, tag, attrs, text] of markup.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (text !== undefined) { if (text.trim()) cur.append(decode(text.replace(/\s+/g, ' '))); continue; }
    if (close) { assert.equal(cur.tagName, tag.toUpperCase(), `unbalanced </${tag}>`); cur = cur.parentNode; continue; }
    const node = tag.toLowerCase() === 'svg' ? new FakeEl(tag, SVG_NS) : make(tag);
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
let copies = 0;

/** Runs the real public/js/order.js on order.html's form. `edit(menu)` may change /api/menu first. */
async function openForm({ search = `?cake=${CUSTOM_ID}`, edit } = {}) {
  const base = await startApp();
  const root = new FakeEl('div');
  parseInto(root, ORDER_HTML.slice(ORDER_HTML.indexOf('<form id="order-form"'), ORDER_HTML.indexOf('</aside>') + '</aside>'.length));
  const form = root.find((n) => n.id === 'order-form');
  for (const n of form.descendants()) if (n.name && n.type !== 'radio') form[n.name] = n;
  const byId = (id) => root.find((n) => n.id === id);
  const getJson = async (url) => {
    const data = await (await fetch(`${base}${url}`)).json();
    return url === '/api/menu' && edit ? edit(data) ?? data : data;
  };
  const src = ORDER_IMPORTS.reduce((s, line) => { assert.ok(s.includes(line), `order.js import changed: ${line}`); return s.replace(line, ''); }, read('public/js/order.js'));
  const whatsapp = await import(`../public/js/whatsapp.js?preview=${++copies}`);
  await new (async () => {}).constructor('getJson', 'moneyFormatter', 'el', 'allergenLine', 'account', 'drawCakePreview', 'addWhatsappLink', 'setWhatsappMessage',
    'document', 'location', 'CSS', 'FormData', 'fetch', src)(
    getJson, moneyFormatter, el, allergenLine, Promise.resolve(null), drawCakePreview, whatsapp.addWhatsappLink, whatsapp.setWhatsappMessage,
    { getElementById: byId, createElement: make }, { search, href: '' }, { escape: (s) => s }, FakeFormData, async () => { throw new Error('no submit here'); });
  const svg = byId('cake-preview');
  const page = {
    form, byId, svg,
    radio: (name, value) => form.querySelectorAll(`input[name="${name}"]`).find((r) => r.value === value),
    async pick(name, value) {
      const r = page.radio(name, value);
      assert.ok(r && !r.disabled, `${name}=${value}`);
      r.checked = true;
      await fire(r, 'change');
    },
    async chooseCake(id) { form.cakeId.value = String(id); await fire(form.cakeId, 'change'); },
    async type(name, value) { form[name].value = value; await fire(form[name], 'input'); },
    async design(choices) { for (const [g, v] of Object.entries(choices)) await page.pick(`design-${g}`, v); },
    allergenText: () => byId('design-allergens').children.map((n) => n.textContent),
  };
  return page;
}
const label = (group, key) => DESIGN_OPTIONS[group].choices.find((c) => c.key === key).label;
const firstOf = (group) => DESIGN_OPTIONS[group].choices[0].key;

describe('PRV-UI the preview on the order form', () => {
  test('PRV-UI-P-01 order.html has <svg id="cake-preview"> and #design-allergens inside the designer, both aria-live', () => {
    const designer = ORDER_HTML.slice(ORDER_HTML.indexOf('<div id="designer"'), ORDER_HTML.indexOf('<div id="design-groups">'));
    assert.match(designer, /<svg id="cake-preview" class="cake-preview" aria-live="polite"><\/svg>/);
    assert.match(designer, /<div id="design-allergens" class="design-allergens" aria-live="polite"><\/div>/);
  });

  test('PRV-UI-P-02 opening the design item draws the default cake, labelled with every group\'s first choice', async () => {
    const p = await openForm();
    const expected = Object.entries(DESIGN_OPTIONS).map(([g, o]) => `${o.label}: ${o.choices[0].label}`).join(', ');
    assert.equal(p.svg.attrs['aria-label'], `Preview of your cake: ${expected}`);
    assert.equal(p.svg.attrs.role, 'img');
    assert.equal(spongeWidth(p.svg), 150);
    assert.equal(fillOf(p.svg, 'preview-sponge'), fillOf(draw({ sponge: firstOf('sponge') }), 'preview-sponge'));
  });

  test('PRV-UI-P-03 each choice redraws: sponge, filling, flour, topping, size, message and diet', async () => {
    const p = await openForm();
    await p.design({ sponge: 'chocolate', filling: 'salted-caramel', flour: 'ragi', topping: 'sprinkles' });
    await p.pick('size', '10in');
    await p.type('message', '  Happy 30th  ');
    await p.pick('design-diet', 'eggless');
    const want = draw({ diet: 'eggless', sponge: 'chocolate', filling: 'salted-caramel', flour: 'ragi', topping: 'sprinkles', size: '10in', message: 'Happy 30th' });
    assert.equal(fillOf(p.svg, 'preview-sponge'), fillOf(want, 'preview-sponge'));
    assert.equal(fillOf(p.svg, 'preview-filling'), fillOf(want, 'preview-filling'));
    assert.equal(p.svg.find(byClass('preview-flour')).attrs.fill, want.find(byClass('preview-flour')).attrs.fill);
    assert.ok(p.svg.find(byClass('preview-topping-sprinkles')));
    assert.equal(spongeWidth(p.svg), 210);
    assert.equal(message(p.svg).textContent, 'Happy 30th');
    assert.equal(diet(p.svg).textContent, 'Eggless');
    assert.match(p.svg.attrs['aria-label'], new RegExp(`Sponge: ${label('sponge', 'chocolate')}.*Flour: ${label('flour', 'ragi').replace(/[()]/g, '\\$&')}`));
  });

  test('PRV-UI-P-04 choosing Vegan shows "🌱 Vegan" and the swapped-in vegan filling colour', async () => {
    const p = await openForm();
    await p.pick('design-diet', 'vegan');
    assert.equal(diet(p.svg).textContent, '🌱 Vegan');
    const filling = p.form.querySelector('input[name="design-filling"]:checked').value;
    assert.equal(DESIGN_OPTIONS.filling.choices.find((c) => c.key === filling).vegan, true);
    assert.equal(fillOf(p.svg, 'preview-filling'), fillOf(draw({ filling }), 'preview-filling'));
  });

  test('PRV-UI-E-05 a regular cake leaves the preview alone; going back to the design item redraws it', async () => {
    const p = await openForm();
    await p.pick('size', '8in');
    await p.chooseCake(1);
    await p.pick('size', '10in');
    assert.equal(spongeWidth(p.svg), 180); // not redrawn for a regular cake
    await p.chooseCake(CUSTOM_ID);
    assert.equal(spongeWidth(p.svg), 210);
  });

  test('PRV-UI-E-06 opened for a regular cake: nothing drawn until the design item is chosen', async () => {
    const p = await openForm({ search: '?cake=1' });
    assert.deepEqual(p.svg.children, []);
    assert.deepEqual(p.byId('design-allergens').children, []);
    await p.chooseCake(CUSTOM_ID);
    assert.ok(p.svg.children.length > 0);
  });

  test('PRV-UI-E-07 cupcakes never draw a preview', async () => {
    const p = await openForm({ search: `?cake=${FIRST_CUPCAKE}` });
    assert.deepEqual(p.svg.children, []);
  });
});

// ================================================================ the designer's allergen line
const union = (choices) => {
  const keys = new Set(Object.entries(choices).flatMap(([g, k]) => DESIGN_OPTIONS[g].choices.find((c) => c.key === k).allergens));
  return ALLERGENS.filter((a) => keys.has(a.key));
};
const containsText = (list) => `Contains: ${list.map((a) => `${a.icon} ${a.label}`).join(' · ')}`;

describe('PRV-ALG the designer\'s allergen line (union of the chosen options)', () => {
  test('PRV-ALG-P-01 default choices: the union of recipe, flour, filling and topping, plus the kitchen note', async () => {
    const p = await openForm();
    const defaults = Object.fromEntries(Object.keys(DESIGN_OPTIONS).map((g) => [g, firstOf(g)]));
    assert.deepEqual(p.allergenText(), [containsText(union(defaults)), ALLERGEN_NOTE]);
    assert.equal(p.allergenText()[0], 'Contains: 🌾 Gluten (wheat) · 🥛 Milk · 🥚 Egg'); // regular recipe + flour + buttercream
  });

  test('PRV-ALG-P-02 vegan + ragi + strawberry compote + fresh fruit → "No gluten (wheat), milk, egg or nuts in the recipe."', async () => {
    const p = await openForm();
    await p.design({ diet: 'vegan', flour: 'ragi', filling: 'strawberry-compote', topping: 'fresh-fruit' });
    assert.deepEqual(p.allergenText(), ['No gluten (wheat), milk, egg or nuts in the recipe.', ALLERGEN_NOTE]);
    assert.equal(p.byId('design-allergens').children[0].className, 'allergens none');
  });

  test('PRV-ALG-P-03 eggless + almond flour + toasted almonds → milk and nuts (no egg, no gluten)', async () => {
    const p = await openForm();
    await p.design({ diet: 'eggless', flour: 'almond', topping: 'toasted-almonds' });
    assert.equal(p.allergenText()[0], 'Contains: 🥛 Milk · 🥜 Nuts');
  });

  test('PRV-ALG-P-04 vegan + oat + coconut ganache + toasted almonds → gluten and nuts', async () => {
    const p = await openForm();
    await p.design({ diet: 'vegan', flour: 'oat', filling: 'coconut-ganache', topping: 'toasted-almonds' });
    assert.equal(p.allergenText()[0], 'Contains: 🌾 Gluten (wheat) · 🥜 Nuts');
  });

  test('PRV-ALG-E-05 the sponge never changes the allergens (they add none of their own)', async () => {
    const p = await openForm();
    const before = p.allergenText()[0];
    for (const sponge of keysOf('sponge')) {
      await p.pick('design-sponge', sponge);
      assert.equal(p.allergenText()[0], before, sponge);
    }
  });

  test('PRV-ALG-E-06 every combination of recipe, flour and filling matches the union from config', async () => {
    const p = await openForm();
    await p.pick('design-topping', 'none');
    for (const diet of keysOf('diet')) {
      for (const flour of keysOf('flour')) {
        for (const filling of keysOf('filling')) {
          if (diet === 'vegan' && !DESIGN_OPTIONS.filling.choices.find((c) => c.key === filling).vegan) continue;
          await p.design({ diet, flour, filling });
          const u = union({ diet, flour, filling, topping: 'none' });
          assert.equal(p.allergenText()[0], u.length ? containsText(u) : 'No gluten (wheat), milk, egg or nuts in the recipe.', `${diet}/${flour}/${filling}`);
        }
      }
    }
  });

  test('PRV-ALG-E-07 (ALG-BUG-01) an older /api/menu without the allergens list: "please ask us", never "No …"', async () => {
    const p = await openForm({ edit: ({ allergens, allergenNote, ...old }) => old });
    await p.design({ diet: 'vegan', flour: 'ragi', filling: 'strawberry-compote', topping: 'fresh-fruit' });
    assert.deepEqual(p.allergenText(), ['Allergens: please ask us before ordering.', '']);
  });
});
