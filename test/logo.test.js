// Shop logo (test cycle 2026-12-09): the round cake badge public/images/logo-mark.png (a 96×96 crop of the owner's
// "cake logo.jpeg") plus "Cake Shop" in Playfair Display italic, on all 17 pages (13 customer pages in public/,
// 4 admin pages in views/). Case IDs match docs/test-reports/2026-12-09-logo.md. The pages and CSS are read from
// disk; the one HTTP check runs the app on a random port with an in-memory database (data/cakes.db is never
// touched, and nothing is fetched from Google Fonts).
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

const fileUrl = (rel) => new URL(`../${rel}`, import.meta.url);
const read = (rel) => readFileSync(fileUrl(rel), 'utf8');

const PAGES = [
  ...['index', 'specials', 'order', 'confirmation', 'track', 'login', 'about', 'contact', 'reviews', 'faq',
    'privacy', 'terms', 'refunds'].map((p) => `public/${p}.html`),
  ...['admin', 'admin-cakes', 'admin-customers', 'admin-reviews'].map((p) => `views/${p}.html`),
];
const LOGO_SRC = '/images/logo-mark.png';
const LOGO_SIZE = 96; // pixels in the file (shown at 40px, so it stays crisp on 2× screens)
const MAX_PNG_BYTES = 32 * 1024;
const FONT_HOST = 'https://fonts.googleapis.com';
const html = Object.fromEntries(PAGES.map((p) => [p, read(p)]));
const css = read('public/styles.css');

const attrsOf = (tag) => Object.fromEntries([...tag.matchAll(/([a-z-]+)(?:="([^"]*)")?/gi)].slice(1).map(([, k, v]) => [k, v ?? '']));
const headOf = (page) => html[page].match(/<head>([\s\S]*?)<\/head>/)[1];
const linksOf = (page) => [...headOf(page).matchAll(/<link\b[^>]*>/g)].map((m) => attrsOf(m[0]));
const logoOf = (page) => {
  const m = html[page].match(/<a class="logo" href="\/">([\s\S]*?)<\/a>/);
  assert.ok(m, `${page}: no <a class="logo" href="/">`);
  return m[1];
};
/** Last declaration of prop in the last rule whose selector is exactly sel (outside or inside @media). */
const cssValue = (sel, prop, source = css) => {
  const esc = sel.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&');
  const rules = [...source.matchAll(new RegExp(`(?:^|[}\\n])\\s*${esc}\\s*\\{([^}]*)\\}`, 'g'))];
  const decls = rules.flatMap((r) => [...r[1].matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'g'))]);
  return decls.at(-1)?.[1].trim();
};

