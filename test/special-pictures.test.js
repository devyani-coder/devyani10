// Pictures for the Christmas Plum Cake and Chocolate Yule Log specials (test cycles 2026-12-08).
// First drawn as SVGs (docs/test-reports/2026-12-08-special-cake-pictures.md), then replaced by the
// owner's photos (docs/test-reports/2026-12-08-special-cake-photos.md: SPIC-JPG-*, SPIC-RET-*).
// Databases are ':memory:' or fresh files under the OS temp folder, never data/cakes.db.
// The specials page markup cases (SPIC-PG-*) live in specials.test.js next to its fake DOM.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, RETIRED_PICTURES, RETIRED_PICTURE_REPLACEMENTS } from '../src/db.js';
import { createApp } from '../src/app.js';
import { STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES } from '../src/config.js';

const PASSWORD = 'test-secret';
const NOW = new Date(2026, 11, 8, 12, 0, 0);
const PLUM_NAME = 'Christmas Plum Cake';
const YULE_NAME = 'Chocolate Yule Log';
const PICTURES = {
  [PLUM_NAME]: '/images/christmas-plum-cake.jpeg',
  [YULE_NAME]: '/images/chocolate-yule-log.jpeg',
};
// The other seven specials have Wikimedia Commons photos (2026-12-09; SPH-* cases in special-photos.test.js).
// For a day they had SVG drawings; those paths are now retired too (SPH-RET-*).
const OTHER_PHOTOS = {
  'Midnight Sparkle Cake': '/images/midnight-sparkle-cake.jpeg',
  'Red Velvet Heart': '/images/red-velvet-heart.jpeg',
  'Strawberry Love Cake': '/images/strawberry-love-cake.jpeg',
  'Rose & Pistachio Cake': '/images/rose-pistachio-cake.jpeg',
  'Coffee Walnut Cake': '/images/coffee-walnut-cake.jpeg',
  'Pumpkin Spice Cake': '/images/pumpkin-spice-cake.jpeg',
  'Pecan Caramel Cake': '/images/pecan-caramel-cake.jpeg',
};
const ALL_PICTURES = { ...PICTURES, ...OTHER_PHOTOS };
const OLD_SVGS = {
  [PLUM_NAME]: '/images/christmas-plum-cake.svg',
  [YULE_NAME]: '/images/chocolate-yule-log.svg',
};
// "Reasonable size": a real photo (the starter photos are 25–74 KB), but not a multi-megabyte original.
const MIN_JPEG_BYTES = 5 * 1024;
const MAX_JPEG_BYTES = 200 * 1024;
const MIN_JPEG_SIDE = 250; // px: wider than a card photo on a normal screen (cards are at least 200px)
const fileUrl = (rel) => new URL(`../${rel}`, import.meta.url);
const readBytes = (rel) => readFileSync(fileUrl(rel));

/** Width and height from a baseline/progressive JPEG's SOF marker, plus the list of marker types before the image data. */
function jpegInfo(buf) {
  assert.ok(buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff, 'does not start with the JPEG SOI marker FF D8 FF');
  assert.deepEqual([buf[buf.length - 2], buf[buf.length - 1]], [0xff, 0xd9], 'does not end with the JPEG EOI marker FF D9');
  const markers = [];
  let size = null;
  for (let i = 2; i + 4 <= buf.length;) {
    const marker = buf.readUInt16BE(i);
    if (marker === 0xffda) break; // start of scan: image data follows
    const len = buf.readUInt16BE(i + 2);
    markers.push(marker);
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
      size = { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  assert.ok(size, 'no SOF marker');
  return { ...size, markers };
}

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
const expectedSpecials = () => SPECIAL_CAKES.map((c) => [c.name, ALL_PICTURES[c.name] ?? null]);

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
  // Updated 2026-12-09: the other seven specials now have photos too, so all nine point at a JPEG.
  test("SPIC-CFG-P-01 every special points to its JPEG photo (the two Christmas ones are the owner's); every file exists", () => {
    const withPicture = SPECIAL_CAKES.filter((c) => c.imageUrl);
    assert.deepEqual(Object.fromEntries(withPicture.map((c) => [c.name, c.imageUrl])), ALL_PICTURES);
    assert.deepEqual(withPicture.filter((c) => !c.imageUrl.endsWith('.jpeg')), []);
    assert.deepEqual(SPECIAL_CAKES.filter((c) => PICTURES[c.name]).map((c) => c.occasion), ['christmas', 'christmas']);
    for (const c of withPicture) assert.ok(statSync(new URL(`../public${c.imageUrl}`, import.meta.url)).isFile(), c.imageUrl);
    assert.equal(withPicture.length, SPECIAL_CAKES.length);
  });
});

