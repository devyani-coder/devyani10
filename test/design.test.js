// Cupcakes and "Design your own cake" (test cycle 2026-12-09, docs/test-reports/2026-12-09-cupcakes-design.md).
// Case IDs: DES-* validateDesign, DORD-* validateOrder, DAPI-* HTTP API, DADM-* owner's cakes API, DDB-* database.
// In-memory databases or files under the OS temp folder only; never data/cakes.db. Fixed clock.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { validateOrder, priceCents, sizesFor, addDays } from '../src/orders.js';
import { validateDesign, choiceLabel, DESIGN_GROUPS } from '../src/design.js';
import { validateCake } from '../src/cakes.js';
import {
  SIZES, CUPCAKE_SIZES, ALL_SIZES, STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES, CUSTOM_CAKE, DESIGN_OPTIONS,
  DELIVERY_FEE_CENTS, MIN_LEAD_DAYS, MAX_MESSAGE_LENGTH,
} from '../src/config.js';

const PASSWORD = 'test-secret';
const ADMIN = { authorization: `Basic ${Buffer.from(`owner:${PASSWORD}`).toString('base64')}` };
const JSON_HEADERS = { 'content-type': 'application/json' };
const NOW = new Date(2026, 11, 9, 12, 0, 0); // 9 Dec 2026, local
const TODAY = '2026-12-09';
const NEEDED = addDays(TODAY, MIN_LEAD_DAYS + 1);

// Seeded ids: starters, specials, cupcakes, then the design-your-own item.
const FIRST_CUPCAKE = STARTER_CAKES.length + SPECIAL_CAKES.length + 1;
const CUP = (name) => FIRST_CUPCAKE + STARTER_CUPCAKES.findIndex((c) => c.name === name);
const VANILLA_CUP = CUP('Vanilla Sprinkle Cupcakes');
const VEGAN_CUP = CUP('Vegan Chocolate Cupcakes');
const CUSTOM_ID = FIRST_CUPCAKE + STARTER_CUPCAKES.length;
const SEEDED = CUSTOM_ID;
const PLUM_ID = STARTER_CAKES.length + 1; // Christmas Plum Cake

const choice = (group, key) => DESIGN_OPTIONS[group].choices.find((c) => c.key === key);
const REGULAR_DESIGN = { diet: 'regular', sponge: 'vanilla', flour: 'regular', filling: 'vanilla-buttercream', topping: 'none' };
const VEGAN_DESIGN = { diet: 'vegan', sponge: 'chocolate', flour: 'ragi', filling: 'strawberry-compote', topping: 'fresh-fruit' };
const extrasOf = (d) => DESIGN_GROUPS.reduce((sum, g) => sum + choice(g, d[g]).extraCents, 0);