describe('LOGO markup on every page', () => {
  for (const page of PAGES) {
    test(`LOGO-P-01 ${page}: one logo <img> (src, alt="", 40×40) inside .logo, before .logo-text "Cake <span>Shop</span>"`, () => {
      assert.equal(logoOf(page),
        `<img class="logo-mark" src="${LOGO_SRC}" alt="" width="40" height="40"><span class="logo-text">Cake <span>Shop</span></span>`);
      assert.equal(html[page].match(/<a class="logo"/g).length, 1, 'exactly one logo link');
      assert.equal(html[page].match(/class="logo-mark"/g).length, 1, 'exactly one logo image');
      assert.equal(html[page].match(/<img\b[^>]*logo-mark\.png/g).length, 1, 'logo-mark.png used by one <img> only');
    });

    test(`LOGO-N-01 ${page}: the old 🎂 text logo is gone and the logo image is decorative (empty alt, not missing)`, () => {
      assert.ok(!logoOf(page).includes('🎂'));
      const img = attrsOf(logoOf(page).match(/<img\b[^>]*>/)[0]);
      assert.equal(img.alt, '', 'alt must be present and empty: the name follows as text');
      assert.equal(img.width, '40');
      assert.equal(img.height, '40');
    });

    test(`LOGO-P-02 ${page}: <head> has the PNG favicon, both preconnects and the font stylesheet, before /styles.css`, () => {
      const links = linksOf(page);
      const at = (pred) => links.findIndex(pred);
      const icon = links.filter((l) => l.rel === 'icon');
      assert.deepEqual(icon, [{ rel: 'icon', type: 'image/png', href: LOGO_SRC }]);
      const pre = links.filter((l) => l.rel === 'preconnect');
      assert.deepEqual(pre, [{ rel: 'preconnect', href: FONT_HOST }, { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' }]);
      const fonts = links.filter((l) => l.rel === 'stylesheet' && l.href.startsWith(`${FONT_HOST}/`));
      assert.equal(fonts.length, 1);
      const site = at((l) => l.rel === 'stylesheet' && l.href === '/styles.css');
      assert.ok(site >= 0, 'site stylesheet present');
      for (const i of [at((l) => l.rel === 'icon'), at((l) => l.rel === 'preconnect'), at((l) => l === fonts[0])]) {
        assert.ok(i < site, 'font/icon links come before /styles.css');
      }
    });

    test(`LOGO-P-03 ${page}: font URL is Playfair Display italic 600, display=swap, subset to the letters of "Cake Shop"`, () => {
      const href = linksOf(page).find((l) => l.rel === 'stylesheet' && l.href.startsWith(FONT_HOST)).href;
      const url = new URL(href.replace(/&amp;/g, '&'));
      assert.equal(url.pathname, '/css2');
      assert.equal(url.searchParams.get('family'), 'Playfair Display:ital,wght@1,600');
      assert.equal(url.searchParams.get('display'), 'swap');
      const subset = url.searchParams.get('text');
      assert.equal(subset, 'CakeShop ');
      // Edge: every character the logo shows (including the space) must be in the subset, or it falls back mid-word.
      for (const ch of 'Cake Shop') assert.ok(subset.includes(ch), `subset lacks "${ch}"`);
    });

    test(`LOGO-N-02 ${page}: no other off-site resource is loaded (only the two Google Fonts hosts, no external scripts)`, () => {
      const hosts = linksOf(page).map((l) => l.href).filter((h) => /^https?:/.test(h)).map((h) => new URL(h).origin);
      assert.deepEqual([...new Set(hosts)].sort(), ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']);
      assert.doesNotMatch(html[page], /<script\b[^>]*src="https?:/);
    });
  }
});

describe('LOGO-PNG the logo file', () => {
  const png = readFileSync(fileUrl('public/images/logo-mark.png'));

  test('LOGO-PNG-P-01 is a real PNG: signature, IHDR first, IEND last', () => {
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(png.readUInt32BE(8), 13, 'IHDR is 13 bytes');
    assert.equal(png.toString('latin1', 12, 16), 'IHDR');
    assert.equal(png.toString('latin1', png.length - 8, png.length - 4), 'IEND');
  });

  test(`LOGO-PNG-B-01 is exactly ${LOGO_SIZE}×${LOGO_SIZE} (square, 2.4× the 40px display size)`, () => {
    assert.equal(png.readUInt32BE(16), LOGO_SIZE);
    assert.equal(png.readUInt32BE(20), LOGO_SIZE);
  });

  test(`LOGO-PNG-B-02 is small: under ${MAX_PNG_BYTES} bytes`, () => {
    assert.ok(png.length > 100, 'not an empty placeholder');
    assert.ok(png.length < MAX_PNG_BYTES, `${png.length} bytes`);
  });

  let server, base;
  before(async () => {
    const app = createApp({ db: openDb(':memory:'), adminPassword: 'logo-test' });
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));

  test('LOGO-PNG-P-02 the app serves it at /images/logo-mark.png as image/png, byte for byte, with the anti-framing headers', async () => {
    const res = await fetch(`${base}${LOGO_SRC}`, { signal: AbortSignal.timeout(5000) });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), png);
  });

  test('LOGO-PNG-N-01 a wrong-case path is not served (lowercase file names only)', async () => {
    const res = await fetch(`${base}/images/Logo-Mark.PNG`, { signal: AbortSignal.timeout(5000) });
    // Windows file systems ignore case; only assert it is never served as something other than the logo.
    if (res.status === 200) assert.deepEqual(Buffer.from(await res.arrayBuffer()), png);
    else { assert.equal(res.status, 404); await res.arrayBuffer(); }
  });
});

describe('LOGO-CSS styles', () => {
  test('LOGO-CSS-P-01 only "Shop" is rose: `.logo-text > span` uses --accent and the old `.logo span` rule is gone', () => {
    assert.equal(cssValue('.logo-text > span', 'color'), 'var(--accent)');
    assert.doesNotMatch(css, /\.logo\s+span\b/);
  });

  test("LOGO-CSS-P-02 .logo-text is 'Playfair Display' italic 600 with Georgia and a generic serif fallback", () => {
    const family = cssValue('.logo-text', 'font-family').split(',').map((s) => s.trim());
    assert.equal(family[0], "'Playfair Display'");
    assert.ok(family.includes('Georgia'));
    assert.equal(family.at(-1), 'serif');
    assert.equal(cssValue('.logo-text', 'font-style'), 'italic');
    assert.equal(cssValue('.logo-text', 'font-weight'), '600');
  });

  test('LOGO-CSS-P-03 .logo lines the badge and name up (inline-flex, centred, with a gap)', () => {
    assert.equal(cssValue('.logo', 'display'), 'inline-flex');
    assert.equal(cssValue('.logo', 'align-items'), 'center');
    assert.ok(cssValue('.logo', 'gap'));
  });

  test('LOGO-CSS-B-01 .logo-mark is a 40px circle that never shrinks; 34px under 480px', () => {
    assert.equal(cssValue('.logo-mark', 'width'), '40px');
    assert.equal(cssValue('.logo-mark', 'height'), '40px');
    assert.equal(cssValue('.logo-mark', 'border-radius'), '50%');
    assert.equal(cssValue('.logo-mark', 'flex'), 'none');
    const phone = css.match(/@media \(max-width: 480px\) \{ (\.logo-mark[^\r\n]*)\}\r?\n/); // \r?: also passes on a Windows (CRLF) checkout
    assert.ok(phone, 'phone rule for .logo-mark');
    assert.equal(cssValue('.logo-mark', 'width', phone[1]), '34px');
    assert.equal(cssValue('.logo-mark', 'height', phone[1]), '34px');
  });
});
