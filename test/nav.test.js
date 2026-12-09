// Hamburger menu in the customer page headers (test cycle 2026-12-08): public/js/nav.js, the header
// markup on the thirteen customer pages, account.js inside the new header, and the menu CSS.
// The real header of each page is parsed into a tiny fake DOM and the real nav.js / account.js run
// against it, with events that bubble up to `document` like in a browser. Case IDs match
// docs/test-reports/2026-12-08-hamburger-menu.md; the About us / Contact us additions (two more
// links and pages, NAV-P-09/10, HDR-P-10, HDR-G-*, HDR-SRV-02) are in
// docs/test-reports/2026-12-08-about-contact.md. No server data or data/cakes.db is touched.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { el } from '../public/js/common.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const navJs = read('public/js/nav.js');
const accountJs = read('public/js/account.js');
const css = read('public/styles.css');

const MENU_LINKS = [
  { href: '/', text: 'Our cakes' },
  { href: '/specials.html', text: 'Special occasions' },
  { href: '/track.html', text: 'Track my order' },
  { href: '/about.html', text: 'About us' },
  { href: '/contact.html', text: 'Contact us' },
];
// Page → the menu link marked aria-current="page" (null: none).
const PAGES = {
  'index.html': '/',
  'specials.html': '/specials.html',
  'track.html': '/track.html',
  'order.html': null,
  'confirmation.html': null,
  'login.html': null,
  'about.html': '/about.html',
  'contact.html': '/contact.html',
  // Footer-only pages (2026-12-08): the shared header, but they are not in the header menu, so none is marked.
  'reviews.html': null,
  'faq.html': null,
  'privacy.html': null,
  'terms.html': null,
  'refunds.html': null,
};
const html = Object.fromEntries(Object.keys(PAGES).map((p) => [p, read(`public/${p}`)]));
const headerOf = (page) => {
  const m = html[page].match(/<header class="site-header">([\s\S]*?)<\/header>/);
  assert.ok(m, `${page}: header not found`);
  return m[1];
};

// ---------------------------------------------------------------- tiny fake DOM
class FakeEl {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.doc = doc;
    this.attrs = {};
    this.childNodes = [];
    this.parentNode = null;
    this.listeners = {};
    this.className = '';
  }
  get children() { return this.childNodes.filter((c) => c instanceof FakeEl); }
  get id() { return this.attrs.id ?? ''; }
  get href() { return this.attrs.href; }
  set href(v) { this.attrs.href = String(v); }
  setAttribute(k, v) { if (k === 'class') this.className = String(v); else this.attrs[k] = String(v); }
  getAttribute(k) { return k === 'class' ? this.className : (this.attrs[k] ?? null); }
  hasAttribute(k) { return k in this.attrs; }
  get classList() {
    const self = this;
    const list = () => self.className.split(/\s+/).filter(Boolean);
    return {
      contains: (c) => list().includes(c),
      toggle(c, force) {
        const on = force ?? !list().includes(c);
        self.className = (on ? [...new Set([...list(), c])] : list().filter((x) => x !== c)).join(' ');
        return on;
      },
    };
  }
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
  replaceWith(n) {
    const i = this.parentNode.childNodes.indexOf(this);
    this.parentNode.childNodes[i] = n;
    n.parentNode = this.parentNode;
    this.parentNode = null;
  }
  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }
  matches(sel) { return sel.startsWith('.') ? this.classList.contains(sel.slice(1)) : this.tagName === sel.toUpperCase(); }
  closest(sel) {
    for (let x = this; x instanceof FakeEl; x = x.parentNode) if (x.matches(sel)) return x;
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  focus() {
    const prev = this.doc.activeElement;
    if (prev === this) return;
    this.doc.focusCalls.push(this);
    if (prev && prev !== this.doc.body) this.doc.dispatch(prev, 'focusout', { relatedTarget: this });
    this.doc.activeElement = this;
  }
}

