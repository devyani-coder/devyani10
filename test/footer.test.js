// Site footer on every customer page (test cycle 2026-12-08): the static <footer class="site-footer">
// markup on the thirteen customer pages, public/js/footer.js, the lead-time note that used to be the old
// <footer id="footer"> on index and specials, and the footer CSS. Case IDs match
// docs/test-reports/2026-12-08-site-footer.md. (No upper-case path cases: Windows serves /js/Footer.js, Linux does not.)
// The real footer of each page is parsed into a tiny fake DOM and the real footer.js runs against it.
// SHOP_INFO is changed in memory only and restored after every test (src/config.js keeps its empty
// contact details). The app runs on a random port with an in-memory database; data/cakes.db is never touched.
import { describe, test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { SHOP_INFO, MIN_LEAD_DAYS } from '../src/config.js';
import { el, getJson, moneyFormatter, formatDate, allergenLine } from '../public/js/common.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const footerJs = read('public/js/footer.js');
const css = read('public/styles.css');

const PAGES = [
  'index.html', 'specials.html', 'track.html', 'order.html', 'confirmation.html', 'login.html', 'about.html', 'contact.html',
  // Footer-only pages (2026-12-08): reached from the footer, not the header menu.
  'reviews.html', 'faq.html', 'privacy.html', 'terms.html', 'refunds.html',
];
const LEAD_NOTE_PAGES = ['index.html', 'specials.html'];
const html = Object.fromEntries(PAGES.map((p) => [p, read(`public/${p}`)]));

const HEADINGS = [
  { id: 'footer-contact-heading', text: 'Hours, Location & Contact', tag: 'SECTION' },
  { id: 'footer-nav-heading', text: 'Quick Navigation', tag: 'NAV' },
  { id: 'footer-social-heading', text: 'Newsletter & Socials', tag: 'SECTION' },
  { id: 'footer-trust-heading', text: 'Trust & Ingredient Badges', tag: 'SECTION' },
  { id: 'footer-legal-heading', text: 'Legal & Copyright', tag: 'SECTION' },
];
const NAV_LINKS = [
  { href: '/', text: 'Our cakes' },
  { href: '/specials.html', text: 'Special occasions' },
  { href: '/track.html', text: 'Track my order' },
  { href: '/reviews.html', text: 'Reviews' },
  { href: '/faq.html', text: 'FAQs' },
  { href: '/about.html', text: 'About us' },
  { href: '/contact.html', text: 'Contact us' },
];
// In the footer only, not in the header menu.
const FOOTER_ONLY = ['/reviews.html', '/faq.html'];
const LEGAL_LINKS = [
  { href: '/privacy.html', text: 'Privacy policy' },
  { href: '/terms.html', text: 'Terms of use' },
  { href: '/refunds.html', text: 'Refunds & cancellations' },
];
const CONTACT_LINKS = [{ href: '/', text: 'Order a cake' }, { href: '/contact.html', text: 'Contact us' }];
const BADGES = ['🧁 Baked fresh to order', '💵 Pay on pickup or delivery'];

// ---------------------------------------------------------------- tiny fake DOM
class FakeEl {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.childNodes = [];
    this.parentNode = null;
    this.className = '';
  }
  get children() { return this.childNodes.filter((c) => c instanceof FakeEl); }
  get id() { return this.attrs.id ?? ''; }
  setAttribute(k, v) { if (k === 'class') this.className = String(v); else this.attrs[k] = String(v); }
  getAttribute(k) { return k === 'class' ? this.className : (this.attrs[k] ?? null); }
  hasAttribute(k) { return k in this.attrs; }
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
  hasClass(c) { return this.className.split(/\s+/).includes(c); }
  // index.html shows its Cupcakes section with classList.remove('hidden') (2026-12-09).
  get classList() {
    const set = (c, on) => { const k = new Set(this.className.split(/\s+/).filter(Boolean)); if (on) k.add(c); else k.delete(c); this.className = [...k].join(' '); };
    // toggle: whatsapp.js shows/hides its links (2026-12-09).
    return { add: (c) => set(c, true), remove: (c) => set(c, false), toggle: (c, on) => set(c, on), contains: (c) => this.hasClass(c) };
  }
  // footer.js puts the floating WhatsApp button right after the footer; the page's allergen note goes after #footer.
  after(...nodes) {
    if (!this.parentNode) { (this.insertedAfter ??= []).push(...nodes); return; }
    const kids = this.parentNode.childNodes;
    for (const n of nodes) if (n instanceof FakeEl) n.parentNode = this.parentNode;
    kids.splice(kids.indexOf(this) + 1, 0, ...nodes);
  }
  /** All descendants matching pred, in document order. */
  findAll(pred) {
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (pred(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  find(pred) { return this.findAll(pred)[0] ?? null; }
}
const byTag = (t) => (n) => n.tagName === t;
const byId = (id) => (n) => n.id === id;
const byClass = (c) => (n) => n.hasClass(c);

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
// Elements with no closing tag (e.g. the logo's <img> in the header).
const VOID = new Set(['IMG', 'BR', 'HR', 'INPUT', 'META', 'LINK']);
/** Parses simple, attribute-quoted markup into parent. Void elements are added without being entered. */
function parseInto(parent, markup) {
  let cur = parent;
  for (const [, close, tag, attrs, text] of markup.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (text !== undefined) { if (text.trim()) cur.append(decode(text.replace(/\s+/g, ' '))); continue; }
    if (close) { assert.equal(cur.tagName, tag.toUpperCase(), `unbalanced </${tag}>`); cur = cur.parentNode; continue; }
    const node = new FakeEl(tag);
    for (const [, k, v] of attrs.matchAll(/([a-z-]+)(?:="([^"]*)")?/gi)) node.setAttribute(k, decode(v ?? ''));
    cur.append(node);
    if (!VOID.has(node.tagName)) cur = node;
  }
  assert.equal(cur, parent, 'unclosed tag');
}
const FOOTER_RE = /<footer class="site-footer">([\s\S]*?)<\/footer>/;
function footerMarkup(page) {
  const m = html[page].match(FOOTER_RE);
  assert.ok(m, `${page}: site footer not found`);
  return m[1];
}
/** The page's real footer as a fake DOM tree (the <footer> element). */
function footerOf(page) {
  const footer = new FakeEl('footer');
  footer.className = 'site-footer';
  parseInto(footer, footerMarkup(page));
  return footer;
}
const columnsOf = (footer) => footer.find(byClass('footer-inner')).children;
const linksOf = (node) => node.findAll(byTag('A')).map((a) => ({ href: a.getAttribute('href'), text: a.textContent.trim() }));
const textOf = (n) => n.textContent.replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- server (one per file, fresh in-memory DB)
let server;
let base;
const realFetch = globalThis.fetch;
const ORIGINAL = structuredClone(SHOP_INFO);
const restoreShop = () => {
  for (const k of Object.keys(SHOP_INFO)) delete SHOP_INFO[k];
  Object.assign(SHOP_INFO, structuredClone(ORIGINAL));
};
before(async () => {
  const app = createApp({ db: openDb(':memory:'), adminPassword: 'footer-test', now: () => new Date(2026, 11, 8, 12) });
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

// Made-up sample details (never real ones).
const FULL = {
  phone: '+91 00000 11111',
  whatsapp: '+91 00000 22222',
  instagram: '@test.cake_shop',
  email: 'hello@example.com',
  address: 'Shop 1, Example Road, Testville',
  hours: 'Tue–Sun, 10 am – 7 pm',
};

// ---------------------------------------------------------------- running footer.js
const FOOTER_IMPORT = "import { getJson, el } from '/js/common.js';\nimport { addWhatsappLink, setWhatsappChat } from '/js/whatsapp.js';";
// whatsapp.js keeps its state in the module, so every run gets a fresh copy of the real module.
let whatsappCopies = 0;
/** A Date whose "now" is fixed; new Date(x) still works normally. */
const fixedDate = (now) => class extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now.getTime(); }
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/**
 * Runs the real footer.js against page's real footer (or a custom tree).
 * respond: fake server (default: the real app). Returns the elements and the requests made.
 */
async function runFooter({ page = 'order.html', root, respond, now = new Date(2026, 11, 8, 12) } = {}) {
  assert.ok(footerJs.replace(/\r\n/g, '\n').startsWith(FOOTER_IMPORT), 'footer.js imports something unexpected');
  const footer = root ?? footerOf(page);
  globalThis.document = {
    getElementById: (id) => footer.find(byId(id)),
    createElement: (t) => new FakeEl(t),
    querySelector: (sel) => {
      assert.equal(sel, '.site-footer');
      return footer.hasClass('site-footer') ? footer : footer.find(byClass('site-footer'));
    },
  };
  const whatsapp = await import(`../public/js/whatsapp.js?footer=${++whatsappCopies}`);
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(url);
    return respond ? respond(url) : realFetch(`${base}${url}`);
  };
  const AsyncFunction = (async () => {}).constructor;
  const body = footerJs.replace(/\r\n/g, '\n').slice(FOOTER_IMPORT.length);
  await new AsyncFunction('getJson', 'el', 'Date', 'addWhatsappLink', 'setWhatsappChat', body)(
    getJson, el, fixedDate(now), whatsapp.addWhatsappLink, whatsapp.setWhatsappChat);
  const get = (id) => footer.find(byId(id));
  const site = footer.hasClass('site-footer') ? footer : footer.find(byClass('site-footer'));
  const float = (site?.insertedAfter ?? site?.parentNode?.children ?? []).find((n) => n instanceof FakeEl && n.hasClass('whatsapp-float')) ?? null;
  return { footer, contact: get('footer-contact'), socials: get('footer-socials'), year: get('footer-year'), requests, float, whatsapp };
}
/** One footer row as plain data: { cls, label, tag, text, href, target, rel }. */
function rowData(li) {
  const [label, value] = li.children;
  return {
    cls: li.className,
    label: label.hasClass('footer-label') ? label.textContent : `(no label: ${label.className})`,
    tag: value.tagName,
    text: value.textContent,
    href: value.getAttribute('href'),
    target: value.getAttribute('target'),
    rel: value.getAttribute('rel'),
  };
}
const rows = (list) => list.children.map(rowData);

// ================================================================ markup on every page
describe('FTR-M footer markup on the thirteen customer pages', () => {
  for (const page of PAGES) {
    describe(page, () => {
      test(`FTR-M-P-01 ${page}: exactly one <footer>, the site footer, after </main> and before the first <script>`, () => {
        const page_ = html[page];
        assert.equal(page_.match(/<footer\b/g).length, 1, 'one footer element only');
        assert.equal(page_.match(/<footer class="site-footer">/g).length, 1);
        const at = page_.indexOf('<footer class="site-footer">');
        assert.ok(at > page_.indexOf('</main>'), 'footer after main');
        assert.ok(at < page_.indexOf('<script'), 'footer before the scripts');
        assert.ok(page_.indexOf('</footer>') < page_.indexOf('<script'));
      });

      test(`FTR-M-P-02 ${page}: five columns in order, headings exact, each column labelled by its own h2`, () => {
        const cols = columnsOf(footerOf(page));
        assert.equal(cols.length, 5);
        cols.forEach((col, i) => {
          const want = HEADINGS[i];
          assert.equal(col.tagName, want.tag, `column ${i + 1} element`);
          assert.ok(col.hasClass('footer-col'));
          assert.equal(col.getAttribute('aria-labelledby'), want.id);
          const h = col.children[0];
          assert.equal(h.tagName, 'H2', 'heading is the first child');
          assert.equal(h.className, 'footer-heading');
          assert.equal(h.id, want.id);
          assert.equal(h.textContent, want.text);
          assert.equal(col.findAll(byTag('H2')).length, 1);
        });
      });

      test(`FTR-M-P-03 ${page}: column 1 has an empty #footer-contact list, then "Order a cake" → / and "Contact us" → /contact.html`, () => {
        const col = columnsOf(footerOf(page))[0];
        const [h, contact, links] = col.children;
        assert.equal(h.tagName, 'H2');
        assert.equal(contact.tagName, 'UL');
        assert.equal(contact.id, 'footer-contact');
        assert.equal(contact.className, 'footer-list');
        assert.equal(contact.childNodes.length, 0, 'filled by footer.js, empty in the HTML');
        assert.deepEqual(linksOf(links), CONTACT_LINKS);
        assert.equal(col.children.length, 3);
      });

      test(`FTR-M-P-04 ${page}: Quick Navigation has the five header-menu links plus Reviews and FAQs, each in an <li>`, () => {
        const nav = columnsOf(footerOf(page))[1];
        assert.deepEqual(linksOf(nav), NAV_LINKS);
        const header = new FakeEl('header');
        parseInto(header, html[page].match(/<header class="site-header">([\s\S]*?)<\/header>/)[1]);
        assert.deepEqual(linksOf(header.find(byClass('menu-panel'))), linksOf(nav).filter((l) => !FOOTER_ONLY.includes(l.href)),
          'the header menu is the footer list without the footer-only pages, same text, hrefs and order');
        for (const a of nav.findAll(byTag('A'))) {
          assert.equal(a.parentNode.tagName, 'LI');
          assert.equal(a.hasAttribute('aria-current'), false, 'no current-page mark in the footer');
        }
      });

      test(`FTR-M-P-05 ${page}: column 3 is only the heading and an empty #footer-socials list`, () => {
        const col = columnsOf(footerOf(page))[2];
        assert.equal(col.children.length, 2);
        const list = col.children[1];
        assert.equal(list.tagName, 'UL');
        assert.equal(list.id, 'footer-socials');
        assert.equal(list.childNodes.length, 0);
      });

      test(`FTR-M-P-06 ${page}: column 4 shows exactly the two badges, then #footer-reviews with one "Read customer reviews" link`, () => {
        const col = columnsOf(footerOf(page))[3];
        const list = col.find(byClass('footer-badges'));
        assert.equal(list.tagName, 'UL');
        assert.deepEqual(list.children.map((li) => [li.tagName, li.textContent.trim()]), BADGES.map((b) => ['LI', b]));
        assert.deepEqual(col.children.map((c) => c.tagName), ['H2', 'UL', 'P']);
        const reviews = col.children[2];
        assert.equal(reviews.id, 'footer-reviews');
        assert.equal(reviews.className, 'footer-reviews');
        assert.deepEqual(linksOf(col), [{ href: '/reviews.html', text: 'Read customer reviews' }], 'works without JavaScript');
      });

      test(`FTR-M-P-09 ${page}: column 5 lists Privacy policy, Terms of use, Refunds & cancellations above the copyright`, () => {
        const col = columnsOf(footerOf(page))[4];
        assert.deepEqual(col.children.map((c) => c.tagName), ['H2', 'UL', 'P']);
        assert.deepEqual(linksOf(col.children[1]), LEGAL_LINKS);
        assert.equal(col.children[2].className, 'footer-copy');
      });

      test(`FTR-M-P-07 ${page}: column 5 reads "© <year> Cake Shop. All rights reserved." with #footer-year`, () => {
        const col = columnsOf(footerOf(page))[4];
        const copy = col.find(byClass('footer-copy'));
        assert.equal(textOf(copy), '© 2026 Cake Shop. All rights reserved.');
        const year = copy.find(byId('footer-year'));
        assert.equal(year.tagName, 'SPAN');
        assert.match(year.textContent, /^\d{4}$/, 'a sensible year even without JavaScript');
      });

      test(`FTR-M-P-08 ${page}: footer.js loaded exactly once, as a module, after nav.js and as the last script`, () => {
        const scripts = [...html[page].matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
        const tag = '<script type="module" src="/js/footer.js">';
        assert.equal(scripts.filter((s) => s.includes('footer.js')).length, 1);
        assert.equal(scripts.at(-1), tag);
        assert.ok(scripts.indexOf(tag) > scripts.indexOf('<script type="module" src="/js/nav.js">'));
        assert.ok(scripts.includes('<script type="module" src="/js/nav.js">'));
      });

      test(`FTR-M-N-01 ${page}: every id on the page (header, main and footer) is unique`, () => {
        const ids = [...html[page].matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
        const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
        assert.deepEqual(dupes, []);
        for (const id of ['footer-contact', 'footer-socials', 'footer-year', ...HEADINGS.map((h) => h.id)]) assert.ok(ids.includes(id), id);
      });

      test(`FTR-M-N-02 ${page}: every aria-labelledby on the page points to exactly one element`, () => {
        const ids = [...html[page].matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
        const refs = [...html[page].matchAll(/aria-labelledby="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/));
        assert.ok(refs.length >= 5);
        for (const r of refs) assert.equal(ids.filter((id) => id === r).length, 1, `#${r}`);
      });

      test(`FTR-M-N-03 ${page}: lead-time note only on index and specials, and never inside the site footer`, () => {
        const notes = html[page].match(/class="lead-note"/g) ?? [];
        const footerIds = html[page].match(/\sid="footer"/g) ?? [];
        if (LEAD_NOTE_PAGES.includes(page)) {
          assert.equal(notes.length, 1);
          assert.equal(footerIds.length, 1);
          assert.match(html[page], /<\/main>\s*<p class="lead-note" id="footer"><\/p>\s*<footer class="site-footer">/);
        } else {
          assert.equal(notes.length, 0);
          assert.equal(footerIds.length, 0);
        }
        assert.doesNotMatch(footerMarkup(page), /lead-note|id="footer"/);
      });

      test(`FTR-M-N-04 ${page}: footer links are plain same-site paths (no target, no handlers, no javascript:)`, () => {
        const footer = footerOf(page);
        for (const a of footer.findAll(byTag('A'))) {
          assert.match(a.getAttribute('href'), /^\/[a-z]*(\.html)?$/, a.getAttribute('href'));
          assert.deepEqual(Object.keys(a.attrs), ['href']);
        }
        assert.doesNotMatch(footerMarkup(page), /\son[a-z]+=|javascript:|style=/i);
      });

      test(`FTR-M-N-05 ${page}: nothing the shop does not have yet (no form or inputs, no unbuilt pages, socials or diet claims)`, () => {
        const markup = footerMarkup(page);
        assert.doesNotMatch(markup, /<(form|input|button|iframe|img)\b/i);
        assert.doesNotMatch(textOf(footerOf(page)),
          /subscribe|sign up|tiktok|pinterest|facebook|twitter|pastr|bread|catering|gift card|rating|eggless|vegan|gluten|organic|halal|★/i);
        // FAQs, reviews and the three policy pages exist now (2026-12-08): each footer link must open a real file.
        for (const { href } of linksOf(footerOf(page))) {
          const file = href === '/' ? 'index.html' : href.slice(1);
          assert.ok(readdirSync(new URL('../public/', import.meta.url)).includes(file), `${href} has no page`);
        }
      });
    });
  }

  test('FTR-M-E-01 the footer is identical on all thirteen pages (one copy to keep in step)', () => {
    const first = footerMarkup(PAGES[0]);
    for (const page of PAGES.slice(1)) assert.equal(footerMarkup(page), first, page);
  });

  test('FTR-M-E-02 guard: every public/*.html with a site header also has the site footer and footer.js', () => {
    const withHeader = readdirSync(new URL('../public/', import.meta.url))
      .filter((f) => f.endsWith('.html'))
      .filter((f) => read(`public/${f}`).includes('<header class="site-header">'));
    assert.deepEqual([...withHeader].sort(), [...PAGES].sort(), 'a new customer page must be added to PAGES in this file');
    for (const f of withHeader) {
      const page = read(`public/${f}`);
      assert.ok(FOOTER_RE.test(page), `${f}: no site footer`);
      assert.equal(page.match(/src="\/js\/footer\.js"/g)?.length, 1, `${f}: footer.js not loaded exactly once`);
    }
  });

  // login.html has two h1s of its own (logged-in panel and login panel, one shown at a time).
  test('FTR-M-E-03 the footer adds no h1 (its headings are h2), so each page keeps the h1 count it had', () => {
    for (const page of PAGES) {
      assert.doesNotMatch(footerMarkup(page), /<h1\b/, page);
      const withoutFooter = html[page].replace(FOOTER_RE, '');
      assert.equal(html[page].match(/<h1\b/g).length, withoutFooter.match(/<h1\b/g).length, page);
      assert.ok(html[page].indexOf('<h1') < html[page].indexOf('<footer'), `${page}: h1 comes before the footer`);
    }
  });
});

// ================================================================ footer.js
describe('FTR-JS public/js/footer.js (fake DOM, real footer markup)', () => {
  test('FTR-JS-P-01 all details set → contact rows hours, address, phone, email with exact labels, values and links', async () => {
    SHOP_INFO.contact = { ...FULL };
    const { contact, requests } = await runFooter();
    assert.deepEqual(requests, ['/api/shop']);
    assert.deepEqual(rows(contact), [
      { cls: 'footer-item hours', label: 'Opening hours: ', tag: 'SPAN', text: FULL.hours, href: null, target: null, rel: null },
      { cls: 'footer-item address', label: 'Visit us: ', tag: 'SPAN', text: FULL.address, href: null, target: null, rel: null },
      { cls: 'footer-item phone', label: 'Phone: ', tag: 'A', text: FULL.phone, href: 'tel:+910000011111', target: null, rel: null },
      { cls: 'footer-item email', label: 'Email: ', tag: 'A', text: FULL.email, href: 'mailto:hello@example.com', target: null, rel: null },
    ]);
    for (const li of contact.children) assert.equal(li.tagName, 'LI');
  });

  test('FTR-JS-P-02 all details set → social rows Instagram then WhatsApp, opening in a new tab with noopener noreferrer', async () => {
    SHOP_INFO.contact = { ...FULL };
    const { socials } = await runFooter();
    assert.deepEqual(rows(socials), [
      { cls: 'footer-item instagram', label: 'Instagram: ', tag: 'A', text: '@test.cake_shop', href: 'https://www.instagram.com/test.cake_shop/', target: '_blank', rel: 'noopener noreferrer' },
      { cls: 'footer-item whatsapp', label: 'WhatsApp: ', tag: 'A', text: FULL.whatsapp, href: 'https://wa.me/910000022222', target: '_blank', rel: 'noopener noreferrer' },
    ]);
    assert.equal(socials.find(byClass('footer-soon')), null);
  });

  test('FTR-JS-P-03 the year is set from the clock', async () => {
    const { year } = await runFooter({ now: new Date(2031, 5, 15, 12) });
    assert.equal(year.textContent, '2031');
  });

  test('FTR-JS-P-04 works with the footer of every page', async () => {
    SHOP_INFO.contact = { ...FULL };
    for (const page of PAGES) {
      const { contact, socials, year } = await runFooter({ page, now: new Date(2027, 0, 1, 12) });
      assert.equal(contact.children.length, 4, page);
      assert.equal(socials.children.length, 2, page);
      assert.equal(year.textContent, '2027', page);
    }
  });

  test('FTR-JS-B-01 shipped config (no details) → contact list stays empty, socials say "Follow us: coming soon."', async () => {
    const { contact, socials } = await runFooter();
    assert.equal(contact.childNodes.length, 0);
    assert.equal(socials.children.length, 1);
    const [li] = socials.children;
    assert.equal(li.tagName, 'LI');
    assert.equal(li.className, 'footer-soon');
    assert.equal(li.textContent, 'Follow us: coming soon.');
    assert.equal(li.children.length, 0);
  });

  test('FTR-JS-B-02 contact details but no socials → contact rows plus the coming-soon line', async () => {
    SHOP_INFO.contact = { phone: FULL.phone, email: FULL.email };
    const { contact, socials } = await runFooter();
    assert.deepEqual(contact.children.map((li) => li.className), ['footer-item phone', 'footer-item email']);
    assert.deepEqual(socials.children.map((li) => li.textContent), ['Follow us: coming soon.']);
  });

  for (const [key, list, cls] of [
    ['hours', 'contact', 'footer-item hours'],
    ['address', 'contact', 'footer-item address'],
    ['phone', 'contact', 'footer-item phone'],
    ['email', 'contact', 'footer-item email'],
    ['instagram', 'socials', 'footer-item instagram'],
    ['whatsapp', 'socials', 'footer-item whatsapp'],
  ]) {
    test(`FTR-JS-B-03 only ${key} set → exactly one row, in the ${list} list`, async () => {
      SHOP_INFO.contact = { [key]: FULL[key] };
      const page = await runFooter();
      assert.deepEqual(page[list].children.map((li) => li.className), [cls]);
      const other = list === 'contact' ? page.socials : page.contact;
      assert.deepEqual(other.children.map((li) => li.className), list === 'contact' ? ['footer-soon'] : []);
    });
  }

  test('FTR-JS-B-04 year boundary: 31 Dec 23:59:59 and 1 Jan 00:00:00 local time', async () => {
    assert.equal((await runFooter({ now: new Date(2026, 11, 31, 23, 59, 59) })).year.textContent, '2026');
    assert.equal((await runFooter({ now: new Date(2027, 0, 1, 0, 0, 0) })).year.textContent, '2027');
  });

  for (const [name, respond] of [
    ['500 error', () => json(500, { error: 'boom' })],
    ['404', () => json(404, { error: 'Not found.' })],
    ['network failure', () => { throw new TypeError('fetch failed'); }],
    ['response that is not JSON', () => new Response('<html>oops</html>', { status: 200 })],
    ['JSON without contact', () => json(200, { name: 'Cake Shop' })],
    ['contact: null', () => json(200, { contact: null })],
    ['contact as a string', () => json(200, { contact: 'phone 123' })],
  ]) {
    test(`FTR-JS-N-01 /api/shop ${name} → no error thrown, both lists left empty, year still set`, async () => {
      const page = await runFooter({ respond, now: new Date(2030, 2, 1, 12) });
      assert.equal(page.contact.childNodes.length, 0);
      assert.equal(page.socials.childNodes.length, 0);
      assert.equal(page.year.textContent, '2030');
      assert.deepEqual(page.requests, ['/api/shop']);
    });
  }

  test('FTR-JS-N-02 rows with keys the footer does not list (e.g. facebook) are not shown', async () => {
    const respond = () => json(200, { contact: [
      { key: 'facebook', label: 'Facebook', value: 'cakes', href: 'https://facebook.example/cakes' },
      { key: 'hours', label: 'Opening hours', value: '9–5', href: null },
      { key: '', label: 'Blank', value: 'x', href: null },
    ] });
    const page = await runFooter({ respond });
    assert.deepEqual(page.contact.children.map((li) => li.className), ['footer-item hours']);
    assert.deepEqual(page.socials.children.map((li) => li.className), ['footer-soon']);
  });

  test('FTR-JS-N-03 footer.js never uses innerHTML or other HTML-string APIs', () => {
    assert.doesNotMatch(footerJs, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
  });

  test('FTR-JS-E-01 HTML in a value is shown as text, not markup', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    const respond = () => json(200, { contact: [
      { key: 'address', label: 'Visit us', value: evil, href: null },
      { key: 'hours', label: '<b>Hours</b>', value: '<script>alert(1)</script>', href: null },
    ] });
    const { contact } = await runFooter({ respond }); // FakeEl throws if innerHTML is used
    assert.deepEqual(rows(contact).map((r) => [r.label, r.text]), [['<b>Hours</b>: ', '<script>alert(1)</script>'], ['Visit us: ', evil]]);
    assert.equal(contact.findAll(byTag('IMG')).length + contact.findAll(byTag('SCRIPT')).length, 0);
  });

  test('FTR-JS-E-02 order follows the footer, not the order the server sends the rows in', async () => {
    SHOP_INFO.contact = { ...FULL };
    const real = await (await realFetch(`${base}/api/shop`)).json();
    const respond = () => json(200, { contact: [...real.contact].reverse() });
    const page = await runFooter({ respond });
    assert.deepEqual(page.contact.children.map((li) => li.className.split(' ')[1]), ['hours', 'address', 'phone', 'email']);
    assert.deepEqual(page.socials.children.map((li) => li.className.split(' ')[1]), ['instagram', 'whatsapp']);
  });

  test('FTR-JS-E-03 Unicode and long values are kept exactly (Devanagari address, dashes in hours, 200-character email)', async () => {
    const longEmail = `${'a'.repeat(180)}@example.com`;
    SHOP_INFO.contact = { address: 'दुकान 1, उदाहरण मार्ग', hours: 'Mon–Sat · 9 am – 8 pm 🎂', email: longEmail };
    const { contact } = await runFooter();
    assert.deepEqual(rows(contact).map((r) => r.text), ['Mon–Sat · 9 am – 8 pm 🎂', 'दुकान 1, उदाहरण मार्ग', longEmail]);
    assert.equal(rows(contact)[2].href, `mailto:${longEmail}`);
  });

  test('FTR-JS-E-04 a page without the footer lists makes no request and throws nothing; the year is still set if present', async () => {
    const bare = new FakeEl('footer');
    const r1 = await runFooter({ root: bare });
    assert.deepEqual(r1.requests, []);
    const withYear = new FakeEl('footer');
    parseInto(withYear, '<p>© <span id="footer-year">2026</span></p>');
    const r2 = await runFooter({ root: withYear, now: new Date(2029, 6, 1, 12) });
    assert.equal(r2.year.textContent, '2029');
    assert.deepEqual(r2.requests, []);
  });

  test('FTR-JS-E-05 only one of the two lists on the page → that one is filled, no error', async () => {
    SHOP_INFO.contact = { ...FULL };
    const onlyContact = new FakeEl('footer');
    parseInto(onlyContact, '<ul id="footer-contact"></ul>');
    assert.equal((await runFooter({ root: onlyContact })).contact.children.length, 4);
    const onlySocials = new FakeEl('footer');
    parseInto(onlySocials, '<ul id="footer-socials"></ul>');
    assert.equal((await runFooter({ root: onlySocials })).socials.children.length, 2);
  });

  test('FTR-JS-E-06 http:// or other non-https links do not get target=_blank (only https:// opens a new tab)', async () => {
    const respond = () => json(200, { contact: [
      { key: 'instagram', label: 'Instagram', value: '@x', href: 'http://insecure.example/x' },
      { key: 'phone', label: 'Phone', value: '1234567', href: 'tel:1234567' },
    ] });
    const page = await runFooter({ respond });
    assert.equal(rows(page.socials)[0].target, null);
    assert.equal(rows(page.contact)[0].target, null);
  });
});

// ================================================================ served by the app
describe('FTR-SRV footer links and files are served with the anti-framing headers', () => {
  const footerHrefs = [...new Set(PAGES.flatMap((p) => linksOf(footerOf(p)).map((l) => l.href)))];
  const paths = [...new Set([...footerHrefs, ...PAGES.map((p) => `/${p}`), '/js/footer.js', '/styles.css'])];

  for (const path of paths) {
    test(`FTR-SRV-P-01 GET ${path} → 200 with X-Frame-Options DENY and CSP frame-ancestors 'none'`, async () => {
      const res = await realFetch(`${base}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
      await res.arrayBuffer();
    });
  }

  test('FTR-SRV-P-02 /js/footer.js is served as JavaScript, byte for byte the file', async () => {
    const res = await realFetch(`${base}/js/footer.js`);
    assert.match(res.headers.get('content-type'), /^(text|application)\/javascript/);
    assert.equal(await res.text(), footerJs);
  });

  test('FTR-SRV-P-03 the served pages contain the footer', async () => {
    for (const p of PAGES) {
      const body = await (await realFetch(`${base}/${p}`)).text();
      assert.ok(body.includes('<footer class="site-footer">'), p);
    }
  });

  for (const path of ['/contact', '/about', '/js/footer', '/js/footer.js.map', '/footer.html']) {
    test(`FTR-SRV-N-01 mistyped footer path ${path} → 404 that still has the anti-framing headers`, async () => {
      const res = await realFetch(`${base}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 404);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
      await res.arrayBuffer();
    });
  }
});

// ================================================================ lead-time note (old footer on index and specials)
const INDEX_IMPORT = "import { getJson, moneyFormatter, el, allergenLine } from '/js/common.js';";
const SPECIALS_IMPORT = "import { getJson, moneyFormatter, formatDate, el, allergenLine } from '/js/common.js';";
/** Runs the page's inline script with elements built from the page's own markup. */
async function runLeadPage(page, respond) {
  const src = html[page].match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  const importLine = page === 'index.html' ? INDEX_IMPORT : SPECIALS_IMPORT;
  assert.ok(src.includes(importLine), `${page}: import line changed`);
  const els = {};
  const node = (id) => {
    if (!els[id]) {
      const tag = html[page].match(new RegExp(`<(\\w+)[^>]*\\bid="${id}"`));
      assert.ok(tag, `#${id} not in ${page}`);
      els[id] = new FakeEl(tag[1]);
      els[id].before = () => {};
      els[id].remove = () => { els[id].removed = true; };
    }
    return els[id];
  };
  globalThis.document = { getElementById: node, createElement: (t) => new FakeEl(t) };
  globalThis.fetch = async (url) => respond(url);
  const AsyncFunction = (async () => {}).constructor;
  const body = src.replace(importLine, '');
  if (page === 'index.html') await new AsyncFunction('getJson', 'moneyFormatter', 'el', 'allergenLine', body)(getJson, moneyFormatter, el, allergenLine);
  else await new AsyncFunction('getJson', 'moneyFormatter', 'formatDate', 'el', 'allergenLine', body)(getJson, moneyFormatter, formatDate, el, allergenLine);
  return els;
}
async function realMenu() {
  return (await realFetch(`${base}/api/menu`)).json();
}

describe('FTR-LEAD lead-time note on index and specials', () => {
  for (const page of LEAD_NOTE_PAGES) {
    test(`FTR-LEAD-P-01 ${page}: the <p class="lead-note" id="footer"> says "Orders need at least ${MIN_LEAD_DAYS} days' notice."`, async () => {
      const menu = await realMenu();
      const els = await runLeadPage(page, () => json(200, menu));
      assert.equal(els.footer.tagName, 'P');
      assert.equal(els.footer.textContent, `Orders need at least ${MIN_LEAD_DAYS} days' notice.`);
      assert.equal(els.status.removed, true);
    });

    test(`FTR-LEAD-P-02 ${page}: the number comes from the API, not the HTML (minLeadDays 5 → "5 days' notice")`, async () => {
      const menu = { ...(await realMenu()), minLeadDays: 5 };
      const els = await runLeadPage(page, () => json(200, menu));
      assert.equal(els.footer.textContent, "Orders need at least 5 days' notice.");
      assert.doesNotMatch(html[page], /\d+ days' notice/);
    });

    test(`FTR-LEAD-N-01 ${page}: menu fails to load → the note stays empty and the error shows instead`, async () => {
      const els = await runLeadPage(page, () => json(500, { error: 'boom' }));
      assert.equal(els.footer?.textContent ?? '', '');
      assert.notEqual(els.status.removed, true);
      assert.match(els.status.textContent, /could not be loaded/);
    });

    test(`FTR-LEAD-E-01 ${page}: the script writes the note to #footer, which is the lead-note paragraph, not the site footer`, () => {
      assert.match(html[page], /document\.getElementById\('footer'\)\.textContent = `Orders need at least \$\{menu\.minLeadDays\} days' notice\.`/);
      assert.match(html[page], /<p class="lead-note" id="footer"><\/p>/);
    });
  }
});

// ================================================================ CSS
/** Declarations of the first rule whose selector list is exactly `selector` (outside or inside @media). */
function rule(selector, source = css) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = source.match(new RegExp(`(?:^|[}\\n])\\s*${esc}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `CSS rule "${selector}" not found`);
  return Object.fromEntries(m[1].split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(':');
    return [d.slice(0, i).trim(), d.slice(i + 1).trim()];
  }));
}
function phoneBlock() {
  const blocks = [...css.matchAll(/@media \(max-width: 480px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]);
  const b = blocks.find((x) => x.includes('.footer-inner'));
  assert.ok(b, 'no phone media block for the footer');
  return b;
}
function luminance(hex) {
  const [r, g, b] = hex.match(/^#(..)(..)(..)$/).slice(1).map((h) => parseInt(h, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('FTR-CSS footer styles', () => {
  test('FTR-CSS-P-01 the old global footer rule is gone; .lead-note keeps its look', () => {
    assert.doesNotMatch(css, /(^|[}\n,])\s*footer\s*[{,]/, 'a bare footer selector would also style the site footer');
    assert.deepEqual(rule('.lead-note'), { 'text-align': 'center', color: 'var(--muted)', 'font-size': '0.85rem', padding: '24px 16px', margin: '0' });
  });

  // Since 9 Dec 2026 the footer is a soft peach band (owner's request), with the site's own text colours.
  test('FTR-CSS-P-02 the footer is peach and its text uses the site text colours with at least 4.5:1 contrast on it', () => {
    const bg = rule('.site-footer').background;
    assert.match(bg, /^#[0-9a-f]{6}$/i);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
    assert.ok(r > g && g > b && r >= 0xf0 && b >= 0xa0, `${bg} should be a light peach (red > green > blue, light)`);
    const vars = Object.fromEntries([...css.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
    const resolve = (c) => c.replace(/^var\(--([a-z-]+)\)$/, (_, n) => vars[n]);
    for (const [name, c] of Object.entries({
      text: rule('.site-footer').color,
      links: rule('.site-footer a').color,
      hover: rule('.site-footer a:hover, .site-footer a:focus-visible').color,
      label: rule('.footer-label').color,
      copy: rule('.footer-copy').color,
      soon: rule('.footer-soon').color,
      heading: rule('.footer-heading').color,
    })) {
      const hex = resolve(c);
      assert.match(hex, /^#[0-9a-f]{6}$/i, `${name}: ${c}`);
      assert.ok(contrast(hex, bg) >= 4.5, `${name} ${c} on ${bg}: ${contrast(hex, bg).toFixed(2)}`);
    }
  });

  test('FTR-CSS-P-02b the footer text uses only the site text colours', () => {
    const colours = {
      text: rule('.site-footer').color,
      links: rule('.site-footer a').color,
      label: rule('.footer-label').color,
      copy: rule('.footer-copy').color,
      soon: rule('.footer-soon').color,
      heading: rule('.footer-heading').color,
    };
    for (const [name, c] of Object.entries(colours)) {
      assert.ok(['var(--text)', 'var(--muted)'].includes(c), `${name} is ${c}; use var(--text) or var(--muted)`);
    }
    // The hover colour is the darker rose, which background.test.js also checks over the pattern.
    assert.equal(rule('.site-footer a:hover, .site-footer a:focus-visible').color, 'var(--accent-dark)');
  });

  test('FTR-CSS-P-03 desktop: auto-fitting grid columns inside a 1000px-wide area like the header', () => {
    const inner = rule('.footer-inner');
    assert.equal(inner.display, 'grid');
    assert.equal(inner['max-width'], '1000px');
    assert.match(inner['grid-template-columns'], /^repeat\(auto-fit, minmax\(\d+px, 1fr\)\)$/);
  });

  test('FTR-CSS-B-01 under 480px: two columns; contact, badges and legal span the full width; badges wrap', () => {
    const b = phoneBlock();
    assert.equal(rule('.footer-inner', b)['grid-template-columns'], '1fr 1fr');
    assert.equal(rule('.footer-col:first-child, .footer-col:nth-child(4), .footer-col:last-child', b)['grid-column'], '1 / -1');
    assert.deepEqual(rule('.footer-badges', b), { display: 'flex', 'flex-wrap': 'wrap' });
  });

  test('FTR-CSS-E-01 long emails or addresses wrap instead of making the page scroll sideways', () => {
    assert.equal(rule('.footer-item a, .footer-item span')['overflow-wrap'], 'anywhere');
  });

  test('FTR-CSS-E-02 short pages: body is a full-height column and main grows, so the footer sits at the bottom', () => {
    assert.deepEqual(rule('body', css.slice(css.indexOf('/* Keep the footer'))), { 'min-height': '100vh', display: 'flex', 'flex-direction': 'column' });
    const main = rule('body > main');
    assert.equal(main.flex, '1 0 auto');
    assert.equal(main.width, '100%', 'without it the centred main shrinks to its content in a flex column');
    assert.equal(rule('*')['box-sizing'], 'border-box', 'width: 100% plus padding must not overflow');
  });

  test('FTR-CSS-E-03 keyboard focus on footer links is visible (underline; the default outline is not removed)', () => {
    assert.equal(rule('.site-footer a:hover, .site-footer a:focus-visible')['text-decoration'], 'underline');
    assert.doesNotMatch(css.slice(css.indexOf('/* Site footer')), /outline:\s*(none|0)/);
  });
});

// ================================================================ review summary in the footer (2026-12-08)
// Case IDs FTR-REV-* match docs/test-reports/2026-12-08-reviews-faq-policies.md.
describe('FTR-REV footer review summary (#footer-reviews)', () => {
  const shopWith = (reviews) => () => json(200, { name: 'Cake Shop', tagline: '', story: '', contact: [], reviews });
  const line = (footer) => footer.find(byId('footer-reviews'));
  const linkOf = (p) => p.children.map((a) => ({ tag: a.tagName, href: a.getAttribute('href'), text: a.textContent }));

  for (const [reviews, text] of [
    [{ count: 1, average: 5 }, '★ 5.0 from 1 review'],
    [{ count: 1, average: 1 }, '★ 1.0 from 1 review'],
    [{ count: 2, average: 4.5 }, '★ 4.5 from 2 reviews'],
    [{ count: 3, average: 4.3 }, '★ 4.3 from 3 reviews'],
    [{ count: 1234, average: 4.7 }, '★ 4.7 from 1234 reviews'],
  ]) {
    test(`FTR-REV-P-01 ${JSON.stringify(reviews)} → one link "${text}" to /reviews.html`, async () => {
      const { footer } = await runFooter({ respond: shopWith(reviews) });
      assert.deepEqual(linkOf(line(footer)), [{ tag: 'A', href: '/reviews.html', text }]);
    });
  }

  for (const [label, reviews] of [
    ['count 0', { count: 0, average: null }],
    ['no reviews key (older server)', undefined],
    ['null', null],
  ]) {
    test(`FTR-REV-B-01 ${label} → the plain "Read customer reviews" link stays`, async () => {
      const { footer } = await runFooter({ respond: shopWith(reviews) });
      assert.deepEqual(linkOf(line(footer)), [{ tag: 'A', href: '/reviews.html', text: 'Read customer reviews' }]);
    });
  }

  for (const [label, respond] of [['500', () => json(500, {})], ['network failure', () => { throw new TypeError('offline'); }]]) {
    test(`FTR-REV-N-01 /api/shop ${label} → the plain link stays, nothing thrown`, async () => {
      const { footer } = await runFooter({ respond });
      assert.deepEqual(linkOf(line(footer)), [{ tag: 'A', href: '/reviews.html', text: 'Read customer reviews' }]);
    });
  }

  test('FTR-REV-E-01 a page with only #footer-reviews (no contact lists) still asks /api/shop and fills it', async () => {
    const root = new FakeEl('footer');
    parseInto(root, '<p id="footer-reviews"><a href="/reviews.html">Read customer reviews</a></p>');
    const { requests } = await runFooter({ root, respond: shopWith({ count: 2, average: 4 }) });
    assert.deepEqual(requests, ['/api/shop']);
    assert.equal(line(root).textContent, '★ 4.0 from 2 reviews');
  });

  test('FTR-REV-E-02 end to end: only approved reviews count in the footer of the real app', async () => {
    const db = openDb(':memory:');
    const app = createApp({ db, adminPassword: 'footer-test', now: () => new Date(2026, 11, 8, 12) });
    const srv = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    try {
      const b = `http://127.0.0.1:${srv.address().port}`;
      const addOrder = db.prepare("INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents, status) VALUES (?, 1, '6in', '2026-12-12', 'pickup', 'A', 'a@example.com', '1234567', 85000, 'completed')");
      const addReview = db.prepare('INSERT INTO reviews (order_id, name, rating, comment, status) VALUES (?, ?, ?, ?, ?)');
      [['approved', 5], ['approved', 4], ['pending', 1], ['hidden', 1]].forEach(([status, rating], i) => {
        const id = Number(addOrder.run(`00000000-0000-4000-8000-00000000000${i}`).lastInsertRowid);
        addReview.run(id, `R${i}`, rating, 'A lovely cake indeed.', status);
      });
      const { footer } = await runFooter({ respond: (url) => realFetch(`${b}${url}`) });
      assert.equal(line(footer).textContent, '★ 4.5 from 2 reviews');
    } finally {
      srv.closeAllConnections();
      await new Promise((r) => srv.close(r));
    }
  });

  test('FTR-REV-E-03 footer.js builds the summary with el()/textContent only', () => {
    assert.doesNotMatch(footerJs, /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/);
  });
});