describe('SPIC-DB seeding a new database', () => {
  test('SPIC-DB-P-01 a new in-memory database gives all nine specials their photo', () => {
    const db = openDb(':memory:');
    assert.deepEqual(specialPictures(db), expectedSpecials());
    // Regular cakes and (since 2026-12-09) the starter cupcakes keep their photos; "Design your own cake" has none.
    assert.deepEqual(pictures(db).filter((r) => r.occasion === null).map((r) => [r.name, r.image_url]),
      [...STARTER_CAKES.map((c) => [c.name, c.imageUrl]), ...STARTER_CUPCAKES.map((c) => [c.name, c.imageUrl]), ['Design your own cake', null]]);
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
    assert.equal(before.length, STARTER_CAKES.length + SPECIAL_CAKES.length + STARTER_CUPCAKES.length + 1); // + cupcakes + "Design your own cake"
  });
});

describe('SPIC-DB start-up fill on a database made before the pictures (temp files)', () => {
  test('SPIC-DB-P-03 all nine specials get their pictures; nothing else changes; the order is kept', () => {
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
    test(`SPIC-API-P-02 GET ${url} is served as image/jpeg, byte for byte, with the anti-framing headers (${name})`, async () => {
      srv = await startServer();
      const res = await fetch(`${srv.base}${url}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'image/jpeg');
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), readBytes(`public${url}`));
    });
  }

  for (const url of RETIRED_PICTURES) {
    test(`SPIC-API-N-06 the retired drawing ${url} is gone: 404 with the anti-framing headers`, async () => {
      srv = await startServer();
      const res = await fetch(`${srv.base}${url}`);
      assert.equal(res.status, 404);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
      assert.equal(await res.text(), 'Not found.');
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
// The owner's photos that replaced the drawings.
describe('SPIC-JPG the photo files in public/images', () => {
  for (const [name, url] of Object.entries(PICTURES)) {
    const file = `public${url}`;

    test(`SPIC-JPG-P-01 ${file} exists and is a real JPEG (starts FF D8 FF, ends FF D9, has a size marker) (${name})`, () => {
      const { w, h } = jpegInfo(readBytes(file));
      assert.ok(w > 0 && h > 0, `${w}×${h}`);
    });

    test(`SPIC-JPG-B-02 ${file} is a reasonable size: ${MIN_JPEG_BYTES}–${MAX_JPEG_BYTES} bytes, each side at least ${MIN_JPEG_SIDE}px`, () => {
      const bytes = statSync(fileUrl(file)).size;
      assert.ok(bytes >= MIN_JPEG_BYTES && bytes <= MAX_JPEG_BYTES, `${bytes} bytes`);
      const { w, h } = jpegInfo(readBytes(file));
      assert.ok(Math.min(w, h) >= MIN_JPEG_SIDE, `${w}×${h}`);
    });

    test(`SPIC-JPG-E-03 ${file} carries no EXIF/XMP block (APP1): no hidden rotation, camera data or location`, () => {
      // An EXIF Orientation tag would make the browser turn the photo; GPS tags would publish where it was taken.
      assert.equal(jpegInfo(readBytes(file)).markers.includes(0xffe1), false);
    });
  }

  test('SPIC-JPG-B-04 the plum cake photo is 4:3 to within one pixel (same shape as the card box, so no cropping)', () => {
    const { w, h } = jpegInfo(readBytes(`public${PICTURES[PLUM_NAME]}`));
    assert.ok(w > h, `${w}×${h} is not landscape`);
    assert.ok(Math.abs(h - (w * 3) / 4) < 1, `${w}×${h} is not 4:3 (4:3 height would be ${(w * 3) / 4})`);
  });

  test('SPIC-JPG-E-05 the yule log photo is square; object-fit: cover centres it in the 4:3 box', () => {
    const { w, h } = jpegInfo(readBytes(`public${PICTURES[YULE_NAME]}`));
    assert.equal(w, h, `${w}×${h}`);
    const css = readFileSync(fileUrl('public/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.match(css, /\.cake-photo img\s*\{[^}]*object-fit:\s*cover/);
  });

  test('SPIC-JPG-E-08 the two photos are different files from each other and from every starter photo', () => {
    const all = [...STARTER_CAKES, ...SPECIAL_CAKES].map((c) => c.imageUrl).filter(Boolean);
    const contents = new Map(all.map((u) => [u, readBytes(`public${u}`).toString('base64')]));
    for (const u of Object.values(PICTURES)) {
      assert.deepEqual(all.filter((o) => o !== u && contents.get(o) === contents.get(u)), [], `${u} duplicates another photo`);
    }
  });

  test('SPIC-JPG-N-06 the retired SVG drawings are gone from public/images', () => {
    for (const url of Object.values(OLD_SVGS)) assert.equal(existsSync(fileUrl(`public${url}`)), false, url);
  });

  test('SPIC-JPG-N-07 no file in public/ or views/ refers to a retired drawing (by path or file name)', () => {
    const names = RETIRED_PICTURES.map((p) => p.split('/').pop());
    const hits = [];
    const walk = (rel) => {
      for (const e of readdirSync(fileUrl(rel), { withFileTypes: true })) {
        const child = `${rel}/${e.name}`;
        if (e.isDirectory()) walk(child);
        else if (/\.(html|js|css|svg|json|txt|webmanifest)$/i.test(e.name)) {
          const text = readFileSync(fileUrl(child), 'utf8');
          for (const n of names) if (text.includes(n)) hits.push(`${child}: ${n}`);
        }
      }
    };
    walk('public');
    walk('views');
    assert.deepEqual(hits, []);
  });
});

// ---------------------------------------------------------------------------------------------
// Start-up switch: specials still showing a retired drawing get the photo (src/db.js RETIRED_PICTURES).
describe('SPIC-RET retired pictures are replaced on startup (temp files)', () => {
  /** A database file whose specials still point at the old drawings (as a database from the SVG days would). */
  const makeSvgDb = (change) => makePrePictureDb((d) => {
    const set = d.prepare('UPDATE cakes SET image_url = ? WHERE name = ? AND occasion IS NOT NULL');
    for (const [name, url] of Object.entries(OLD_SVGS)) set.run(url, name);
    if (change) change(d);
  });
  const urlOf = (db, name, regular = false) =>
    db.prepare(`SELECT image_url FROM cakes WHERE name = ? AND occasion IS ${regular ? '' : 'NOT '}NULL`).get(name).image_url;

  // Updated 2026-12-09: the seven short-lived SVG drawings were retired too (each mapped in SPH-RET-*).
  test('SPIC-RET-CFG-01 RETIRED_PICTURES is exactly the nine old drawings and never overlaps the current imageUrls', () => {
    assert.deepEqual([...RETIRED_PICTURES].sort(),
      [...Object.values(OLD_SVGS), ...Object.values(OTHER_PHOTOS).map((u) => u.replace(/\.jpeg$/, '.svg'))].sort());
    const current = new Set([...SPECIAL_CAKES, ...STARTER_CAKES].map((c) => c.imageUrl).filter(Boolean));
    assert.deepEqual(RETIRED_PICTURES.filter((p) => current.has(p)), []);
  });

  test('SPIC-RET-P-01 both specials showing their old SVG get their JPEG, the empty seven their photos too; nothing else changes; the order is kept', () => {
    const file = makeSvgDb();
    const raw = new DatabaseSync(file);
    const cols = 'id, name, description, flavour, base_price_cents, recipe, available, occasion';
    const before = raw.prepare(`SELECT ${cols} FROM cakes ORDER BY id`).all();
    const regular = raw.prepare('SELECT name, image_url FROM cakes WHERE occasion IS NULL ORDER BY id').all();
    raw.close();

    const db = openDb(file);
    assert.deepEqual(specialPictures(db), expectedSpecials());
    assert.deepEqual(db.prepare(`SELECT ${cols} FROM cakes ORDER BY id`).all(), before);
    assert.deepEqual(db.prepare('SELECT name, image_url FROM cakes WHERE occasion IS NULL ORDER BY id').all(), regular);
    assert.deepEqual({ ...db.prepare('SELECT ref, total_cents FROM orders').get() }, { ref: 'ref-old', total_cents: 110000 });
    db.close();
  });

  for (const [name, svg] of Object.entries(OLD_SVGS)) {
    test(`SPIC-RET-P-02 only ${name} still on its SVG (the other already switched): it gets ${PICTURES[name]}`, () => {
      const db = openDb(makePrePictureDb((d) => {
        d.prepare('UPDATE cakes SET image_url = ? WHERE name = ? AND occasion IS NOT NULL').run(svg, name);
        for (const [n, url] of Object.entries(PICTURES)) if (n !== name) d.prepare('UPDATE cakes SET image_url = ? WHERE name = ?').run(url, n);
      }));
      assert.deepEqual(specialPictures(db), expectedSpecials());
      db.close();
    });
  }

  test('SPIC-RET-P-03 an empty (NULL) picture is still filled, next to one on its retired SVG', () => {
    const db = openDb(makeSvgDb((d) => d.prepare('UPDATE cakes SET image_url = NULL WHERE name = ?').run(YULE_NAME)));
    assert.deepEqual([urlOf(db, PLUM_NAME), urlOf(db, YULE_NAME)], [PICTURES[PLUM_NAME], PICTURES[YULE_NAME]]);
    db.close();
  });

  test('SPIC-RET-N-04 a picture the owner set some other way is never replaced (also an .svg that is not retired)', () => {
    const db = openDb(makeSvgDb((d) => {
      d.prepare("UPDATE cakes SET image_url = '/images/my-plum.jpeg' WHERE name = ?").run(PLUM_NAME);
      d.prepare("UPDATE cakes SET image_url = '/images/my-yule.svg' WHERE name = ?").run(YULE_NAME);
    }));
    assert.deepEqual([urlOf(db, PLUM_NAME), urlOf(db, YULE_NAME)], ['/images/my-plum.jpeg', '/images/my-yule.svg']);
    db.close();
  });

  test('SPIC-RET-B-05 only the exact retired path counts: other case, a query string, a trailing space, the bare file name or "" are left alone', () => {
    for (const odd of ['/images/Christmas-Plum-Cake.svg', '/images/christmas-plum-cake.svg?v=2', '/images/christmas-plum-cake.svg ',
      'christmas-plum-cake.svg', '']) {
      const db = openDb(makeSvgDb((d) => d.prepare('UPDATE cakes SET image_url = ? WHERE name = ?').run(odd, PLUM_NAME)));
      assert.equal(urlOf(db, PLUM_NAME), odd, JSON.stringify(odd));
      assert.equal(urlOf(db, YULE_NAME), PICTURES[YULE_NAME]);
      db.close();
    }
  });

  test('SPIC-RET-N-06 a regular cake (no occasion) on a retired SVG path is untouched, also one named like a special', () => {
    const db = openDb(makeSvgDb((d) => {
      d.prepare("UPDATE cakes SET image_url = ? WHERE name = 'Red Velvet'").run(OLD_SVGS[PLUM_NAME]);
      d.prepare("INSERT INTO cakes (name, description, flavour, base_price_cents, image_url) VALUES (?, 'Owner cake.', 'Chocolate', 99900, ?)")
        .run(YULE_NAME, OLD_SVGS[YULE_NAME]);
    }));
    assert.equal(urlOf(db, 'Red Velvet', true), OLD_SVGS[PLUM_NAME]);
    assert.equal(urlOf(db, YULE_NAME, true), OLD_SVGS[YULE_NAME]);
    assert.equal(urlOf(db, YULE_NAME), PICTURES[YULE_NAME], 'the special itself still switches');
    db.close();
  });

  // SPIC-OPEN-01 (fixed 2026-12-08): a renamed special still on a drawing used to keep the deleted SVG
  // path and show a broken image. It now gets that drawing's photo (RETIRED_PICTURE_REPLACEMENTS).
  for (const [name, svg] of Object.entries(OLD_SVGS)) {
    test(`SPIC-RET-E-07 a renamed special still on ${svg} gets the mapped photo; no new ${name} is inserted`, () => {
      const db = openDb(makeSvgDb((d) => d.prepare("UPDATE cakes SET name = 'Renamed special' WHERE name = ? AND occasion IS NOT NULL").run(name)));
      assert.equal(urlOf(db, 'Renamed special'), RETIRED_PICTURE_REPLACEMENTS[svg]);
      assert.equal(RETIRED_PICTURE_REPLACEMENTS[svg], PICTURES[name]);
      for (const [other, url] of Object.entries(PICTURES)) if (other !== name) assert.equal(urlOf(db, other), url);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cakes WHERE name = ?').get(name).n, 0, 'no new special inserted');
      db.close();
    });
  }

  test('SPIC-RET-E-12 a renamed, hidden special on its SVG gets the mapped photo and stays hidden', () => {
    const db = openDb(makeSvgDb((d) => d.prepare("UPDATE cakes SET name = 'Old Yule', available = 0 WHERE name = ? AND occasion IS NOT NULL").run(YULE_NAME)));
    assert.deepEqual({ ...db.prepare("SELECT image_url, available FROM cakes WHERE name = 'Old Yule'").get() },
      { image_url: PICTURES[YULE_NAME], available: 0 });
    db.close();
  });

  test('SPIC-RET-E-13 a renamed special on the OTHER cake\'s drawing gets the photo mapped from that drawing (the path, not the name, decides)', () => {
    const db = openDb(makeSvgDb((d) => d.prepare("UPDATE cakes SET name = 'Plum Cake', image_url = ? WHERE name = ?").run(OLD_SVGS[YULE_NAME], PLUM_NAME)));
    assert.equal(urlOf(db, 'Plum Cake'), PICTURES[YULE_NAME]);
    db.close();
  });

  test('SPIC-RET-E-14 renamed special: reopening is idempotent, and an owner picture set later survives', () => {
    const file = makeSvgDb((d) => d.prepare("UPDATE cakes SET name = 'Plum Cake' WHERE name = ?").run(PLUM_NAME));
    const first = openDb(file);
    const after = pictures(first);
    assert.equal(urlOf(first, 'Plum Cake'), PICTURES[PLUM_NAME]);
    first.close();
    for (let i = 0; i < 2; i++) {
      const again = openDb(file);
      assert.deepEqual(pictures(again), after);
      again.close();
    }
    const owner = openDb(file);
    owner.prepare("UPDATE cakes SET image_url = '/images/my-plum.jpeg' WHERE name = 'Plum Cake'").run();
    owner.close();
    const last = openDb(file);
    assert.equal(urlOf(last, 'Plum Cake'), '/images/my-plum.jpeg');
    last.close();
  });

  test('SPIC-RET-CFG-02 every replacement is an existing file in public/images and one of the SPECIAL_CAKES imageUrls', () => {
    assert.deepEqual(RETIRED_PICTURES, Object.keys(RETIRED_PICTURE_REPLACEMENTS));
    const specialUrls = SPECIAL_CAKES.map((c) => c.imageUrl).filter(Boolean);
    for (const [oldUrl, newUrl] of Object.entries(RETIRED_PICTURE_REPLACEMENTS)) {
      assert.match(newUrl, /^\/images\/[a-z0-9-]+\.jpeg$/, oldUrl);
      assert.ok(statSync(fileUrl(`public${newUrl}`)).isFile(), newUrl);
      assert.ok(specialUrls.includes(newUrl), `${newUrl} is not a SPECIAL_CAKES imageUrl`);
      assert.equal(RETIRED_PICTURES.includes(newUrl), false, `${newUrl} is itself retired`);
    }
    // Each drawing maps to the photo of the cake it was drawn for.
    assert.deepEqual(Object.fromEntries(Object.entries(OLD_SVGS).map(([n, svg]) => [n, RETIRED_PICTURE_REPLACEMENTS[svg]])), PICTURES);
  });

  // Guards the order of the two start-up steps: the name match runs first, so the plum cake gets the plum photo;
  // if the path swap ran first it would get the yule log photo.
  test('SPIC-RET-E-08 a special showing the other cake\'s retired drawing gets its own photo (name step runs before the path swap)', () => {
    const db = openDb(makeSvgDb((d) => d.prepare('UPDATE cakes SET image_url = ? WHERE name = ?').run(OLD_SVGS[YULE_NAME], PLUM_NAME)));
    assert.deepEqual([urlOf(db, PLUM_NAME), urlOf(db, YULE_NAME)], [PICTURES[PLUM_NAME], PICTURES[YULE_NAME]]);
    db.close();
  });

  test('SPIC-RET-E-09 a hidden special on its SVG switches too and stays hidden', () => {
    const db = openDb(makeSvgDb((d) => d.prepare('UPDATE cakes SET available = 0 WHERE name = ?').run(YULE_NAME)));
    assert.deepEqual({ ...db.prepare('SELECT image_url, available FROM cakes WHERE name = ?').get(YULE_NAME) },
      { image_url: PICTURES[YULE_NAME], available: 0 });
    db.close();
  });

  test('SPIC-RET-E-10 idempotent: reopening changes nothing more, and an owner picture set in between survives', () => {
    const file = makeSvgDb();
    const first = openDb(file);
    const after = pictures(first);
    first.close();
    for (let i = 0; i < 2; i++) {
      const again = openDb(file);
      assert.deepEqual(pictures(again), after);
      again.close();
    }
    const owner = openDb(file);
    owner.prepare("UPDATE cakes SET image_url = '/images/my-plum.jpeg' WHERE name = ?").run(PLUM_NAME);
    owner.close();
    const last = openDb(file);
    assert.equal(urlOf(last, PLUM_NAME), '/images/my-plum.jpeg');
    assert.equal(last.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, STARTER_CAKES.length + SPECIAL_CAKES.length + STARTER_CUPCAKES.length + 1);
    last.close();
  });

  test('SPIC-RET-E-11 after the switch /api/menu lists all nine pictures and every special picture URL answers 200', async () => {
    const db = openDb(makeSvgDb());
    const app = createApp({ db, adminPassword: PASSWORD, now: () => NOW });
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const menu = await (await fetch(`${base}/api/menu`)).json();
      const urls = menu.specials.map((c) => c.image_url).filter(Boolean);
      assert.deepEqual(urls.sort(), Object.values(ALL_PICTURES).sort());
      for (const u of urls) assert.equal((await fetch(`${base}${u}`)).status, 200, u);
    } finally {
      await new Promise((r) => { server.closeAllConnections(); server.close(r); });
      db.close();
    }
  });
});
