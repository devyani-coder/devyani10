// Tests for cake photos and short recipes (test cycle 2026-12-04, section 7 of the report).
// Case IDs (REC-*, MIG-*, SEED-*, IMG-*, MENU-*, KUI-*) match docs/test-reports/2026-12-04-cake-shop.md.
// Every test uses openDb(':memory:') or a fresh file under the OS temp folder, never data/cakes.db.
// Invisible characters are built with String.fromCharCode so none are hidden in this file.
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { validateCake, CAKE_LIMITS } from '../src/cakes.js';
import { STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES, CUSTOM_CAKE } from '../src/config.js';
import { moneyFormatter, el, allergenLine } from '../public/js/common.js';

const PASSWORD = 'test-secret';
const NOW = new Date(2026, 11, 4, 12, 0, 0);
const ADMIN_AUTH = { authorization: `Basic ${Buffer.from(`owner:${PASSWORD}`).toString('base64')}` };
const JSON_HEADERS = { 'content-type': 'application/json' };
const MSG_RECIPE_TOO_LONG = `Recipe can be at most ${CAKE_LIMITS.recipeMax} characters.`;
const MAX = CAKE_LIMITS.recipeMax;

const ch = (code) => String.fromCharCode(code);
const ZWSP = ch(0x200b);
const BOM = ch(0xfeff);
const SOFT_HYPHEN = ch(0x00ad);
const ZWNJ = ch(0x200c);
const ZWJ = ch(0x200d);
const RLM = ch(0x200f);
const NBSP = ch(0x00a0);

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const validInput = (overrides = {}) => ({
  name: 'Mango Delight',
  description: 'Mango sponge with fresh mango cream.',
  flavour: 'Mango',
  basePriceCents: 87500,
  available: true,
  ...overrides,
});
const recipeOf = (recipe) => validateCake(validInput({ recipe }));

/** Pulls `function name(...) { ... }` out of a page and returns it as a callable (same helper as pages.test.js). */
function extractFunction(source, name) {
  let start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `function ${name} not found`);
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) {
      return new Function(`${source.slice(start, i + 1)}; return ${name};`)();
    }
  }
  throw new Error(`unbalanced braces in ${name}`);
}

async function startServer(db = openDb(':memory:')) {
  const app = createApp({ db, adminPassword: PASSWORD, now: () => NOW });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
  return { db, port, base: `http://127.0.0.1:${port}`, close };
}

function rawGet(port, path) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
      })
      .on('error', reject);
  });
}

const send = (base, method, path, body, headers = ADMIN_AUTH) =>
  fetch(`${base}${path}`, { method, headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify(body) });

// ---------------------------------------------------------------------------------------------
// validateCake: the recipe field
// ---------------------------------------------------------------------------------------------
describe('REC-P validateCake accepts recipes', () => {
  test('REC-P-01 a multi-line recipe is kept exactly, line breaks included', () => {
    const recipe = ['Ingredients: 2 mangoes, 200 g flour.', '1. Mix.', '2. Bake at 180°C for 30–35 minutes.'].join('\n');
    assert.deepEqual(recipeOf(recipe), {
      cake: { ...validInput(), recipe, name: 'Mango Delight', category: 'cake', vegan: false }, // category/vegan default since 2026-12-09
    });
  });

  test('REC-P-02 a missing recipe is saved as an empty string, with no error', () => {
    const result = validateCake(validInput());
    assert.equal(result.errors, undefined);
    assert.equal(result.cake.recipe, '');
  });

  test('REC-P-03 every starter recipe passes validation unchanged and fits the limit', () => {
    for (const c of STARTER_CAKES) {
      const { cake, errors } = recipeOf(c.recipe);
      assert.equal(errors, undefined, c.name);
      assert.equal(cake.recipe, c.recipe, c.name);
      assert.ok(c.recipe.length <= MAX, `${c.name}: ${c.recipe.length} characters`);
    }
  });

  test('REC-P-04 recipe is optional: errors in other fields do not add a recipe error', () => {
    const { errors } = validateCake(validInput({ name: '', recipe: undefined }));
    assert.deepEqual(errors, { name: 'Please enter a name.' });
  });
});

describe('REC-N validateCake rejects bad recipes', () => {
  test('REC-N-01 a recipe that is too long gets the recipe message', () => {
    assert.deepEqual(recipeOf('a'.repeat(MAX + 1)), { errors: { recipe: MSG_RECIPE_TOO_LONG } });
  });

  test('REC-N-02 a too-long recipe is reported together with every other invalid field', () => {
    const { errors } = validateCake({ recipe: 'x'.repeat(MAX + 50) });
    assert.deepEqual(Object.keys(errors).sort(), ['available', 'basePriceCents', 'description', 'flavour', 'name', 'recipe']);
    assert.equal(errors.recipe, MSG_RECIPE_TOO_LONG);
  });

  // Recipe is optional, so a value that isn't text is treated like a missing recipe (same as
  // the other text fields treat non-text as empty). It must never be saved as "[object Object]" etc.
  for (const [label, value] of [
    ['a number', 123],
    ['true', true],
    ['false', false],
    ['null', null],
    ['an array of lines', ['1. Mix', '2. Bake']],
    ['an object', { text: '1. Mix' }],
  ]) {
    test(`REC-N-03 ${label} is saved as an empty recipe`, () => {
      const result = recipeOf(value);
      assert.equal(result.errors, undefined);
      assert.equal(result.cake.recipe, '');
    });
  }
});

