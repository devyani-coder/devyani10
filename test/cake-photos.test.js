// Cake photo sizes (test cycle 2026-12-08): the `.menu-grid` / `.cake-photo` rules in public/styles.css that make
// every photo the same shape (4:3, 16:10 under 480px) and a little smaller (cards at least 200px wide, 18px gap),
// on both the menu (public/index.html) and the specials page (public/specials.html). Static checks only: no
// server, no browser, no database. Case IDs match docs/test-reports/2026-12-08-cake-photos-bakery-background.md.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES } from '../src/config.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const css = read('public/styles.css');
const PHONE_MAX = 480; // px, the phone breakpoint used across styles.css

// ---------------------------------------------------------------- CSS reader that knows about @media blocks
// Returns [{ selectors: ['.a', '.b'], media: '(max-width: 480px)' | null, decls: { prop: value }, index }] in file order.
function cssRules(src) {
  const s = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  const walk = (text, media) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open === -1) break;
      const head = text.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (depth && j < text.length) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const body = text.slice(open + 1, j - 1);
      if (head.startsWith('@media')) walk(body, head.replace(/^@media\s*/, '').trim());
      else {
        const decls = Object.fromEntries(body.split(';').map((d) => d.trim()).filter(Boolean)
          .map((d) => { const c = d.indexOf(':'); return [d.slice(0, c).trim(), d.slice(c + 1).replace(/\s+/g, ' ').trim()]; }));
        out.push({ selectors: head.split(',').map((x) => x.trim().replace(/\s+/g, ' ')), media, decls, index: out.length });
      }
      i = j;
    }
  };
  walk(s, null);
  return out;
}
const rules = cssRules(css);
const rulesFor = (sel, media = null) => rules.filter((r) => r.selectors.includes(sel) && r.media === media);
// Final value of a property for a selector at a viewport width (later rules win; media "(max-width: Npx)" only).
const mediaApplies = (media, width) => media === null || (() => { const m = media.match(/^\(max-width:\s*(\d+)px\)$/); assert.ok(m, `unexpected media query ${media}`); return width <= +m[1]; })();
const valueAt = (sel, prop, width) => rules.filter((r) => r.selectors.includes(sel) && prop in r.decls && mediaApplies(r.media, width)).at(-1)?.decls[prop];

// ---------------------------------------------------------------- layout maths for CSS grid auto-fill
const px = (v) => { const m = String(v).match(/^(\d+(?:\.\d+)?)px$/); assert.ok(m, `not a px value: ${v}`); return +m[1]; };
const ratio = (v) => { const m = String(v).match(/^(\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?)$/); assert.ok(m, `not a ratio: ${v}`); return +m[1] / +m[2]; };
function layout(viewport) {
  const main = rulesFor('main')[0].decls;
  const pad = px(main.padding.split(' ')[1]); // "24px 16px 48px": left/right
  const content = Math.min(viewport, px(main['max-width'])) - 2 * pad; // box-sizing: border-box
  const cols = valueAt('.menu-grid', 'grid-template-columns', viewport);
  const m = cols.match(/^repeat\(auto-fill, minmax\((\d+)px, 1fr\)\)$/);
  assert.ok(m, cols);
  const min = +m[1], gap = px(valueAt('.menu-grid', 'gap', viewport));
  const n = Math.max(1, Math.floor((content + gap) / (min + gap)));
  const card = (content - (n - 1) * gap) / n;
  const border = px(valueAt('.cake-card', 'border', viewport).split(' ')[0]);
  const photoW = card - 2 * border;
  return { content, columns: n, card, photoW, photoH: photoW / ratio(valueAt('.cake-photo', 'aspect-ratio', viewport)), overflows: content < min };
}

