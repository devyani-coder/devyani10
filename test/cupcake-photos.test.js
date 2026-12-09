// The owner's photos for the four starter cupcakes (test cycle 2026-12-09, update to
// docs/test-reports/2026-12-09-cupcakes-design.md). Case IDs: CPH-*.
// Files: public/images/<name>-cupcakes.jpeg, cropped to 4:3 at 640×480 without EXIF.
// Config: STARTER_CUPCAKES[].imageUrl. Startup fill in src/db.js: a starter cupcake (matched by exact name,
// category 'cupcake') whose image_url is NULL gets its photo; any set picture is left alone.
// In-memory or temporary databases only; the server listens on 127.0.0.1 with a random port.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { STARTER_CUPCAKES } from '../src/config.js';

const WIDTH = 640;
const HEIGHT = 480;
const MAX_BYTES = 100 * 1024;
const MIN_BYTES = 10 * 1024; // a real photo, not a placeholder
const fileUrl = (rel) => new URL(`../${rel}`, import.meta.url);
const bytesOf = (url) => readFileSync(fileUrl(`public${url}`));

/** Walks the JPEG segments up to the image data: size from the SOF marker, and the APPn markers seen. */
function jpegInfo(buf) {
  assert.equal(buf.readUInt16BE(0), 0xffd8, 'no JPEG start marker');
  const app = [];
  for (let i = 2; i < buf.length;) {
    const marker = buf.readUInt16BE(i);
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xffe0 && marker <= 0xffef) app.push({ marker, id: buf.subarray(i + 4, i + 4 + 5).toString('latin1') });
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), app };
    }
    i += 2 + len;
  }
  throw new Error('no SOF marker');
}

// ---------------------------------------------------------------------------------------------
describe('CPH-FILE the four cupcake photos', () => {
  test('CPH-CFG-P-01 every starter cupcake points at /images/<lowercase-hyphenated>.jpeg, all different', () => {
    assert.deepEqual(STARTER_CUPCAKES.map((c) => c.imageUrl), [
      '/images/vanilla-sprinkle-cupcakes.jpeg', '/images/chocolate-fudge-cupcakes.jpeg',
      '/images/red-velvet-cupcakes.jpeg', '/images/vegan-chocolate-cupcakes.jpeg',
    ]);
    const contents = STARTER_CUPCAKES.map((c) => bytesOf(c.imageUrl).toString('base64'));
    assert.equal(new Set(contents).size, STARTER_CUPCAKES.length, 'two cupcakes share the same photo');
  });

  for (const c of STARTER_CUPCAKES) {
    test(`CPH-FILE-P-02 ${c.imageUrl} is a complete JPEG of exactly ${WIDTH}×${HEIGHT} (4:3)`, () => {
      const buf = bytesOf(c.imageUrl);
      assert.equal(buf.readUInt16BE(buf.length - 2), 0xffd9, 'no JPEG end marker (truncated file?)');
      const { w, h } = jpegInfo(buf);
      assert.deepEqual([w, h], [WIDTH, HEIGHT]);
    });

    test(`CPH-FILE-B-03 ${c.imageUrl} is between ${MIN_BYTES / 1024} KB and ${MAX_BYTES / 1024} KB`, () => {
      const size = bytesOf(c.imageUrl).length;
      assert.ok(size > MIN_BYTES && size < MAX_BYTES, `${size} bytes`);
    });

    test(`CPH-FILE-N-04 ${c.imageUrl} has no EXIF block (no camera, place or date data shared)`, () => {
      const buf = bytesOf(c.imageUrl);
      const { app } = jpegInfo(buf);
      assert.deepEqual(app.filter((a) => a.marker === 0xffe1), [], 'APP1 (EXIF/XMP) segment present');
      assert.equal(buf.includes(Buffer.from('Exif\0', 'latin1')), false);
    });
  }

  test('CPH-FILE-E-05 the owner originals in the project root are not served: only the cropped copies are in public/images', () => {
    const files = readdirSync(fileUrl('public/images'));
    for (const f of files) assert.match(f, /^[a-z0-9]+(-[a-z0-9]+)*\.(jpeg|svg|png)$/, `unexpected file name ${f}`);
  });
});