describe('REC-B recipe length limits', () => {
  test(`REC-B-01 exactly ${MAX} characters is accepted and saved in full`, () => {
    const recipe = 'r'.repeat(MAX);
    assert.equal(recipeOf(recipe).cake.recipe, recipe);
  });

  test(`REC-B-02 ${MAX + 1} characters is rejected`, () => {
    assert.deepEqual(recipeOf('r'.repeat(MAX + 1)).errors, { recipe: MSG_RECIPE_TOO_LONG });
  });

  test('REC-B-03 an empty string is saved as an empty recipe', () => {
    assert.equal(recipeOf('').cake.recipe, '');
  });

  test(`REC-B-04 ${MAX} characters with spaces and line breaks around them is accepted (trimmed first)`, () => {
    const recipe = 'r'.repeat(MAX);
    assert.equal(recipeOf(`  \n\t${recipe}\n  `).cake.recipe, recipe);
  });

  test(`REC-B-05 Windows line endings count as one character: ${MAX} after converting is accepted`, () => {
    const half = MAX / 2;
    const typed = `${'a'.repeat(half)}\r\n${'b'.repeat(half - 1)}`; // MAX + 1 as typed, MAX after \r\n -> \n
    assert.equal(typed.length, MAX + 1);
    assert.equal(recipeOf(typed).cake.recipe, `${'a'.repeat(half)}\n${'b'.repeat(half - 1)}`);
  });

  test(`REC-B-06 ${MAX + 1} characters after converting Windows line endings is rejected`, () => {
    const typed = `${'a'.repeat(MAX / 2)}\r\n${'b'.repeat(MAX / 2)}`;
    assert.deepEqual(recipeOf(typed).errors, { recipe: MSG_RECIPE_TOO_LONG });
  });

  test(`REC-B-07 removed invisible characters do not count: ${MAX} visible + zero-width/BOM/soft hyphen is accepted`, () => {
    const recipe = 'r'.repeat(MAX);
    const typed = `${BOM}${recipe.slice(0, 100)}${ZWSP}${recipe.slice(100)}${SOFT_HYPHEN}`;
    assert.equal(recipeOf(typed).cake.recipe, recipe);
  });

  test(`REC-B-08 an emoji counts as 2 (same as the browser's maxLength): ${MAX - 2} + emoji ok, ${MAX - 1} + emoji too long`, () => {
    const cake = String.fromCodePoint(0x1f382);
    assert.equal(recipeOf('a'.repeat(MAX - 2) + cake).cake.recipe.length, MAX);
    assert.deepEqual(recipeOf('a'.repeat(MAX - 1) + cake).errors, { recipe: MSG_RECIPE_TOO_LONG });
  });
});

describe('REC-E unusual recipes', () => {
  test('REC-E-01 whitespace only (spaces, tabs, line breaks, no-break spaces) is saved as empty', () => {
    assert.equal(recipeOf(` \t\r\n${NBSP}\n `).cake.recipe, '');
  });

  test('REC-E-02 invisible characters only (removed and ignorable ones mixed) is saved as empty', () => {
    for (const value of [ZWSP, `${BOM}${SOFT_HYPHEN}`, `${ZWNJ}${ZWJ}${RLM}`, ` ${ZWSP}\n${ZWNJ} `]) {
      assert.equal(recipeOf(value).cake.recipe, '', JSON.stringify(value));
    }
  });

  test('REC-E-03 <script> and other HTML is kept verbatim as text', () => {
    const recipe = '<script>alert(1)</script>\n<img src=x onerror=alert(2)> & "quotes"';
    assert.equal(recipeOf(recipe).cake.recipe, recipe);
  });

  test('REC-E-04 CRLF and lone CR both become \\n; existing \\n is unchanged', () => {
    assert.equal(recipeOf('1. Mix\r\n2. Bake\r\n3. Eat').cake.recipe, '1. Mix\n2. Bake\n3. Eat');
    assert.equal(recipeOf('1. Mix\r2. Bake').cake.recipe, '1. Mix\n2. Bake');
    assert.equal(recipeOf('1. Mix\r\n\r\n2. Bake\n3. Eat').cake.recipe, '1. Mix\n\n2. Bake\n3. Eat');
  });

  test('REC-E-05 blank lines and indentation inside the recipe are kept; only the ends are trimmed', () => {
    assert.equal(recipeOf('\n\nIngredients: flour\n\n   1. Mix\n\t2. Bake\n\n').cake.recipe, 'Ingredients: flour\n\n   1. Mix\n\t2. Bake');
  });

  test('REC-E-06 zero-width spaces inside the text are removed; Hindi joiners are kept', () => {
    assert.equal(recipeOf(`1. Mi${ZWSP}x`).cake.recipe, '1. Mix');
    const hindi = `सामग्री: मैदा, चीनी\n1. क्${ZWJ}ष मिलाएँ 🎂`;
    assert.equal(recipeOf(hindi).cake.recipe, hindi);
  });

  test('REC-E-07 the saved recipe is stable: validating it again gives the same text', () => {
    const once = recipeOf(`  ${BOM}1. Mix\r\n2. Bake${ZWSP}  `).cake.recipe;
    assert.equal(recipeOf(once).cake.recipe, once);
  });
});

