// Allergens (added 2026-12-09): ALLERGENS / ALLERGEN_NOTE in src/config.js, cakes.allergens in src/db.js,
// validateCake in src/cakes.js, the API in src/app.js, allergenLine() in public/js/common.js, the menu and
// specials cards, and the tick boxes on views/admin-cakes.html.
// The designer's allergen line (union of the chosen options) is tested in test/cake-preview.test.js, next to the
// live preview, because both are drawn by the same updatePreview() in public/js/order.js.
// Always an in-memory database or a temporary file; never data/cakes.db.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { validateCake } from '../src/cakes.js';
import {
  ALLERGENS, ALLERGEN_NOTE, STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES, CUSTOM_CAKE, DESIGN_OPTIONS,
} from '../src/config.js';
import { moneyFormatter, formatDate, el, allergenLine } from '../public/js/common.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const KEYS = ALLERGENS.map((a) => a.key);
const PASSWORD = 'allergen-test';
const AUTH = { authorization: `Basic ${Buffer.from(`owner:${PASSWORD}`).toString('base64')}` };
const NOW = new Date(2026, 11, 9, 12, 0, 0); // 9 Dec 2026: Christmas specials can be ordered
const ALL_CONFIG = [...STARTER_CAKES, ...SPECIAL_CAKES, ...STARTER_CUPCAKES];
const idOf = (name) => ALL_CONFIG.findIndex((c) => c.name === name) + 1; // seeded in this order
const CUSTOM_ID = ALL_CONFIG.length + 1;
const validInput = (o = {}) => ({
  name: 'Mango Delight', description: 'Mango sponge with fresh mango cream.', flavour: 'Mango', basePriceCents: 87500, available: true, ...o,
});