// ---------------------------------------------------------------------------------------------
describe('CPH-HTTP serving the photos', () => {
  let srv;
  afterEach(async () => {
    await srv?.close();
    srv = null;
  });
  async function start(db = openDb(':memory:')) {
    const app = createApp({ db, adminPassword: 'test-pass', now: () => new Date('2026-12-09T10:00:00') });
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const close = () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); db.close(); });
    srv = { base: `http://127.0.0.1:${server.address().port}`, close };
    return srv;
  }

  for (const c of STARTER_CUPCAKES) {
    test(`CPH-HTTP-P-01 ${c.imageUrl} is served as image/jpeg, byte for byte, with the anti-framing headers`, async () => {
      const { base } = await start();
      const res = await fetch(`${base}${c.imageUrl}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'image/jpeg');
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
      assert.ok(Buffer.from(await res.arrayBuffer()).equals(bytesOf(c.imageUrl)));
    });
  }

  test('CPH-HTTP-P-02 GET /api/menu gives each cupcake its photo URL', async () => {
    const { base } = await start();
    const { cupcakes } = await (await fetch(`${base}/api/menu`)).json();
    assert.deepEqual(cupcakes.map((c) => [c.name, c.image_url]), STARTER_CUPCAKES.map((c) => [c.name, c.imageUrl]));
  });

  test('CPH-HTTP-N-03 the owner original file names (spaces, capitals) are not served from /images', async () => {
    const { base } = await start();
    for (const name of ['Red%20Velvet%20Cupcakes.jpeg', 'vanilla%20spirnke%20cupcake.jpeg']) {
      const res = await fetch(`${base}/images/${name}`);
      assert.equal(res.status, 404, name);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('CPH-DB startup fill on an existing database', () => {
  const dirs = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
  });
  /** A database file made by the current code, then changed with `change` the way an older one would look. */
  function existingDb(change) {
    const dir = mkdtempSync(join(tmpdir(), 'cake-cupcake-photo-test-'));
    dirs.push(dir);
    const file = join(dir, 'cakes.db');
    openDb(file).close();
    const raw = new DatabaseSync(file);
    raw.exec("UPDATE cakes SET image_url = NULL WHERE category = 'cupcake'"); // as made before the photos existed
    change?.(raw);
    raw.close();
    return file;
  }
  const photos = (db) => db.prepare("SELECT name, category, image_url FROM cakes WHERE category != 'cake' OR name LIKE '%Cupcake%' ORDER BY id")
    .all().map((r) => [r.name, r.category, r.image_url]);

  test('CPH-DB-P-01 cupcakes with no picture (NULL) get their photo on the next start; nothing else changes', () => {
    const file = existingDb();
    const raw = new DatabaseSync(file);
    const othersBefore = raw.prepare("SELECT id, image_url FROM cakes WHERE category != 'cupcake' ORDER BY id").all().map((r) => ({ ...r }));
    const count = raw.prepare('SELECT COUNT(*) AS n FROM cakes').get().n;
    raw.close();
    const db = openDb(file);
    assert.deepEqual(photos(db), [
      ...STARTER_CUPCAKES.map((c) => [c.name, 'cupcake', c.imageUrl]),
      ['Design your own cake', 'custom', null],
    ]);
    assert.deepEqual(db.prepare("SELECT id, image_url FROM cakes WHERE category != 'cupcake' ORDER BY id").all().map((r) => ({ ...r })), othersBefore);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, count); // no cupcake added twice
    db.close();
  });

  test('CPH-DB-E-02 a picture the owner set on a cupcake is never replaced, also after several restarts', () => {
    const own = '/images/my-own-red-velvet-cupcakes.jpeg';
    const file = existingDb((raw) => raw.prepare("UPDATE cakes SET image_url = ? WHERE name = 'Red Velvet Cupcakes'").run(own));
    for (let i = 0; i < 3; i++) openDb(file).close();
    const db = openDb(file);
    const byName = Object.fromEntries(photos(db).map(([n, , u]) => [n, u]));
    assert.equal(byName['Red Velvet Cupcakes'], own);
    assert.equal(byName['Vanilla Sprinkle Cupcakes'], STARTER_CUPCAKES[0].imageUrl);
    db.close();
  });

  test('CPH-DB-E-03 a non-cupcake with a starter cupcake name (category cake) and the design item keep NULL', () => {
    const file = existingDb((raw) => raw.exec("UPDATE cakes SET category = 'cake' WHERE name = 'Chocolate Fudge Cupcakes'"));
    const db = openDb(file);
    const row = db.prepare("SELECT category, image_url FROM cakes WHERE name = 'Chocolate Fudge Cupcakes'").get();
    assert.deepEqual({ ...row }, { category: 'cake', image_url: null });
    assert.equal(db.prepare("SELECT image_url FROM cakes WHERE category = 'custom'").get().image_url, null);
    db.close();
  });

  test('CPH-DB-E-04 a renamed cupcake (also a change of case only) keeps NULL and the starter is not added again', () => {
    const file = existingDb((raw) => {
      raw.exec("UPDATE cakes SET name = 'Sprinkle Party Cupcakes' WHERE name = 'Vanilla Sprinkle Cupcakes'");
      raw.exec("UPDATE cakes SET name = 'vegan chocolate cupcakes' WHERE name = 'Vegan Chocolate Cupcakes'");
    });
    const db = openDb(file);
    const byName = Object.fromEntries(photos(db).map(([n, , u]) => [n, u]));
    assert.equal(byName['Sprinkle Party Cupcakes'], null);
    assert.equal(byName['vegan chocolate cupcakes'], null);
    assert.equal('Vanilla Sprinkle Cupcakes' in byName, false);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cakes WHERE category = 'cupcake'").get().n, STARTER_CUPCAKES.length);
    db.close();
  });

  test('CPH-DB-B-05 an empty-string picture is not NULL, so it is left alone (the menu then shows the 🧁 placeholder)', () => {
    const file = existingDb((raw) => raw.exec("UPDATE cakes SET image_url = '' WHERE name = 'Red Velvet Cupcakes'"));
    const db = openDb(file);
    assert.equal(db.prepare("SELECT image_url FROM cakes WHERE name = 'Red Velvet Cupcakes'").get().image_url, '');
    db.close();
  });
});

// ---------------------------------------------------------------------------------------------
describe('CPH-BAN design banner button', () => {
  test('CPH-BAN-P-01 the menu banner button says "Customise your cake" and the old "Start designing" is gone everywhere', () => {
    const menu = readFileSync(fileUrl('public/index.html'), 'utf8');
    assert.match(menu, /el\('a', \{ class: 'button banner-button', href: `\/order\.html\?cake=\$\{c\.id\}`, text: 'Customise your cake' \}\)/);
    // Both menu banner buttons share one class, so they are the same size (owner's request, 9 Dec 2026).
    assert.match(menu, /el\('a', \{ class: 'button banner-button', href: `\/specials\.html#\$\{next\.key\}`, text: 'See special occasions' \}\)/);
    assert.match(readFileSync(fileUrl('public/styles.css'), 'utf8'), /\.banner-button \{ min-width: \d+px; flex: none; \}/);
    const hits = [];
    const walk = (dir) => {
      for (const e of readdirSync(fileUrl(dir), { withFileTypes: true })) {
        const child = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(child);
        else if (/\.(html|js|css)$/.test(e.name) && readFileSync(fileUrl(child), 'utf8').includes('Start designing')) hits.push(child);
      }
    };
    for (const dir of ['public', 'views', 'src']) walk(dir);
    assert.deepEqual(hits, []);
  });
});
