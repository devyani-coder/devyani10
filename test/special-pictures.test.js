// Pictures for the Christmas Plum Cake and Chocolate Yule Log specials (test cycle 2026-12-08).
// Case IDs (SPIC-*) match docs/test-reports/2026-12-08-special-cake-pictures.md.
// Databases are ':memory:' or fresh files under the OS temp folder, never data/cakes.db.
// The specials page markup cases (SPIC-PG-*) live in specials.test.js next to its fake DOM.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { STARTER_CAKES, SPECIAL_CAKES } from '../src/config.js';

const PASSWORD = 'test-secret';
const NOW = new Date(2026, 11, 8, 12, 0, 0);
const PLUM_NAME = 'Christmas Plum Cake';
const YULE_NAME = 'Chocolate Yule Log';
const PICTURES = {
  [PLUM_NAME]: '/images/christmas-plum-cake.svg',
  [YULE_NAME]: '/images/chocolate-yule-log.svg',
};
const MAX_SVG_BYTES = 8 * 1024; // "small": hand-drawn illustrations, far below a photo
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const dirs = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
});
function tempFile() {
  const dir = mkdtempSync(join(tmpdir(), 'cake-spic-test-'));
  dirs.push(dir);
  return join(dir, 'cakes.db');
}

/** name -> { image_url, occasion } for every cake. */
const pictures = (db) => db.prepare('SELECT id, name, image_url, occasion, available FROM cakes ORDER BY id').all().map((r) => ({ ...r }));
const specialPictures = (db) => pictures(db).filter((r) => r.occasion !== null).map((r) => [r.name, r.image_url]);
const expectedSpecials = () => SPECIAL_CAKES.map((c) => [c.name, PICTURES[c.name] ?? null]);

/** A database file as it was just before special pictures: made by openDb, then the specials' pictures removed. */
function makePrePictureDb(change) {
  const file = tempFile();
  const db = openDb(file);
  db.exec('UPDATE cakes SET image_url = NULL WHERE occasion IS NOT NULL');
  db.prepare(`INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents)
              VALUES ('ref-old', (SELECT id FROM cakes WHERE name = ?), '6in', '2026-12-20', 'pickup', 'Asha', 'a@b.c', '9876543210', 110000)`)
    .run(PLUM_NAME);
  if (change) change(db);
  db.close();
  return file;
}

/** A database file from before special occasions: no occasion column, starter cakes only (plus `extraNames`). */
function makePreOccasionDb(extraNames = []) {
  const file = tempFile();
  const db = openDb(file);
  db.exec('DELETE FROM cakes WHERE occasion IS NOT NULL; ALTER TABLE cakes DROP COLUMN occasion;');
  const ins = db.prepare("INSERT INTO cakes (name, description, flavour, base_price_cents) VALUES (?, 'Owner cake.', 'Mixed', 99900)");
  for (const n of extraNames) ins.run(n);
  db.close();
  return file;
}

// ---------------------------------------------------------------------------------------------
describe('SPIC-CFG config', () => {
  test('SPIC-CFG-P-01 exactly the plum cake and the yule log have an imageUrl, each pointing to an existing SVG', () => {
    const withPicture = SPECIAL_CAKES.filter((c) => c.imageUrl);
    assert.deepEqual(Object.fromEntries(withPicture.map((c) => [c.name, c.imageUrl])), PICTURES);
    assert.deepEqual(withPicture.map((c) => c.occasion), ['christmas', 'christmas']);
    for (const c of withPicture) assert.ok(statSync(new URL(`../public${c.imageUrl}`, import.meta.url)).isFile(), c.imageUrl);
    assert.equal(SPECIAL_CAKES.length - withPicture.length, 7);
  });
});