// ---------------------------------------------------------------------------------------------
// Routes: /api/menu and /api/admin/cakes with recipes
// ---------------------------------------------------------------------------------------------
describe('recipe routes', () => {
  let srv;
  beforeEach(async () => {
    srv = await startServer();
  });
  afterEach(async () => {
    await srv.close();
  });
  const recipeInDb = (id) => srv.db.prepare('SELECT recipe FROM cakes WHERE id = ?').get(id).recipe;
  const imageInDb = (id) => srv.db.prepare('SELECT image_url FROM cakes WHERE id = ?').get(id).image_url;
  const menu = async () => (await (await fetch(`${srv.base}/api/menu`)).json()).cakes;
  const adminCakes = async () =>
    (await (await fetch(`${srv.base}/api/admin/cakes`, { headers: ADMIN_AUTH })).json()).cakes;

  test('REC-P-05 GET /api/menu gives each starter cake its photo and recipe, and no other new fields', async () => {
    const cakes = await menu();
    assert.deepEqual(
      cakes.map((c) => [c.name, c.image_url, c.recipe]),
      STARTER_CAKES.map((c) => [c.name, c.imageUrl, c.recipe]),
    );
    assert.deepEqual(
      Object.keys(cakes[0]).sort(),
      ['allergens', 'base_price_cents', 'description', 'flavour', 'id', 'image_url', 'name', 'recipe', 'vegan'], // vegan and allergens added 2026-12-09
    );
  });

  test('REC-P-06 GET /api/admin/cakes gives the photo and recipe, also for hidden cakes', async () => {
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id = 2').run();
    const cakes = await adminCakes();
    assert.deepEqual(
      cakes.map((c) => [c.id, c.image_url, c.recipe]),
      [
        ...STARTER_CAKES.map((c, i) => [i + 1, c.imageUrl, c.recipe]),
        // Special cakes are seeded without a recipe; only those with an imageUrl in config get a picture.
        ...SPECIAL_CAKES.map((c, i) => [STARTER_CAKES.length + i + 1, c.imageUrl ?? null, '']),
        // Cupcakes (owner photos since 2026-12-09, no recipe) and "Design your own cake" (no photo or recipe).
        ...STARTER_CUPCAKES.map((c, i) => [STARTER_CAKES.length + SPECIAL_CAKES.length + i + 1, c.imageUrl, '']),
        [STARTER_CAKES.length + SPECIAL_CAKES.length + STARTER_CUPCAKES.length + 1, null, ''],
      ],
    );
  });

  test('REC-P-07 POST saves a recipe (CRLF converted) and the menu shows it', async () => {
    const res = await send(srv.base, 'POST', '/api/admin/cakes', validInput({ recipe: ' 1. Mix\r\n2. Bake ' }));
    assert.equal(res.status, 201);
    const { id } = await res.json();
    assert.equal(recipeInDb(id), '1. Mix\n2. Bake');
    const added = (await menu()).find((c) => c.id === id);
    assert.equal(added.recipe, '1. Mix\n2. Bake');
    assert.equal(added.image_url, null); // new cakes have no photo: the menu shows the placeholder
  });

  test('REC-P-08 PUT changes the recipe and keeps the seeded photo', async () => {
    const c = STARTER_CAKES[0];
    const body = { name: c.name, description: c.description, flavour: c.flavour, basePriceCents: c.basePriceCents, available: true };
    const res = await send(srv.base, 'PUT', '/api/admin/cakes/1', { ...body, recipe: 'New recipe' });
    assert.equal(res.status, 200);
    assert.equal(recipeInDb(1), 'New recipe');
    assert.equal(imageInDb(1), c.imageUrl);
  });

  test('REC-N-04 POST with a too-long recipe returns 400 and saves nothing', async () => {
    const before = srv.db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n;
    const res = await send(srv.base, 'POST', '/api/admin/cakes', validInput({ recipe: 'r'.repeat(MAX + 1) }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: { recipe: MSG_RECIPE_TOO_LONG } });
    assert.equal(srv.db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, before);
  });

  test('REC-N-05 PUT with a too-long recipe returns 400 and keeps the old recipe', async () => {
    const res = await send(srv.base, 'PUT', '/api/admin/cakes/1', validInput({ recipe: 'r'.repeat(MAX + 1) }));
    assert.equal(res.status, 400);
    assert.equal(recipeInDb(1), STARTER_CAKES[0].recipe);
  });

  test('REC-N-06 a recipe cannot be changed without the login', async () => {
    const res = await send(srv.base, 'PUT', '/api/admin/cakes/1', validInput({ recipe: 'hacked' }), {});
    assert.equal(res.status, 401);
    assert.equal(recipeInDb(1), STARTER_CAKES[0].recipe);
  });

  test('REC-N-07 POST and PUT ignore an image_url sent by the browser', async () => {
    const { id } = await (await send(srv.base, 'POST', '/api/admin/cakes', validInput({ image_url: 'https://evil.example/x.png' }))).json();
    assert.equal(imageInDb(id), null);
    await send(srv.base, 'PUT', '/api/admin/cakes/1', validInput({ name: 'Choc', image_url: 'javascript:alert(1)' }));
    assert.equal(imageInDb(1), STARTER_CAKES[0].imageUrl);
  });

  test('REC-B-09 POST with exactly the limit saves it; PUT with an empty recipe clears it', async () => {
    const { id } = await (await send(srv.base, 'POST', '/api/admin/cakes', validInput({ recipe: 'r'.repeat(MAX) }))).json();
    assert.equal(recipeInDb(id), 'r'.repeat(MAX));
    const res = await send(srv.base, 'PUT', `/api/admin/cakes/${id}`, validInput({ recipe: '' }));
    assert.equal(res.status, 200);
    assert.equal(recipeInDb(id), '');
  });

  test('REC-E-08 PUT is a full replace: leaving recipe out clears it', async () => {
    const c = STARTER_CAKES[0];
    await send(srv.base, 'PUT', '/api/admin/cakes/1', {
      name: c.name, description: c.description, flavour: c.flavour, basePriceCents: c.basePriceCents, available: true,
    });
    assert.equal(recipeInDb(1), '');
  });

  test('REC-E-09 <script> in a recipe is returned by the menu exactly as typed (JSON, not HTML)', async () => {
    const recipe = '<script>alert(1)</script>';
    const res = await send(srv.base, 'PUT', '/api/admin/cakes/1', validInput({ recipe }));
    assert.equal(res.status, 200);
    const resMenu = await fetch(`${srv.base}/api/menu`);
    assert.match(resMenu.headers.get('content-type'), /^application\/json/);
    assert.equal((await resMenu.json()).cakes[0].recipe, recipe);
  });

  test('REC-E-10 a hidden cake and its recipe are not on the menu', async () => {
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id = 3').run();
    const cakes = await menu();
    assert.equal(cakes.some((c) => c.id === 3 || c.recipe === STARTER_CAKES[2].recipe), false);
  });

  test('REC-E-11 longest Hindi name, flavour, description and recipe, sent with \\u escapes, fit the 10 KB body limit', async () => {
    const hindi = (n) => 'क'.repeat(n);
    const body = validInput({
      name: hindi(CAKE_LIMITS.nameMax),
      flavour: hindi(CAKE_LIMITS.flavourMax),
      description: hindi(CAKE_LIMITS.descriptionMax),
      recipe: hindi(MAX),
    });
    // Worst case for size: every non-ASCII character written as a 6-byte \uXXXX escape.
    const backslash = String.fromCharCode(92);
    const json = JSON.stringify(body).replace(/[^\x00-\x7f]/g, (c) => `${backslash}u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
    assert.ok(json.length < 10 * 1024, `${json.length} bytes`);
    const res = await fetch(`${srv.base}/api/admin/cakes`, { method: 'POST', headers: { ...JSON_HEADERS, ...ADMIN_AUTH }, body: json });
    assert.equal(res.status, 201);
    assert.equal(recipeInDb((await res.json()).id), hindi(MAX));
  });
});

// ---------------------------------------------------------------------------------------------
// Seeding a new database
// ---------------------------------------------------------------------------------------------
describe('SEED new databases', () => {
  test('SEED-P-01 the recipe column is TEXT NOT NULL with default empty string', () => {
    const db = openDb(':memory:');
    const col = db.prepare('PRAGMA table_info(cakes)').all().find((c) => c.name === 'recipe');
    assert.deepEqual({ type: col.type, notnull: col.notnull, dflt_value: col.dflt_value }, { type: 'TEXT', notnull: 1, dflt_value: "''" });
    db.close();
  });

  test('SEED-P-02 every starter recipe has an "Ingredients:" line then steps 1. to 4., one per line', () => {
    for (const c of STARTER_CAKES) {
      const lines = c.recipe.split('\n');
      assert.equal(lines.length, 5, c.name);
      assert.match(lines[0], /^Ingredients: \S/, c.name);
      lines.slice(1).forEach((line, i) => assert.match(line, new RegExp(`^${i + 1}\\. \\S`), `${c.name} step ${i + 1}`));
      assert.doesNotMatch(c.recipe, /\r|^\s|\s$/, c.name);
    }
  });

  test('SEED-P-03 every starter photo is a unique /images/*.jpeg path without spaces', () => {
    const urls = STARTER_CAKES.map((c) => c.imageUrl);
    for (const u of urls) assert.match(u, /^\/images\/[a-z0-9-]+\.jpeg$/);
    assert.equal(new Set(urls).size, urls.length);
  });

  test('SEED-N-01 inserting a cake with a NULL recipe is refused by the schema', () => {
    const db = openDb(':memory:');
    assert.throws(
      () => db.prepare("INSERT INTO cakes (name, description, flavour, base_price_cents, recipe) VALUES ('X', 'd', 'f', 100, NULL)").run(),
      /NOT NULL constraint failed: cakes.recipe/,
    );
    db.close();
  });

  test('SEED-E-01 a cake inserted without a recipe gets the empty-string default', () => {
    const db = openDb(':memory:');
    const { lastInsertRowid } = db
      .prepare("INSERT INTO cakes (name, description, flavour, base_price_cents) VALUES ('X', 'd', 'f', 100)")
      .run();
    assert.equal(db.prepare('SELECT recipe FROM cakes WHERE id = ?').get(lastInsertRowid).recipe, '');
    db.close();
  });
});

// ---------------------------------------------------------------------------------------------
// Migrating a database made before recipes existed (file in a temp folder)
// ---------------------------------------------------------------------------------------------
// The schema as it was before this change (no recipe column).
const OLD_SCHEMA = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE cakes (
    id               INTEGER PRIMARY KEY,
    name             TEXT    NOT NULL,
    description      TEXT    NOT NULL,
    flavour          TEXT    NOT NULL,
    base_price_cents INTEGER NOT NULL,
    image_url        TEXT,
    available        INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE orders (
    id             INTEGER PRIMARY KEY,
    ref            TEXT    NOT NULL UNIQUE,
    cake_id        INTEGER NOT NULL REFERENCES cakes(id),
    size           TEXT    NOT NULL,
    message        TEXT    NOT NULL DEFAULT '',
    needed_on      TEXT    NOT NULL,
    fulfilment     TEXT    NOT NULL CHECK (fulfilment IN ('pickup', 'delivery')),
    address        TEXT    NOT NULL DEFAULT '',
    customer_name  TEXT    NOT NULL,
    email          TEXT    NOT NULL,
    phone          TEXT    NOT NULL,
    notes          TEXT    NOT NULL DEFAULT '',
    total_cents    INTEGER NOT NULL,
    status         TEXT    NOT NULL DEFAULT 'new',
    created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX orders_needed_on ON orders(needed_on);
`;

describe('MIG an old database without the recipe column', () => {
  const dirs = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
  });

  /**
   * Builds an old-style database file, seeded the old way (no photos), with owner changes:
   * cake 2 renamed, cake 3 given its own photo, cake 4 hidden, cake 5 renamed only in case,
   * an extra owner-added cake, and two orders.
   */
  function makeOldDb({ cakes = true } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'cake-mig-test-'));
    dirs.push(dir);
    const file = join(dir, 'cakes.db');
    const old = new DatabaseSync(file);
    old.exec(OLD_SCHEMA);
    if (cakes) {
      const ins = old.prepare('INSERT INTO cakes (name, description, flavour, base_price_cents) VALUES (?, ?, ?, ?)');
      for (const c of STARTER_CAKES) ins.run(c.name, c.description, c.flavour, c.basePriceCents);
      old.exec(`
        UPDATE cakes SET name = 'Vanilla Dream' WHERE id = 2;
        UPDATE cakes SET image_url = '/images/my-own-red-velvet.jpg' WHERE id = 3;
        UPDATE cakes SET available = 0 WHERE id = 4;
        UPDATE cakes SET name = 'carrot & walnut' WHERE id = 5;
        INSERT INTO cakes (name, description, flavour, base_price_cents, image_url) VALUES ('Mango Delight', 'Mango.', 'Mango', 87500, NULL);
        INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents, status)
          VALUES ('ref-a', 1, '8in', '2026-12-10', 'pickup', 'Asha', 'a@b.c', '9876543210', 115000, 'confirmed'),
                 ('ref-b', 7, '6in', '2026-12-11', 'delivery', 'Ravi', 'r@b.c', '9876543211', 97500, 'new');
      `);
    }
    old.close();
    return file;
  }
  const rows = (db) => db.prepare('SELECT id, name, image_url, recipe, available, base_price_cents FROM cakes ORDER BY id').all().map((r) => ({ ...r }));

  test('MIG-P-01 adds the recipe column as TEXT NOT NULL DEFAULT empty string', () => {
    const db = openDb(makeOldDb());
    const col = db.prepare('PRAGMA table_info(cakes)').all().find((c) => c.name === 'recipe');
    assert.deepEqual({ type: col.type, notnull: col.notnull, dflt_value: col.dflt_value }, { type: 'TEXT', notnull: 1, dflt_value: "''" });
    db.close();
  });

  test('MIG-P-02 unchanged starter cakes get their photo and recipe; hidden one too, and stays hidden', () => {
    const db = openDb(makeOldDb());
    const r = rows(db);
    for (const i of [0, 3, 5]) {
      assert.equal(r[i].image_url, STARTER_CAKES[i].imageUrl, STARTER_CAKES[i].name);
      assert.equal(r[i].recipe, STARTER_CAKES[i].recipe, STARTER_CAKES[i].name);
    }
    assert.equal(r[3].available, 0);
    db.close();
  });

  test('MIG-P-03 existing orders, their totals and statuses are kept; only the special cakes are added after them', () => {
    const db = openDb(makeOldDb());
    assert.deepEqual(
      db.prepare('SELECT ref, cake_id, total_cents, status FROM orders ORDER BY id').all().map((o) => ({ ...o })),
      [
        { ref: 'ref-a', cake_id: 1, total_cents: 115000, status: 'confirmed' },
        { ref: 'ref-b', cake_id: 7, total_cents: 97500, status: 'new' },
      ],
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, STARTER_CAKES.length + 1 + SPECIAL_CAKES.length + STARTER_CUPCAKES.length + 1);
    assert.deepEqual(
      rows(db).map((c) => c.base_price_cents),
      [...STARTER_CAKES.map((c) => c.basePriceCents), 87500, ...SPECIAL_CAKES.map((c) => c.basePriceCents),
        ...STARTER_CUPCAKES.map((c) => c.basePriceCents), CUSTOM_CAKE.basePriceCents],
    );
    db.close();
  });

  test('MIG-P-04 the site works on the migrated file: menu shows recipes, old order still opens', async () => {
    const srv = await startServer(openDb(makeOldDb()));
    try {
      const cakes = (await (await fetch(`${srv.base}/api/menu`)).json()).cakes;
      assert.equal(cakes.find((c) => c.id === 1).recipe, STARTER_CAKES[0].recipe);
      assert.equal(cakes.find((c) => c.id === 7).recipe, '');
      const order = await (await fetch(`${srv.base}/api/orders/ref-a`)).json();
      assert.equal(order.order.cake_name, STARTER_CAKES[0].name);
      assert.equal(order.order.total_cents, 115000);
    } finally {
      await srv.close();
      srv.db.close();
    }
  });

  test('MIG-E-01 a renamed starter cake is left untouched (no photo, empty recipe)', () => {
    const db = openDb(makeOldDb());
    const r = rows(db)[1];
    assert.deepEqual([r.name, r.image_url, r.recipe], ['Vanilla Dream', null, '']);
    db.close();
  });

  test('MIG-E-02 a name that differs only in case is not matched (exact name only)', () => {
    const db = openDb(makeOldDb());
    const r = rows(db)[4];
    assert.deepEqual([r.name, r.image_url, r.recipe], ['carrot & walnut', null, '']);
    db.close();
  });

  test('MIG-E-03 an owner-added cake is left untouched', () => {
    const db = openDb(makeOldDb());
    const r = rows(db)[6];
    assert.deepEqual([r.name, r.image_url, r.recipe], ['Mango Delight', null, '']);
    db.close();
  });

  test('MIG-E-04 a starter cake that already has its own photo keeps it and still gets the recipe', () => {
    const db = openDb(makeOldDb());
    const r = rows(db)[2];
    assert.deepEqual([r.image_url, r.recipe], ['/images/my-own-red-velvet.jpg', STARTER_CAKES[2].recipe]);
    db.close();
  });

  test('MIG-E-05 runs only once: owner edits made after it survive reopening', () => {
    const file = makeOldDb();
    const first = openDb(file);
    first.exec(`
      UPDATE cakes SET recipe = '', image_url = NULL WHERE id = 1;
      UPDATE cakes SET recipe = 'My own steps' WHERE id = 6;
    `);
    const before = rows(first);
    first.close();

    const second = openDb(file);
    assert.deepEqual(rows(second), before);
    assert.equal(second.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 2);
    second.close();
    const third = openDb(file);
    assert.deepEqual(rows(third), before);
    third.close();
  });

  // Regression for BUG-15: the migration ran as separate statements. If it failed after adding the
  // column (simulated here with a trigger; in real life e.g. "database is locked"), the column stayed,
  // so the migration never ran again and the remaining starter cakes never got their photo or recipe.
  test('MIG-E-07 a migration that fails half-way changes nothing, and the next start completes it', () => {
    const file = makeOldDb();
    const raw = new DatabaseSync(file);
    raw.exec("CREATE TRIGGER boom BEFORE UPDATE ON cakes WHEN NEW.id = 6 BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;");
    raw.close();

    assert.throws(() => openDb(file), /simulated failure/);

    const check = new DatabaseSync(file);
    const cols = check.prepare('PRAGMA table_info(cakes)').all().map((c) => c.name);
    assert.equal(cols.includes('recipe'), false, 'recipe column was left behind by the failed migration');
    assert.equal(check.prepare('SELECT image_url FROM cakes WHERE id = 1').get().image_url, null);
    check.exec('DROP TRIGGER boom');
    check.close();

    const db = openDb(file);
    const r = rows(db);
    for (const i of [0, 2, 3, 5]) assert.equal(r[i].recipe, STARTER_CAKES[i].recipe, STARTER_CAKES[i].name);
    assert.equal(r[5].image_url, STARTER_CAKES[5].imageUrl);
    db.close();
  });

  // Also guards SPC-BUG-01: the occasion upgrade inserted the specials first, so the starter cakes were never seeded.
  test('MIG-E-06 an old file with an empty cakes table is seeded with photos and recipes, then the specials', () => {
    const db = openDb(makeOldDb({ cakes: false }));
    assert.deepEqual(
      rows(db).map((r) => [r.name, r.image_url, r.recipe]),
      [...STARTER_CAKES.map((c) => [c.name, c.imageUrl, c.recipe]), ...SPECIAL_CAKES.map((c) => [c.name, c.imageUrl ?? null, '']),
        ...STARTER_CUPCAKES.map((c) => [c.name, c.imageUrl, '']), [CUSTOM_CAKE.name, null, '']],
    );
    db.close();
  });
});

// ---------------------------------------------------------------------------------------------
// Photo files and how they are served
// ---------------------------------------------------------------------------------------------
describe('IMG cake photos', () => {
  let srv;
  beforeEach(async () => {
    srv = await startServer();
  });
  afterEach(async () => {
    await srv.close();
  });
  const fileFor = (url) => new URL(`../public${url}`, import.meta.url);

  test('IMG-P-01 every starter photo exists in public/images and is a non-empty JPEG', () => {
    for (const c of STARTER_CAKES) {
      const bytes = readFileSync(fileFor(c.imageUrl));
      assert.ok(bytes.length > 1000, `${c.imageUrl}: ${bytes.length} bytes`);
      assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], `${c.imageUrl} is not a JPEG`);
    }
  });

  for (const c of STARTER_CAKES) {
    test(`IMG-P-02 ${c.imageUrl} is served as image/jpeg, byte for byte, with the frame headers`, async () => {
      const res = await fetch(`${srv.base}${c.imageUrl}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'image/jpeg');
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
      const body = Buffer.from(await res.arrayBuffer());
      assert.equal(body.length, statSync(fileFor(c.imageUrl)).size);
      assert.ok(body.equals(readFileSync(fileFor(c.imageUrl))));
    });
  }

  test('IMG-P-03 the photos each show a different picture (no copy-paste mix-up)', () => {
    const contents = STARTER_CAKES.map((c) => readFileSync(fileFor(c.imageUrl)).toString('base64'));
    assert.equal(new Set(contents).size, STARTER_CAKES.length);
  });

  test('IMG-N-01 a photo that does not exist is a 404 with the frame headers', async () => {
    const res = await fetch(`${srv.base}/images/no-such-cake.jpeg`);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
  });

  for (const path of ['/images/../../.env', '/images/..%2f..%2f.env', '/images/%2e%2e/%2e%2e/src/config.js', '/images/..%5c..%5c.env']) {
    test(`IMG-N-02 path tricks under /images do not leave public/: ${path}`, async () => {
      const res = await rawGet(srv.port, path);
      assert.notEqual(res.status, 200);
      assert.equal(res.headers['x-frame-options'], 'DENY');
    });
  }

  test('IMG-E-01 HEAD on a photo gives the type and size without a body', async () => {
    const res = await fetch(`${srv.base}${STARTER_CAKES[0].imageUrl}`, { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/jpeg');
    assert.equal(Number(res.headers.get('content-length')), statSync(fileFor(STARTER_CAKES[0].imageUrl)).size);
    assert.equal((await res.arrayBuffer()).byteLength, 0);
  });
});

// ---------------------------------------------------------------------------------------------
// The menu page (public/index.html) run against a tiny fake DOM
// ---------------------------------------------------------------------------------------------
class FakeNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attributes = {};
    this.children = [];
    this.className = '';
    this.ownText = '';
    this.removed = false;
  }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
  }
  append(...nodes) {
    for (const n of nodes) this.children.push(typeof n === 'string' ? { textContent: n } : n);
  }
  set textContent(v) {
    this.ownText = String(v);
    this.children = [];
  }
  get textContent() {
    return this.ownText + this.children.map((c) => c.textContent).join('');
  }
  set innerHTML(v) {
    throw new Error(`innerHTML used with ${v}`);
  }
  remove() {
    this.removed = true;
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }
  get classList() {
    return { remove: (c) => { this.className = this.className.split(' ').filter((x) => x && x !== c).join(' '); } };
  }
  before(...nodes) {
    this.inserted = (this.inserted ?? []).concat(nodes); // the specials banner is placed before the grid
  }
  after(...nodes) {
    this.insertedAfter = (this.insertedAfter ?? []).concat(nodes); // the kitchen allergen note goes after #footer
  }
  find(pred) {
    for (const c of this.children) {
      if (!(c instanceof FakeNode)) continue;
      if (pred(c)) return c;
      const deep = c.find(pred);
      if (deep) return deep;
    }
    return null;
  }
}

/** Runs the menu page's script against menu data from a real app and returns the cake cards. */
async function renderMenu(base) {
  const html = read('public/index.html');
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  const importLine = "import { getJson, moneyFormatter, el, allergenLine } from '/js/common.js';";
  assert.ok(script.includes(importLine), 'menu script import line changed');
  // cupcakes/cupcakes-section: the Cupcakes section added 2026-12-09 (only the cakes grid is checked here).
  const ids = { status: new FakeNode('p'), menu: new FakeNode('div'), footer: new FakeNode('p'), cupcakes: new FakeNode('div'), 'cupcakes-section': new FakeNode('section') };
  const prev = globalThis.document;
  globalThis.document = { createElement: (t) => new FakeNode(t), getElementById: (id) => ids[id] };
  try {
    const AsyncFunction = (async () => {}).constructor;
    const run = new AsyncFunction('getJson', 'moneyFormatter', 'el', 'allergenLine', script.replace(importLine, ''));
    await run(async (url) => (await fetch(`${base}${url}`)).json(), moneyFormatter, el, allergenLine);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
  assert.equal(ids.status.removed, true, `menu failed to load: ${ids.status.textContent}`);
  return ids.menu.children;
}

describe('MENU the menu page shows photos and recipes', () => {
  let srv;
  let cards;
  beforeEach(async () => {
    srv = await startServer();
    // Cake 1: recipe with HTML in it. Cake 2: no recipe. Added cake: no photo, with recipe.
    srv.db.prepare('UPDATE cakes SET recipe = ? WHERE id = 1').run('<script>alert(1)</script>\n1. <b>Bake</b>');
    srv.db.prepare("UPDATE cakes SET recipe = '' WHERE id = 2").run();
    await send(srv.base, 'POST', '/api/admin/cakes', validInput({ recipe: '1. Mix\n2. Bake' }));
    cards = await renderMenu(srv.base);
  });
  afterEach(async () => {
    await srv.close();
  });
  const byName = (name) => cards.find((c) => c.find((n) => n.tagName === 'H2').textContent === name);

  test('MENU-P-01 each starter cake shows its photo with alt text and lazy loading', () => {
    assert.equal(cards.length, STARTER_CAKES.length + 1);
    for (const c of STARTER_CAKES) {
      const img = byName(c.name).find((n) => n.tagName === 'IMG');
      assert.deepEqual(img.attributes, { src: c.imageUrl, alt: c.name, loading: 'lazy' }, c.name);
    }
  });

  test('MENU-P-02 a recipe is shown in a folded "Short recipe" section with its text as plain text', () => {
    const card = byName(STARTER_CAKES[2].name);
    const details = card.find((n) => n.tagName === 'DETAILS');
    assert.equal(details.className, 'recipe');
    assert.equal(details.attributes.open, undefined); // folded until the customer opens it
    assert.equal(details.children[0].tagName, 'SUMMARY');
    assert.equal(details.children[0].textContent, 'Short recipe');
    assert.equal(details.children[1].tagName, 'P');
    assert.equal(details.children[1].ownText, STARTER_CAKES[2].recipe);
  });

  test('MENU-N-01 a cake with no recipe has no "Short recipe" section', () => {
    assert.equal(byName(STARTER_CAKES[1].name).find((n) => n.tagName === 'DETAILS'), null);
  });

  test('MENU-E-01 <script> in a recipe is set with textContent, not turned into elements', () => {
    const p = byName(STARTER_CAKES[0].name).find((n) => n.tagName === 'DETAILS').children[1];
    assert.equal(p.ownText, '<script>alert(1)</script>\n1. <b>Bake</b>');
    assert.equal(p.children.length, 0);
    // The fake DOM throws if innerHTML is used, so reaching here also proves it wasn't.
  });

  test('MENU-E-02 a cake without a photo shows the placeholder and still its recipe', () => {
    const card = byName('Mango Delight');
    const photo = card.find((n) => n.className === 'cake-photo');
    assert.equal(photo.find((n) => n.tagName === 'IMG'), null);
    assert.equal(photo.textContent, String.fromCodePoint(0x1f382));
    assert.equal(card.find((n) => n.tagName === 'DETAILS').children[1].ownText, '1. Mix\n2. Bake');
  });

  test('MENU-E-03 the recipe sits between the description and the price', () => {
    const body = byName(STARTER_CAKES[2].name).find((n) => n.className === 'cake-body');
    // The allergen line (added 2026-12-09) sits between the description and the recipe.
    assert.deepEqual(body.children.map((n) => n.tagName), ['H2', 'P', 'P', 'DETAILS', 'DIV', 'A']);
    assert.equal(body.children[2].className, 'allergens');
  });

  test('MENU-P-03 recipe line breaks are shown: .recipe p uses white-space: pre-line', () => {
    assert.match(read('public/styles.css'), /\.recipe p\s*\{[^}]*white-space:\s*pre-line/);
  });
});

// ---------------------------------------------------------------------------------------------
// The owner's cakes page (views/admin-cakes.html)
// ---------------------------------------------------------------------------------------------
describe('KUI the cakes page handles the recipe', () => {
  const page = read('views/admin-cakes.html');

  test('KUI-P-01 has an optional recipe textarea with a counter and a length limit from the server', () => {
    const textarea = page.match(/<textarea[^>]*\bid="recipe"[^>]*>/)?.[0];
    assert.ok(textarea, 'recipe textarea not found');
    assert.doesNotMatch(textarea, /\brequired\b/);
    assert.match(page, /data-count="recipe"/);
    assert.match(page, /form\.recipe\.maxLength = limits\.recipeMax;/);
  });

  test('KUI-P-02 Edit fills the recipe and Save sends it', () => {
    assert.match(extractFunction(page, 'startEdit').toString(), /form\.recipe\.value = c\.recipe;/);
    assert.match(page, /const body = \{[^}]*recipe: form\.recipe\.value,[^}]*\};/);
  });

  // Regression for BUG-14: "Hide from menu" / "Show on menu" sent the cake without its recipe,
  // and PUT replaces the whole cake, so hiding or showing a cake erased its recipe.
  test('KUI-E-01 Hide from menu and Show on menu keep the recipe', async () => {
    const srv = await startServer();
    const setAvailable = extractFunction(page, 'setAvailable');
    const alerts = [];
    Object.assign(globalThis, {
      send: (method, url, body) => fetch(`${srv.base}${url}`, {
        method, headers: { 'Content-Type': 'application/json', ...ADMIN_AUTH }, body: JSON.stringify(body),
      }),
      payloadFrom: extractFunction(page, 'payloadFrom'),
      alert: (msg) => alerts.push(msg),
      load: async () => {},
    });
    try {
      const row = () => srv.db.prepare('SELECT available, recipe FROM cakes WHERE id = 1').get();
      const listed = async () =>
        (await (await fetch(`${srv.base}/api/admin/cakes`, { headers: ADMIN_AUTH })).json()).cakes[0];
      await setAvailable(await listed(), false, { disabled: false });
      assert.deepEqual({ ...row() }, { available: 0, recipe: STARTER_CAKES[0].recipe });
      await setAvailable(await listed(), true, { disabled: false });
      assert.deepEqual({ ...row() }, { available: 1, recipe: STARTER_CAKES[0].recipe });
      assert.deepEqual(alerts, []);
    } finally {
      for (const k of ['send', 'payloadFrom', 'alert', 'load']) delete globalThis[k];
      await srv.close();
    }
  });
});
