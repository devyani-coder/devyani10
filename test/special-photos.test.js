// Photos for the seven specials that briefly had SVG drawings (test cycle 2026-12-09,
// docs/test-reports/2026-12-09-special-occasion-photos.md). Case IDs: SPH-*.
// The photos come from Wikimedia Commons (CC0 / public domain, sources in docs/image-credits.md); the drawings
// were deleted and their paths retired in RETIRED_PICTURE_REPLACEMENTS (src/db.js).
// Databases are ':memory:' or fresh files under the OS temp folder, never data/cakes.db.
// The specials page cases (SPH-PG-*) live in specials.test.js next to its fake DOM.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, RETIRED_PICTURES, RETIRED_PICTURE_REPLACEMENTS } from '../src/db.js';
import { createApp } from '../src/app.js';
import { STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES } from '../src/config.js';

const NOW = new Date(2026, 11, 9, 12, 0, 0);
// Expected from the change request, not read from config: cake name -> its new photo.
const PHOTOS = {
  'Midnight Sparkle Cake': '/images/midnight-sparkle-cake.jpeg',
  'Red Velvet Heart': '/images/red-velvet-heart.jpeg',
  'Strawberry Love Cake': '/images/strawberry-love-cake.jpeg',
  'Rose & Pistachio Cake': '/images/rose-pistachio-cake.jpeg',
  'Coffee Walnut Cake': '/images/coffee-walnut-cake.jpeg',
  'Pumpkin Spice Cake': '/images/pumpkin-spice-cake.jpeg',
  'Pecan Caramel Cake': '/images/pecan-caramel-cake.jpeg',
};
// Every special's retired drawing -> the photo that replaced it (the two Christmas ones were retired first).
const RETIRED = {
  '/images/christmas-plum-cake.svg': '/images/christmas-plum-cake.jpeg',
  '/images/chocolate-yule-log.svg': '/images/chocolate-yule-log.jpeg',
  ...Object.fromEntries(Object.values(PHOTOS).map((u) => [u.replace(/\.jpeg$/, '.svg'), u])),
};
const OWNER_PHOTOS = ['classic-chocolate.jpeg', 'vanilla-berry.jpeg', 'red-velvet.jpeg', 'lemon-drizzle.jpeg',
  'carrot-walnut.jpeg', 'salted-caramel.jpeg', 'christmas-plum-cake.jpeg', 'chocolate-yule-log.jpeg',
  // The starter cupcakes' photos, supplied by the owner on 2026-12-09.
  'vanilla-sprinkle-cupcakes.jpeg', 'chocolate-fudge-cupcakes.jpeg', 'red-velvet-cupcakes.jpeg', 'vegan-chocolate-cupcakes.jpeg'];
const WIDTH = 1024;
const HEIGHT = 768;
const MAX_BYTES = 250 * 1024;
const MIN_BYTES = 20 * 1024; // a real photo at 1024×768, not a placeholder
const fileUrl = (rel) => new URL(`../${rel}`, import.meta.url);
const readBytes = (url) => readFileSync(fileUrl(`public${url}`));
const nameOf = (url) => url.split('/').pop();

/**
 * Parses a JPEG's header up to the image data. Fails unless it starts with SOI (FF D8 FF) and ends with EOI (FF D9).
 * Returns width, height and the marker list (APPn, COM, DQT, SOF, DHT, ...) before start of scan.
 */