describe('SPIC-DB seeding a new database', () => {
  test('SPIC-DB-P-01 a new in-memory database gives the two specials their picture and the other 7 none', () => {
    const db = openDb(':memory:');
    assert.deepEqual(specialPictures(db), expectedSpecials());
    assert.deepEqual(pictures(db).filter((r) => r.occasion === null).map((r) => [r.name, r.image_url]),
      STARTER_CAKES.map((c) => [c.name, c.imageUrl]));
    db.close();
  });

  test('SPIC-DB-P-02 a new file is the same, and reopening it adds no cakes and changes no picture', () => {
    const file = tempFile();
    const first = openDb(file);
    const before = pictures(first);
    first.close();
    for (let i = 0; i < 3; i++) {
      const again = openDb(file);
      assert.deepEqual(pictures(again), before);
      again.close();
    }
    assert.equal(before.length, STARTER_CAKES.length + SPECIAL_CAKES.length);
  });
});

describe('SPIC-DB start-up fill on a database made before the pictures (temp files)', () => {
  test('SPIC-DB-P-03 the plum cake and yule log get their pictures; nothing else changes; the order is kept', () => {
    const file = makePrePictureDb();
    const raw = new DatabaseSync(file);
    const before = raw.prepare('SELECT id, name, description, flavour, base_price_cents, recipe, available, occasion FROM cakes ORDER BY id').all();
    raw.close();

    const db = openDb(file);
    assert.deepEqual(specialPictures(db), expectedSpecials());
    assert.deepEqual(
      db.prepare('SELECT id, name, description, flavour, base_price_cents, recipe, available, occasion FROM cakes ORDER BY id').all(),
      before,
    );
    assert.deepEqual({ ...db.prepare('SELECT ref, total_cents FROM orders').get() }, { ref: 'ref-old', total_cents: 110000 });
    db.close();
  });

  test('SPIC-DB-P-04 a database from before special occasions gets the specials with their pictures', () => {
    const db = openDb(makePreOccasionDb());
    assert.deepEqual(specialPictures(db), expectedSpecials());
    db.close();
  });

  test('SPIC-DB-E-05 a hidden plum cake also gets its picture (and stays hidden)', () => {
    const db = openDb(makePrePictureDb((d) => d.prepare('UPDATE cakes SET available = 0 WHERE name = ?').run(PLUM_NAME)));
    const plum = pictures(db).find((r) => r.name === PLUM_NAME);
    assert.deepEqual([plum.image_url, plum.available], [PICTURES[PLUM_NAME], 0]);
    db.close();
  });

  test('SPIC-DB-E-06 a special the owner renamed is not matched and keeps no picture; the other still gets one', () => {
    const db = openDb(makePrePictureDb((d) => d.prepare("UPDATE cakes SET name = 'Plum Cake' WHERE name = ?").run(PLUM_NAME)));
    const rows = pictures(db);
    assert.equal(rows.find((r) => r.name === 'Plum Cake').image_url, null);
    assert.equal(rows.find((r) => r.name === YULE_NAME).image_url, PICTURES[YULE_NAME]);
    assert.equal(rows.filter((r) => r.name === PLUM_NAME).length, 0, 'no new plum cake was inserted');
    db.close();
  });

  test('SPIC-DB-B-07 the name must match exactly: a special renamed only in case is not filled', () => {
    const db = openDb(makePrePictureDb((d) => d.prepare("UPDATE cakes SET name = 'christmas plum cake' WHERE name = ?").run(PLUM_NAME)));
    assert.equal(pictures(db).find((r) => r.name === 'christmas plum cake').image_url, null);
    db.close();
  });

  test('SPIC-DB-E-08 a special that already has a different picture keeps it, also after reopening', () => {
    const file = makePrePictureDb((d) => d.prepare("UPDATE cakes SET image_url = '/images/my-yule.jpeg' WHERE name = ?").run(YULE_NAME));
    for (let i = 0; i < 2; i++) {
      const db = openDb(file);
      const rows = pictures(db);
      assert.equal(rows.find((r) => r.name === YULE_NAME).image_url, '/images/my-yule.jpeg');
      assert.equal(rows.find((r) => r.name === PLUM_NAME).image_url, PICTURES[PLUM_NAME]);
      db.close();
    }
  });

  test('SPIC-DB-E-09 a regular cake (no occasion) with the same name as a special is untouched', () => {
    // Pre-occasion database where the owner already had a "Chocolate Yule Log": the special is skipped
    // and the owner's regular cake must not get the special's picture.
    const db = openDb(makePreOccasionDb([YULE_NAME]));
    const yules = pictures(db).filter((r) => r.name === YULE_NAME);
    assert.deepEqual(yules.map((r) => [r.occasion, r.image_url]), [[null, null]]);
    assert.equal(pictures(db).find((r) => r.name === PLUM_NAME).image_url, PICTURES[PLUM_NAME]);
    db.close();
  });

  test('SPIC-DB-E-10 a regular cake named like a special, next to that special, is untouched while the special is filled', () => {
    // Not reachable through the owner's page (names are unique ignoring case), but the SQL must still filter on occasion.
    const db = openDb(makePrePictureDb((d) => d.prepare(
      "INSERT INTO cakes (name, description, flavour, base_price_cents) VALUES (?, 'Owner cake.', 'Fruit', 99900)").run(PLUM_NAME)));
    const plums = pictures(db).filter((r) => r.name === PLUM_NAME).map((r) => [r.occasion, r.image_url]);
    assert.deepEqual(plums, [['christmas', PICTURES[PLUM_NAME]], [null, null]]);
    db.close();
  });

  test('SPIC-DB-E-11 the owner\'s later edits (name, price, hide) survive reopening, and the picture stays', () => {
    const file = makePrePictureDb();
    const first = openDb(file);
    first.prepare("UPDATE cakes SET description = 'New text', base_price_cents = 120000, available = 0 WHERE name = ?").run(YULE_NAME);
    const before = pictures(first);
    first.close();
    const second = openDb(file);
    assert.deepEqual(pictures(second), before);
    assert.equal(second.prepare('SELECT base_price_cents FROM cakes WHERE name = ?').get(YULE_NAME).base_price_cents, 120000);
    second.close();
  });
});