// ---------------------------------------------------------------- JPEG size from the file header (SOFn marker)
function jpegSize(buf) {
  assert.equal(buf.readUInt16BE(0), 0xffd8, 'not a JPEG');
  for (let i = 2; i < buf.length;) {
    const marker = buf.readUInt16BE(i);
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  throw new Error('no SOF marker');
}

const PAGES = { menu: read('public/index.html'), specials: read('public/specials.html') };

describe('PH-CSS photo rules in public/styles.css', () => {
  test('PH-P-01 .menu-grid is a grid of cards at least 200px wide with an 18px gap', () => {
    const [r] = rulesFor('.menu-grid');
    assert.equal(r.decls.display, 'grid');
    assert.equal(r.decls['grid-template-columns'], 'repeat(auto-fill, minmax(200px, 1fr))');
    assert.equal(r.decls.gap, '18px');
    assert.equal(rules.filter((x) => x.selectors.includes('.menu-grid')).length, 1, 'no other rule changes the grid');
  });

  test('PH-P-02 .cake-photo keeps a 4:3 shape and clips anything bigger (overflow: hidden)', () => {
    assert.equal(valueAt('.cake-photo', 'aspect-ratio', 1280), '4 / 3');
    assert.equal(valueAt('.cake-photo', 'overflow', 1280), 'hidden');
    assert.equal(valueAt('.cake-photo', 'font-size', 1280), '4rem');
  });

  test('PH-P-03 the photo fills its box: display block, 100% × 100%, object-fit cover', () => {
    for (const w of [1280, 375]) {
      assert.equal(valueAt('.cake-photo img', 'display', w), 'block');
      assert.equal(valueAt('.cake-photo img', 'width', w), '100%');
      assert.equal(valueAt('.cake-photo img', 'height', w), '100%');
      assert.equal(valueAt('.cake-photo img', 'object-fit', w), 'cover');
    }
  });

  test(`PH-P-04 phones (≤ ${PHONE_MAX}px): photo box is 16:10 and the emoji placeholder 3.2rem, and the rule comes after the base rule`, () => {
    const phone = rulesFor('.cake-photo', `(max-width: ${PHONE_MAX}px)`);
    assert.equal(phone.length, 1);
    assert.deepEqual(phone[0].decls, { 'aspect-ratio': '16 / 10', 'font-size': '3.2rem' });
    assert.ok(phone[0].index > Math.max(...rulesFor('.cake-photo').map((r) => r.index)), 'phone rule must win by coming later');
    assert.equal(valueAt('.cake-photo', 'aspect-ratio', 375), '16 / 10');
    assert.equal(valueAt('.cake-photo', 'overflow', 375), 'hidden');
  });

  test('PH-B-01 at 1280px (main is 1000px wide) four cards fit across; each photo is 4:3, about 227×170', () => {
    const l = layout(1280);
    assert.equal(l.content, 968);
    assert.equal(l.columns, 4);
    assert.equal(l.photoW, 226.5);
    assert.equal(Math.round(l.photoH), 170);
  });

  test('PH-B-02 at 375px one card per row; the photo is 16:10, about 341×213 (was 4:3 and much taller)', () => {
    const l = layout(375);
    assert.equal(l.columns, 1);
    assert.equal(l.photoW, 341);
    assert.equal(Math.round(l.photoH), 213);
    assert.equal(l.overflows, false);
  });

  test(`PH-B-03 the phone rule switches exactly at ${PHONE_MAX}px: ${PHONE_MAX}px is 16:10, ${PHONE_MAX + 1}px is 4:3`, () => {
    assert.equal(valueAt('.cake-photo', 'aspect-ratio', PHONE_MAX), '16 / 10');
    assert.equal(valueAt('.cake-photo', 'aspect-ratio', PHONE_MAX + 1), '4 / 3');
    assert.equal(valueAt('.cake-photo', 'font-size', PHONE_MAX), '3.2rem');
    assert.equal(valueAt('.cake-photo', 'font-size', PHONE_MAX + 1), '4rem');
  });

  test('PH-B-04 no sideways scrolling from the grid at any width from 320px to 1920px (cards never need more room than there is)', () => {
    for (let w = 320; w <= 1920; w++) {
      const l = layout(w);
      assert.equal(l.overflows, false, `${w}px`);
      assert.ok(l.card <= l.content, `${w}px`);
    }
    // 232px is the narrowest screen with room for one 200px card (16px padding each side).
    assert.equal(layout(232).overflows, false);
    assert.equal(layout(231).overflows, true);
  });

  test('PH-B-05 column counts: 1 up to 449px, 2 from 450px, 3 from 668px, 4 from 886px (never 5: main stops at 1000px)', () => {
    for (const [w, n] of [[320, 1], [449, 1], [450, 2], [667, 2], [668, 3], [885, 3], [886, 4], [1000, 4], [1920, 4]]) assert.equal(layout(w).columns, n, `${w}px`);
  });

  test('PH-N-01 nothing else gives .cake-photo a fixed height or lets the photo spill out', () => {
    for (const r of rules.filter((x) => x.selectors.some((s) => /\.cake-photo\b/.test(s)))) {
      for (const p of ['height', 'min-height', 'max-height']) {
        if (r.selectors.includes('.cake-photo img') && p === 'height') continue;
        assert.equal(r.decls[p], undefined, `${r.selectors} ${p}`);
      }
      if ('overflow' in r.decls) assert.equal(r.decls.overflow, 'hidden');
    }
    // Admin pages have their own <style>; none may touch the photo rules either.
    for (const f of readdirSync(new URL('../views/', import.meta.url)).filter((x) => x.endsWith('.html'))) {
      assert.doesNotMatch(read(`views/${f}`), /\.cake-photo|\.menu-grid/, f);
    }
  });

  test('PH-N-02 cards are not given a fixed height and keep overflow hidden, so a row of cards lines up', () => {
    const card = rulesFor('.cake-card');
    assert.equal(card.length, 1);
    for (const p of ['height', 'min-height', 'max-height']) assert.equal(card[0].decls[p], undefined, p);
    assert.equal(card[0].decls.overflow, 'hidden');
    assert.equal(card[0].decls.display, 'flex');
    assert.equal(card[0].decls['flex-direction'], 'column');
    assert.equal(rulesFor('.menu-grid')[0].decls['align-items'], undefined, 'default stretch keeps cards in a row the same height');
  });
});

describe('PH-PG the menu and specials pages use these rules', () => {
  for (const [name, html] of Object.entries(PAGES)) {
    test(`PH-P-05 ${name}: cards are article.cake-card inside .menu-grid, with div.cake-photo as the first child`, () => {
      assert.match(html, /class(?:="|: ')menu-grid/);
      assert.match(html, /const photo = el\('div', \{ class: 'cake-photo' \}\);/);
      assert.match(html, /el\('article', \{ class: 'cake-card' \},\s*photo,/);
    });

    test(`PH-N-03 ${name}: the photo <img> gets only src, alt and loading (no width/height/style that would beat the CSS)`, () => {
      const imgs = [...html.matchAll(/el\('img', \{([^}]*)\}\)/g)].map((m) => m[1]);
      assert.equal(imgs.length, 1);
      const keys = [...imgs[0].matchAll(/(\w+):/g)].map((m) => m[1]);
      assert.deepEqual(keys, ['src', 'alt', 'loading']);
      assert.doesNotMatch(html, /cake-photo[^\n]*style/);
      assert.doesNotMatch(html, /<style/i);
    });
  }

  test('PH-E-03 a cake without a photo shows its placeholder in the same box (🎂 on the menu, the occasion emoji on specials)', () => {
    // Since 2026-12-09 one card() builds cakes and cupcakes: 🎂 for cakes, 🧁 for cupcakes.
    assert.match(PAGES.menu, /else photo\.textContent = emoji;/);
    assert.match(PAGES.menu, /card\(cake, \{ emoji: '🎂'/);
    assert.match(PAGES.menu, /card\(c, \{ emoji: '🧁'/);
    assert.match(PAGES.specials, /else photo\.textContent = occ\.emoji;/);
  });
});

describe('PH-IMG the starter photos', () => {
  test('PH-E-01 the starter photos really come in different shapes (portrait, square, landscape), so the fixed box is needed', () => {
    const shapes = {};
    for (const f of readdirSync(new URL('../public/images/', import.meta.url)).filter((x) => x.endsWith('.jpeg'))) {
      const { w, h } = jpegSize(readFileSync(new URL(`../public/images/${f}`, import.meta.url)));
      shapes[f] = w > h ? 'landscape' : w < h ? 'portrait' : 'square';
    }
    // Six starter photos plus a photo for each of the nine specials (the owner's plum cake cropped to 4:3 and
    // square yule log; since 2026-12-09 seven Wikimedia Commons photos cropped to 4:3, all landscape), and since
    // 2026-12-09 the owner's four starter cupcake photos, cropped to 4:3 (landscape).
    assert.equal(Object.keys(shapes).length, STARTER_CAKES.length + SPECIAL_CAKES.length + STARTER_CUPCAKES.length);
    assert.equal(shapes['red-velvet.jpeg'], 'portrait');
    assert.equal(shapes['christmas-plum-cake.jpeg'], 'landscape');
    assert.equal(shapes['chocolate-yule-log.jpeg'], 'square');
    const specialFiles = SPECIAL_CAKES.map((c) => c.imageUrl.replace('/images/', ''));
    for (const f of specialFiles.filter((x) => x !== 'chocolate-yule-log.jpeg')) assert.equal(shapes[f], 'landscape', f);
    const cupcakeFiles = STARTER_CUPCAKES.map((c) => c.imageUrl.replace('/images/', ''));
    for (const f of cupcakeFiles) assert.equal(shapes[f], 'landscape', f);
    const starterFiles = STARTER_CAKES.map((c) => c.imageUrl.replace('/images/', ''));
    const starters = Object.entries(shapes).filter(([f]) => starterFiles.includes(f));
    assert.equal(starters.length, STARTER_CAKES.length);
    assert.deepEqual(new Set(starters.map(([, s]) => s)), new Set(['portrait', 'square', 'landscape']));
  });

  test('PH-E-04 every .jpeg in public/images is used by exactly one starter cake, special cake or starter cupcake, and every cake photo exists', () => {
    const files = readdirSync(new URL('../public/images/', import.meta.url)).filter((x) => x.endsWith('.jpeg')).sort();
    // Every cake picture is a JPEG photo (since 2026-12-09 also the seven specials that briefly had SVG drawings).
    const urls = [...STARTER_CAKES, ...SPECIAL_CAKES, ...STARTER_CUPCAKES].map((c) => c.imageUrl).filter(Boolean);
    assert.deepEqual(urls.filter((u) => !u.endsWith('.jpeg')), []);
    const used = urls.map((u) => u.replace('/images/', '')).sort();
    assert.deepEqual(files, used);
    for (const u of urls) assert.ok(existsSync(new URL(`../public${u}`, import.meta.url)), u);
  });

  test('PH-E-02 between 450px and 480px wide there are two cards per row, still all 16:10 and at least 200px wide', () => {
    for (const w of [450, 465, 480]) {
      const l = layout(w);
      assert.equal(l.columns, 2, `${w}px`);
      assert.ok(l.card >= 200, `${w}px card ${l.card}`);
      assert.equal(valueAt('.cake-photo', 'aspect-ratio', w), '16 / 10');
    }
  });
});