// Elements with no closing tag (e.g. the logo's <img> in the header).
const VOID = new Set(['IMG', 'BR', 'HR', 'INPUT', 'META', 'LINK']);
/** Parses the simple, attribute-quoted markup of the page headers. Void elements are added without being entered. */
function parseInto(parent, markup, doc) {
  let cur = parent;
  for (const [, close, tag, attrs, text] of markup.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (text !== undefined) { if (text.trim()) cur.append(text.replace(/\s+/g, ' ')); continue; }
    if (close) { assert.equal(cur.tagName, tag.toUpperCase(), `unbalanced </${tag}>`); cur = cur.parentNode; continue; }
    const node = new FakeEl(tag, doc);
    for (const [, k, v] of attrs.matchAll(/([a-z-]+)(?:="([^"]*)")?/gi)) node.setAttribute(k, v ?? '');
    cur.append(node);
    if (!VOID.has(node.tagName)) cur = node;
  }
  assert.equal(cur, parent, 'unclosed tag in header');
}

function makeDocument(headerMarkup) {
  const doc = {
    listeners: {},
    focusCalls: [],
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); },
    createElement: (tag) => new FakeEl(tag, doc),
    querySelector: (sel) => doc.body.querySelector(sel),
    getElementById: (id) => findById(doc.body, id),
    /** Bubbles an event from target up to document, like the browser does. */
    dispatch(target, type, init = {}) {
      const event = { type, target, ...init };
      for (let n = target; n instanceof FakeEl; n = n.parentNode) for (const fn of n.listeners[type] ?? []) fn(event);
      for (const fn of doc.listeners[type] ?? []) fn(event);
      return event;
    },
  };
  doc.body = new FakeEl('body', doc);
  doc.activeElement = doc.body;
  const header = new FakeEl('header', doc);
  header.className = 'site-header';
  doc.body.append(header);
  parseInto(header, headerMarkup, doc);
  const main = new FakeEl('main', doc);
  const outsideButton = new FakeEl('button', doc);
  outsideButton.append('Place order');
  main.append(outsideButton);
  doc.body.append(main);
  return { doc, header, main, outsideButton };
}
function findById(root, id) {
  for (const c of root.children) {
    if (c.id === id) return c;
    const hit = findById(c, id);
    if (hit) return hit;
  }
  return null;
}

/** Runs the real nav.js against a page's real header. */
function loadPage(page = 'index.html', markup = headerOf(page)) {
  const { doc, header, main, outsideButton } = makeDocument(markup);
  new Function('document', `'use strict';\n${navJs}`)(doc);
  const nav = doc.querySelector('.site-nav');
  const toggle = nav?.querySelector('.menu-toggle');
  const panel = nav?.querySelector('.menu-panel');
  const links = panel ? panel.querySelectorAll('a') : [];
  const state = () => ({
    open: nav.classList.contains('open'),
    expanded: toggle.getAttribute('aria-expanded'),
    label: toggle.getAttribute('aria-label'),
  });
  /** A bare click event, as a keyboard Enter/Space on a button or link sends (no pointer events). */
  const click = (target) => doc.dispatch(target, 'click');
  /** Pointer-only event (finger or mouse goes down), without the click that would follow. */
  const pointerdown = (target) => doc.dispatch(target, 'pointerdown');
  /** A real mouse click or tap: pointerdown, focus for buttons/links, then click (browser order). */
  const press = (target) => {
    pointerdown(target);
    const focusable = target.closest?.('button') ?? target.closest?.('a');
    if (focusable) focusable.focus();
    click(target);
  };
  const key = (k, target = doc.activeElement) => doc.dispatch(target, 'keydown', { key: k });
  /** User clicks or taps the toggle (pointerdown on it, focus, click). */
  const clickToggle = () => press(toggle);
  return { doc, header, main, outsideButton, nav, toggle, panel, links, state, click, pointerdown, press, key, clickToggle };
}

const CLOSED = { open: false, expanded: 'false', label: 'Open menu' };
const OPEN = { open: true, expanded: 'true', label: 'Close menu' };