// ---------------------------------------------------------------------------------------------
async function startServer() {
  const db = openDb(':memory:');
  const app = createApp({ db, adminPassword: PASSWORD, now: () => NOW });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return { db, base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

describe('SPIC-API menu and serving the pictures', () => {
  let srv;
  afterEach(async () => { if (srv) await srv.close(); srv = undefined; });

  test('SPIC-API-P-01 /api/menu: specials carry their image_url; the main menu has only the 6 regular cakes', async () => {
    srv = await startServer();
    const menu = await (await fetch(`${srv.base}/api/menu`)).json();
    assert.deepEqual(menu.cakes.map((c) => [c.name, c.image_url]), STARTER_CAKES.map((c) => [c.name, c.imageUrl]));
    assert.deepEqual(menu.specials.map((c) => [c.name, c.image_url]), expectedSpecials());
    assert.equal(menu.cakes.some((c) => c.image_url?.endsWith('.svg')), false);
  });

  for (const [name, url] of Object.entries(PICTURES)) {
    test(`SPIC-API-P-02 GET ${url} is served as image/svg+xml with the anti-framing headers (${name})`, async () => {
      srv = await startServer();
      const res = await fetch(`${srv.base}${url}`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /^image\/svg\+xml\b/);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
      assert.equal(await res.text(), read(`public${url}`));
    });
  }

  test('SPIC-API-N-03 a missing picture is a 404 that still has the anti-framing headers', async () => {
    srv = await startServer();
    const res = await fetch(`${srv.base}/images/christmas-plum-cake.SVGX`);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  });

  test('SPIC-API-E-04 a hidden yule log disappears from /api/menu specials; the rest are unchanged', async () => {
    srv = await startServer();
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE name = ?').run(YULE_NAME);
    const menu = await (await fetch(`${srv.base}/api/menu`)).json();
    assert.deepEqual(menu.specials.map((c) => [c.name, c.image_url]), expectedSpecials().filter(([n]) => n !== YULE_NAME));
  });

  test('SPIC-API-E-05 the owner saving the plum cake on /admin/cakes (new price) keeps its picture', async () => {
    srv = await startServer();
    const { id } = srv.db.prepare('SELECT id FROM cakes WHERE name = ?').get(PLUM_NAME);
    const c = SPECIAL_CAKES.find((s) => s.name === PLUM_NAME);
    const res = await fetch(`${srv.base}/api/admin/cakes/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Basic ${Buffer.from(`owner:${PASSWORD}`).toString('base64')}` },
      body: JSON.stringify({ name: c.name, description: c.description, flavour: c.flavour, basePriceCents: 115000, available: true }),
    });
    assert.equal(res.status, 200);
    const plum = (await (await fetch(`${srv.base}/api/menu`)).json()).specials.find((s) => s.id === id);
    assert.deepEqual([plum.base_price_cents, plum.image_url], [115000, PICTURES[PLUM_NAME]]);
  });
});