// ================================================================ fake DOM (only what the pages use)
class FakeEl {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.childNodes = [];
    this.className = '';
    this.listeners = {};
    this.checked = false;
  }
  setAttribute(k, v) { if (k === 'class') this.className = String(v); else this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  get name() { return this.attrs.name; }
  get value() { return this.attrs.value; }
  get children() { return this.childNodes.filter((c) => c instanceof FakeEl); }
  get textContent() { return this.childNodes.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v) { this.childNodes = v === '' ? [] : [String(v)]; }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
  append(...nodes) { this.childNodes.push(...nodes); }
  replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
  before(...nodes) { (this.insertedBefore ??= []).push(...nodes); }
  after(...nodes) { (this.insertedAfter ??= []).push(...nodes); }
  remove() { this.removed = true; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  get classList() {
    const set = (c, on) => { const s = new Set(this.className.split(' ').filter(Boolean)); if (on) s.add(c); else s.delete(c); this.className = [...s].join(' '); };
    return { add: (c) => set(c, true), remove: (c) => set(c, false), toggle: (c, on) => set(c, on), contains: (c) => this.className.split(' ').includes(c) };
  }
  findAll(pred, out = []) { for (const c of this.children) { if (pred(c)) out.push(c); c.findAll(pred, out); } return out; }
  find(pred) { return this.findAll(pred)[0] ?? null; }
}
const byTag = (t) => (n) => n.tagName === t;
const byClass = (c) => (n) => n.className.split(' ').includes(c);
const withDocument = async (doc, fn) => {
  const prev = globalThis.document;
  globalThis.document = { createElement: (t) => new FakeEl(t), ...doc };
  try { return await fn(); } finally { if (prev === undefined) delete globalThis.document; else globalThis.document = prev; }
};
/** allergenLine() as the customer reads it: { cls, text, strong }. */
const line = (keys, list = ALLERGENS) => withDocument({}, () => {
  const p = allergenLine(keys, list);
  return { tag: p.tagName, cls: p.className, text: p.textContent, strong: p.find(byTag('STRONG'))?.textContent ?? null };
});

// ================================================================ app helpers
const cleanups = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()(); });
async function startApp(change, db = openDb(':memory:')) {
  if (change) change(db);
  const app = createApp({ db, adminPassword: PASSWORD, now: () => NOW });
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  cleanups.push(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }).then(() => db.close()));
  const base = `http://127.0.0.1:${s.address().port}`;
  const call = async (method, path, body, headers = AUTH) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { db, base, call, stored: (id) => db.prepare('SELECT allergens FROM cakes WHERE id = ?').get(id).allergens };
}
function tempFile() {
  const dir = mkdtempSync(join(tmpdir(), 'cake-allergens-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'cakes.db');
}
const columns = (db) => db.prepare('PRAGMA table_info(cakes)').all().map((c) => c.name);

// ================================================================ config data
describe('ALG-CFG allergen data in src/config.js', () => {
  test('ALG-CFG-P-01 ALLERGENS is gluten, milk, egg, nuts, each with a label and an icon; keys are unique', () => {
    assert.deepEqual(KEYS, ['gluten', 'milk', 'egg', 'nuts']);
    for (const a of ALLERGENS) assert.ok(a.label && a.icon, a.key);
    assert.equal(new Set(KEYS).size, KEYS.length);
    assert.equal(typeof ALLERGEN_NOTE, 'string');
    assert.ok(ALLERGEN_NOTE.length > 20);
  });

  test('ALG-CFG-P-02 every starter cake, special and cupcake has an allergens list of known keys, each once', () => {
    for (const c of ALL_CONFIG) {
      assert.ok(Array.isArray(c.allergens), c.name);
      assert.ok(c.allergens.every((k) => KEYS.includes(k)), c.name);
      assert.equal(new Set(c.allergens).size, c.allergens.length, c.name);
    }
  });

  test('ALG-CFG-P-03 every design choice has an allergens list of known keys', () => {
    for (const [group, opt] of Object.entries(DESIGN_OPTIONS)) {
      for (const c of opt.choices) {
        assert.ok(Array.isArray(c.allergens) && c.allergens.every((k) => KEYS.includes(k)), `${group}/${c.key}`);
      }
    }
  });

  test('ALG-CFG-E-04 consistency: a choice noted "contains nuts" lists nuts; a vegan cupcake lists no milk or egg', () => {
    for (const opt of Object.values(DESIGN_OPTIONS)) {
      for (const c of opt.choices) if (/nuts/.test(c.note ?? '')) assert.ok(c.allergens.includes('nuts'), c.key);
    }
    for (const c of STARTER_CUPCAKES.filter((x) => x.vegan)) assert.deepEqual(c.allergens.filter((k) => k === 'milk' || k === 'egg'), [], c.name);
    assert.ok(STARTER_CAKES.find((c) => /walnut/i.test(c.name)).allergens.includes('nuts'));
  });
});

// ================================================================ validateCake
describe('ALG-VAL validateCake allergens', () => {
  test('ALG-VAL-P-01 left out: no "allergens" key in the result (the server keeps the saved value on edit)', () => {
    const { cake, errors } = validateCake(validInput());
    assert.equal(errors, undefined);
    assert.equal('allergens' in cake, false);
  });

  test('ALG-VAL-P-02 null means "not checked yet" and is kept as null', () => {
    assert.equal(validateCake(validInput({ allergens: null })).cake.allergens, null);
  });

  test('ALG-VAL-B-03 an empty list means "none of these"', () => {
    assert.deepEqual(validateCake(validInput({ allergens: [] })).cake.allergens, []);
  });

  test('ALG-VAL-P-04 keys come back in ALLERGENS order, whatever order they were ticked in', () => {
    assert.deepEqual(validateCake(validInput({ allergens: ['nuts', 'gluten'] })).cake.allergens, ['gluten', 'nuts']);
    assert.deepEqual(validateCake(validInput({ allergens: ['egg', 'milk', 'nuts', 'gluten'] })).cake.allergens, KEYS);
  });

  test('ALG-VAL-E-05 a key sent twice is saved once', () => {
    assert.deepEqual(validateCake(validInput({ allergens: ['milk', 'milk', 'egg', 'milk'] })).cake.allergens, ['milk', 'egg']);
  });

  for (const [what, value] of [
    ['a string instead of a list', 'gluten'],
    ['an unknown key', ['soy']],
    ['one unknown key among known ones', ['gluten', 'soy']],
    ['a key in the wrong case', ['Gluten']],
    ['a key with a space', ['gluten ']],
    ['a number in the list', [1]],
    ['null in the list', [null]],
    ['a nested list', [['gluten']]],
    ['an object', { gluten: true }],
    ['true', true],
    ['false', false],
    ['0', 0],
    ['an empty string', ''],
    ['"__proto__"', ['__proto__']],
    ['"constructor"', ['constructor']],
  ]) {
    test(`ALG-VAL-N-06 ${what} → "Please tick allergens from the list."`, () => {
      const r = validateCake(validInput({ allergens: value }));
      assert.equal(r.cake, undefined);
      assert.deepEqual(r.errors, { allergens: 'Please tick allergens from the list.' });
    });
  }

  test('ALG-VAL-N-07 a bad allergens value is reported together with the other invalid fields', () => {
    const r = validateCake(validInput({ name: '', allergens: ['soy'] }));
    assert.deepEqual(Object.keys(r.errors).sort(), ['allergens', 'name']);
  });
});

// ================================================================ database
describe('ALG-DB cakes.allergens column and starter data', () => {
  test('ALG-DB-P-01 a new database stores each config cake\'s allergens as comma keys; the design item stays NULL', () => {
    const db = openDb(':memory:');
    const rows = db.prepare('SELECT id, name, allergens FROM cakes ORDER BY id').all();
    assert.deepEqual(rows.slice(0, ALL_CONFIG.length).map((r) => [r.name, r.allergens]), ALL_CONFIG.map((c) => [c.name, c.allergens.join(',')]));
    assert.deepEqual([rows.at(-1).name, rows.at(-1).allergens], [CUSTOM_CAKE.name, null]);
    db.close();
  });

  /** A database file as it was just before allergens existed: same shape, minus the column. */
  function preAllergenFile(change) {
    const file = tempFile();
    openDb(file).close();
    const raw = new DatabaseSync(file);
    raw.exec('ALTER TABLE cakes DROP COLUMN allergens');
    if (change) change(raw);
    raw.close();
    return file;
  }

  test('ALG-DB-P-02 an older database gets the column and every config cake its allergens, by name', () => {
    const file = preAllergenFile();
    const db = openDb(file);
    assert.ok(columns(db).includes('allergens'));
    for (const c of ALL_CONFIG) {
      assert.equal(db.prepare('SELECT allergens FROM cakes WHERE name = ?').get(c.name).allergens, c.allergens.join(','), c.name);
    }
    db.close();
  });

  test('ALG-DB-E-03 upgrade: a cake the owner added or renamed is left as NULL (not checked yet)', () => {
    const file = preAllergenFile((raw) => {
      raw.prepare("UPDATE cakes SET name = 'Red Velvet Royale' WHERE name = 'Red Velvet'").run();
      raw.prepare("INSERT INTO cakes (name, description, flavour, base_price_cents) VALUES ('Mango Delight', 'd', 'Mango', 80000)").run();
    });
    const db = openDb(file);
    const get = (n) => db.prepare('SELECT allergens FROM cakes WHERE name = ?').get(n).allergens;
    assert.equal(get('Red Velvet Royale'), null);
    assert.equal(get('Mango Delight'), null);
    assert.equal(get(CUSTOM_CAKE.name), null);
    assert.equal(get('Lemon Drizzle'), STARTER_CAKES.find((c) => c.name === 'Lemon Drizzle').allergens.join(','));
    db.close();
  });

  test('ALG-DB-E-04 opening an upgraded file again is safe: the column is added once and nothing changes', () => {
    const file = preAllergenFile();
    openDb(file).close();
    const db = openDb(file);
    assert.equal(columns(db).filter((c) => c === 'allergens').length, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cakes WHERE allergens IS NULL').get().n, 1); // only the design item
    db.close();
  });

  test('ALG-DB-P-05 never overwrites a set value on restart: "" (none of these) and an owner-chosen list are kept', () => {
    const file = tempFile();
    let db = openDb(file);
    db.prepare("UPDATE cakes SET allergens = '' WHERE name = 'Red Velvet'").run();
    db.prepare("UPDATE cakes SET allergens = 'nuts' WHERE name = 'Lemon Drizzle'").run();
    db.prepare("UPDATE cakes SET allergens = 'gluten,milk,egg,nuts' WHERE name = 'Vegan Chocolate Cupcakes'").run();
    db.close();
    db = openDb(file);
    const get = (n) => db.prepare('SELECT allergens FROM cakes WHERE name = ?').get(n).allergens;
    assert.deepEqual([get('Red Velvet'), get('Lemon Drizzle'), get('Vegan Chocolate Cupcakes')], ['', 'nuts', 'gluten,milk,egg,nuts']);
    db.close();
  });

  test('ALG-DB-E-06 (documented rule) a config cake set back to NULL gets its config allergens again on the next start', () => {
    const file = tempFile();
    let db = openDb(file);
    db.prepare("UPDATE cakes SET allergens = NULL WHERE name = 'Classic Chocolate'").run();
    db.close();
    db = openDb(file);
    assert.equal(db.prepare("SELECT allergens FROM cakes WHERE name = 'Classic Chocolate'").get().allergens,
      STARTER_CAKES.find((c) => c.name === 'Classic Chocolate').allergens.join(','));
    db.close();
  });

  test('ALG-DB-E-07 the fill matches the exact name only (a case-changed name is not filled)', () => {
    const file = preAllergenFile((raw) => raw.prepare("UPDATE cakes SET name = 'RED VELVET' WHERE name = 'Red Velvet'").run());
    const db = openDb(file);
    assert.equal(db.prepare("SELECT allergens FROM cakes WHERE name = 'RED VELVET'").get().allergens, null);
    db.close();
  });
});

// ================================================================ API
describe('ALG-API allergens in the API', () => {
  test('ALG-API-P-01 /api/menu: cakes, cupcakes and specials carry their config allergens as lists', async () => {
    const { call } = await startApp();
    const { body: menu } = await call('GET', '/api/menu', undefined, {});
    const pick = (list) => list.map((c) => [c.name, c.allergens]);
    assert.deepEqual(pick(menu.cakes), STARTER_CAKES.map((c) => [c.name, c.allergens]));
    assert.deepEqual(pick(menu.cupcakes), STARTER_CUPCAKES.map((c) => [c.name, c.allergens]));
    assert.deepEqual(pick(menu.specials), SPECIAL_CAKES.map((c) => [c.name, c.allergens]));
  });

  test('ALG-API-P-02 /api/menu sends the ALLERGENS list and the kitchen note; the design item has no allergens field', async () => {
    const { call } = await startApp();
    const { body: menu } = await call('GET', '/api/menu', undefined, {});
    assert.deepEqual(menu.allergens, ALLERGENS);
    assert.equal(menu.allergenNote, ALLERGEN_NOTE);
    assert.equal('allergens' in menu.customCake, false);
  });

  test('ALG-API-B-03 stored "" → [] and NULL → null; stored keys keep their order', async () => {
    const { call } = await startApp((db) => {
      db.prepare("UPDATE cakes SET allergens = '' WHERE id = 1").run();
      db.prepare('UPDATE cakes SET allergens = NULL WHERE id = 2').run();
      db.prepare("UPDATE cakes SET allergens = 'gluten,nuts' WHERE id = 3").run();
    });
    const { body: menu } = await call('GET', '/api/menu', undefined, {});
    assert.deepEqual(menu.cakes.slice(0, 3).map((c) => c.allergens), [[], null, ['gluten', 'nuts']]);
  });

  test('ALG-API-P-04 /api/admin/cakes sends each cake\'s allergens (design item null) and the ALLERGENS list', async () => {
    const { call } = await startApp();
    const { status, body } = await call('GET', '/api/admin/cakes');
    assert.equal(status, 200);
    assert.deepEqual(body.allergens, ALLERGENS);
    assert.deepEqual(body.cakes.map((c) => c.allergens), [...ALL_CONFIG.map((c) => c.allergens), null]);
  });

  test('ALG-API-N-05 /api/admin/cakes without the login: 401, no allergen data', async () => {
    const { call } = await startApp();
    const r = await call('GET', '/api/admin/cakes', undefined, {});
    assert.equal(r.status, 401);
  });

  for (const [what, allergens, saved, shown] of [
    ['a list (any order)', ['nuts', 'milk'], 'milk,nuts', ['milk', 'nuts']],
    ['an empty list (none of these)', [], '', []],
    ['null (not checked yet)', null, null, null],
    ['left out', undefined, null, null],
  ]) {
    test(`ALG-API-P-06 POST a new cake with allergens ${what}: saved as ${JSON.stringify(saved)}, shown as ${JSON.stringify(shown)}`, async () => {
      const { call, stored } = await startApp();
      const r = await call('POST', '/api/admin/cakes', validInput(allergens === undefined ? {} : { allergens }));
      assert.equal(r.status, 201);
      assert.equal(stored(r.body.id), saved);
      const { body } = await call('GET', '/api/admin/cakes');
      assert.deepEqual(body.cakes.find((c) => c.id === r.body.id).allergens, shown);
      const menu = (await call('GET', '/api/menu', undefined, {})).body;
      assert.deepEqual(menu.cakes.find((c) => c.id === r.body.id).allergens, shown);
    });
  }

  test('ALG-API-N-07 POST with an unknown allergen: 400 on allergens, nothing saved', async () => {
    const { call, db } = await startApp();
    const before = db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n;
    const r = await call('POST', '/api/admin/cakes', validInput({ allergens: ['gluten', 'soy'] }));
    assert.deepEqual([r.status, r.body], [400, { errors: { allergens: 'Please tick allergens from the list.' } }]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, before);
  });

  const editBody = (o = {}) => ({
    name: 'Red Velvet', description: 'd', flavour: 'Red velvet', basePriceCents: 95000, available: true, category: 'cake', vegan: false, ...o,
  });
  const RED = idOf('Red Velvet');

  test('ALG-API-P-08 PUT without allergens keeps the saved value (a list, "" and NULL alike)', async () => {
    const { call, stored, db } = await startApp();
    assert.equal((await call('PUT', `/api/admin/cakes/${RED}`, editBody())).status, 200);
    assert.equal(stored(RED), 'gluten,milk,egg');
    db.prepare("UPDATE cakes SET allergens = '' WHERE id = ?").run(RED);
    await call('PUT', `/api/admin/cakes/${RED}`, editBody({ description: 'again' }));
    assert.equal(stored(RED), '');
    db.prepare('UPDATE cakes SET allergens = NULL WHERE id = ?').run(RED);
    await call('PUT', `/api/admin/cakes/${RED}`, editBody({ description: 'third' }));
    assert.equal(stored(RED), null);
  });

  test('ALG-API-P-09 PUT with null sets "not checked yet"; with a list sets it; with [] sets "none of these"', async () => {
    const { call, stored } = await startApp();
    await call('PUT', `/api/admin/cakes/${RED}`, editBody({ allergens: null }));
    assert.equal(stored(RED), null);
    await call('PUT', `/api/admin/cakes/${RED}`, editBody({ allergens: ['egg', 'gluten', 'egg'] }));
    assert.equal(stored(RED), 'gluten,egg');
    await call('PUT', `/api/admin/cakes/${RED}`, editBody({ allergens: [] }));
    assert.equal(stored(RED), '');
  });

  test('ALG-API-N-10 PUT with a bad allergens value: 400 and the saved value is unchanged', async () => {
    const { call, stored } = await startApp();
    const r = await call('PUT', `/api/admin/cakes/${RED}`, editBody({ allergens: 'nuts' }));
    assert.deepEqual([r.status, r.body.errors], [400, { allergens: 'Please tick allergens from the list.' }]);
    assert.equal(stored(RED), 'gluten,milk,egg');
  });

  test('ALG-API-N-11 PUT on a cake that does not exist: 404 (allergens or not)', async () => {
    const { call } = await startApp();
    assert.equal((await call('PUT', '/api/admin/cakes/9999', editBody({ name: 'No Such Cake', allergens: ['milk'] }))).status, 404);
  });

  test('ALG-API-N-12 PUT/POST with allergens as a form post (not JSON): 415, nothing changed', async () => {
    const { base, stored } = await startApp();
    const res = await fetch(`${base}/api/admin/cakes/${RED}`, {
      method: 'PUT', headers: { ...AUTH, 'content-type': 'application/x-www-form-urlencoded' }, body: 'allergens=',
    });
    assert.equal(res.status, 415);
    assert.equal(stored(RED), 'gluten,milk,egg');
  });

  test('ALG-API-E-13 a restart after the owner saved "none of these" keeps it (API → DB → reopen → API)', async () => {
    const file = tempFile();
    let srv = await startApp(null, openDb(file));
    await srv.call('PUT', `/api/admin/cakes/${RED}`, editBody({ allergens: [] }));
    await cleanups.pop()(); // close app and database
    srv = await startApp(null, openDb(file));
    const { body: menu } = await srv.call('GET', '/api/menu', undefined, {});
    assert.deepEqual(menu.cakes.find((c) => c.id === RED).allergens, []);
  });
});

// ================================================================ allergenLine (public/js/common.js)
describe('ALG-LINE allergenLine()', () => {
  test('ALG-LINE-P-01 known keys: "Contains: " in <strong>, then icon + label joined by " · "', async () => {
    const r = await line(['gluten', 'milk']);
    assert.deepEqual(r, { tag: 'P', cls: 'allergens', text: 'Contains: 🌾 Gluten (wheat) · 🥛 Milk', strong: 'Contains: ' });
  });

  test('ALG-LINE-P-02 shown in ALLERGENS order, not the order of the keys', async () => {
    assert.equal((await line(['nuts', 'egg', 'gluten'])).text, 'Contains: 🌾 Gluten (wheat) · 🥚 Egg · 🥜 Nuts');
  });

  test('ALG-LINE-P-03 all four', async () => {
    assert.equal((await line(KEYS)).text, 'Contains: 🌾 Gluten (wheat) · 🥛 Milk · 🥚 Egg · 🥜 Nuts');
  });

  test('ALG-LINE-B-04 [] (none of these): "No gluten (wheat), milk, egg or nuts in the recipe." with class "none"', async () => {
    assert.deepEqual(await line([]), {
      tag: 'P', cls: 'allergens none', text: 'No gluten (wheat), milk, egg or nuts in the recipe.', strong: null,
    });
  });

  for (const [what, keys] of [['null', null], ['undefined', undefined], ['a string', 'gluten'], ['an object', {}]]) {
    test(`ALG-LINE-N-05 ${what} (not checked yet): "Allergens: please ask us before ordering."`, async () => {
      assert.deepEqual(await line(keys), { tag: 'P', cls: 'allergens', text: 'Allergens: please ask us before ordering.', strong: null });
    });
  }

  test('ALG-LINE-B-06 the "No …" list reads naturally for one and two allergens', async () => {
    assert.equal((await line([], ALLERGENS.slice(0, 1))).text, 'No gluten (wheat) in the recipe.');
    assert.equal((await line([], ALLERGENS.slice(0, 2))).text, 'No gluten (wheat) or milk in the recipe.');
  });

  // ALG-BUG-01: with keys it can't name (label list missing, e.g. an older /api/menu, or a key it doesn't know),
  // allergenLine said "No … in the recipe." - an allergy-safety claim that wasn't true. It must ask instead.
  test('ALG-LINE-E-07 (ALG-BUG-01) keys but no label list: never "No … in the recipe", ask instead', async () => {
    assert.equal((await line(['gluten', 'nuts'], [])).text, 'Allergens: please ask us before ordering.');
    assert.equal((await line(['gluten'], null)).text, 'Allergens: please ask us before ordering.');
  });

  test('ALG-LINE-E-08 (ALG-BUG-01) a key not in the list (e.g. "soy") is not hidden: ask instead', async () => {
    assert.equal((await line(['soy'])).text, 'Allergens: please ask us before ordering.');
    assert.equal((await line(['gluten', 'soy'])).text, 'Allergens: please ask us before ordering.');
  });

  test('ALG-LINE-E-09 (ALG-BUG-01) [] with no label list cannot name anything: ask instead of "No  in the recipe."', async () => {
    assert.equal((await line([], [])).text, 'Allergens: please ask us before ordering.');
  });

  test('ALG-LINE-E-10 labels with HTML stay text (textContent, no extra elements)', async () => {
    const evil = [{ key: 'x', label: '<img src=x onerror=alert(1)>', icon: '<b>' }];
    await withDocument({}, () => {
      const p = allergenLine(['x'], evil);
      assert.equal(p.textContent, 'Contains: <b> <img src=x onerror=alert(1)>');
      assert.deepEqual(p.children.map((c) => c.tagName), ['STRONG']);
    });
  });
});

// ================================================================ menu and specials pages
/** Runs a page's inline module script with a fake document; returns the elements by id. */
async function runPage(file, importLine, ids, menu) {
  const script = read(file).match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  assert.ok(script.includes(importLine), `${file}: import line changed`);
  await withDocument({ getElementById: (id) => ids[id] ?? null }, async () => {
    const AsyncFunction = (async () => {}).constructor;
    await new AsyncFunction('getJson', 'moneyFormatter', 'formatDate', 'el', 'allergenLine', script.replace(importLine, ''))(
      async () => menu, moneyFormatter, formatDate, el, allergenLine);
  });
  assert.equal(ids.status.removed, true, `${file} failed: ${ids.status.textContent}`);
  return ids;
}
const menuOf = async (change) => (await (await startApp(change)).call('GET', '/api/menu', undefined, {})).body;
const renderIndex = async (menu) => runPage('public/index.html', "import { getJson, moneyFormatter, el, allergenLine } from '/js/common.js';", {
  status: new FakeEl('p'), menu: new FakeEl('div'), footer: new FakeEl('p'), cupcakes: new FakeEl('div'), 'cupcakes-section': new FakeEl('section'),
}, menu);
const renderSpecials = async (menu) => runPage('public/specials.html', "import { getJson, moneyFormatter, formatDate, el, allergenLine } from '/js/common.js';", {
  status: new FakeEl('p'), occasions: new FakeEl('div'), footer: new FakeEl('p'),
}, menu);
const cardOf = (root, heading) => root.findAll(byClass('cake-card')).find((c) => c.find((n) => /^H[23]$/.test(n.tagName) && n.textContent === heading));
const allergenTextOf = (card) => card.findAll(byClass('allergens')).map((p) => p.textContent);

describe('ALG-PAGE allergen lines on the menu and specials pages', () => {
  test('ALG-PAGE-P-01 every menu cake card shows its "Contains: …" line once, right after the description', async () => {
    const page = await renderIndex(await menuOf());
    for (const c of STARTER_CAKES) {
      const card = cardOf(page.menu, c.name);
      assert.ok(card, c.name);
      assert.deepEqual(allergenTextOf(card), [`Contains: ${ALLERGENS.filter((a) => c.allergens.includes(a.key)).map((a) => `${a.icon} ${a.label}`).join(' · ')}`], c.name);
      const body = card.find(byClass('cake-body'));
      const i = body.children.findIndex(byClass('allergens'));
      assert.equal(body.children[i - 1].textContent, (await menuOf()).cakes.find((x) => x.name === c.name).description);
    }
    assert.match(allergenTextOf(cardOf(page.menu, 'Carrot & Walnut'))[0], /🥜 Nuts$/);
  });

  test('ALG-PAGE-P-02 cupcake cards show theirs too: the vegan cupcakes contain only gluten', async () => {
    const page = await renderIndex(await menuOf());
    const vegan = STARTER_CUPCAKES.find((c) => c.vegan);
    assert.deepEqual(allergenTextOf(cardOf(page.cupcakes, vegan.name)), ['Contains: 🌾 Gluten (wheat)']);
  });

  test('ALG-PAGE-P-03 the kitchen note goes after the lead-time line, as <p class="lead-note allergen-note">', async () => {
    const page = await renderIndex(await menuOf());
    const [note] = page.footer.insertedAfter;
    assert.deepEqual([page.footer.insertedAfter.length, note.tagName, note.className, note.textContent],
      [1, 'P', 'lead-note allergen-note', ALLERGEN_NOTE]);
  });

  test('ALG-PAGE-E-04 a cake set to "none of these" says "No … in the recipe."; one not checked yet says "please ask us"', async () => {
    const page = await renderIndex(await menuOf((db) => {
      db.prepare("UPDATE cakes SET allergens = '' WHERE id = 1").run();
      db.prepare('UPDATE cakes SET allergens = NULL WHERE id = 2').run();
    }));
    assert.deepEqual(allergenTextOf(cardOf(page.menu, STARTER_CAKES[0].name)), ['No gluten (wheat), milk, egg or nuts in the recipe.']);
    assert.deepEqual(allergenTextOf(cardOf(page.menu, STARTER_CAKES[1].name)), ['Allergens: please ask us before ordering.']);
  });

  test('ALG-PAGE-E-05 (ALG-BUG-01) an older /api/menu without the allergens list never claims "No …"', async () => {
    const { allergens, allergenNote, ...old } = await menuOf();
    assert.ok(allergens && allergenNote);
    const page = await renderIndex(old);
    for (const c of STARTER_CAKES) assert.deepEqual(allergenTextOf(cardOf(page.menu, c.name)), ['Allergens: please ask us before ordering.']);
  });

  test('ALG-PAGE-P-06 specials cards show their allergens (Christmas Plum Cake: with nuts) and the page has the kitchen note', async () => {
    const page = await renderSpecials(await menuOf());
    const plum = SPECIAL_CAKES.find((c) => c.name === 'Christmas Plum Cake');
    assert.deepEqual(allergenTextOf(cardOf(page.occasions, plum.name)), ['Contains: 🌾 Gluten (wheat) · 🥛 Milk · 🥚 Egg · 🥜 Nuts']);
    for (const c of SPECIAL_CAKES) assert.equal(allergenTextOf(cardOf(page.occasions, c.name)).length, 1, c.name);
    assert.deepEqual(page.footer.insertedAfter.map((n) => [n.className, n.textContent]), [['lead-note allergen-note', ALLERGEN_NOTE]]);
  });

  test('ALG-PAGE-P-07 the styles exist: .allergens and the muted .allergens.none', () => {
    const css = read('public/styles.css');
    assert.match(css, /\.allergens \{[^}]*font-size/);
    assert.match(css, /\.allergens\.none \{[^}]*color: var\(--muted\)/);
  });
});

// ================================================================ owner's cakes page
describe('ALG-ADM allergens on /admin/cakes', () => {
  const html = read('views/admin-cakes.html');
  const slice = (start, endMark) => {
    const s = html.indexOf(start);
    const e = html.indexOf(endMark, s);
    assert.ok(s > 0 && e > s, start);
    return html.slice(s, e);
  };
  // The allergen block of the page script: tick boxes, the table summary, setAllergens and the change rule.
  const BLOCK = slice('    // Allergen tick boxes.', '    async function load() {');

  function adminForm() {
    const form = new FakeEl('form');
    const boxes = new FakeEl('div');
    const unknownBox = new FakeEl('input');
    unknownBox.checked = true; // ticked in the markup
    form.append(boxes, unknownBox);
    form.querySelectorAll = (sel) => { assert.equal(sel, 'input[name="allergen"]'); return form.findAll((n) => n.tagName === 'INPUT' && n.name === 'allergen'); };
    const ids = { 'allergens-unknown': unknownBox, 'allergen-boxes': boxes };
    return withDocument({ getElementById: (id) => ids[id] }, () => {
      const api = new Function('form', 'el', 'allergenList', `${BLOCK}; return { renderAllergenBoxes, allergenSummary, setAllergens, unknownBox, allergenBoxes };`)(form, el, ALLERGENS);
      api.renderAllergenBoxes();
      api.change = (target) => { for (const fn of form.listeners.change) fn({ target }); };
      api.box = (key) => api.allergenBoxes().find((b) => b.value === key);
      api.ticked = () => api.allergenBoxes().filter((b) => b.checked).map((b) => b.value);
      // The value the submit handler sends (the same expression as on the page).
      const expr = html.match(/allergens: (unknownBox\.checked \? null : allergenBoxes\(\)[^\n]*\)),\n/)[1];
      api.sent = new Function('unknownBox', 'allergenBoxes', `return ${expr};`).bind(null, unknownBox, api.allergenBoxes);
      return api;
    });
  }

  test('ALG-ADM-P-01 the form has one tick box per allergen (name="allergen") plus "Not checked yet", ticked by default', async () => {
    const f = await adminForm();
    assert.deepEqual(f.allergenBoxes().map((b) => [b.value, b.getAttribute('type'), b.checked]), KEYS.map((k) => [k, 'checkbox', false]));
    const labels = f.allergenBoxes().map((b) => b);
    assert.equal(labels.length, 4);
    assert.match(html, /<input type="checkbox" id="allergens-unknown" checked> Not checked yet/);
    assert.equal(f.unknownBox.checked, true);
    assert.equal(f.sent(), null); // a new cake with nothing changed is saved as "not checked yet"
  });

  test('ALG-ADM-P-02 ticking an allergen unticks "Not checked yet"; the form sends the ticked keys', async () => {
    const f = await adminForm();
    f.box('nuts').checked = true; f.change(f.box('nuts'));
    f.box('gluten').checked = true; f.change(f.box('gluten'));
    assert.equal(f.unknownBox.checked, false);
    assert.deepEqual(f.sent(), ['gluten', 'nuts']);
  });

  test('ALG-ADM-P-03 ticking "Not checked yet" unticks every allergen and sends null', async () => {
    const f = await adminForm();
    f.setAllergens(['milk', 'egg']);
    f.unknownBox.checked = true; f.change(f.unknownBox);
    assert.deepEqual(f.ticked(), []);
    assert.equal(f.sent(), null);
  });

  test('ALG-ADM-B-04 unticking every allergen (and not "Not checked yet") sends [] = "none of these"', async () => {
    const f = await adminForm();
    f.setAllergens(['milk']);
    f.box('milk').checked = false; f.change(f.box('milk'));
    assert.equal(f.unknownBox.checked, false); // unticking does not bring "not checked yet" back
    assert.deepEqual(f.sent(), []);
  });

  test('ALG-ADM-P-05 editing sets the boxes from the saved value: list, [] and null', async () => {
    const f = await adminForm();
    f.setAllergens(['gluten', 'egg']);
    assert.deepEqual([f.ticked(), f.unknownBox.checked], [['gluten', 'egg'], false]);
    f.setAllergens([]);
    assert.deepEqual([f.ticked(), f.unknownBox.checked], [[], false]);
    f.setAllergens(null);
    assert.deepEqual([f.ticked(), f.unknownBox.checked], [[], true]);
  });

  test('ALG-ADM-P-06 the table line: names, "none of these", "not checked yet", and the design item', async () => {
    const f = await adminForm();
    assert.equal(f.allergenSummary({ category: 'cake', allergens: ['gluten', 'nuts'] }), 'Allergens: Gluten (wheat), Nuts');
    assert.equal(f.allergenSummary({ category: 'cupcake', allergens: [] }), 'Allergens: none of these');
    assert.equal(f.allergenSummary({ category: 'cake', allergens: null }), 'Allergens: not checked yet');
    assert.equal(f.allergenSummary({ category: 'custom', allergens: null }), "Allergens: from the customer's choices");
  });

  test('ALG-ADM-P-07 Hide/Show sends the cake\'s saved allergens back, so they are kept (payloadFrom)', async () => {
    const payloadFrom = new Function(`${slice('    function payloadFrom(c) {', '\n    async function setAvailable')}; return payloadFrom;`)();
    const { call, stored } = await startApp();
    const { body } = await call('GET', '/api/admin/cakes');
    const red = body.cakes.find((c) => c.id === idOf('Red Velvet'));
    assert.deepEqual(payloadFrom(red).allergens, ['gluten', 'milk', 'egg']);
    assert.equal((await call('PUT', `/api/admin/cakes/${red.id}`, { ...payloadFrom(red), available: false })).status, 200);
    assert.equal(stored(red.id), 'gluten,milk,egg');
    // and a cake not checked yet stays not checked yet
    const custom = body.cakes.find((c) => c.id === CUSTOM_ID);
    await call('PUT', `/api/admin/cakes/${CUSTOM_ID}`, { ...payloadFrom(custom), available: false });
    assert.equal(stored(CUSTOM_ID), null);
  });

  test('ALG-ADM-E-08 the page never uses innerHTML for the allergen boxes or summary', () => {
    assert.doesNotMatch(BLOCK, /innerHTML|outerHTML|insertAdjacentHTML/);
  });
});