// ================================================================ helpers
const servers = [];
const dirs = [];
afterEach(async () => {
  while (servers.length) await servers.pop().close();
  while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
});
async function server(db = openDb(':memory:')) {
  const app = createApp({ db, adminPassword: PASSWORD, now: () => NOW });
  const s = await new Promise((resolve) => { const x = app.listen(0, '127.0.0.1', () => resolve(x)); });
  const srv = {
    db,
    base: `http://127.0.0.1:${s.address().port}`,
    close: () => new Promise((r) => { s.closeAllConnections(); s.close(r); }).then(() => { if (db.isOpen) db.close(); }),
  };
  servers.push(srv);
  return srv;
}
const getJson = async (srv, path, headers = {}) => {
  const res = await fetch(`${srv.base}${path}`, { headers });
  assert.equal(res.status, 200, path);
  return res.json();
};
const order = (overrides = {}) => ({
  cakeId: 1, size: '6in', neededOn: NEEDED, fulfilment: 'pickup',
  customerName: 'Asha', email: 'asha@example.com', phone: '98765 43210', ...overrides,
});
async function postOrder(srv, body) {
  const res = await fetch(`${srv.base}/api/orders`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const send = (srv, method, path, body) =>
  fetch(`${srv.base}${path}`, { method, headers: { ...ADMIN, ...JSON_HEADERS }, body: JSON.stringify(body) });
const orderCount = (srv) => srv.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
const cakeRow = (db, id) => ({ ...db.prepare('SELECT id, name, category, vegan, occasion, available FROM cakes WHERE id = ?').get(id) });
const tempFile = () => {
  const dir = mkdtempSync(join(tmpdir(), 'cake-design-test-'));
  dirs.push(dir);
  return join(dir, 'cakes.db');
};

// ================================================================ config sanity
describe('DES-CFG design options and cupcake sizes in config.js', () => {
  test('DES-CFG-01 groups are diet, sponge, flour, filling, topping, in that order (the summary order)', () => {
    assert.deepEqual(DESIGN_GROUPS, ['diet', 'sponge', 'flour', 'filling', 'topping']);
  });

  test('DES-CFG-02 keys are unique per group and every extra is a whole, non-negative number of paise', () => {
    for (const g of DESIGN_GROUPS) {
      const keys = DESIGN_OPTIONS[g].choices.map((c) => c.key);
      assert.equal(new Set(keys).size, keys.length, g);
      for (const c of DESIGN_OPTIONS[g].choices) assert.ok(Number.isInteger(c.extraCents) && c.extraCents >= 0, `${g}/${c.key}`);
    }
  });

  // The order form only marks/disables fillings and toppings for vegan cakes; that is only right while
  // every sponge and flour is vegan (the server checks all groups).
  test('DES-CFG-03 every sponge and flour is vegan, and at least one filling and topping are, so a vegan cake is always possible', () => {
    assert.deepEqual(DESIGN_OPTIONS.sponge.choices.filter((c) => !c.vegan), []);
    assert.deepEqual(DESIGN_OPTIONS.flour.choices.filter((c) => !c.vegan), []);
    assert.ok(DESIGN_OPTIONS.filling.choices.some((c) => c.vegan));
    assert.ok(DESIGN_OPTIONS.topping.choices.some((c) => c.vegan));
  });

  test('DES-CFG-04 ragi, oat, whole wheat and almond flours are offered; almond is marked "contains nuts"', () => {
    assert.deepEqual(DESIGN_OPTIONS.flour.choices.map((c) => c.key), ['regular', 'whole-wheat', 'ragi', 'oat', 'almond']);
    assert.equal(choice('flour', 'almond').note, 'contains nuts');
    assert.deepEqual(DESIGN_OPTIONS.diet.choices.map((c) => [c.key, c.extraCents]), [['regular', 0], ['eggless', 5000], ['vegan', 15000]]);
  });

  test('DES-CFG-05 cupcakes come in boxes of 6 (+0) and 12 (+₹400); ALL_SIZES has both sets with no key clash', () => {
    assert.deepEqual(CUPCAKE_SIZES, { box6: { label: 'Box of 6', extraCents: 0 }, box12: { label: 'Box of 12', extraCents: 40000 } });
    assert.deepEqual(ALL_SIZES, { ...SIZES, ...CUPCAKE_SIZES });
    assert.equal(Object.keys(ALL_SIZES).length, Object.keys(SIZES).length + Object.keys(CUPCAKE_SIZES).length);
  });
});

// ================================================================ validateDesign
describe('DES validateDesign', () => {
  test('DES-P-01 a regular design: choices, no extra, not vegan, readable summary', () => {
    assert.deepEqual(validateDesign(REGULAR_DESIGN), {
      design: {
        choices: REGULAR_DESIGN, extraCents: 0, vegan: false,
        summary: 'Regular · Vanilla sponge · Regular (refined wheat) flour · Vanilla buttercream filling · No topping',
      },
    });
  });

  test('DES-P-02 the vegan example from the order page: extras ₹150 + ₹100 + ₹50 + ₹100 and its summary', () => {
    const { design } = validateDesign(VEGAN_DESIGN);
    assert.deepEqual(design, {
      choices: VEGAN_DESIGN, extraCents: 40000, vegan: true,
      summary: 'Vegan (no eggs or dairy) · Chocolate sponge · Ragi (finger millet) flour · Strawberry compote filling · Fresh fruit topping',
    });
  });

  test('DES-P-03 every combination is checked correctly: extras add up, and only vegan conflicts are refused', () => {
    let accepted = 0;
    let refused = 0;
    const [diets, sponges, flours, fillings, toppings] = DESIGN_GROUPS.map((g) => DESIGN_OPTIONS[g].choices);
    for (const diet of diets) for (const sponge of sponges) for (const flour of flours) for (const filling of fillings) for (const topping of toppings) {
      const input = { diet: diet.key, sponge: sponge.key, flour: flour.key, filling: filling.key, topping: topping.key };
      const result = validateDesign(input);
      const conflict = diet.key === 'vegan' && (!filling.vegan || !topping.vegan);
      if (conflict) {
        refused++;
        assert.ok(result.errors, JSON.stringify(input));
      } else {
        accepted++;
        assert.equal(result.design.extraCents, diet.extraCents + sponge.extraCents + flour.extraCents + filling.extraCents + topping.extraCents);
        assert.equal(result.design.vegan, diet.key === 'vegan');
      }
    }
    assert.equal(accepted + refused, diets.length * sponges.length * flours.length * fillings.length * toppings.length);
    assert.ok(refused > 0 && accepted > 0);
  });

  test('DES-P-04 eggless adds ₹50 and is not vegan', () => {
    const { design } = validateDesign({ ...REGULAR_DESIGN, diet: 'eggless' });
    assert.deepEqual([design.extraCents, design.vegan, design.summary.split(' · ')[0]], [5000, false, 'Eggless']);
  });

  test('DES-P-05 notes are shown in brackets: almond flour and toasted almonds say "contains nuts"', () => {
    const { design } = validateDesign({ ...REGULAR_DESIGN, flour: 'almond', topping: 'toasted-almonds' });
    assert.equal(design.summary,
      'Regular · Vanilla sponge · Almond flour (contains nuts) flour · Vanilla buttercream filling · Toasted almonds (contains nuts) topping');
    assert.equal(design.extraCents, 20000 + 8000);
  });

  test('DES-P-06 choiceLabel adds the note only when there is one', () => {
    assert.equal(choiceLabel(choice('flour', 'almond')), 'Almond flour (contains nuts)');
    assert.equal(choiceLabel(choice('flour', 'oat')), 'Oat flour');
  });

  test('DES-E-07 spaces around keys are trimmed', () => {
    const padded = Object.fromEntries(Object.entries(VEGAN_DESIGN).map(([k, v]) => [k, `  ${v}\t`]));
    assert.deepEqual(validateDesign(padded).design.choices, VEGAN_DESIGN);
  });

  test('DES-E-08 extra keys are ignored: a sent price, extraCents or summary changes nothing', () => {
    const { design } = validateDesign({ ...VEGAN_DESIGN, extraCents: -999999, price: 0, summary: '<b>free</b>', vegan: false });
    assert.deepEqual(design, validateDesign(VEGAN_DESIGN).design);
  });

  const MISSING = {
    'design-diet': 'Please choose a recipe.',
    'design-sponge': 'Please choose a sponge.',
    'design-flour': 'Please choose a flour.',
    'design-filling': 'Please choose a filling.',
    'design-topping': 'Please choose a topping.',
  };

  for (const g of DESIGN_GROUPS) {
    test(`DES-N-09 ${g} missing: only "design-${g}" is reported`, () => {
      const { [g]: _, ...rest } = REGULAR_DESIGN;
      assert.deepEqual(validateDesign(rest), { errors: { [`design-${g}`]: MISSING[`design-${g}`] } });
    });

    for (const bad of ['', '   ', 'nope', 'VANILLA', 'Regular', 0, 1, true, null, ['vanilla'], { key: 'vanilla' }, 'toString', '__proto__']) {
      test(`DES-N-10 ${g} = ${JSON.stringify(bad)} is refused`, () => {
        assert.deepEqual(validateDesign({ ...REGULAR_DESIGN, [g]: bad }), { errors: { [`design-${g}`]: MISSING[`design-${g}`] } });
      });
    }
  }

  for (const input of [undefined, null, '', 'vegan', 42, true, [], ['regular', 'vanilla'], () => {}]) {
    test(`DES-N-11 not an object (${typeof input === 'function' ? 'function' : JSON.stringify(input)}): every group is reported`, () => {
      assert.deepEqual(validateDesign(input), { errors: MISSING });
    });
  }

  test('DES-E-12 a JSON "__proto__" key does not supply the choices', () => {
    assert.deepEqual(validateDesign(JSON.parse(`{"__proto__": ${JSON.stringify(REGULAR_DESIGN)}}`)), { errors: MISSING });
  });

  for (const f of DESIGN_OPTIONS.filling.choices.filter((c) => !c.vegan)) {
    test(`DES-N-13 vegan cake with the non-vegan filling "${f.key}" is refused with its name`, () => {
      assert.deepEqual(validateDesign({ ...VEGAN_DESIGN, filling: f.key }),
        { errors: { 'design-filling': `${f.label} isn't vegan. Please choose one marked Vegan.` } });
    });
  }
  for (const t of DESIGN_OPTIONS.topping.choices.filter((c) => !c.vegan)) {
    test(`DES-N-14 vegan cake with the non-vegan topping "${t.key}" is refused with its name`, () => {
      assert.deepEqual(validateDesign({ ...VEGAN_DESIGN, topping: t.key }),
        { errors: { 'design-topping': `${t.label} isn't vegan. Please choose one marked Vegan.` } });
    });
  }

  test('DES-N-15 both conflicts at once are both reported', () => {
    assert.deepEqual(validateDesign({ ...VEGAN_DESIGN, filling: 'cream-cheese', topping: 'sprinkles' }), {
      errors: {
        'design-filling': "Cream cheese isn't vegan. Please choose one marked Vegan.",
        'design-topping': "Rainbow sprinkles isn't vegan. Please choose one marked Vegan.",
      },
    });
  });

  test('DES-N-16 vegan with a missing topping and a non-vegan filling reports both, each with its own message', () => {
    const { topping, ...rest } = VEGAN_DESIGN;
    assert.deepEqual(validateDesign({ ...rest, filling: 'salted-caramel' }).errors, {
      'design-filling': "Salted caramel isn't vegan. Please choose one marked Vegan.",
      'design-topping': 'Please choose a topping.',
    });
  });

  test('DES-B-17 eggless (not vegan) may use any filling and topping', () => {
    assert.equal(validateDesign({ ...REGULAR_DESIGN, diet: 'eggless', filling: 'cream-cheese', topping: 'sprinkles' }).errors, undefined);
  });

  test('DES-B-18 the most and least expensive designs: ₹580 (vegan, red velvet, almond, coconut ganache, fresh fruit) and ₹0', () => {
    const max = { diet: 'vegan', sponge: 'red-velvet', flour: 'almond', filling: 'coconut-ganache', topping: 'fresh-fruit' };
    const maxSum = DESIGN_GROUPS.reduce((s, g) => s + Math.max(...DESIGN_OPTIONS[g].choices.map((c) => c.extraCents)), 0);
    assert.equal(validateDesign(max).design.extraCents, 58000);
    assert.equal(maxSum, 58000); // no other combination costs more
    assert.equal(validateDesign(REGULAR_DESIGN).design.extraCents, 0);
  });
});

// ================================================================ validateOrder / priceCents (pure)
describe('DORD validateOrder for cupcakes and designed cakes', () => {
  const CAKES = {
    1: { id: 1, base_price_cents: 85000, available: 1, occasion: null, category: 'cake' },
    2: { id: 2, base_price_cents: 110000, available: 1, occasion: 'christmas', category: 'cake' },
    3: { id: 3, base_price_cents: 45000, available: 1, occasion: null, category: 'cupcake' },
    4: { id: 4, base_price_cents: 70000, available: 1, occasion: null, category: 'custom' },
    5: { id: 5, base_price_cents: 70000, available: 0, occasion: null, category: 'custom' },
  };
  const ctx = { findCake: (id) => CAKES[id], today: TODAY };
  const input = (o) => order({ cakeId: 1, ...o });

  test('DORD-P-01 sizesFor: boxes for cupcakes, cake sizes for everything else (and for no cake)', () => {
    assert.equal(sizesFor(CAKES[3]), CUPCAKE_SIZES);
    for (const c of [CAKES[1], CAKES[2], CAKES[4], undefined, null]) assert.equal(sizesFor(c), SIZES);
  });

  test('DORD-P-02 priceCents: base + size extra (by category) + design extras + delivery', () => {
    assert.equal(priceCents({ basePriceCents: 45000, size: 'box12', fulfilment: 'delivery', category: 'cupcake' }), 45000 + 40000 + DELIVERY_FEE_CENTS);
    assert.equal(priceCents({ basePriceCents: 70000, size: '10in', fulfilment: 'pickup', category: 'custom', designExtraCents: 40000 }), 70000 + 60000 + 40000);
    assert.equal(priceCents({ basePriceCents: 85000, size: '8in', fulfilment: 'pickup' }), 85000 + 30000); // old callers
  });

  test('DORD-P-03 a designed cake saves the summary and adds the extras', () => {
    const { order: o, errors } = validateOrder(input({ cakeId: 4, size: '8in', design: VEGAN_DESIGN }), ctx);
    assert.equal(errors, undefined);
    assert.equal(o.design, validateDesign(VEGAN_DESIGN).design.summary);
    assert.equal(o.totalCents, 70000 + 30000 + 40000);
  });

  test('DORD-N-04 a designed cake without design reports all five groups, alongside other field errors', () => {
    const { errors } = validateOrder(input({ cakeId: 4, design: undefined, email: 'x' }), ctx);
    assert.deepEqual(Object.keys(errors).sort(), ['design-diet', 'design-filling', 'design-flour', 'design-sponge', 'design-topping', 'email']);
  });

  test('DORD-N-05 a hidden design-your-own item: only "choose a cake", no design errors', () => {
    assert.deepEqual(validateOrder(input({ cakeId: 5 }), ctx).errors, { cakeId: 'Please choose a cake from the menu.' });
  });

  test('DORD-E-06 a design sent with a regular cake or a special is ignored (no design, no extra)', () => {
    const r = validateOrder(input({ cakeId: 1, design: VEGAN_DESIGN }), ctx).order;
    assert.deepEqual([r.design, r.totalCents], ['', 85000]);
    const s = validateOrder(input({ cakeId: 2, neededOn: '2026-12-24', design: { diet: 'nope' } }), ctx);
    assert.equal(s.errors, undefined);
    assert.deepEqual([s.order.design, s.order.totalCents], ['', 110000]);
  });

  for (const [size, extra] of [['box6', 0], ['box12', 40000]]) {
    test(`DORD-P-07 cupcakes in "${size}" cost base + ${extra / 100}`, () => {
      assert.equal(validateOrder(input({ cakeId: 3, size }), ctx).order.totalCents, 45000 + extra);
    });
  }

  for (const size of ['6in', '8in', '10in', '', 'BOX6', 'box24', 'toString']) {
    test(`DORD-N-08 cupcakes in ${JSON.stringify(size)}: "Please choose a box size."`, () => {
      assert.deepEqual(validateOrder(input({ cakeId: 3, size }), ctx).errors, { size: 'Please choose a box size.' });
    });
  }

  for (const cakeId of [1, 2, 4]) {
    test(`DORD-N-09 cake ${cakeId} (not cupcakes) in "box6": "Please choose a size."`, () => {
      assert.equal(validateOrder(input({ cakeId, size: 'box6', design: REGULAR_DESIGN, neededOn: '2026-12-24' }), ctx).errors.size, 'Please choose a size.');
    });
  }

  test('DORD-B-10 cupcakes: a message longer than the limit is dropped, not refused', () => {
    const { order: o, errors } = validateOrder(input({ cakeId: 3, size: 'box6', message: 'x'.repeat(MAX_MESSAGE_LENGTH + 50) }), ctx);
    assert.equal(errors, undefined);
    assert.equal(o.message, '');
  });

  test('DORD-B-11 a cake still refuses a message one over the limit', () => {
    assert.ok(validateOrder(input({ message: 'x'.repeat(MAX_MESSAGE_LENGTH + 1) }), ctx).errors.message);
  });
});

// ================================================================ /api/menu
describe('DAPI /api/menu', () => {
  test('DAPI-P-01 cakes are only the regular cakes; cupcakes, customCake, designOptions and cupcakeSizes are added', async () => {
    const menu = await getJson(await server(), '/api/menu');
    assert.deepEqual(menu.cakes.map((c) => c.name), STARTER_CAKES.map((c) => c.name));
    assert.deepEqual(menu.cupcakes.map((c) => [c.id, c.name, c.base_price_cents, Boolean(c.vegan)]),
      STARTER_CUPCAKES.map((c, i) => [FIRST_CUPCAKE + i, c.name, c.basePriceCents, c.vegan]));
    assert.deepEqual(Object.keys(menu.cupcakes[0]).sort(),
      ['base_price_cents', 'description', 'flavour', 'id', 'image_url', 'name', 'recipe', 'vegan']);
    assert.deepEqual(menu.customCake, {
      id: CUSTOM_ID, name: CUSTOM_CAKE.name, description: CUSTOM_CAKE.description, flavour: CUSTOM_CAKE.flavour,
      base_price_cents: CUSTOM_CAKE.basePriceCents, image_url: null,
    });
    assert.deepEqual(menu.designOptions, DESIGN_OPTIONS);
    assert.deepEqual(menu.cupcakeSizes, CUPCAKE_SIZES);
    assert.deepEqual(menu.sizes, SIZES); // cake sizes unchanged for the form
    assert.equal(menu.specials.some((c) => c.id === CUSTOM_ID || c.id === VANILLA_CUP), false);
  });

  test('DAPI-E-02 hiding the design-your-own item gives customCake: null; hiding a cupcake removes it', async () => {
    const srv = await server();
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id IN (?, ?)').run(CUSTOM_ID, VANILLA_CUP);
    const menu = await getJson(srv, '/api/menu');
    assert.equal(menu.customCake, null);
    assert.equal(menu.cupcakes.some((c) => c.id === VANILLA_CUP), false);
    assert.equal(menu.cupcakes.length, STARTER_CUPCAKES.length - 1);
  });

  test('DAPI-E-03 a cake the owner switches to cupcakes moves from cakes to cupcakes', async () => {
    const srv = await server();
    srv.db.prepare("UPDATE cakes SET category = 'cupcake' WHERE id = 2").run();
    const menu = await getJson(srv, '/api/menu');
    assert.equal(menu.cakes.some((c) => c.id === 2), false);
    assert.equal(menu.cupcakes.at(0).id, 2);
  });
});

// ================================================================ /api/orders
describe('DAPI orders for designed cakes and cupcakes', () => {
  const COMBOS = [
    { design: VEGAN_DESIGN, size: '8in', fulfilment: 'pickup', total: 70000 + 30000 + 40000 }, // ₹1,400 (checked in a browser)
    { design: REGULAR_DESIGN, size: '6in', fulfilment: 'pickup', total: 70000 },
    { design: { ...REGULAR_DESIGN, diet: 'eggless', sponge: 'red-velvet', flour: 'almond', filling: 'cream-cheese', topping: 'toasted-almonds' },
      size: '10in', fulfilment: 'delivery', total: 70000 + 60000 + 5000 + 5000 + 20000 + 8000 + 8000 + DELIVERY_FEE_CENTS },
    { design: { ...VEGAN_DESIGN, flour: 'oat', filling: 'coconut-ganache', topping: 'dark-chocolate' },
      size: '6in', fulfilment: 'delivery', total: 70000 + 15000 + 8000 + 8000 + 6000 + DELIVERY_FEE_CENTS },
  ];
  COMBOS.forEach((c, i) => {
    test(`DAPI-P-04.${i + 1} designed cake ${c.size} ${c.fulfilment}: total ${c.total / 100}, design saved and shown`, async () => {
      const srv = await server();
      const res = await postOrder(srv, order({ cakeId: CUSTOM_ID, size: c.size, fulfilment: c.fulfilment, address: '1 MG Road', design: c.design }));
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(c.total, CUSTOM_CAKE.basePriceCents + SIZES[c.size].extraCents + extrasOf(c.design) + (c.fulfilment === 'delivery' ? DELIVERY_FEE_CENTS : 0));
      const { order: o, sizes } = await getJson(srv, `/api/orders/${res.body.ref}`);
      assert.deepEqual([o.cake_name, o.total_cents, o.design], [CUSTOM_CAKE.name, c.total, validateDesign(c.design).design.summary]);
      assert.deepEqual(sizes, ALL_SIZES);
      const admin = (await getJson(srv, '/api/admin/orders', ADMIN)).orders.find((x) => x.ref === res.body.ref);
      assert.equal(admin.design, o.design);
    });
  });

  test('DAPI-N-05 designed cake without design: 400 with the five design errors, nothing saved', async () => {
    const srv = await server();
    const res = await postOrder(srv, order({ cakeId: CUSTOM_ID }));
    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(res.body.errors).sort(), ['design-diet', 'design-filling', 'design-flour', 'design-sponge', 'design-topping']);
    assert.equal(orderCount(srv), 0);
  });

  test('DAPI-N-06 vegan with butter-cream filling and sprinkles: 400 with both messages, nothing saved', async () => {
    const srv = await server();
    const res = await postOrder(srv, order({ cakeId: CUSTOM_ID, design: { ...VEGAN_DESIGN, filling: 'vanilla-buttercream', topping: 'sprinkles' } }));
    assert.equal(res.status, 400);
    assert.deepEqual(res.body.errors, {
      'design-filling': "Vanilla buttercream isn't vegan. Please choose one marked Vegan.",
      'design-topping': "Rainbow sprinkles isn't vegan. Please choose one marked Vegan.",
    });
    assert.equal(orderCount(srv), 0);
  });

  test('DAPI-N-07 a hidden design-your-own item cannot be ordered, even with a valid design', async () => {
    const srv = await server();
    srv.db.prepare('UPDATE cakes SET available = 0 WHERE id = ?').run(CUSTOM_ID);
    const res = await postOrder(srv, order({ cakeId: CUSTOM_ID, design: REGULAR_DESIGN }));
    assert.deepEqual([res.status, res.body.errors], [400, { cakeId: 'Please choose a cake from the menu.' }]);
  });

  test('DAPI-E-08 a design sent for a regular cake is ignored: price and design unchanged', async () => {
    const srv = await server();
    const res = await postOrder(srv, order({ cakeId: 1, size: '8in', design: VEGAN_DESIGN }));
    assert.equal(res.status, 201);
    const { order: o } = await getJson(srv, `/api/orders/${res.body.ref}`);
    assert.deepEqual([o.design, o.total_cents], ['', STARTER_CAKES[0].basePriceCents + SIZES['8in'].extraCents]);
  });

  test('DAPI-E-09 a design sent for a special is ignored; its date rules still apply', async () => {
    const srv = await server();
    const ok = await postOrder(srv, order({ cakeId: PLUM_ID, neededOn: '2026-12-25', design: { ...VEGAN_DESIGN, filling: 'cream-cheese' } }));
    assert.equal(ok.status, 201);
    assert.equal((await getJson(srv, `/api/orders/${ok.body.ref}`)).order.design, '');
    const early = await postOrder(srv, order({ cakeId: PLUM_ID, neededOn: '2026-12-17', design: VEGAN_DESIGN }));
    assert.deepEqual(Object.keys(early.body.errors), ['neededOn']);
  });

  for (const [size, extra] of [['box6', 0], ['box12', 40000]]) {
    for (const fulfilment of ['pickup', 'delivery']) {
      test(`DAPI-P-10 Vegan Chocolate Cupcakes, ${size}, ${fulfilment}: correct total, message dropped`, async () => {
        const srv = await server();
        const res = await postOrder(srv, order({ cakeId: VEGAN_CUP, size, fulfilment, address: '1 MG Road', message: 'Happy Birthday' }));
        assert.equal(res.status, 201, JSON.stringify(res.body));
        const { order: o } = await getJson(srv, `/api/orders/${res.body.ref}`);
        const fee = fulfilment === 'delivery' ? DELIVERY_FEE_CENTS : 0;
        assert.deepEqual([o.size, o.message, o.design, o.total_cents], [size, '', '', 55000 + extra + fee]);
      });
    }
  }

  test('DAPI-P-11 the browser-checked prices: Red Velvet / Vegan cupcakes ₹550 (box of 6) and ₹950 (box of 12)', () => {
    for (const name of ['Red Velvet Cupcakes', 'Vegan Chocolate Cupcakes']) {
      const base = STARTER_CUPCAKES.find((c) => c.name === name).basePriceCents;
      assert.deepEqual([priceCents({ basePriceCents: base, size: 'box6', fulfilment: 'pickup', category: 'cupcake' }),
        priceCents({ basePriceCents: base, size: 'box12', fulfilment: 'pickup', category: 'cupcake' })], [55000, 95000]);
    }
  });

  for (const size of ['6in', '8in', '10in']) {
    test(`DAPI-N-12 cupcakes in cake size ${size}: 400 "Please choose a box size."`, async () => {
      const srv = await server();
      const res = await postOrder(srv, order({ cakeId: VANILLA_CUP, size }));
      assert.deepEqual([res.status, res.body.errors], [400, { size: 'Please choose a box size.' }]);
      assert.equal(orderCount(srv), 0);
    });
  }

  test('DAPI-N-13 a regular cake in a box size: 400 "Please choose a size."', async () => {
    const res = await postOrder(await server(), order({ cakeId: 1, size: 'box12' }));
    assert.deepEqual([res.status, res.body.errors], [400, { size: 'Please choose a size.' }]);
  });

  test('DAPI-E-14 the admin order list labels box sizes (sizes include ALL_SIZES)', async () => {
    const srv = await server();
    await postOrder(srv, order({ cakeId: VANILLA_CUP, size: 'box12' }));
    const data = await getJson(srv, '/api/admin/orders', ADMIN);
    assert.deepEqual(data.sizes, ALL_SIZES);
    assert.equal(data.sizes[data.orders[0].size].label, 'Box of 12');
  });
});

// ================================================================ owner's cakes API
describe('DADM owner\'s cakes: category and vegan', () => {
  const cake = (o = {}) => ({ name: 'Mango Cupcakes', description: 'Mango cupcakes.', flavour: 'Mango', basePriceCents: 48000, available: true, ...o });

  test('DADM-P-01 adding cupcakes marked vegan: listed with category and vegan, shown under cupcakes on the menu', async () => {
    const srv = await server();
    const res = await send(srv, 'POST', '/api/admin/cakes', cake({ category: 'cupcake', vegan: true }));
    assert.equal(res.status, 201);
    const { id } = await res.json();
    const listed = (await getJson(srv, '/api/admin/cakes', ADMIN)).cakes.find((c) => c.id === id);
    assert.deepEqual([listed.category, listed.vegan], ['cupcake', true]);
    const menu = await getJson(srv, '/api/menu');
    assert.ok(menu.cupcakes.some((c) => c.id === id && c.vegan));
    assert.equal(menu.cakes.some((c) => c.id === id), false);
  });

  test('DADM-P-02 category and vegan left out: a cake, not vegan', async () => {
    const srv = await server();
    const { id } = await (await send(srv, 'POST', '/api/admin/cakes', cake())).json();
    assert.deepEqual([cakeRow(srv.db, id).category, cakeRow(srv.db, id).vegan], ['cake', 0]);
  });

  for (const bad of ['custom', 'Cupcake', 'CAKE', '', ' cake', null, 1, true, ['cake'], { c: 1 }]) {
    test(`DADM-N-03 category ${JSON.stringify(bad)} is refused with 400 and nothing is saved`, async () => {
      const srv = await server();
      const res = await send(srv, 'POST', '/api/admin/cakes', cake({ category: bad }));
      assert.deepEqual([res.status, (await res.json()).errors], [400, { category: 'Please choose cake or cupcake.' }]);
      assert.equal(srv.db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, SEEDED);
    });
  }

  for (const bad of ['true', 'yes', 1, 0, null, [], {}]) {
    test(`DADM-N-04 vegan ${JSON.stringify(bad)} is refused with 400`, async () => {
      const srv = await server();
      const res = await send(srv, 'POST', '/api/admin/cakes', cake({ vegan: bad }));
      assert.deepEqual([res.status, (await res.json()).errors], [400, { vegan: 'Please choose whether it is vegan.' }]);
    });
  }

  test('DADM-N-05 validateCake reports category and vegan together with other errors', () => {
    assert.deepEqual(Object.keys(validateCake({ category: 'x', vegan: 'x', available: true }).errors).sort(),
      ['basePriceCents', 'category', 'description', 'flavour', 'name', 'vegan']);
  });

  for (const category of ['cake', 'cupcake']) {
    test(`DADM-E-06 editing "Design your own cake" with category "${category}" keeps it custom; other changes are saved`, async () => {
      const srv = await server();
      const res = await send(srv, 'PUT', `/api/admin/cakes/${CUSTOM_ID}`,
        { name: 'Build your cake', description: 'Pick everything.', flavour: 'Any', basePriceCents: 75000, available: true, category, vegan: false });
      assert.equal(res.status, 200);
      assert.deepEqual(cakeRow(srv.db, CUSTOM_ID), { id: CUSTOM_ID, name: 'Build your cake', category: 'custom', vegan: 0, occasion: null, available: 1 });
      assert.deepEqual([(await getJson(srv, '/api/menu')).customCake.base_price_cents], [75000]);
    });
  }

  test('DADM-N-07 editing "Design your own cake" with category "custom" is refused (only cake or cupcake can be sent)', async () => {
    const srv = await server();
    const res = await send(srv, 'PUT', `/api/admin/cakes/${CUSTOM_ID}`,
      { name: CUSTOM_CAKE.name, description: CUSTOM_CAKE.description, flavour: CUSTOM_CAKE.flavour, basePriceCents: 70000, available: true, category: 'custom' });
    assert.equal(res.status, 400);
    assert.equal(cakeRow(srv.db, CUSTOM_ID).category, 'custom');
  });

  test('DADM-P-08 a cupcake can be switched to a cake and marked vegan', async () => {
    const srv = await server();
    const c = STARTER_CUPCAKES[0];
    const res = await send(srv, 'PUT', `/api/admin/cakes/${VANILLA_CUP}`,
      { name: c.name, description: c.description, flavour: c.flavour, basePriceCents: c.basePriceCents, available: true, category: 'cake', vegan: true });
    assert.equal(res.status, 200);
    assert.deepEqual([cakeRow(srv.db, VANILLA_CUP).category, cakeRow(srv.db, VANILLA_CUP).vegan], ['cake', 1]);
  });

  // DES-BUG-01 (fixed): the cakes page offers "Cupcakes" for a special too. A special saved as cupcakes stayed on
  // /specials.html and in the form's cake sizes, but the server then wanted a box size, so nobody could order it.
  test('DADM-E-09 editing a special with category "cupcake" keeps it a cake, so it can still be ordered (regression: DES-BUG-01)', async () => {
    const srv = await server();
    const s = SPECIAL_CAKES[0];
    const res = await send(srv, 'PUT', `/api/admin/cakes/${PLUM_ID}`,
      { name: s.name, description: s.description, flavour: s.flavour, basePriceCents: s.basePriceCents, available: true, category: 'cupcake', vegan: true });
    assert.equal(res.status, 200);
    assert.deepEqual(cakeRow(srv.db, PLUM_ID), { id: PLUM_ID, name: s.name, category: 'cake', vegan: 1, occasion: 'christmas', available: 1 });
    const ordered = await postOrder(srv, order({ cakeId: PLUM_ID, neededOn: '2026-12-25' }));
    assert.equal(ordered.status, 201, JSON.stringify(ordered.body));
  });

  // DES-BUG-02 (open, low): PUT is "the full cake", and category/vegan default to cake / not vegan when left out,
  // so a client that doesn't send them (an old cached cakes page, a script) silently turns cupcakes into a cake
  // and clears "vegan". Whether leaving them out should keep the saved values is for the owner to decide.
  test('DADM-E-10 editing cupcakes without sending category/vegan keeps them cupcakes and vegan',
    async () => { // DES-BUG-02, fixed: missing fields keep the saved values
      const srv = await server();
      const c = STARTER_CUPCAKES.find((x) => x.vegan);
      await send(srv, 'PUT', `/api/admin/cakes/${VEGAN_CUP}`,
        { name: c.name, description: c.description, flavour: c.flavour, basePriceCents: c.basePriceCents, available: true });
      assert.deepEqual([cakeRow(srv.db, VEGAN_CUP).category, cakeRow(srv.db, VEGAN_CUP).vegan], ['cupcake', 1]);
    });

  test('DADM-E-11 a cake name equal to a cupcake name (any case) is a duplicate', async () => {
    const srv = await server();
    const res = await send(srv, 'POST', '/api/admin/cakes', cake({ name: 'vegan chocolate CUPCAKES' }));
    assert.equal(res.status, 400);
    assert.ok((await res.json()).errors.name);
  });
});

// ================================================================ database
/** A file as it was before cupcakes: no category/vegan/design columns, no cupcakes or custom item, one order. */
function makePreCupcakeDb({ cakes = true, extraNames = [] } = {}) {
  const file = tempFile();
  openDb(file).close();
  const db = new DatabaseSync(file);
  db.exec(`DELETE FROM cakes WHERE category IN ('cupcake', 'custom');
           ALTER TABLE orders DROP COLUMN design;
           ALTER TABLE cakes DROP COLUMN vegan;
           ALTER TABLE cakes DROP COLUMN category;`);
  if (!cakes) db.exec('DELETE FROM cakes');
  else {
    db.exec(`INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents, status)
             VALUES ('ref-old', 3, '8in', '2026-12-20', 'pickup', 'Asha', 'a@b.c', '9876543210', 125000, 'confirmed')`);
  }
  const ins = db.prepare("INSERT INTO cakes (name, description, flavour, base_price_cents) VALUES (?, 'Owner cake.', 'Mixed', 99900)");
  for (const n of extraNames) ins.run(n);
  db.close();
  return file;
}
const cols = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
const rows = (db) => db.prepare('SELECT id, name, category, vegan, occasion FROM cakes ORDER BY id').all().map((r) => ({ ...r }));
const EXTRAS = [...STARTER_CUPCAKES.map((c) => [c.name, 'cupcake', c.vegan ? 1 : 0]), [CUSTOM_CAKE.name, 'custom', 0]];

describe('DDB new databases', () => {
  test('DDB-P-01 category (default cake), vegan (default 0) and orders.design (default empty) exist', () => {
    const db = openDb(':memory:');
    const info = (t, n) => db.prepare(`PRAGMA table_info(${t})`).all().find((c) => c.name === n);
    assert.deepEqual(['category', 'vegan'].map((n) => [info('cakes', n).notnull, info('cakes', n).dflt_value]), [[1, "'cake'"], [1, '0']]);
    assert.deepEqual([info('orders', 'design').notnull, info('orders', 'design').dflt_value], [1, "''"]);
    db.close();
  });

  test('DDB-P-02 seeding: starters and specials are cakes, then the 4 cupcakes and the custom item (ids 16–20)', () => {
    const db = openDb(':memory:');
    const r = rows(db);
    assert.deepEqual(r.slice(0, FIRST_CUPCAKE - 1).map((x) => [x.category, x.vegan]), Array(FIRST_CUPCAKE - 1).fill(['cake', 0]));
    assert.deepEqual(r.slice(FIRST_CUPCAKE - 1).map((x) => [x.id, x.name, x.category, x.vegan, x.occasion]),
      EXTRAS.map(([n, c, v], i) => [FIRST_CUPCAKE + i, n, c, v, null]));
    assert.deepEqual([FIRST_CUPCAKE, CUSTOM_ID], [16, 20]);
    db.close();
  });

  test('DDB-N-03 the CHECK refuses any other category', () => {
    const db = openDb(':memory:');
    assert.throws(() => db.prepare("UPDATE cakes SET category = 'pastry' WHERE id = 1").run(), /CHECK constraint failed/);
    db.close();
  });

  test('DDB-P-04 reopening a new file adds nothing, even after the owner renames or hides the extras', () => {
    const file = tempFile();
    const first = openDb(file);
    first.prepare("UPDATE cakes SET name = 'Build a cake', available = 0 WHERE id = ?").run(CUSTOM_ID);
    first.prepare("UPDATE cakes SET name = 'Sprinkle Cups' WHERE id = ?").run(VANILLA_CUP);
    first.close();
    const again = openDb(file);
    assert.equal(rows(again).length, SEEDED);
    again.close();
  });
});

describe('DDB upgrading a database made before cupcakes (temp files)', () => {
  test('DDB-P-05 columns are added; cupcakes and the custom item are appended; old cakes and orders are kept', () => {
    const db = openDb(makePreCupcakeDb());
    assert.ok(cols(db, 'cakes').includes('category') && cols(db, 'cakes').includes('vegan') && cols(db, 'orders').includes('design'));
    const r = rows(db);
    assert.deepEqual(r.slice(0, FIRST_CUPCAKE - 1).map((x) => x.category), Array(FIRST_CUPCAKE - 1).fill('cake'));
    assert.deepEqual(r.slice(FIRST_CUPCAKE - 1).map((x) => [x.name, x.category, x.vegan]), EXTRAS);
    assert.deepEqual({ ...db.prepare('SELECT ref, cake_id, total_cents, status, design FROM orders').get() },
      { ref: 'ref-old', cake_id: 3, total_cents: 125000, status: 'confirmed', design: '' });
    db.close();
  });

  test('DDB-P-06 the app serves the upgraded file: menu sections, and the old order still shows', async () => {
    const srv = await server(openDb(makePreCupcakeDb()));
    const menu = await getJson(srv, '/api/menu');
    assert.deepEqual([menu.cakes.length, menu.cupcakes.length, menu.customCake.name], [STARTER_CAKES.length, STARTER_CUPCAKES.length, CUSTOM_CAKE.name]);
    const { order: o } = await getJson(srv, '/api/orders/ref-old');
    assert.deepEqual([o.total_cents, o.design], [125000, '']);
  });

  test('DDB-E-07 an old file with an empty cakes table is seeded in the usual order (starters, specials, extras)', () => {
    const db = openDb(makePreCupcakeDb({ cakes: false }));
    assert.deepEqual(rows(db).map((x) => x.name),
      [...STARTER_CAKES.map((c) => c.name), ...SPECIAL_CAKES.map((c) => c.name), ...EXTRAS.map(([n]) => n)]);
    db.close();
  });

  test('DDB-E-08 names the owner already uses (any case, spaces) are skipped; the owner\'s cakes stay cakes', () => {
    const db = openDb(makePreCupcakeDb({ extraNames: ['red velvet cupcakes', '  DESIGN YOUR OWN CAKE '] }));
    const r = rows(db);
    assert.deepEqual(r.filter((x) => /red velvet cupcakes/i.test(x.name)).map((x) => [x.name, x.category]), [['red velvet cupcakes', 'cake']]);
    assert.deepEqual(r.filter((x) => /design your own cake/i.test(x.name)).map((x) => x.category), ['cake']);
    assert.equal(r.length, FIRST_CUPCAKE - 1 + 2 + STARTER_CUPCAKES.length - 1);
    db.close();
  });

  test('DDB-E-09 the upgrade runs once: reopening adds nothing, even after the owner renames the extras', () => {
    const file = makePreCupcakeDb();
    const first = openDb(file);
    first.exec("UPDATE cakes SET name = name || ' (old)' WHERE category IN ('cupcake', 'custom')");
    first.close();
    const second = openDb(file);
    assert.equal(rows(second).length, SEEDED);
    second.close();
  });

  test('DDB-N-10 if adding an extra fails, the whole upgrade is rolled back and the next start retries', () => {
    const file = makePreCupcakeDb();
    const raw = new DatabaseSync(file);
    raw.exec(`CREATE TRIGGER boom BEFORE INSERT ON cakes WHEN NEW.name = '${CUSTOM_CAKE.name}' BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    raw.close();
    assert.throws(() => openDb(file), /boom/);
    const check = new DatabaseSync(file);
    assert.deepEqual([cols(check, 'cakes').includes('category'), cols(check, 'orders').includes('design')], [false, false]);
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, FIRST_CUPCAKE - 1);
    check.exec('DROP TRIGGER boom');
    check.close();
    const db = openDb(file);
    assert.equal(rows(db).length, SEEDED);
    db.close();
  });

  test('DDB-E-11 four processes upgrading the same old file at once: all succeed, extras added exactly once', async () => {
    const file = makePreCupcakeDb();
    const startAt = Date.now() + 800;
    const code = `const { openDb } = await import(process.env.DB_MODULE);
      while (Date.now() < Number(process.env.START_AT)) {}
      try { const db = openDb(process.env.FILE); console.log('ok ' + db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n); db.close(); }
      catch (e) { console.log('error ' + e.message); }`;
    const run = () => new Promise((resolve) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
        env: { ...process.env, FILE: file, START_AT: String(startAt), DB_MODULE: new URL('../src/db.js', import.meta.url).href },
        timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }));
    });
    const results = await Promise.all([run(), run(), run(), run()]);
    for (const r of results) assert.deepEqual([r.code, r.out], [0, `ok ${SEEDED}`], r.err);
    const db = new DatabaseSync(file);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cakes WHERE category = 'custom'").get().n, 1);
    db.close();
  });
});