// ---------------------------------------------------------------------------------------------
// Tiny XML parser (same rules as background.test.js): elements, quoted attributes, comments, text.
function parseXml(src) {
  let s = src.replace(/^﻿/, '').replace(/^<\?xml[^?]*\?>/, '');
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[|<\?/i.test(s)) throw new Error('DOCTYPE, ENTITY, CDATA or processing instruction not allowed');
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  const tagRe = /<!--([\s\S]*?)-->|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
  let i = 0;
  const checkText = (text) => {
    if (text.includes('<') || text.includes('>')) throw new Error(`stray angle bracket near ${JSON.stringify(text.slice(0, 30))}`);
    for (const m of text.matchAll(/&([^;\s]*);?/g)) {
      if (!/^&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);$/i.test(m[0])) throw new Error(`bad entity ${m[0]}`);
    }
  };
  while (i < s.length) {
    const next = s.indexOf('<', i);
    const text = s.slice(i, next === -1 ? s.length : next);
    checkText(text);
    if (text.trim() && stack.length === 1) throw new Error('text outside the root element');
    if (next === -1) break;
    tagRe.lastIndex = next;
    const m = tagRe.exec(s);
    if (!m) throw new Error(`malformed tag at offset ${next}`);
    i = tagRe.lastIndex;
    if (m[1] !== undefined) {
      if (m[1].includes('--') || m[1].endsWith('-')) throw new Error('"--" inside a comment');
      continue;
    }
    const [, , close, name, attrText, selfClose] = m;
    if (close) {
      if (attrText.trim() || selfClose) throw new Error(`bad closing tag </${name}>`);
      const open = stack.pop();
      if (open.name !== name) throw new Error(`</${name}> closes <${open.name}>`);
      continue;
    }
    const attrs = {};
    for (const a of attrText.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      if (a[1] in attrs) throw new Error(`duplicate attribute ${a[1]} on <${name}>`);
      checkText(a[3] ?? a[4]);
      attrs[a[1]] = a[3] ?? a[4];
    }
    const parent = stack[stack.length - 1];
    if (parent === root && root.children.length) throw new Error('more than one root element');
    const node = { name, attrs, children: [] };
    parent.children.push(node);
    if (!selfClose) stack.push(node);
  }
  if (stack.length !== 1) throw new Error(`<${stack[stack.length - 1].name}> is never closed`);
  if (root.children.length !== 1) throw new Error('no root element');
  return root.children[0];
}
const allNodes = (n) => [n, ...n.children.flatMap(allNodes)];

describe('SPIC-SVG parseXml sanity (the checker itself rejects broken files)', () => {
  test('SPIC-SVG-N-00 unclosed tags, a DOCTYPE and a stray "<" are rejected', () => {
    assert.throws(() => parseXml('<svg><g></svg>'), /closes/);
    assert.throws(() => parseXml('<!DOCTYPE svg><svg/>'), /DOCTYPE/);
    assert.throws(() => parseXml('<svg>a < b</svg>'), /malformed tag|stray/);
  });
});