// ================================================================ nav.js behaviour
describe('NAV nav.js menu behaviour (fake DOM, real header markup)', () => {
  test('NAV-P-01 starts closed: no .open, aria-expanded="false", label "Open menu"', () => {
    const p = loadPage();
    assert.deepEqual(p.state(), CLOSED);
  });

  test('NAV-P-02 clicking the button opens the menu and focuses the first link ("Our cakes")', () => {
    const p = loadPage();
    p.clickToggle();
    assert.deepEqual(p.state(), OPEN);
    assert.equal(p.doc.activeElement, p.links[0]);
    assert.equal(p.links[0].textContent, 'Our cakes');
  });

  test('NAV-P-03 clicking the button again closes it; focus stays on the button', () => {
    const p = loadPage();
    p.clickToggle();
    p.clickToggle();
    assert.deepEqual(p.state(), CLOSED);
    assert.equal(p.doc.activeElement, p.toggle);
  });

  test('NAV-P-04 Escape closes the open menu and puts focus back on the button', () => {
    const p = loadPage();
    p.clickToggle();
    p.links[1].focus();
    p.key('Escape');
    assert.deepEqual(p.state(), CLOSED);
    assert.equal(p.doc.activeElement, p.toggle);
  });

  test('NAV-P-05 a click or tap outside the menu (pointerdown) closes it without moving focus', () => {
    const p = loadPage();
    p.clickToggle();
    const focusCalls = p.doc.focusCalls.length;
    p.press(p.main);
    assert.deepEqual(p.state(), CLOSED);
    assert.equal(p.doc.focusCalls.length, focusCalls, 'nav.js moved focus on an outside click');
  });

  test('NAV-P-06 focus moving out of the nav (Tab past the last link) closes the menu', () => {
    const p = loadPage();
    p.clickToggle();
    p.links.at(-1).focus();
    p.outsideButton.focus();
    assert.deepEqual(p.state(), CLOSED);
    assert.equal(p.doc.activeElement, p.outsideButton, 'focus must stay where the user tabbed to');
  });

  for (const [i, { text }] of MENU_LINKS.entries()) {
    test(`NAV-P-07 clicking the "${text}" link closes the menu`, () => {
      const p = loadPage();
      p.clickToggle();
      p.press(p.links[i]);
      assert.deepEqual(p.state(), CLOSED);
    });
  }

  for (const page of Object.keys(PAGES)) {
    test(`NAV-P-08 ${page}: the menu opens and closes with its own header`, () => {
      const p = loadPage(page);
      p.clickToggle();
      assert.deepEqual(p.state(), OPEN);
      assert.equal(p.doc.activeElement.textContent, 'Our cakes');
      p.key('Escape');
      assert.deepEqual(p.state(), CLOSED);
      assert.equal(p.doc.activeElement, p.toggle);
    });
  }

  test('NAV-N-01 Escape while the menu is closed does nothing (no focus jump to the button)', () => {
    const p = loadPage();
    p.outsideButton.focus();
    p.key('Escape');
    assert.deepEqual(p.state(), CLOSED);
    assert.equal(p.doc.activeElement, p.outsideButton);
  });

  for (const k of ['Enter', ' ', 'Tab', 'ArrowDown', 'Esc', 'escape']) {
    test(`NAV-N-02 key ${JSON.stringify(k)} does not close the open menu`, () => {
      const p = loadPage();
      p.clickToggle();
      p.key(k);
      assert.deepEqual(p.state(), OPEN);
    });
  }

  test('NAV-N-03 a click inside the panel but not on a link (padding, list item) keeps it open', () => {
    const p = loadPage();
    p.clickToggle();
    p.press(p.panel);
    p.press(p.links[1].parentNode);
    assert.deepEqual(p.state(), OPEN);
  });

  test('NAV-N-04 moving focus between links, and back to the button, keeps it open', () => {
    const p = loadPage();
    p.clickToggle();
    p.links[1].focus();
    p.links[2].focus();
    p.toggle.focus();
    assert.deepEqual(p.state(), OPEN);
  });

  test('NAV-N-05 focusout with no new focus target (window loses focus) keeps it open', () => {
    const p = loadPage();
    p.clickToggle();
    p.doc.dispatch(p.links[0], 'focusout', { relatedTarget: null });
    assert.deepEqual(p.state(), OPEN);
  });

  test('NAV-N-06 outside clicks and focus changes while closed change nothing and move no focus', () => {
    const p = loadPage();
    p.outsideButton.focus();
    const calls = p.doc.focusCalls.length;
    p.pointerdown(p.main);
    p.click(p.main);
    p.doc.dispatch(p.toggle, 'focusout', { relatedTarget: p.outsideButton });
    assert.deepEqual(p.state(), CLOSED);
    assert.equal(p.doc.focusCalls.length, calls);
  });

  for (const [label, markup] of [
    ['no nav at all', '<a class="logo" href="/">Cake Shop</a>'],
    ['a nav without the button', '<nav class="site-nav"><ul class="menu-panel" id="site-menu"><li><a href="/">Our cakes</a></li></ul></nav>'],
    ['a nav without the panel', '<nav class="site-nav"><button class="menu-toggle" type="button" aria-expanded="false">x</button></nav>'],
  ]) {
    test(`NAV-N-07 ${label}: nav.js does nothing and adds no page-wide listeners`, () => {
      const { doc } = makeDocument(markup);
      assert.doesNotThrow(() => new Function('document', `'use strict';\n${navJs}`)(doc));
      assert.deepEqual(doc.listeners, {});
      const btn = doc.querySelector('.menu-toggle');
      if (btn) {
        doc.dispatch(btn, 'click');
        assert.equal(btn.getAttribute('aria-expanded'), 'false');
      }
    });
  }

  // The outside-close moved from click to pointerdown (iPhone Safari sends no click for taps on plain text).
  test('NAV-N-08 a plain click outside with no pointerdown (keyboard Enter on a page button) does not close it', () => {
    const p = loadPage();
    p.clickToggle();
    assert.equal(p.doc.listeners.click, undefined, 'nav.js should not listen for clicks on document any more');
    p.click(p.outsideButton);
    p.click(p.main);
    assert.deepEqual(p.state(), OPEN);
  });

  test('NAV-N-09 pointerdown inside the nav (toggle, a bar, panel, list item, link) does not close it', () => {
    const p = loadPage();
    p.clickToggle();
    for (const target of [p.toggle, p.toggle.querySelector('.bar'), p.panel, p.links[1].parentNode, p.links[2], p.nav]) {
      p.pointerdown(target);
      assert.deepEqual(p.state(), OPEN, `pointerdown on ${target.tagName}.${target.className} closed the menu`);
    }
  });

  test('NAV-N-10 pressing the open button closes it once (pointerdown does not close, so the click does not reopen)', () => {
    const p = loadPage();
    p.clickToggle();
    p.clickToggle();
    assert.deepEqual(p.state(), CLOSED);
  });

  test('NAV-E-08 a tap on the bare page (pointerdown on <body>) closes it', () => {
    const p = loadPage();
    p.clickToggle();
    p.pointerdown(p.doc.body);
    assert.deepEqual(p.state(), CLOSED);
  });

  test('NAV-B-01 a panel with no links opens without errors and focus stays on the button', () => {
    const markup = headerOf('index.html').replace(/<li>[\s\S]*?<\/li>/g, '');
    const p = loadPage('index.html', markup);
    assert.equal(p.links.length, 0);
    p.clickToggle();
    assert.deepEqual(p.state(), OPEN);
    assert.equal(p.doc.activeElement, p.toggle);
  });

  test('NAV-B-02 the first link gets focus even when it is the current page (index: "Our cakes")', () => {
    const p = loadPage('index.html');
    p.clickToggle();
    assert.equal(p.doc.activeElement.getAttribute('aria-current'), 'page');
  });

  test('NAV-E-01 the press that opens the menu bubbles to document without closing it again', () => {
    const p = loadPage();
    assert.ok(p.doc.listeners.pointerdown?.length, 'nav.js listens for pointerdown on document');
    p.clickToggle(); // pointerdown and click both bubble from the button to the document listeners
    assert.deepEqual(p.state(), OPEN);
  });

  test('NAV-E-02 clicking one of the three bars inside the button toggles like the button', () => {
    const p = loadPage();
    const bar = p.toggle.querySelector('.bar');
    p.press(bar);
    assert.deepEqual(p.state(), OPEN);
    p.press(bar);
    assert.deepEqual(p.state(), CLOSED);
  });

  test('NAV-E-03 clicking text inside a link (child node) still closes the menu', () => {
    const p = loadPage();
    p.clickToggle();
    const inner = new FakeEl('span', p.doc);
    p.links[2].append(inner);
    p.press(inner);
    assert.deepEqual(p.state(), CLOSED);
  });

  test('NAV-E-04 many fast clicks leave class, aria-expanded and label in step', () => {
    const p = loadPage();
    for (let i = 1; i <= 7; i++) {
      p.click(p.toggle);
      assert.deepEqual(p.state(), i % 2 ? OPEN : CLOSED, `after click ${i}`);
    }
  });

  test('NAV-E-05 open → Escape → open → outside click → open again works every time', () => {
    const p = loadPage();
    p.clickToggle(); p.key('Escape');
    p.clickToggle(); p.press(p.main);
    p.clickToggle();
    assert.deepEqual(p.state(), OPEN);
    assert.equal(p.doc.activeElement, p.links[0]);
  });

  test('NAV-E-06 Escape pressed while focus is outside the open menu still closes it (and focuses the button)', () => {
    const p = loadPage();
    p.clickToggle();
    p.doc.activeElement = p.doc.body; // e.g. the user clicked plain page text that takes no focus
    p.key('Escape', p.doc.body);
    assert.deepEqual(p.state(), CLOSED);
    assert.equal(p.doc.activeElement, p.toggle);
  });

  test('NAV-E-07 nav.js never touches link text, href or aria-current', () => {
    const p = loadPage('track.html');
    const before = p.links.map((a) => [a.textContent, a.href, a.getAttribute('aria-current')]);
    p.clickToggle(); p.press(p.links[0]);
    assert.deepEqual(p.links.map((a) => [a.textContent, a.href, a.getAttribute('aria-current')]), before);
  });

  // About us / Contact us cycle: the real nav.js on the two new pages' own headers.
  for (const page of ['about.html', 'contact.html']) {
    test(`NAV-P-09 ${page}: open → focus on "Our cakes"; Escape closes and focuses ☰; pointerdown outside closes`, () => {
      const p = loadPage(page);
      p.clickToggle();
      assert.deepEqual(p.state(), OPEN);
      assert.equal(p.doc.activeElement, p.links[0]);
      p.links[3].focus();
      p.key('Escape');
      assert.deepEqual(p.state(), CLOSED);
      assert.equal(p.doc.activeElement, p.toggle);
      p.clickToggle();
      p.pointerdown(p.main);
      assert.deepEqual(p.state(), CLOSED);
    });

    for (const text of ['About us', 'Contact us']) {
      test(`NAV-P-10 ${page}: choosing "${text}" closes the menu`, () => {
        const p = loadPage(page);
        p.clickToggle();
        const link = p.links.find((a) => a.textContent === text);
        assert.ok(link, `${text} link missing`);
        p.press(link);
        assert.deepEqual(p.state(), CLOSED);
      });
    }

    test(`NAV-E-09 ${page}: Tab past the new last link ("Contact us") closes the menu`, () => {
      const p = loadPage(page);
      p.clickToggle();
      assert.equal(p.links.at(-1).textContent, 'Contact us');
      p.links.at(-1).focus();
      p.outsideButton.focus();
      assert.deepEqual(p.state(), CLOSED);
    });
  }
});