function jpegInfo(buf) {
  assert.ok(buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff, 'does not start with the JPEG SOI marker FF D8 FF');
  assert.deepEqual([buf[buf.length - 2], buf[buf.length - 1]], [0xff, 0xd9], 'does not end with the JPEG EOI marker FF D9');
  const markers = [];
  let size = null;
  let i = 2;
  for (; i + 4 <= buf.length;) {
    assert.equal(buf[i], 0xff, `no marker at offset ${i}`);
    const marker = buf.readUInt16BE(i);
    if (marker === 0xffda) break; // start of scan: image data follows
    const len = buf.readUInt16BE(i + 2);
    markers.push(marker);
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
      size = { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  assert.ok(i + 4 <= buf.length, 'no start of scan (FF DA): no image data');
  assert.ok(size, 'no SOF (size) marker');
  return { ...size, markers };
}
// Metadata blocks: APP1 (EXIF/XMP), APP2 (ICC/FlashPix), APP13 (Photoshop/IPTC), APP14 is Adobe colour info (allowed),
// COM (free-text comment). Only APP0 (JFIF) and APP14 are expected from a plain re-encode.
const METADATA_MARKERS = new Map([[0xffe1, 'APP1 EXIF/XMP'], [0xffe2, 'APP2'], [0xffed, 'APP13 IPTC'], [0xfffe, 'COM comment']]);
const metadataIn = (markers) => markers.filter((m) => METADATA_MARKERS.has(m) || (m >= 0xffe3 && m <= 0xffef && m !== 0xffee))
  .map((m) => METADATA_MARKERS.get(m) ?? `APP${m - 0xffe0}`);

/** File names (e.g. "foo.jpeg") from the list that docs/image-credits.md does not name in backticks. */
const missingCredits = (files, credits) => files.filter((f) => !credits.includes(`\`${f}\``));

// ---------------------------------------------------------------------------------------------
// The checks below are hand-written, so prove they reject what they claim to.
describe('SPH-CHK the JPEG and credit checkers themselves', () => {
  const good = readBytes(PHOTOS['Red Velvet Heart']);
  test('SPH-CHK-P-01 a real photo parses: 1024×768, APP0 first, no metadata', () => {
    const info = jpegInfo(good);
    assert.deepEqual([info.w, info.h, info.markers[0]], [WIDTH, HEIGHT, 0xffe0]);
    assert.deepEqual(metadataIn(info.markers), []);
  });
  for (const [why, bad] of [
    ['a PNG', Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')],
    ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['a truncated JPEG (no FF D9 at the end)', good.subarray(0, good.length - 100)],
    ['a JPEG with only its header (no image data)', Buffer.concat([good.subarray(0, 20), Buffer.from([0xff, 0xd9])])],
    ['an empty file', Buffer.alloc(0)],
  ]) {
    test(`SPH-CHK-N-02 rejects ${why}`, () => {
      assert.throws(() => jpegInfo(bad), assert.AssertionError);
    });
  }
  test('SPH-CHK-N-03 finds an EXIF block inserted after SOI', () => {
    const exif = Buffer.from([0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]); // "Exif\0\0"
    const withExif = Buffer.concat([good.subarray(0, 2), exif, good.subarray(2)]);
    assert.deepEqual(metadataIn(jpegInfo(withExif).markers), ['APP1 EXIF/XMP']);
  });
  test('SPH-CHK-N-04 the credits check reports a photo without a line, and is not fooled by a partial name', () => {
    assert.deepEqual(missingCredits(['a.jpeg', 'new-cake.jpeg'], '`a.jpeg` and `my-new-cake.jpeg` and new-cake.jpeg'), ['new-cake.jpeg']);
  });
});

// ---------------------------------------------------------------------------------------------
describe('SPH-CFG config and files', () => {
  test('SPH-CFG-P-01 the seven specials point at exactly their new JPEG photo', () => {
    const seven = SPECIAL_CAKES.filter((c) => PHOTOS[c.name]);
    assert.equal(seven.length, 7);
    assert.deepEqual(Object.fromEntries(seven.map((c) => [c.name, c.imageUrl])), PHOTOS);
  });

  test('SPH-CFG-P-02 every SPECIAL_CAKES imageUrl is a lowercase, hyphenated .jpeg under /images/ that exists as a file', () => {
    for (const c of SPECIAL_CAKES) {
      assert.match(c.imageUrl ?? '', /^\/images\/[a-z0-9]+(-[a-z0-9]+)*\.jpeg$/, c.name);
      assert.ok(statSync(fileUrl(`public${c.imageUrl}`)).isFile(), c.imageUrl);
    }
  });

  test('SPH-CFG-E-03 every special has a distinct picture: no two cakes (starter or special) share a path, even ignoring case, or the same bytes', () => {
    const urls = [...STARTER_CAKES, ...SPECIAL_CAKES].map((c) => c.imageUrl);
    assert.equal(urls.filter(Boolean).length, STARTER_CAKES.length + SPECIAL_CAKES.length);
    // Case-insensitive too: Windows (dev) treats Foo.jpeg and foo.jpeg as one file, Linux (Render) does not.
    assert.equal(new Set(urls.map((u) => u.toLowerCase())).size, urls.length);
    const contents = urls.map((u) => readBytes(u).toString('base64'));
    assert.equal(new Set(contents).size, urls.length);
  });

  test('SPH-CFG-E-04 public/images has no stray files: each is a cake or cupcake picture, the background pattern or the logo mark', () => {
    const files = readdirSync(fileUrl('public/images')).sort();
    const expected = [...STARTER_CAKES, ...SPECIAL_CAKES, ...STARTER_CUPCAKES].map((c) => nameOf(c.imageUrl)).concat('pattern.svg', 'logo-mark.png').sort();
    assert.deepEqual(files, expected);
  });

  test('SPH-CFG-N-05 none of the seven deleted drawings is back on disk', () => {
    for (const url of Object.values(PHOTOS)) {
      const svg = url.replace(/\.jpeg$/, '.svg');
      assert.equal(existsSync(fileUrl(`public${svg}`)), false, `${svg} is back on disk`);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('SPH-FILE each new photo', () => {
  for (const [name, url] of Object.entries(PHOTOS)) {
    const label = `${url} (${name})`;

    test(`SPH-FILE-P-01 ${label} is a real JPEG: starts FF D8 FF, ends FF D9, has a size marker and image data`, () => {
      const { w, h } = jpegInfo(readBytes(url));
      assert.ok(w > 0 && h > 0);
    });

    test(`SPH-FILE-B-02 ${label} is exactly ${WIDTH}×${HEIGHT} (4:3, the card box shape)`, () => {
      const { w, h } = jpegInfo(readBytes(url));
      assert.deepEqual([w, h], [WIDTH, HEIGHT]);
      assert.equal(w * 3, h * 4);
    });

    test(`SPH-FILE-N-03 ${label} has no EXIF/XMP (APP1) or other metadata block (APP2, APP13 IPTC, comment)`, () => {
      // EXIF could carry GPS, camera owner or an Orientation tag that turns the photo in the browser.
      assert.deepEqual(metadataIn(jpegInfo(readBytes(url)).markers), []);
      assert.equal(readBytes(url).includes(Buffer.from('Exif\0')), false, '"Exif" header found');
      assert.equal(readBytes(url).includes(Buffer.from('http://ns.adobe.com/xap/')), false, 'XMP packet found');
    });

    test(`SPH-FILE-B-04 ${label} is ${MIN_BYTES}–${MAX_BYTES} bytes (a real photo, but light enough for a phone)`, () => {
      const bytes = statSync(fileUrl(`public${url}`)).size;
      assert.ok(bytes >= MIN_BYTES && bytes <= MAX_BYTES, `${bytes} bytes`);
    });
  }
});

// ---------------------------------------------------------------------------------------------
describe('SPH-HTTP serving the photos', () => {
  let server;
  let base;
  afterEach(async () => {
    if (server) await new Promise((r) => { server.closeAllConnections(); server.close(r); });
    server = undefined;
  });
  async function start() {
    const app = createApp({ db: openDb(':memory:'), adminPassword: 'test-secret', now: () => NOW });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  }

  test('SPH-HTTP-P-01 every SPECIAL_CAKES imageUrl: 200 image/jpeg, byte for byte, with the anti-framing headers', async () => {
    await start();
    for (const { imageUrl } of SPECIAL_CAKES) {
      const res = await fetch(`${base}${imageUrl}`);
      assert.equal(res.status, 200, imageUrl);
      assert.equal(res.headers.get('content-type'), 'image/jpeg', imageUrl);
      assert.equal(res.headers.get('x-frame-options'), 'DENY', imageUrl);
      assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/, imageUrl);
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), readBytes(imageUrl), imageUrl);
    }
  });

  test('SPH-HTTP-N-02 near misses (.jpg, .jpeg.svg, folder traversal, encoded slash) are 404 with the anti-framing headers', async () => {
    await start();
    for (const path of ['/images/red-velvet-heart.jpg', '/images/red-velvet-heart.jpeg.svg', '/images/red-velvet-heart.jpegx',
      '/images/..%2f..%2fdocs%2fimage-credits.md', '/images/%2e%2e/%2e%2e/src/db.js', '/images/../../docs/image-credits.md']) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 404, path);
      assert.equal(res.headers.get('x-frame-options'), 'DENY', path);
      assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/, path);
    }
  });

  test('SPH-HTTP-N-03 docs/image-credits.md is not served (only public/ is)', async () => {
    await start();
    for (const path of ['/docs/image-credits.md', '/image-credits.md']) assert.equal((await fetch(`${base}${path}`)).status, 404, path);
  });

  test('SPH-HTTP-P-04 /api/menu lists all nine specials with their photo', async () => {
    await start();
    const menu = await (await fetch(`${base}/api/menu`)).json();
    assert.deepEqual(menu.specials.map((c) => [c.name, c.image_url]), SPECIAL_CAKES.map((c) => [c.name, c.imageUrl]));
    for (const [name, url] of Object.entries(PHOTOS)) assert.equal(menu.specials.find((c) => c.name === name).image_url, url);
  });
});

// ---------------------------------------------------------------------------------------------
describe('SPH-RET retired drawings (RETIRED_PICTURE_REPLACEMENTS)', () => {
  test('SPH-RET-CFG-01 exactly nine keys, all lowercase .svg paths under /images/ that are not on disk', () => {
    assert.deepEqual(Object.keys(RETIRED_PICTURE_REPLACEMENTS).sort(), Object.keys(RETIRED).sort());
    assert.deepEqual(RETIRED_PICTURES, Object.keys(RETIRED_PICTURE_REPLACEMENTS));
    for (const k of RETIRED_PICTURES) {
      assert.match(k, /^\/images\/[a-z0-9-]+\.svg$/, k);
      assert.equal(existsSync(fileUrl(`public${k}`)), false, `${k} exists`);
    }
  });

  test('SPH-RET-CFG-02 every value is an existing SPECIAL_CAKES imageUrl, and no two keys share a value', () => {
    const specialUrls = SPECIAL_CAKES.map((c) => c.imageUrl);
    const values = Object.values(RETIRED_PICTURE_REPLACEMENTS);
    for (const v of values) {
      assert.ok(specialUrls.includes(v), `${v} is not a SPECIAL_CAKES imageUrl`);
      assert.ok(statSync(fileUrl(`public${v}`)).isFile(), v);
    }
    assert.equal(new Set(values).size, values.length);
  });

  test('SPH-RET-CFG-03 keys and values never overlap (ignoring case), so no photo is ever "retired" into another', () => {
    const keys = new Set(RETIRED_PICTURES.map((k) => k.toLowerCase()));
    assert.deepEqual(Object.values(RETIRED_PICTURE_REPLACEMENTS).filter((v) => keys.has(v.toLowerCase())), []);
    const current = [...STARTER_CAKES, ...SPECIAL_CAKES].map((c) => c.imageUrl.toLowerCase());
    assert.deepEqual(current.filter((u) => keys.has(u)), []);
  });

  test('SPH-RET-CFG-04 each drawing maps to the photo of the cake it was drawn for (same file name, .svg -> .jpeg)', () => {
    assert.deepEqual({ ...RETIRED_PICTURE_REPLACEMENTS }, RETIRED);
    for (const c of SPECIAL_CAKES) {
      assert.equal(RETIRED_PICTURE_REPLACEMENTS[c.imageUrl.replace(/\.jpeg$/, '.svg')], c.imageUrl, c.name);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('SPH-DB older databases on a retired drawing switch to the photo (temp files)', () => {
  const dirs = [];
  afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });
  /** A database file made by openDb, then changed (e.g. specials put back on their drawings) and closed. */
  function dbFile(change) {
    const dir = mkdtempSync(join(tmpdir(), 'cake-sph-test-'));
    dirs.push(dir);
    const file = join(dir, 'cakes.db');
    const db = openDb(file);
    change(db);
    db.close();
    return file;
  }
  const onDrawings = (d) => {
    const set = d.prepare('UPDATE cakes SET image_url = ? WHERE name = ? AND occasion IS NOT NULL');
    for (const c of SPECIAL_CAKES) set.run(c.imageUrl.replace(/\.jpeg$/, '.svg'), c.name);
  };
  const specials = (db) => Object.fromEntries(
    db.prepare('SELECT name, image_url FROM cakes WHERE occasion IS NOT NULL ORDER BY id').all().map((r) => [r.name, r.image_url]));
  const expectedAll = () => Object.fromEntries(SPECIAL_CAKES.map((c) => [c.name, c.imageUrl]));
  const allCols = 'id, name, description, flavour, base_price_cents, recipe, available, occasion';

  for (const [svg, jpeg] of Object.entries(RETIRED)) {
    const cake = SPECIAL_CAKES.find((c) => c.imageUrl === jpeg);
    test(`SPH-DB-P-01 ${cake.name} on ${svg} gets ${jpeg}; the other specials keep theirs`, () => {
      const db = openDb(dbFile((d) => d.prepare('UPDATE cakes SET image_url = ? WHERE name = ? AND occasion IS NOT NULL').run(svg, cake.name)));
      assert.deepEqual(specials(db), expectedAll());
      db.close();
    });

    test(`SPH-DB-E-02 ${cake.name} renamed while on ${svg} still gets ${jpeg} (by path); no new copy is inserted`, () => {
      const db = openDb(dbFile((d) => d.prepare("UPDATE cakes SET name = 'Renamed special', image_url = ? WHERE name = ? AND occasion IS NOT NULL")
        .run(svg, cake.name)));
      const s = specials(db);
      assert.equal(s['Renamed special'], jpeg);
      assert.equal(Object.hasOwn(s, cake.name), false, 'a new copy was inserted');
      db.close();
    });
  }

  test('SPH-DB-P-03 a database like the dev one (all nine on drawings) gets all nine photos; nothing else changes; reopening is a no-op', () => {
    const file = dbFile((d) => {
      onDrawings(d);
      d.prepare(`INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents)
                 VALUES ('ref-old', (SELECT id FROM cakes WHERE name = 'Red Velvet Heart'), '6in', '2027-02-14', 'pickup', 'Asha', 'a@b.c', '9876543210', 115000)`).run();
    });
    const raw = new DatabaseSync(file);
    const before = raw.prepare(`SELECT ${allCols} FROM cakes ORDER BY id`).all();
    const regular = raw.prepare('SELECT name, image_url FROM cakes WHERE occasion IS NULL ORDER BY id').all();
    raw.close();

    const db = openDb(file);
    assert.deepEqual(specials(db), expectedAll());
    assert.deepEqual(db.prepare(`SELECT ${allCols} FROM cakes ORDER BY id`).all(), before);
    assert.deepEqual(db.prepare('SELECT name, image_url FROM cakes WHERE occasion IS NULL ORDER BY id').all(), regular);
    assert.deepEqual({ ...db.prepare('SELECT ref, total_cents FROM orders').get() }, { ref: 'ref-old', total_cents: 115000 });
    const after = db.prepare('SELECT * FROM cakes ORDER BY id').all();
    db.close();
    const again = openDb(file);
    assert.deepEqual(again.prepare('SELECT * FROM cakes ORDER BY id').all(), after);
    again.close();
  });

  test('SPH-DB-N-04 an owner picture on a special is kept; a renamed special with no picture stays empty (emoji)', () => {
    const file = dbFile((d) => {
      onDrawings(d);
      d.prepare("UPDATE cakes SET image_url = '/images/my-pumpkin.jpeg' WHERE name = 'Pumpkin Spice Cake'").run();
      d.prepare("UPDATE cakes SET name = 'Heart Cake', image_url = NULL WHERE name = 'Red Velvet Heart'").run();
    });
    const db = openDb(file);
    const s = specials(db);
    assert.equal(s['Pumpkin Spice Cake'], '/images/my-pumpkin.jpeg');
    assert.equal(s['Heart Cake'], null);
    assert.equal(s['Coffee Walnut Cake'], PHOTOS['Coffee Walnut Cake']);
    db.close();
  });

  test('SPH-DB-N-05 a regular cake (no occasion) on one of the new retired paths, even named like a special, is untouched', () => {
    const svg = '/images/coffee-walnut-cake.svg';
    const db = openDb(dbFile((d) => {
      d.prepare("UPDATE cakes SET image_url = ? WHERE name = 'Red Velvet'").run('/images/red-velvet-heart.svg');
      d.prepare("INSERT INTO cakes (name, description, flavour, base_price_cents, image_url) VALUES ('Coffee Walnut Cake', 'Owner cake.', 'Coffee', 99900, ?)").run(svg);
    }));
    const regular = (name) => db.prepare('SELECT image_url FROM cakes WHERE name = ? AND occasion IS NULL').get(name).image_url;
    assert.equal(regular('Red Velvet'), '/images/red-velvet-heart.svg');
    assert.equal(regular('Coffee Walnut Cake'), svg);
    assert.equal(specials(db)['Coffee Walnut Cake'], PHOTOS['Coffee Walnut Cake']);
    db.close();
  });

  test('SPH-DB-B-06 only the exact retired path counts: upper case or a query string on a drawing path is left alone', () => {
    for (const odd of ['/images/Red-Velvet-Heart.svg', '/images/red-velvet-heart.svg?v=1', '/images/red-velvet-heart.SVG']) {
      const db = openDb(dbFile((d) => d.prepare("UPDATE cakes SET name = 'Heart Cake', image_url = ? WHERE name = 'Red Velvet Heart'").run(odd)));
      assert.equal(specials(db)['Heart Cake'], odd, odd);
      db.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('SPH-REF nothing points at a retired drawing', () => {
  test('SPH-REF-N-01 no file in public/, views/ or src/ (apart from the retirement map in src/db.js) names a retired SVG', () => {
    const names = RETIRED_PICTURES.map(nameOf);
    const hits = [];
    const walk = (rel) => {
      for (const e of readdirSync(fileUrl(rel), { withFileTypes: true })) {
        const child = `${rel}/${e.name}`;
        if (e.isDirectory()) walk(child);
        else if (child !== 'src/db.js' && /\.(html|js|css|svg|json|txt|webmanifest)$/i.test(e.name)) {
          const text = readFileSync(fileUrl(child), 'utf8');
          for (const n of names) if (text.includes(n)) hits.push(`${child}: ${n}`);
        }
      }
    };
    for (const dir of ['public', 'views', 'src']) walk(dir);
    assert.deepEqual(hits, []);
  });
});

// ---------------------------------------------------------------------------------------------
describe('SPH-CRED docs/image-credits.md', () => {
  const credits = readFileSync(fileUrl('docs/image-credits.md'), 'utf8');
  const jpegs = readdirSync(fileUrl('public/images')).filter((f) => f.toLowerCase().endsWith('.jpeg') || f.toLowerCase().endsWith('.jpg'));
  /** The credits table row for a file, split into cells (or undefined). */
  const rowFor = (file) => credits.split(/\r?\n/).find((l) => l.startsWith(`| \`${file}\``))?.split('|').slice(1, -1).map((c) => c.trim());

  test('SPH-CRED-P-01 every photo in public/images (special-occasion photos included) is named in the credits', () => {
    assert.deepEqual(missingCredits(jpegs, credits), []);
    assert.deepEqual(missingCredits(SPECIAL_CAKES.map((c) => nameOf(c.imageUrl)), credits), []);
  });

  test('SPH-CRED-P-02 every photo not supplied by the owner has a table row: cake name, a Wikimedia Commons or Flickr link, an author, CC0 or Public domain', () => {
    // The owner photos (cupcakes included) are all named on the "Supplied by the owner" line instead of the table.
    const ownerLine = credits.split(/\r?\n/).find((l) => l.startsWith('Supplied by the owner')) ?? '';
    for (const f of OWNER_PHOTOS) assert.ok(ownerLine.includes(`\`${f}\``), `${f} is not on the owner line`);
    for (const f of OWNER_PHOTOS) assert.equal(rowFor(f), undefined, `${f} is an owner photo but has a Commons/Flickr row`);
    const others = jpegs.filter((f) => !OWNER_PHOTOS.includes(f));
    assert.deepEqual(others.sort(), Object.values(PHOTOS).map(nameOf).sort());
    for (const f of others) {
      const row = rowFor(f);
      assert.ok(row, `${f} has no table row`);
      const [, cake, source, author, licence] = row;
      assert.equal(SPECIAL_CAKES.find((c) => nameOf(c.imageUrl) === f).name, cake, f);
      // A link to the original: a Commons file page or a Flickr photo page (a note may follow the link).
      assert.match(source, /\]\(https:\/\/(commons\.wikimedia\.org\/wiki\/File:|www\.flickr\.com\/photos\/)[^)\s]+\)/, f);
      assert.ok(author.length > 0, `${f}: no author`);
      assert.match(licence, /^(CC0|Public domain)$/, `${f}: licence "${licence}" is not CC0 or public domain`);
    }
  });

  test('SPH-CRED-N-03 the credits name no picture that is missing from public/images (no stale lines)', () => {
    const named = [...credits.matchAll(/`([a-z0-9-]+\.(?:jpeg|jpg|svg|png))`/gi)].map((m) => m[1]);
    const onDisk = new Set(readdirSync(fileUrl('public/images')));
    assert.deepEqual(named.filter((n) => !onDisk.has(n)), []);
  });

  test('SPH-CRED-E-04 each photo has exactly one table row (no duplicates to drift apart)', () => {
    for (const f of Object.values(PHOTOS).map(nameOf)) {
      assert.equal(credits.split(/\r?\n/).filter((l) => l.startsWith(`| \`${f}\``)).length, 1, f);
    }
  });
});

// SPH-REG-01: the Pumpkin Spice photo was replaced on 9 Dec 2026 because the earlier one showed pecans
// and pumpkin seeds that the cake's description doesn't mention. Guard against the old file coming back.
describe('SPH-REG pumpkin spice photo', () => {
  test('SPH-REG-01 pumpkin-spice-cake.jpeg is not the earlier photo with nuts and seeds', async () => {
    const { createHash } = await import('node:crypto');
    const current = createHash('sha256').update(readFileSync(fileUrl('public/images/pumpkin-spice-cake.jpeg'))).digest('hex');
    const OLD_PHOTO_SHA256 = 'fad08fa9ace3c6f142440fbb49108fa0296b75d5c4132b6bb9e741dbd15002da';
    assert.notEqual(current, OLD_PHOTO_SHA256);
  });
});