for (const [name, url] of Object.entries(PICTURES)) {
  const file = `public${url}`;
  const src = read(file);
  const root = parseXml(src);
  const nodes = allNodes(root);
  const ids = new Set(nodes.map((n) => n.attrs.id).filter(Boolean));

  describe(`SPIC-SVG ${file}`, () => {
    test('SPIC-SVG-P-01 is well-formed XML with one <svg> root in the SVG namespace', () => {
      assert.equal(root.name, 'svg');
      assert.equal(root.attrs.xmlns, 'http://www.w3.org/2000/svg');
    });

    test('SPIC-SVG-P-02 is 800×600 with a 4:3 viewBox (matches the 4:3 cake photo frame)', () => {
      assert.deepEqual([root.attrs.width, root.attrs.height], ['800', '600']);
      const vb = root.attrs.viewBox.trim().split(/[\s,]+/).map(Number);
      assert.equal(vb.length, 4);
      assert.ok(vb.every(Number.isFinite), root.attrs.viewBox);
      assert.ok(vb[2] > 0 && vb[3] > 0, 'viewBox has no size');
      assert.equal(vb[2] * 3, vb[3] * 4, `viewBox ${root.attrs.viewBox} is not 4:3`);
    });

    test('SPIC-SVG-P-03 has role="img" and an aria-label naming the cake', () => {
      assert.equal(root.attrs.role, 'img');
      assert.equal(root.attrs['aria-label'].toLowerCase(), name.toLowerCase());
    });

    test(`SPIC-SVG-B-04 is small: at most ${MAX_SVG_BYTES} bytes`, () => {
      const bytes = statSync(new URL(`../${file}`, import.meta.url)).size;
      assert.ok(bytes > 0 && bytes <= MAX_SVG_BYTES, `${bytes} bytes`);
    });

    test('SPIC-SVG-N-05 contains no <script>, event handlers, <foreignObject> or embedding/animation elements', () => {
      const banned = /^(script|foreignObject|style|a|image|iframe|object|embed|animate|animateTransform|animateMotion|set|handler|listener)$/i;
      assert.deepEqual(nodes.filter((n) => banned.test(n.name)).map((n) => n.name), []);
      assert.deepEqual(nodes.flatMap((n) => Object.keys(n.attrs).filter((a) => /^on/i.test(a))), []);
      assert.doesNotMatch(src, /<\s*script|javascript:|data:|https?:\/\/(?!www\.w3\.org\/2000\/svg")/i);
    });

    test('SPIC-SVG-N-06 every href and url() points to an id inside the same file', () => {
      const refs = [];
      for (const n of nodes) {
        for (const [k, v] of Object.entries(n.attrs)) {
          if (/^(xlink:)?href$/i.test(k)) refs.push(v);
          for (const m of v.matchAll(/url\(\s*([^)]*)\)/g)) refs.push(m[1].replace(/^['"]|['"]$/g, ''));
        }
      }
      for (const r of refs) {
        assert.match(r, /^#[\w-]+$/, `external reference ${r}`);
        assert.ok(ids.has(r.slice(1)), `${r} points to no id`);
      }
    });

    test('SPIC-SVG-E-07 the first drawn shape is a background that covers the whole (cropped) viewBox', () => {
      const [vx, vy, vw, vh] = root.attrs.viewBox.trim().split(/[\s,]+/).map(Number);
      const first = root.children.find((n) => n.name !== 'defs' && n.name !== 'title' && n.name !== 'desc');
      assert.equal(first.name, 'rect');
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => Number(first.attrs[k] ?? 0));
      assert.ok(x <= vx && y <= vy && x + w >= vx + vw && y + h >= vy + vh,
        `background ${x},${y} ${w}×${h} does not cover viewBox ${root.attrs.viewBox}`);
      assert.equal(first.attrs.opacity, undefined);
    });

    test('SPIC-SVG-E-08 ids are unique', () => {
      const all = nodes.map((n) => n.attrs.id).filter(Boolean);
      assert.equal(new Set(all).size, all.length);
    });
  });
}