// ================================================================ header markup on every page
const attrsOf = (tag) => Object.fromEntries([...tag.matchAll(/([a-z-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));

describe('HDR header markup on the thirteen customer pages', () => {
  for (const [page, current] of Object.entries(PAGES)) {
    describe(page, () => {
      const { header, nav, toggle, panel, links } = loadPage(page);

      test(`HDR-P-01 ${page}: header is logo, ${page === 'login.html' ? '' : 'Log in, '}then the menu`, () => {
        const inner = header.children;
        assert.equal(inner.length, 1);
        const kids = inner[0].children.map((c) => `${c.tagName}.${c.className}`);
        assert.deepEqual(kids, page === 'login.html'
          ? ['A.logo', 'NAV.site-nav']
          : ['A.logo', 'A.button small', 'NAV.site-nav']);
        assert.equal(inner[0].children[0].href, '/');
      });

      test(`HDR-P-02 ${page}: nav is labelled "Main"`, () => {
        assert.equal(nav.tagName, 'NAV');
        assert.equal(nav.getAttribute('aria-label'), 'Main');
      });

      test(`HDR-P-03 ${page}: the toggle is a type=button with closed-state ARIA and three bars, no visible text`, () => {
        assert.equal(toggle.tagName, 'BUTTON');
        assert.deepEqual(
          ['type', 'aria-expanded', 'aria-controls', 'aria-label'].map((k) => toggle.getAttribute(k)),
          ['button', 'false', 'site-menu', 'Open menu'],
        );
        assert.deepEqual(toggle.children.map((c) => `${c.tagName}.${c.className}`), ['SPAN.bar', 'SPAN.bar', 'SPAN.bar']);
        assert.equal(toggle.textContent.trim(), '', 'aria-label is the accessible name, so no text inside');
      });

      test(`HDR-P-04 ${page}: aria-controls points to the menu panel inside the same nav`, () => {
        const target = findById(header, toggle.getAttribute('aria-controls'));
        assert.equal(target, panel);
        assert.equal(panel.tagName, 'UL');
        assert.ok(nav.contains(panel));
      });

      test(`HDR-P-05 ${page}: menu has exactly Our cakes, Special occasions, Track my order, About us, Contact us in that order, each in an <li>`, () => {
        assert.deepEqual(links.map((a) => ({ href: a.href, text: a.textContent })), MENU_LINKS);
        assert.ok(links.every((a) => a.parentNode.tagName === 'LI' && a.parentNode.parentNode === panel));
        assert.equal(panel.children.length, 5);
      });

      test(`HDR-P-06 ${page}: aria-current="page" is ${current ? `only on ${current}` : 'on no link'}`, () => {
        const marked = links.filter((a) => a.hasAttribute('aria-current'));
        assert.deepEqual(marked.map((a) => [a.href, a.getAttribute('aria-current')]), current ? [[current, 'page']] : []);
        assert.doesNotMatch(headerOf(page), /aria-current="(?!page")/);
      });

      test(`HDR-P-07 ${page}: no other links in the header besides the logo${page === 'login.html' ? '' : ' and Log in'}`, () => {
        const all = header.querySelectorAll('a').filter((a) => !panel.contains(a));
        assert.deepEqual(all.map((a) => a.href), page === 'login.html' ? ['/'] : ['/', '/login.html']);
      });

      test(`HDR-P-08 ${page}: loads /js/nav.js as a module exactly once, after the header`, () => {
        const tags = html[page].match(/<script[^>]*src="\/js\/nav\.js"[^>]*><\/script>/g) ?? [];
        assert.deepEqual(tags, ['<script type="module" src="/js/nav.js"></script>']);
        assert.ok(html[page].indexOf(tags[0]) > html[page].indexOf('</header>'));
      });

      test(`HDR-E-01 ${page}: every id on the page is unique`, () => {
        const ids = [...html[page].matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
        const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
        assert.deepEqual(dupes, []);
        assert.ok(ids.includes('site-menu'));
      });

      if (page === 'login.html') {
        test('HDR-N-01 login.html: no #account-link and no account.js (you are already on the login page)', () => {
          assert.equal(findById(header, 'account-link'), null);
          assert.doesNotMatch(html[page], /id="account-link"|\/js\/account\.js/);
        });
      } else {
        test(`HDR-P-09 ${page}: one "Log in" link #account-link to /login.html, outside the menu, and account.js is loaded`, () => {
          const link = findById(header, 'account-link');
          assert.equal(link.tagName, 'A');
          assert.equal(link.textContent, 'Log in');
          assert.equal(link.href, '/login.html');
          assert.equal(link.className, 'button small');
          assert.ok(!nav.contains(link));
          assert.equal((html[page].match(/id="account-link"/g) ?? []).length, 1);
          assert.match(html[page], /<script type="module" src="\/js\/account\.js"><\/script>/);
        });

        test(`HDR-P-10 ${page}: loads /js/account.js as a module exactly once, after the header`, () => {
          const tags = html[page].match(/<script[^>]*src="\/js\/account\.js"[^>]*><\/script>/g) ?? [];
          assert.deepEqual(tags, ['<script type="module" src="/js/account.js"></script>']);
          assert.ok(html[page].indexOf(tags[0]) > html[page].indexOf('</header>'));
        });
      }
    });
  }

  test('HDR-N-02 order.html no longer has the old "← Back to menu" link; "Our cakes" in the menu replaces it', () => {
    assert.doesNotMatch(headerOf('order.html'), /Back to menu|←/);
    assert.match(headerOf('order.html'), /<li><a href="\/">Our cakes<\/a><\/li>/);
  });

  // Guard: a customer page added later can't ship with a missing or extra menu link, or be left out of PAGES.
  test('HDR-G-01 every public/*.html page with a site header is listed here and has the full 5-link menu', () => {
    const withHeader = readdirSync(new URL('../public/', import.meta.url))
      .filter((f) => f.endsWith('.html'))
      .filter((f) => read(`public/${f}`).includes('<header class="site-header">'));
    assert.deepEqual(withHeader.sort(), Object.keys(PAGES).sort(), 'a page has a header but is not in PAGES (or the reverse)');
    for (const f of withHeader) {
      const hrefs = [...headerOf(f).matchAll(/<li><a href="([^"]*)"[^>]*>([^<]*)<\/a><\/li>/g)].map(([, href, text]) => ({ href, text }));
      assert.deepEqual(hrefs, MENU_LINKS, f);
    }
  });

  test('HDR-G-02 each menu link is aria-current on exactly its own page (and only there)', () => {
    for (const { href } of MENU_LINKS.filter((l) => l.href !== '/')) {
      const page = href.slice(1);
      assert.equal(PAGES[page], href, `${page} should mark its own link`);
    }
    assert.equal(PAGES['index.html'], '/');
    const marked = Object.values(PAGES).filter(Boolean);
    assert.equal(new Set(marked).size, marked.length, 'two pages mark the same link');
  });

  test('HDR-E-02 all thirteen headers are identical apart from aria-current and the Log in link', () => {
    const norm = (page) => headerOf(page)
      .replace(/ aria-current="page"/, '')
      .replace(/\s*<a class="button small" id="account-link" href="\/login.html">Log in<\/a>/, '')
      .replace(/\s+/g, ' ');
    for (const page of Object.keys(PAGES)) assert.equal(norm(page), norm('index.html'), page);
  });
});

// ================================================================ account.js in the new header
const ACCOUNT_SCRIPT = (() => {
  const imp = "import { el } from '/js/common.js';";
  assert.ok(accountJs.includes(imp), 'account.js imports something unexpected');
  assert.ok(accountJs.includes('export const account = loadAccount();'));
  return accountJs.replace(imp, '').replace('export const account', 'const account');
})();
const okJson = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

async function runAccountOn(page, respond, search = '') {
  const p = loadPage(page);
  const prev = globalThis.document;
  globalThis.document = p.doc; // el() in common.js calls document.createElement
  try {
    const run = new Function('location', 'fetch', 'el', 'document',
      `'use strict'; return (async () => { ${ACCOUNT_SCRIPT}; return account; })();`);
    await run({ pathname: `/${page}`, search, reload() {} }, async () => respond(), el, p.doc);
  } finally {
    globalThis.document = prev;
  }
  return p;
}

describe('HDR-ACC account.js with the new header', () => {
  for (const page of Object.keys(PAGES).filter((p) => p !== 'login.html')) {
    test(`HDR-ACC-P-01 ${page}: logged in, #account-link becomes "Hi, <name>" + Log out, before the menu; menu still works`, async () => {
      const p = await runAccountOn(page, () => okJson({ customer: { username: 'asha', name: 'Asha' } }));
      assert.equal(findById(p.header, 'account-link'), null, 'the Log in link was not replaced');
      const inner = p.header.children[0];
      assert.deepEqual(inner.children.map((c) => `${c.tagName}.${c.className}`), ['A.logo', 'SPAN.account', 'NAV.site-nav']);
      const account = inner.children[1];
      assert.deepEqual(account.children.map((c) => c.textContent), ['Hi, Asha', 'Log out']);
      assert.equal(account.children[0].className, 'hello');
      p.clickToggle();
      assert.deepEqual(p.state(), OPEN);
      p.press(account.children[1]); // Log out button is outside the nav
      assert.deepEqual(p.state(), CLOSED);
    });
  }

  test('HDR-ACC-P-02 logged out: the link stays "Log in" and gets ?next= for this page', async () => {
    const p = await runAccountOn('order.html', () => okJson({ customer: null }), '?cake=3');
    const link = findById(p.header, 'account-link');
    assert.equal(link.textContent, 'Log in');
    assert.equal(link.href, '/login.html?next=%2Forder.html%3Fcake%3D3');
  });

  test('HDR-ACC-N-01 login.html: account.js finds no #account-link and changes nothing', async () => {
    const p = await runAccountOn('login.html', () => okJson({ customer: { username: 'asha', name: 'Asha' } }));
    assert.deepEqual(p.header.children[0].children.map((c) => c.tagName), ['A', 'NAV']);
  });

  test('HDR-ACC-E-01 a name with HTML in it is shown as plain text in the new header', async () => {
    const name = '<img src=x onerror=alert(1)>';
    const p = await runAccountOn('index.html', () => okJson({ customer: { username: 'x', name } }));
    const hello = p.header.querySelector('.hello');
    assert.equal(hello.textContent, `Hi, ${name}`);
    assert.equal(hello.children.length, 0);
  });
});

// ================================================================ no innerHTML
describe('HDR-SEC nothing in the header code uses innerHTML', () => {
  const RISKY = /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/;
  test('HDR-SEC-01 nav.js uses no innerHTML, outerHTML, insertAdjacentHTML or document.write', () => {
    assert.doesNotMatch(navJs, RISKY);
  });
  for (const page of Object.keys(PAGES)) {
    test(`HDR-SEC-02 ${page}: no inline script uses innerHTML and friends`, () => {
      assert.doesNotMatch(html[page], RISKY);
    });
  }
  test('HDR-SEC-03 nav.js never creates elements or sets text (only toggles state)', () => {
    assert.doesNotMatch(navJs, /createElement|textContent|\.append\(|setAttribute\('(?!aria-expanded|aria-label)/);
  });
});

// ================================================================ CSS for the menu
describe('HDR-CSS menu styles in public/styles.css', () => {
  const rule = (selector) => {
    const i = css.indexOf(`${selector} {`);
    assert.notEqual(i, -1, `${selector} rule not found`);
    return css.slice(i, css.indexOf('}', i));
  };

  test('HDR-CSS-01 the panel is hidden (not focusable) until the nav has .open', () => {
    assert.match(rule('.menu-panel'), /visibility: hidden;/);
    assert.match(rule('.site-nav.open .menu-panel'), /visibility: visible;/);
  });

  test('HDR-CSS-02 reduced motion turns off the menu transitions', () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.menu-toggle \.bar, \.menu-panel, \.site-nav\.open \.menu-panel \{ transition: none; \}/);
  });

  test('HDR-CSS-03 under 480px the greeting is hidden and the panel spans the width', () => {
    const phone = css.slice(css.indexOf('@media (max-width: 480px)'));
    assert.match(phone, /\.account \.hello \{ display: none; \}/);
    assert.match(phone, /\.menu-panel \{ left: 16px; right: 16px;/);
  });

  test('HDR-CSS-04 the header is sticky', () => {
    assert.match(css, /\.site-header \{ position: sticky; top: 0;/);
  });

  // Regression for NAV-BUG-01: with the new sticky header, a jump to #section (e.g. a specials
  // occasion) or a focus scroll put the target under the 74px header. scroll-padding-top keeps it below.
  test('HDR-CSS-05 page scrolling leaves room for the sticky header (scroll-padding-top >= 74px)', () => {
    const m = css.match(/html \{[^}]*scroll-padding-top: (\d+)px;/);
    assert.ok(m, 'html { scroll-padding-top } missing');
    assert.ok(Number(m[1]) >= 74, `scroll-padding-top ${m[1]}px is less than the header height`);
  });
});

// ================================================================ served by the app
describe('HDR-SRV nav.js and the pages are served', () => {
  test('HDR-SRV-01 /js/nav.js is served as JavaScript with the anti-framing headers, same bytes as the file', async () => {
    const app = createApp({ db: openDb(':memory:'), adminPassword: 'nav-test', now: () => new Date(2026, 11, 8, 12) });
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const res = await fetch(`${base}/js/nav.js`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /^(text|application)\/javascript/);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
      assert.equal(await res.text(), navJs);
      for (const page of Object.keys(PAGES)) {
        const r = await fetch(`${base}/${page}`);
        assert.equal(r.status, 200, page);
        assert.match(await r.text(), /<nav class="site-nav" aria-label="Main">/, page);
      }
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  });

  test('HDR-SRV-02 every menu link opens a page that is served: 200 HTML with the anti-framing headers', async () => {
    const app = createApp({ db: openDb(':memory:'), adminPassword: 'nav-test', now: () => new Date(2026, 11, 8, 12) });
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      for (const { href, text } of MENU_LINKS) {
        const r = await fetch(`${base}${href}`, { redirect: 'manual' });
        assert.equal(r.status, 200, `${text} (${href})`);
        assert.match(r.headers.get('content-type'), /^text\/html/, href);
        assert.equal(r.headers.get('x-frame-options'), 'DENY', href);
        assert.equal(r.headers.get('content-security-policy'), "frame-ancestors 'none'", href);
        const body = await r.text();
        const file = href === '/' ? 'index.html' : href.slice(1);
        assert.equal(body, html[file], `${href} did not serve public/${file}`);
      }
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  });
});
