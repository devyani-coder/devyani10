// Special occasions: src/occasions.js, the occasion rules in src/orders.js, the cakes.occasion
// column and its upgrade in src/db.js, the menu/specials split in src/app.js, and the pages
// public/specials.html, public/index.html (banner), public/js/order.js (date limits) and
// views/admin-cakes.html (badge). Test cycle 2026-12-08; case IDs (SPC-*) match
// docs/test-reports/2026-12-08-special-occasions.md.
// Every test uses openDb(':memory:') or a fresh file under the OS temp folder, never data/cakes.db.
// The clock is always fixed (createApp({ now })); pages run against a tiny fake DOM with no innerHTML.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { validateOrder, addDays } from '../src/orders.js';
import { validateCake } from '../src/cakes.js';
import {
  occurrenceInYear,
  occurrenceOnOrAfter,
  upcomingOccasions,
  specialDateError,
  findOccasion,
} from '../src/occasions.js';
import {
  OCCASIONS,
  SPECIAL_CAKES,
  SPECIAL_WINDOW_DAYS,
  STARTER_CAKES,
  MIN_LEAD_DAYS,
  MAX_LEAD_DAYS,
  SIZES,
  DELIVERY_FEE_CENTS,
  CURRENCY,
  LOCALE,
  STARTER_CUPCAKES,
  CUSTOM_CAKE,
  ALLERGENS,
} from '../src/config.js';
import { moneyFormatter, formatDate, el, allergenLine } from '../public/js/common.js';

const PASSWORD = 'test-secret';
const ADMIN_AUTH = { authorization: `Basic ${Buffer.from(`owner:${PASSWORD}`).toString('base64')}` };
const JSON_HEADERS = { 'content-type': 'application/json' };
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const occ = (key) => findOccasion(key);
// Local-time constructor: localDate(now()) is the given day in every timezone.
const at = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0);

// Seeded ids: starter cakes 1..6, then SPECIAL_CAKES in order.
const idOf = (name) => {
  const i = SPECIAL_CAKES.findIndex((c) => c.name === name);
  assert.notEqual(i, -1, name);
  return STARTER_CAKES.length + i + 1;
};
// Added after the specials since the cupcakes change: the cupcakes, then "Design your own cake".
const EXTRA_NAMES = [...STARTER_CUPCAKES.map((c) => c.name), CUSTOM_CAKE.name];
const EXTRAS = EXTRA_NAMES.length;
const PLUM = idOf('Christmas Plum Cake'); // christmas
const YULE = idOf('Chocolate Yule Log'); // christmas
const SPARKLE = idOf('Midnight Sparkle Cake'); // new-year
const HEART = idOf('Red Velvet Heart'); // valentines
const ROSE = idOf('Rose & Pistachio Cake'); // mothers-day

const MSG_CHRISTMAS = 'Christmas cakes are for 18 December to 25 December.';
const MSG_NEW_YEAR = "New Year's Eve cakes are for 24 December to 31 December.";
const MSG_VALENTINES = "Valentine's Day cakes are for 7 February to 14 February.";
const MSG_PICK_CAKE = 'Please choose a cake from the menu.';
const MSG_TOO_FAR = `Orders can be placed up to ${MAX_LEAD_DAYS} days ahead.`;
const MSG_NAME_TAKEN = 'Another cake already has this name.';

// ================================================================ server helpers
async function startServer({ now = at(2026, 12, 8), db = openDb(':memory:') } = {}) {
  const app = createApp({ db, adminPassword: PASSWORD, now: () => now });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    }).then(() => {
      if (db.isOpen) db.close(); // file databases must be closed before their temp folder is removed (Windows)
    });
  return { db, base, close };
}
const servers = [];
async function server(opts) {
  const s = await startServer(opts);
  servers.push(s);
  return s;
}
const dirs = [];
afterEach(async () => {
  while (servers.length) await servers.pop().close();
  while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
});

const getJson = async (base, path, headers = {}) => {
  const res = await fetch(`${base}${path}`, { headers });
  assert.equal(res.status, 200, path);
  return res.json();
};
const send = (base, method, path, body) =>
  fetch(`${base}${path}`, { method, headers: { ...ADMIN_AUTH, ...JSON_HEADERS }, body: JSON.stringify(body) });
const order = (overrides = {}) => ({
  cakeId: PLUM,
  size: '6in',
  neededOn: '2026-12-25',
  fulfilment: 'pickup',
  customerName: 'Asha',
  email: 'asha@example.com',
  phone: '98765 43210',
  ...overrides,
});
const postOrder = (base, body) =>
  fetch(`${base}/api/orders`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
const setAvailable = (db, id, on) => db.prepare('UPDATE cakes SET available = ? WHERE id = ?').run(on ? 1 : 0, id);

// ================================================================ config sanity
describe('SPC-CFG occasions and special cakes in config.js', () => {
  test('SPC-CFG-01 occasion keys are unique and each is either a fixed day or a valid nth weekday', () => {
    assert.equal(new Set(OCCASIONS.map((o) => o.key)).size, OCCASIONS.length);
    for (const o of OCCASIONS) {
      assert.ok(o.name && o.emoji && o.blurb, o.key);
      if (o.day) assert.ok(o.month >= 1 && o.month <= 12 && o.day >= 1 && o.day <= 28 + 3, o.key);
      else assert.ok(o.weekday >= 0 && o.weekday <= 6 && o.nth >= 1 && o.nth <= 4, o.key);
    }
    assert.equal(SPECIAL_WINDOW_DAYS, 7);
  });

  test('SPC-CFG-02 every special cake belongs to a known occasion and passes the owner\'s cake rules', () => {
    // The owner edits specials with the same form, so a seeded special that failed validateCake could never be saved.
    for (const c of SPECIAL_CAKES) {
      assert.ok(findOccasion(c.occasion), `${c.name}: unknown occasion ${c.occasion}`);
      const r = validateCake({ ...c, available: true });
      assert.equal(r.errors, undefined, `${c.name}: ${JSON.stringify(r.errors)}`);
    }
  });

  test('SPC-CFG-03 starter and special cake names are unique ignoring case', () => {
    const names = [...STARTER_CAKES, ...SPECIAL_CAKES].map((c) => c.name.toLowerCase());
    assert.equal(new Set(names).size, names.length);
  });
});

// ================================================================ occurrence maths
describe('SPC-OCC occurrenceInYear', () => {
  test('SPC-OCC-P-01 fixed-day occasions fall on the same date every year', () => {
    for (const y of [2026, 2027, 2028, 2100]) {
      assert.equal(occurrenceInYear(occ('christmas'), y), `${y}-12-25`);
      assert.equal(occurrenceInYear(occ('new-year'), y), `${y}-12-31`);
      assert.equal(occurrenceInYear(occ('valentines'), y), `${y}-02-14`);
    }
  });

  // Real calendar dates (US Mother's Day, Father's Day, Thanksgiving).
  for (const [key, year, date, note] of [
    ['mothers-day', 2024, '2024-05-12', 'leap year'],
    ['mothers-day', 2025, '2025-05-11', ''],
    ['mothers-day', 2026, '2026-05-10', ''],
    ['mothers-day', 2027, '2027-05-09', ''],
    ['mothers-day', 2028, '2028-05-14', 'last possible day (1 May is a Monday), leap year'],
    ['mothers-day', 2033, '2033-05-08', 'first possible day (1 May is a Sunday)'],
    ['fathers-day', 2024, '2024-06-16', 'leap year'],
    ['fathers-day', 2025, '2025-06-15', 'first possible day (1 June is a Sunday)'],
    ['fathers-day', 2026, '2026-06-21', 'last possible day (1 June is a Monday)'],
    ['fathers-day', 2027, '2027-06-20', ''],
    ['fathers-day', 2028, '2028-06-18', 'leap year'],
    ['thanksgiving', 2024, '2024-11-28', 'last possible day, leap year'],
    ['thanksgiving', 2025, '2025-11-27', ''],
    ['thanksgiving', 2026, '2026-11-26', ''],
    ['thanksgiving', 2029, '2029-11-22', 'first possible day (1 Nov is a Thursday)'],
    ['thanksgiving', 2030, '2030-11-28', 'last possible day (1 Nov is a Friday)'],
  ]) {
    test(`SPC-OCC-${note.includes('possible') ? 'B' : 'P'}-02 ${key} ${year} is ${date}${note ? ` (${note})` : ''}`, () => {
      assert.equal(occurrenceInYear(occ(key), year), date);
    });
  }

  test('SPC-OCC-B-03 nth-weekday dates always land on that weekday and inside the month', () => {
    for (const o of OCCASIONS.filter((x) => !x.day)) {
      for (let y = 2024; y <= 2060; y++) {
        const d = occurrenceInYear(o, y);
        const [yy, mm, dd] = d.split('-').map(Number);
        const date = new Date(Date.UTC(yy, mm - 1, dd));
        assert.equal(date.getUTCDay(), o.weekday, `${o.key} ${d}`);
        assert.equal(date.getUTCMonth() + 1, o.month, `${o.key} ${d}`);
        assert.ok(dd >= 1 + (o.nth - 1) * 7 && dd <= o.nth * 7, `${o.key} ${d} is the ${o.nth}th`);
      }
    }
  });
});

describe('SPC-OCC occurrenceOnOrAfter', () => {
  test('SPC-OCC-B-04 on the day itself it is that day; one day later it is next year', () => {
    assert.equal(occurrenceOnOrAfter(occ('christmas'), '2026-12-25'), '2026-12-25');
    assert.equal(occurrenceOnOrAfter(occ('christmas'), '2026-12-26'), '2027-12-25');
    assert.equal(occurrenceOnOrAfter(occ('christmas'), '2026-12-24'), '2026-12-25');
  });

  test('SPC-OCC-E-05 year rollover: after New Year\'s Eve, the next one is a year away; Valentine\'s is this year', () => {
    assert.equal(occurrenceOnOrAfter(occ('new-year'), '2026-12-31'), '2026-12-31');
    assert.equal(occurrenceOnOrAfter(occ('new-year'), '2027-01-01'), '2027-12-31');
    assert.equal(occurrenceOnOrAfter(occ('valentines'), '2026-12-31'), '2027-02-14');
    assert.equal(occurrenceOnOrAfter(occ('valentines'), '2027-01-01'), '2027-02-14');
  });

  test('SPC-OCC-E-06 nth-weekday occasions roll to next year\'s date, which can differ', () => {
    assert.equal(occurrenceOnOrAfter(occ('mothers-day'), '2027-05-10'), '2028-05-14');
    assert.equal(occurrenceOnOrAfter(occ('thanksgiving'), '2028-11-24'), '2029-11-22');
  });

  test('SPC-OCC-E-07 a leap day in between does not shift anything', () => {
    assert.equal(occurrenceOnOrAfter(occ('valentines'), '2028-02-29'), '2029-02-14');
    assert.equal(occurrenceOnOrAfter(occ('mothers-day'), '2028-02-29'), '2028-05-14');
  });
});

// ================================================================ upcomingOccasions
describe('SPC-UP upcomingOccasions(today)', () => {
  test('SPC-UP-P-01 on 8 Dec 2026: every occasion, soonest first, with from, orderable and ordersOpen', () => {
    const blurb = (k) => occ(k).blurb;
    const row = (k, date, from, orderable, ordersOpen) =>
      ({ key: k, name: occ(k).name, emoji: occ(k).emoji, blurb: blurb(k), date, from, orderable, ordersOpen });
    assert.deepEqual(upcomingOccasions('2026-12-08'), [
      row('christmas', '2026-12-25', '2026-12-18', true, '2026-09-26'),
      row('new-year', '2026-12-31', '2026-12-24', true, '2026-10-02'),
      row('valentines', '2027-02-14', '2027-02-07', true, '2026-11-16'),
      row('mothers-day', '2027-05-09', '2027-05-02', false, '2027-02-08'),
      row('fathers-day', '2027-06-20', '2027-06-13', false, '2027-03-22'),
      row('thanksgiving', '2027-11-25', '2027-11-18', false, '2027-08-27'),
    ]);
  });

  test('SPC-UP-P-02 every entry: from is date - 7, ordersOpen is date - 90, sorted by date', () => {
    for (const today of ['2026-01-01', '2026-06-30', '2027-11-20', '2028-02-29']) {
      const list = upcomingOccasions(today);
      assert.equal(list.length, OCCASIONS.length);
      for (const o of list) {
        assert.equal(o.from, addDays(o.date, -SPECIAL_WINDOW_DAYS), `${today} ${o.key}`);
        assert.equal(o.ordersOpen, addDays(o.date, -MAX_LEAD_DAYS), `${today} ${o.key}`);
        assert.ok(o.date >= addDays(today, MIN_LEAD_DAYS), `${today} ${o.key}`);
      }
      assert.deepEqual(list.map((o) => o.date), list.map((o) => o.date).toSorted());
    }
  });

  test('SPC-UP-B-03 90-day edge: orderable exactly 90 days before, not 91', () => {
    const v = (today) => upcomingOccasions(today).find((o) => o.key === 'valentines');
    assert.deepEqual([v('2026-11-16').date, v('2026-11-16').orderable], ['2027-02-14', true]);
    assert.deepEqual([v('2026-11-15').date, v('2026-11-15').orderable], ['2027-02-14', false]);
    assert.equal(v('2026-11-15').ordersOpen, '2026-11-16');
  });

  test('SPC-UP-E-04 ordersOpen counts the leap day: Mother\'s Day 2028 opens 14 Feb 2028, 2027 opens 8 Feb', () => {
    assert.equal(upcomingOccasions('2028-01-10').find((o) => o.key === 'mothers-day').ordersOpen, '2028-02-14');
    assert.equal(upcomingOccasions('2027-01-10').find((o) => o.key === 'mothers-day').ordersOpen, '2027-02-08');
  });

  test('SPC-UP-B-05 lead time: on 23 Dec Christmas (25th) is still ahead; on 24 Dec it rolls to next year', () => {
    const c23 = upcomingOccasions('2026-12-23').find((o) => o.key === 'christmas');
    assert.deepEqual([c23.date, c23.orderable], ['2026-12-25', true]);
    const list24 = upcomingOccasions('2026-12-24');
    const c24 = list24.find((o) => o.key === 'christmas');
    assert.deepEqual([c24.date, c24.from, c24.orderable, c24.ordersOpen], ['2027-12-25', '2027-12-18', false, '2027-09-26']);
    assert.equal(list24[0].key, 'new-year');
    assert.equal(list24.at(-1).key, 'christmas');
  });

  test('SPC-UP-E-06 year end: on 29 Dec New Year\'s Eve is this year; on 30 Dec it is next year and Valentine\'s comes first', () => {
    assert.equal(upcomingOccasions('2026-12-29').find((o) => o.key === 'new-year').date, '2026-12-31');
    const list = upcomingOccasions('2026-12-30');
    assert.equal(list.find((o) => o.key === 'new-year').date, '2027-12-31');
    assert.deepEqual(list.map((o) => o.key), ['valentines', 'mothers-day', 'fathers-day', 'thanksgiving', 'christmas', 'new-year']);
    assert.equal(upcomingOccasions('2026-12-31')[0].date, '2027-02-14');
  });
});

// ================================================================ specialDateError
describe('SPC-WIN specialDateError(occasion, neededOn)', () => {
  for (const [key, date, expected, id] of [
    ['christmas', '2026-12-17', MSG_CHRISTMAS, 'B-01 from - 1'],
    ['christmas', '2026-12-18', null, 'B-02 from (date - 7)'],
    ['christmas', '2026-12-21', null, 'P-03 inside the window'],
    ['christmas', '2026-12-25', null, 'B-04 the day itself'],
    ['christmas', '2026-12-26', MSG_CHRISTMAS, 'B-05 date + 1 (next Christmas is a year away)'],
    ['christmas', '2027-06-01', MSG_CHRISTMAS, 'N-06 mid-year'],
    ['new-year', '2026-12-23', MSG_NEW_YEAR, 'B-07 from - 1'],
    ['new-year', '2026-12-24', null, 'B-08 from'],
    ['new-year', '2026-12-31', null, 'B-09 the day itself'],
    ['new-year', '2027-01-01', MSG_NEW_YEAR, 'E-10 1 Jan, right after the occasion (year rollover)'],
    ['valentines', '2027-02-06', MSG_VALENTINES, 'B-11 from - 1'],
    ['valentines', '2027-02-07', null, 'B-12 from'],
    ['valentines', '2028-02-14', null, 'P-13 leap year, the day itself'],
    ['valentines', '2028-02-15', MSG_VALENTINES, 'B-14 leap year, date + 1'],
    ['mothers-day', '2028-05-06', "Mother's Day cakes are for 7 May to 14 May.", 'B-15 2028 (14 May) from - 1'],
    ['mothers-day', '2028-05-07', null, 'B-16 2028 from'],
    ['mothers-day', '2027-05-02', null, 'B-17 2027 (9 May) from'],
    ['mothers-day', '2027-05-01', "Mother's Day cakes are for 2 May to 9 May.", 'B-18 2027 from - 1'],
    ['fathers-day', '2026-06-14', null, 'B-19 2026 (21 June) from'],
    ['fathers-day', '2026-06-22', "Father's Day cakes are for 13 June to 20 June.", 'E-20 the day after: next year is 20 June 2027'],
    ['thanksgiving', '2029-11-15', null, 'B-21 2029 (22 Nov) from'],
    ['thanksgiving', '2029-11-14', 'Thanksgiving cakes are for 15 November to 22 November.', 'B-22 2029 from - 1'],
  ]) {
    test(`SPC-WIN-${id}: ${key} on ${date} -> ${expected ?? 'ok'}`, () => {
      assert.equal(specialDateError(key, date), expected);
    });
  }

  test('SPC-WIN-N-23 unknown or odd occasion keys are not limited', () => {
    for (const key of ['diwali', '', undefined, null, '__proto__', 'constructor', 'CHRISTMAS']) {
      assert.equal(specialDateError(key, '2026-07-01'), null, String(key));
    }
  });

  test('SPC-WIN-P-24 every occasion: exactly the 8 days from date - 7 to date are allowed, for several years', () => {
    for (const o of OCCASIONS) {
      for (const y of [2026, 2027, 2028, 2029, 2030]) {
        const date = occurrenceInYear(o, y);
        const ok = [];
        for (let i = -SPECIAL_WINDOW_DAYS - 3; i <= 3; i++) {
          if (specialDateError(o.key, addDays(date, i)) === null) ok.push(i);
        }
        assert.deepEqual(ok, [-7, -6, -5, -4, -3, -2, -1, 0], `${o.key} ${y}`);
      }
    }
  });
});

// ================================================================ validateOrder (unit)
describe('SPC-VAL validateOrder with special cakes', () => {
  const special = { id: 50, base_price_cents: 110000, available: 1, occasion: 'christmas' };
  const regular = { id: 1, base_price_cents: 85000, available: 1, occasion: null };
  const run = (cake, neededOn, today = '2026-12-08') =>
    validateOrder({ ...order({ cakeId: cake.id, neededOn }) }, { findCake: (id) => (id === cake.id ? cake : undefined), today });

  test('SPC-VAL-P-01 a special inside its window is accepted with the server-side price', () => {
    const r = run(special, '2026-12-20');
    assert.equal(r.errors, undefined);
    assert.equal(r.order.totalCents, 110000);
    assert.equal(r.order.neededOn, '2026-12-20');
  });

  test('SPC-VAL-N-02 a special outside its window gets the occasion message on neededOn only', () => {
    assert.deepEqual(run(special, '2026-12-17').errors, { neededOn: MSG_CHRISTMAS });
  });

  test('SPC-VAL-P-03 a regular cake has no occasion limit', () => {
    assert.equal(run(regular, '2026-12-17').errors, undefined);
  });

  test('SPC-VAL-N-04 the normal date errors win: bad date, too soon, too far', () => {
    assert.deepEqual(run(special, '2026-02-30').errors, { neededOn: 'Please choose a date.' });
    assert.deepEqual(run(special, '2026-12-25', '2026-12-24').errors,
      { neededOn: `We need at least ${MIN_LEAD_DAYS} days' notice. The earliest date is 2026-12-26.` });
    assert.deepEqual(run({ ...special, occasion: 'mothers-day' }, '2027-05-09').errors, { neededOn: MSG_TOO_FAR });
  });

  test('SPC-VAL-N-05 a hidden special outside its window only reports the cake, not the date', () => {
    assert.deepEqual(run({ ...special, available: 0 }, '2026-12-01').errors, { cakeId: MSG_PICK_CAKE, neededOn: `We need at least ${MIN_LEAD_DAYS} days' notice. The earliest date is 2026-12-10.` });
    assert.deepEqual(run({ ...special, available: 0 }, '2026-12-12').errors, { cakeId: MSG_PICK_CAKE });
  });

  test('SPC-VAL-E-06 a cake with an unknown occasion key is not limited', () => {
    assert.equal(run({ ...special, occasion: 'diwali' }, '2026-12-12').errors, undefined);
  });
});

// ================================================================ API: menu split and admin
describe('SPC-API /api/menu: main menu vs specials', () => {
  test('SPC-API-P-01 cakes has only the 6 regular cakes; specials has the 9 specials with their occasion', async () => {
    const srv = await server();
    const menu = await getJson(srv.base, '/api/menu');
    assert.deepEqual(menu.cakes.map((c) => c.name), STARTER_CAKES.map((c) => c.name));
    assert.equal(menu.cakes.some((c) => 'occasion' in c), false);
    assert.deepEqual(
      menu.specials.map((c) => [c.id, c.name, c.occasion, c.base_price_cents]),
      SPECIAL_CAKES.map((c) => [idOf(c.name), c.name, c.occasion, c.basePriceCents]),
    );
    assert.deepEqual(Object.keys(menu.specials[0]).sort(),
      ['allergens', 'base_price_cents', 'description', 'flavour', 'id', 'image_url', 'name', 'occasion', 'recipe', 'vegan']); // allergens added 2026-12-09
    assert.equal(menu.specialWindowDays, SPECIAL_WINDOW_DAYS);
  });

  test('SPC-API-P-02 occasions are computed for the shop\'s today from the injected clock', async () => {
    const srv = await server({ now: at(2026, 12, 8) });
    const menu = await getJson(srv.base, '/api/menu');
    assert.equal(menu.today, '2026-12-08');
    assert.deepEqual(menu.occasions, upcomingOccasions('2026-12-08'));

    const later = await server({ now: at(2026, 12, 24) });
    const c = (await getJson(later.base, '/api/menu')).occasions.find((o) => o.key === 'christmas');
    assert.deepEqual([c.date, c.orderable], ['2027-12-25', false]);
  });

  test('SPC-API-B-03 the 90-day edge through the API: Valentine\'s orderable on 16 Nov, not on 15 Nov', async () => {
    const before = await server({ now: at(2026, 11, 15) });
    const on = await server({ now: at(2026, 11, 16) });
    const v = async (s) => (await getJson(s.base, '/api/menu')).occasions.find((o) => o.key === 'valentines').orderable;
    assert.deepEqual([await v(before), await v(on)], [false, true]);
  });

  test('SPC-API-E-04 a hidden special leaves specials but stays in the admin list with its occasion', async () => {
    const srv = await server();
    setAvailable(srv.db, PLUM, false);
    const menu = await getJson(srv.base, '/api/menu');
    assert.equal(menu.specials.some((c) => c.id === PLUM), false);
    assert.equal(menu.specials.length, SPECIAL_CAKES.length - 1);
    const admin = await getJson(srv.base, '/api/admin/cakes', ADMIN_AUTH);
    const plum = admin.cakes.find((c) => c.id === PLUM);
    assert.deepEqual([plum.available, plum.occasion], [false, 'christmas']);
  });

  test('SPC-API-P-05 a cake the owner adds goes on the main menu, even if the body sends an occasion', async () => {
    const srv = await server();
    const res = await send(srv.base, 'POST', '/api/admin/cakes', {
      name: 'Mango Delight', description: 'Mango.', flavour: 'Mango', basePriceCents: 87500, available: true, occasion: 'christmas',
    });
    assert.equal(res.status, 201);
    const { id } = await res.json();
    const menu = await getJson(srv.base, '/api/menu');
    assert.equal(menu.cakes.at(-1).id, id);
    assert.equal(menu.specials.some((c) => c.id === id), false);
  });

  test('SPC-API-E-06 editing a special keeps it a special (occasion in the body is ignored)', async () => {
    const srv = await server();
    const c = SPECIAL_CAKES.find((x) => x.name === 'Christmas Plum Cake');
    const res = await send(srv.base, 'PUT', `/api/admin/cakes/${PLUM}`, {
      name: 'Plum Cake Deluxe', description: c.description, flavour: c.flavour, basePriceCents: 120000, available: true, occasion: null,
    });
    assert.equal(res.status, 200);
    const menu = await getJson(srv.base, '/api/menu');
    assert.deepEqual(menu.specials.find((x) => x.id === PLUM) && [menu.specials.find((x) => x.id === PLUM).name, menu.specials.find((x) => x.id === PLUM).occasion],
      ['Plum Cake Deluxe', 'christmas']);
    assert.equal(menu.cakes.some((x) => x.id === PLUM), false);
  });

  test('SPC-API-N-07 a new cake cannot reuse a special\'s name, in any case', async () => {
    const srv = await server();
    const res = await send(srv.base, 'POST', '/api/admin/cakes', {
      name: '  chocolate YULE log ', description: 'd', flavour: 'f', basePriceCents: 1000, available: true,
    });
    assert.equal(res.status, 400);
    assert.deepEqual((await res.json()).errors, { name: MSG_NAME_TAKEN });
  });

  test('SPC-API-N-08 /api/admin/cakes still needs the login', async () => {
    const srv = await server();
    const res = await fetch(`${srv.base}/api/admin/cakes`);
    assert.equal(res.status, 401);
  });
});

// ================================================================ API: ordering specials
describe('SPC-ORD ordering special cakes through POST /api/orders (today = 8 Dec 2026)', () => {
  const placed = async (srv, body) => {
    const res = await postOrder(srv.base, body);
    const data = await res.json();
    assert.equal(res.status, 201, JSON.stringify(data));
    return (await getJson(srv.base, `/api/orders/${data.ref}`)).order;
  };
  const rejected = async (srv, body) => {
    const res = await postOrder(srv.base, body);
    assert.equal(res.status, 400);
    return (await res.json()).errors;
  };

  test('SPC-ORD-P-01 on Christmas Day: saved with the right cake and server-side total', async () => {
    const srv = await server();
    const o = await placed(srv, order({ size: '8in', fulfilment: 'delivery', address: '1 MG Road', neededOn: '2026-12-25', totalCents: 1 }));
    const plum = SPECIAL_CAKES.find((c) => c.name === 'Christmas Plum Cake');
    assert.equal(o.cake_name, 'Christmas Plum Cake');
    assert.equal(o.needed_on, '2026-12-25');
    assert.equal(o.total_cents, plum.basePriceCents + SIZES['8in'].extraCents + DELIVERY_FEE_CENTS);
  });

  for (const [date, ok, id] of [
    ['2026-12-17', false, 'B-02 from - 1'],
    ['2026-12-18', true, 'B-03 from'],
    ['2026-12-25', true, 'B-04 the day'],
    ['2026-12-26', false, 'B-05 date + 1'],
  ]) {
    test(`SPC-ORD-${id}: Chocolate Yule Log for ${date} is ${ok ? 'accepted' : 'rejected'}`, async () => {
      const srv = await server();
      if (ok) await placed(srv, order({ cakeId: YULE, neededOn: date }));
      else assert.deepEqual(await rejected(srv, order({ cakeId: YULE, neededOn: date })), { neededOn: MSG_CHRISTMAS });
    });
  }

  test('SPC-ORD-N-06 rejected special orders save nothing', async () => {
    const srv = await server();
    await rejected(srv, order({ neededOn: '2026-12-10' }));
    assert.equal(srv.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
  });

  test('SPC-ORD-N-07 a hidden special cannot be ordered, even inside its window', async () => {
    const srv = await server();
    setAvailable(srv.db, PLUM, false);
    assert.deepEqual(await rejected(srv, order({ neededOn: '2026-12-25' })), { cakeId: MSG_PICK_CAKE });
    assert.deepEqual(await rejected(srv, order({ neededOn: '2026-12-10' })), { cakeId: MSG_PICK_CAKE });
  });

  test('SPC-ORD-P-08 a regular cake can still be ordered for any date, e.g. 26 Dec', async () => {
    const srv = await server();
    await placed(srv, order({ cakeId: 1, neededOn: '2026-12-26' }));
  });

  test('SPC-ORD-P-09 Valentine\'s special for 14 Feb 2027 (68 days ahead) is accepted; 6 Feb is not', async () => {
    const srv = await server();
    await placed(srv, order({ cakeId: HEART, neededOn: '2027-02-14' }));
    assert.deepEqual(await rejected(srv, order({ cakeId: HEART, neededOn: '2027-02-06' })), { neededOn: MSG_VALENTINES });
  });

  test('SPC-ORD-B-10 Mother\'s Day special beyond 90 days gets the normal "too far" message', async () => {
    const srv = await server();
    assert.deepEqual(await rejected(srv, order({ cakeId: ROSE, neededOn: '2027-05-09' })), { neededOn: MSG_TOO_FAR });
  });

  test('SPC-ORD-B-11 two days before Christmas: only the 25th is allowed (lead time, then window)', async () => {
    const srv = await server({ now: at(2026, 12, 23) });
    assert.deepEqual(await rejected(srv, order({ neededOn: '2026-12-24' })),
      { neededOn: `We need at least ${MIN_LEAD_DAYS} days' notice. The earliest date is 2026-12-25.` });
    await placed(srv, order({ neededOn: '2026-12-25' }));
  });

  test('SPC-ORD-E-12 after the year rollover: New Year\'s special for 1 Jan is refused with the occasion message', async () => {
    const srv = await server({ now: at(2026, 12, 30) });
    assert.deepEqual(await rejected(srv, order({ cakeId: SPARKLE, neededOn: '2027-01-01' })), { neededOn: MSG_NEW_YEAR });
  });

  test('SPC-ORD-E-13 every field error is still reported at once next to the special-date error', async () => {
    const srv = await server();
    const errors = await rejected(srv, order({ neededOn: '2026-12-12', size: '12in', email: 'nope' }));
    assert.deepEqual(Object.keys(errors).sort(), ['email', 'neededOn', 'size']);
    assert.equal(errors.neededOn, MSG_CHRISTMAS);
  });

  test('SPC-ORD-E-14 a cake whose occasion key is unknown (set by hand in the DB) orders like a regular cake', async () => {
    const srv = await server();
    srv.db.prepare("UPDATE cakes SET occasion = 'diwali' WHERE id = ?").run(PLUM);
    await placed(srv, order({ neededOn: '2026-12-12' }));
  });
});

// ================================================================ database
// The cakes table as it was just before special occasions (recipe and customers already existed).
const PRE_OCCASION_SCHEMA = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE cakes (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, flavour TEXT NOT NULL,
    base_price_cents INTEGER NOT NULL, image_url TEXT, recipe TEXT NOT NULL DEFAULT '', available INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE orders (
    id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE, cake_id INTEGER NOT NULL REFERENCES cakes(id), size TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '', needed_on TEXT NOT NULL,
    fulfilment TEXT NOT NULL CHECK (fulfilment IN ('pickup', 'delivery')), address TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
    total_cents INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL DEFAULT (datetime('now')),
    customer_id INTEGER REFERENCES customers(id)
  );
  CREATE INDEX orders_needed_on ON orders(needed_on);
  CREATE TABLE customers (
    id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE customer_sessions (
    token_hash TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), expires_at TEXT NOT NULL
  );
`;

/** A pre-occasion database file with the starter cakes, `extraNames` added as regular cakes, and one order. */
function makePreOccasionDb({ starters = true, extraNames = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cake-occ-test-'));
  dirs.push(dir);
  const file = join(dir, 'cakes.db');
  const old = new DatabaseSync(file);
  old.exec(PRE_OCCASION_SCHEMA);
  const ins = old.prepare('INSERT INTO cakes (name, description, flavour, base_price_cents, image_url, recipe) VALUES (?, ?, ?, ?, ?, ?)');
  if (starters) {
    for (const c of STARTER_CAKES) ins.run(c.name, c.description, c.flavour, c.basePriceCents, c.imageUrl, c.recipe);
    old.exec(`INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents, status)
              VALUES ('ref-old', 3, '8in', '2026-12-10', 'pickup', 'Asha', 'a@b.c', '9876543210', 125000, 'confirmed')`);
  }
  for (const n of extraNames) ins.run(n, 'Owner cake.', 'Mixed', 99900, null, '');
  old.close();
  return file;
}
const cakeRows = (db) => db.prepare('SELECT id, name, occasion, available, base_price_cents FROM cakes ORDER BY id').all().map((r) => ({ ...r }));
const columnsOf = (db) => db.prepare('PRAGMA table_info(cakes)').all().map((c) => c.name);

describe('SPC-DB new databases', () => {
  test('SPC-DB-P-01 a new database has the occasion column; starters have NULL, specials their key', () => {
    const db = openDb(':memory:');
    const col = db.prepare('PRAGMA table_info(cakes)').all().find((c) => c.name === 'occasion');
    assert.deepEqual({ type: col.type, notnull: col.notnull, dflt_value: col.dflt_value }, { type: 'TEXT', notnull: 0, dflt_value: null });
    assert.deepEqual(cakeRows(db).map((r) => r.occasion), [...STARTER_CAKES.map(() => null), ...SPECIAL_CAKES.map((c) => c.occasion), ...EXTRA_NAMES.map(() => null)]);
    db.close();
  });

  test('SPC-DB-P-02 reopening a new file seeds nothing again and keeps owner changes to specials', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cake-occ-test-'));
    dirs.push(dir);
    const file = join(dir, 'cakes.db');
    const first = openDb(file);
    first.prepare("UPDATE cakes SET name = 'Plum Cake', available = 0 WHERE id = ?").run(PLUM);
    first.close();
    const second = openDb(file);
    const rows = cakeRows(second);
    assert.equal(rows.length, STARTER_CAKES.length + SPECIAL_CAKES.length + EXTRAS);
    assert.deepEqual(rows.find((r) => r.id === PLUM), { id: PLUM, name: 'Plum Cake', occasion: 'christmas', available: 0, base_price_cents: 110000 });
    assert.equal(rows.filter((r) => r.name === 'Christmas Plum Cake').length, 0);
    second.close();
  });
});

describe('SPC-DB upgrading a database made before special occasions (temp files)', () => {
  test('SPC-DB-P-03 opening it does not crash, adds the column, appends the 9 specials and keeps cakes and orders', () => {
    // Regression for the start-up crash: an INSERT naming `occasion` was prepared before the ALTER ran.
    const db = openDb(makePreOccasionDb());
    assert.ok(columnsOf(db).includes('occasion'));
    const rows = cakeRows(db);
    assert.deepEqual(rows.slice(0, STARTER_CAKES.length).map((r) => [r.name, r.occasion]), STARTER_CAKES.map((c) => [c.name, null]));
    assert.deepEqual(rows.slice(STARTER_CAKES.length, STARTER_CAKES.length + SPECIAL_CAKES.length).map((r) => [r.id, r.name, r.occasion, r.available]),
      SPECIAL_CAKES.map((c, i) => [STARTER_CAKES.length + i + 1, c.name, c.occasion, 1]));
    assert.deepEqual({ ...db.prepare('SELECT ref, cake_id, total_cents, status FROM orders').get() },
      { ref: 'ref-old', cake_id: 3, total_cents: 125000, status: 'confirmed' });
    db.close();
  });

  test('SPC-DB-P-04 the app starts on the upgraded file and serves menu, specials and the old order', async () => {
    const srv = await server({ db: openDb(makePreOccasionDb()) });
    const menu = await getJson(srv.base, '/api/menu');
    assert.equal(menu.cakes.length, STARTER_CAKES.length);
    assert.equal(menu.specials.length, SPECIAL_CAKES.length);
    assert.equal((await getJson(srv.base, '/api/orders/ref-old')).order.total_cents, 125000);
  });

  test('SPC-DB-P-05 the upgrade runs once: reopening adds nothing, even after the owner renames or hides a special', () => {
    const file = makePreOccasionDb();
    const first = openDb(file);
    first.prepare("UPDATE cakes SET name = 'Plum Cake', available = 0 WHERE name = 'Christmas Plum Cake'").run();
    first.close();
    const second = openDb(file);
    assert.equal(cakeRows(second).length, STARTER_CAKES.length + SPECIAL_CAKES.length + EXTRAS);
    assert.equal(cakeRows(second).filter((r) => r.name === 'Christmas Plum Cake').length, 0);
    second.close();
  });

  test('SPC-DB-E-06 a special whose name the owner already used is skipped; the owner\'s cake stays regular', () => {
    const db = openDb(makePreOccasionDb({ extraNames: ['Chocolate Yule Log'] }));
    const rows = cakeRows(db);
    assert.equal(rows.length, STARTER_CAKES.length + 1 + SPECIAL_CAKES.length - 1 + EXTRAS);
    assert.deepEqual(rows.filter((r) => r.name === 'Chocolate Yule Log').map((r) => [r.id, r.occasion]), [[STARTER_CAKES.length + 1, null]]);
    db.close();
  });

  // SPC-BUG-02: the skip compared names exactly, so an owner's "chocolate yule log" got a second
  // "Chocolate Yule Log", breaking the "names are unique ignoring case" rule (and then neither cake could be saved).
  test('SPC-DB-E-07 the skip ignores case: an owner\'s "chocolate yule log" is not duplicated', () => {
    const db = openDb(makePreOccasionDb({ extraNames: ['chocolate yule log', 'PUMPKIN SPICE CAKE'] }));
    const names = cakeRows(db).map((r) => r.name.toLowerCase());
    assert.equal(names.filter((n) => n === 'chocolate yule log').length, 1);
    assert.equal(names.filter((n) => n === 'pumpkin spice cake').length, 1);
    assert.equal(names.length, STARTER_CAKES.length + 2 + SPECIAL_CAKES.length - 2 + EXTRAS);
    db.close();
  });

  test('SPC-DB-E-08 after the upgrade the owner can still save a cake whose name matched a special', async () => {
    const srv = await server({ db: openDb(makePreOccasionDb({ extraNames: ['chocolate yule log'] })) });
    const id = STARTER_CAKES.length + 1;
    const res = await send(srv.base, 'PUT', `/api/admin/cakes/${id}`, {
      name: 'chocolate yule log', description: 'Owner cake.', flavour: 'Mixed', basePriceCents: 99900, available: true,
    });
    assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  });

  // SPC-BUG-01: the specials were inserted by the upgrade first, so the "empty table -> seed" step saw
  // 9 cakes and never added the starter cakes.
  test('SPC-DB-E-09 a pre-occasion file with an empty cakes table gets the starter cakes, then the specials', () => {
    const db = openDb(makePreOccasionDb({ starters: false }));
    assert.deepEqual(cakeRows(db).map((r) => [r.name, r.occasion]),
      [...STARTER_CAKES.map((c) => [c.name, null]), ...SPECIAL_CAKES.map((c) => [c.name, c.occasion]), ...EXTRA_NAMES.map((n) => [n, null])]);
    db.close();
  });

  test('SPC-DB-N-10 if adding a special fails, the whole upgrade is rolled back and the next start retries', () => {
    const file = makePreOccasionDb();
    const raw = new DatabaseSync(file);
    raw.exec(`CREATE TRIGGER boom BEFORE INSERT ON cakes WHEN NEW.name = '${SPECIAL_CAKES.at(-1).name}'
              BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    raw.close();
    assert.throws(() => openDb(file), /boom/);

    const check = new DatabaseSync(file);
    assert.equal(columnsOf(check).includes('occasion'), false);
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, STARTER_CAKES.length);
    check.exec('DROP TRIGGER boom');
    check.close();

    const db = openDb(file);
    assert.equal(cakeRows(db).length, STARTER_CAKES.length + SPECIAL_CAKES.length + EXTRAS);
    db.close();
  });
});

// ================================================================ fake DOM for the pages
class FakeNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attributes = {};
    this.children = [];
    this.className = '';
    this.ownText = '';
    this.removed = false;
    this.listeners = {};
    this.insertedBefore = [];
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  append(...nodes) { for (const n of nodes) this.children.push(typeof n === 'string' ? { textContent: n } : n); }
  replaceChildren(...nodes) { this.children = []; this.ownText = ''; this.append(...nodes); }
  before(...nodes) { this.insertedBefore.push(...nodes); }
  after(...nodes) { (this.insertedAfter ??= []).push(...nodes); } // the kitchen allergen note goes after #footer
  remove() { this.removed = true; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { throw new Error(`innerHTML used with ${v}`); }
  findAll(pred, out = []) {
    for (const c of this.children) {
      if (!(c instanceof FakeNode)) continue;
      if (pred(c)) out.push(c);
      c.findAll(pred, out);
    }
    return out;
  }
  find(pred) { return this.findAll(pred)[0] ?? null; }
  // Only what order.js needs for the size radios (renderSizes).
  querySelectorAll(sel) { assert.equal(sel, 'input'); return this.findAll(byTag('INPUT')); }
  get classList() {
    const set = (on, c) => { const s = new Set(this.className.split(' ').filter(Boolean)); if (on) s.add(c); else s.delete(c); this.className = [...s].join(' '); };
    return { add: (c) => set(true, c), remove: (c) => set(false, c), toggle: (c, on) => set(on, c), contains: (c) => this.className.split(' ').includes(c) };
  }
}
const byClass = (cls) => (n) => n.className.split(' ').includes(cls);
const byTag = (tag) => (n) => n.tagName === tag;

/** Runs a page's inline module script with a fake document and a fake getJson. */
async function runInlineScript(file, importLine, ids, getJsonImpl) {
  const html = read(file);
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  assert.ok(script.includes(importLine), `${file}: import line changed`);
  const prev = globalThis.document;
  globalThis.document = { createElement: (t) => new FakeNode(t), getElementById: (id) => ids[id] ?? null };
  try {
    const AsyncFunction = (async () => {}).constructor;
    const run = new AsyncFunction('getJson', 'moneyFormatter', 'formatDate', 'el', 'allergenLine', script.replace(importLine, ''));
    await run(getJsonImpl, moneyFormatter, formatDate, el, allergenLine);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}
async function menuAt(now, change) {
  const srv = await server({ now });
  if (change) change(srv.db);
  return getJson(srv.base, '/api/menu');
}

// ================================================================ public/specials.html
const SPECIALS_IMPORT = "import { getJson, moneyFormatter, formatDate, el, allergenLine } from '/js/common.js';";
async function renderSpecials(menu) {
  const ids = { status: new FakeNode('p'), occasions: new FakeNode('div'), footer: new FakeNode('p') };
  await runInlineScript('public/specials.html', SPECIALS_IMPORT, ids, async (url) => {
    assert.equal(url, '/api/menu');
    if (menu instanceof Error) throw menu;
    return menu;
  });
  return ids;
}
const sectionsOf = (ids) => ids.occasions.children;
const textOf = (node, cls) => node.find(byClass(cls))?.textContent;

describe('SPC-PG public/specials.html (fake DOM, today = 8 Dec 2026)', () => {
  test('SPC-PG-P-01 one section per occasion with specials, in date order, with id, heading, full date and blurb', async () => {
    const page = await renderSpecials(await menuAt(at(2026, 12, 8)));
    assert.equal(page.status.removed, true);
    const sections = sectionsOf(page);
    assert.deepEqual(sections.map((s) => s.attributes.id), ['christmas', 'new-year', 'valentines', 'mothers-day', 'fathers-day', 'thanksgiving']);
    const xmas = sections[0];
    assert.equal(xmas.tagName, 'SECTION');
    assert.equal(xmas.find(byTag('H2')).textContent, '🎄 Christmas');
    assert.equal(textOf(xmas, 'occasion-date'), 'Friday, 25 December 2026');
    assert.equal(textOf(xmas, 'occasion-blurb'), occ('christmas').blurb);
    assert.equal(page.footer.textContent, `Orders need at least ${MIN_LEAD_DAYS} days' notice.`);
  });

  test('SPC-PG-P-02 orderable occasion: "Order now for 18 December – 25 December", New launch cards with an order link', async () => {
    const page = await renderSpecials(await menuAt(at(2026, 12, 8)));
    const xmas = sectionsOf(page)[0];
    const when = xmas.find(byClass('occasion-when'));
    assert.equal(when.className, 'occasion-when open');
    assert.equal(when.textContent, 'Order now for 18 December – 25 December');
    const cards = xmas.findAll(byClass('cake-card'));
    assert.deepEqual(cards.map((c) => c.find(byTag('H3')).textContent), ['Christmas Plum Cake', 'Chocolate Yule Log']);
    const plum = cards[0];
    // Every special has its own photo (SPECIAL_CAKES imageUrl; since 2026-12-09 the other seven are JPEG photos too).
    // The emoji fallback for a special without one is SPIC-PG-E-06.
    assert.deepEqual(plum.find(byTag('IMG')).attributes,
      { src: '/images/christmas-plum-cake.jpeg', alt: 'Christmas Plum Cake', loading: 'lazy' });
    const sparkle = sectionsOf(page).find((s) => s.attributes.id === 'new-year').find(byClass('cake-card'));
    assert.deepEqual(sparkle.find(byTag('IMG')).attributes,
      { src: '/images/midnight-sparkle-cake.jpeg', alt: 'Midnight Sparkle Cake', loading: 'lazy' });
    assert.equal(textOf(sparkle, 'cake-photo'), '');
    assert.equal(textOf(plum, 'tag'), 'New launch');
    assert.equal(textOf(plum, 'price'), 'From ₹1,100');
    const link = plum.find(byTag('A'));
    assert.deepEqual([link.attributes.href, link.textContent, link.className], [`/order.html?cake=${PLUM}`, 'Order this cake', 'button']);
  });

  test('SPC-PG-P-03 not-yet-orderable occasion: "Coming soon · orders open <date>" and a disabled span, no link', async () => {
    const mum = sectionsOf(await renderSpecials(await menuAt(at(2026, 12, 8))))[3];
    const when = mum.find(byClass('occasion-when'));
    assert.equal(when.className, 'occasion-when soon');
    assert.equal(when.textContent, 'Coming soon · orders open Monday, 8 February 2027');
    const card = mum.find(byClass('cake-card'));
    assert.equal(textOf(card, 'tag'), 'Coming soon');
    assert.equal(card.find(byTag('A')), null);
    const span = card.find(byClass('disabled'));
    assert.deepEqual([span.tagName, span.textContent, span.attributes['aria-disabled']], ['SPAN', 'Coming soon', 'true']);
  });

  test('SPC-PG-E-04 an occasion whose specials are all hidden gets no section', async () => {
    const page = await renderSpecials(await menuAt(at(2026, 12, 8), (db) => setAvailable(db, SPARKLE, false)));
    assert.equal(sectionsOf(page).some((s) => s.attributes.id === 'new-year'), false);
    assert.equal(sectionsOf(page).length, OCCASIONS.length - 1);
  });

  test('SPC-PG-E-05 no specials at all: empty-state message, no sections', async () => {
    const page = await renderSpecials(await menuAt(at(2026, 12, 8), (db) => db.exec('UPDATE cakes SET available = 0 WHERE occasion IS NOT NULL')));
    assert.equal(page.status.removed, false);
    assert.equal(page.status.textContent, 'No special cakes right now. Check back soon!');
    assert.equal(sectionsOf(page).length, 0);
  });

  test('SPC-PG-N-06 the menu cannot be loaded: error message', async () => {
    const page = await renderSpecials(new Error('Request failed (500)'));
    assert.equal(page.status.removed, false);
    assert.equal(page.status.textContent, 'Sorry, the specials could not be loaded. Please refresh the page.');
  });

  test('SPC-PG-E-07 HTML in a special\'s name and description is shown as text (no innerHTML)', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    const page = await renderSpecials(await menuAt(at(2026, 12, 8), (db) =>
      db.prepare('UPDATE cakes SET name = ?, description = ? WHERE id = ?').run(evil, `<b>${evil}</b>`, PLUM)));
    const card = sectionsOf(page)[0].find(byClass('cake-card'));
    assert.equal(card.find(byTag('H3')).textContent, evil);
    // The only IMG is the cake's own picture; the name is its alt text, not parsed markup.
    const imgs = card.findAll(byTag('IMG'));
    assert.equal(imgs.length, 1);
    assert.deepEqual(imgs[0].attributes, { src: '/images/christmas-plum-cake.jpeg', alt: evil, loading: 'lazy' });
    assert.equal(card.find(byTag('B')), null);
  });

  test('SPC-PG-E-08 a special with a photo shows it with alt text and lazy loading', async () => {
    const page = await renderSpecials(await menuAt(at(2026, 12, 8), (db) =>
      db.prepare("UPDATE cakes SET image_url = '/images/plum.jpeg' WHERE id = ?").run(PLUM)));
    const img = sectionsOf(page)[0].find(byTag('IMG'));
    assert.deepEqual(img.attributes, { src: '/images/plum.jpeg', alt: 'Christmas Plum Cake', loading: 'lazy' });
  });

  // SPC-BUG-03: within the 2-day lead time the page still advertised the full week (from 18 December),
  // although the earliest date a customer can order is today + 2. It now starts at the earliest date,
  // like the order form does.
  test('SPC-PG-B-09 on 21 Dec the window shown starts at the earliest orderable day (23 December)', async () => {
    const xmas = sectionsOf(await renderSpecials(await menuAt(at(2026, 12, 21))))[0];
    assert.equal(xmas.find(byClass('occasion-when')).textContent, 'Order now for 23 December – 25 December');
  });

  test('SPC-PG-B-10 on 16 Dec (earliest day = window start, 18 Dec) the full week is shown', async () => {
    const xmas = sectionsOf(await renderSpecials(await menuAt(at(2026, 12, 16))))[0];
    assert.equal(xmas.find(byClass('occasion-when')).textContent, 'Order now for 18 December – 25 December');
  });

  test('SPC-PG-P-11 header: Special occasions (current page), Track my order, Log in', () => {
    const header = read('public/specials.html').match(/<header class="site-header">([\s\S]*?)<\/header>/)[1];
    assert.match(header, /<a href="\/specials.html" aria-current="page">Special occasions<\/a>/);
    assert.match(header, /<a href="\/track.html">Track my order<\/a>/);
    assert.match(header, /<a class="button small" id="account-link" href="\/login.html">Log in<\/a>/);
    assert.match(read('public/specials.html'), /<script type="module" src="\/js\/account.js"><\/script>/);
  });

  test('SPC-PG-P-12 /specials.html is served with the frame headers', async () => {
    const srv = await server();
    const res = await fetch(`${srv.base}/specials.html`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
    assert.match(await res.text(), /<h1>Special occasions<\/h1>/);
  });
});

describe('SPC-HDR "Special occasions" link in every customer page header', () => {
  for (const page of ['index.html', 'order.html', 'confirmation.html', 'track.html', 'login.html']) {
    test(`SPC-HDR-P-01 ${page} links to /specials.html, not marked as the current page`, () => {
      const header = read(`public/${page}`).match(/<header class="site-header">([\s\S]*?)<\/header>/)[1];
      assert.match(header, /<a href="\/specials.html">Special occasions<\/a>/);
      assert.doesNotMatch(header, /href="\/specials.html"[^>]*aria-current/);
    });
  }
});

// ================================================================ public/index.html banner
const INDEX_IMPORT = "import { getJson, moneyFormatter, el, allergenLine } from '/js/common.js';";
async function renderIndex(menu) {
  const ids = {
    status: new FakeNode('p'), menu: new FakeNode('div'), footer: new FakeNode('p'),
    cupcakes: new FakeNode('div'), 'cupcakes-section': new FakeNode('section'),
  };
  await runInlineScript('public/index.html', INDEX_IMPORT, ids, async () => menu);
  assert.equal(ids.status.removed, true, `menu failed: ${ids.status.textContent}`);
  return ids;
}
// The specials banner(s) placed before the grid (the "Design your own cake" banner is placed there too).
const specialsBanners = (page) => page.menu.insertedBefore.filter((n) => n.className === 'specials-banner');

describe('SPC-IDX menu page banner and main menu', () => {
  test('SPC-IDX-P-01 the main menu shows only the regular cakes', async () => {
    const page = await renderIndex(await menuAt(at(2026, 12, 8)));
    assert.deepEqual(page.menu.children.map((c) => c.find(byTag('H2')).textContent), STARTER_CAKES.map((c) => c.name));
  });

  test('SPC-IDX-P-02 a banner for the first orderable occasion with specials links to its section', async () => {
    const page = await renderIndex(await menuAt(at(2026, 12, 8)));
    assert.equal(specialsBanners(page).length, 1);
    const banner = specialsBanners(page)[0];
    assert.equal(banner.className, 'specials-banner');
    assert.equal(banner.find(byTag('SPAN')).textContent, '🎄 Christmas specials are here – new cakes for the season.');
    const link = banner.find(byTag('A'));
    assert.deepEqual([link.attributes.href, link.textContent], ['/specials.html#christmas', 'See special occasions']);
  });

  test('SPC-IDX-E-03 Christmas specials hidden: the banner points to New Year\'s Eve instead', async () => {
    const page = await renderIndex(await menuAt(at(2026, 12, 8), (db) => db.exec("UPDATE cakes SET available = 0 WHERE occasion = 'christmas'")));
    assert.equal(specialsBanners(page)[0].find(byTag('A')).attributes.href, '/specials.html#new-year');
  });

  test('SPC-IDX-E-04 Christmas has rolled to next year (24 Dec): banner is New Year\'s Eve', async () => {
    const page = await renderIndex(await menuAt(at(2026, 12, 24)));
    assert.equal(specialsBanners(page)[0].find(byTag('A')).attributes.href, '/specials.html#new-year');
  });

  test('SPC-IDX-N-05 no orderable occasion has specials: no banner', async () => {
    const page = await renderIndex(await menuAt(at(2026, 12, 8), (db) =>
      db.exec("UPDATE cakes SET available = 0 WHERE occasion IN ('christmas', 'new-year', 'valentines')")));
    assert.equal(specialsBanners(page).length, 0);
    assert.equal(page.menu.children.length, STARTER_CAKES.length);
  });

  test('SPC-IDX-E-06 a banner occasion name with HTML is text only', async () => {
    const menu = await menuAt(at(2026, 12, 8));
    menu.occasions[0].name = '<b>X</b>';
    const page = await renderIndex(menu);
    assert.equal(specialsBanners(page)[0].find(byTag('STRONG')).textContent, '🎄 <b>X</b> specials are here');
  });
});

// ================================================================ public/js/order.js date limits
class FakeSelect extends FakeNode {
  get options() { return this.findAll(byTag('OPTION')); }
  get value() {
    if (this.chosen !== undefined) return this.chosen;
    return this.options[0]?.attributes.value ?? '';
  }
  set value(v) {
    // Like a real <select>: a value with no matching option selects nothing.
    this.chosen = this.options.some((o) => o.attributes.value === String(v)) ? String(v) : '';
  }
  querySelector(sel) {
    const m = sel.match(/^option\[value="(.*)"\]$/);
    assert.ok(m, `unexpected selector ${sel}`);
    return this.options.find((o) => o.attributes.value === m[1]) ?? null;
  }
}

const ORDER_JS = read('public/js/order.js');
const ORDER_SETUP = (() => {
  const start = ORDER_JS.indexOf('const money = moneyFormatter');
  const end = ORDER_JS.indexOf("const addressField = document.getElementById('address-field');");
  assert.ok(start > 0 && end > start, 'set-up block not found in order.js');
  return ORDER_JS.slice(start, end);
})();
const clientAddDays = (() => {
  const start = ORDER_JS.indexOf('function addDays(');
  const end = ORDER_JS.indexOf('\n}\n', start) + 2;
  return new Function(`${ORDER_JS.slice(start, end)}; return addDays;`)();
})();

/** Runs the order form's set-up code (dropdown, sizes, date limits) with ?cake=<cake>. */
function runOrderForm(menu, { search = '', neededOn = '' } = {}) {
  // No radio is ever checked here (these tests are about the cake list and dates; design and sizes are in design.test.js).
  const form = {
    cakeId: new FakeSelect('select'), message: {}, neededOn: { value: neededOn, min: '', max: '' },
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
  };
  const ids = {
    sizes: new FakeNode('div'), 'msg-max': new FakeNode('span'), 'date-hint': new FakeNode('span'), 'delivery-fee': new FakeNode('span'),
    'size-label': new FakeNode('span'), designer: new FakeNode('div'), 'design-groups': new FakeNode('div'), 'message-field': new FakeNode('div'),
  };
  const prev = globalThis.document;
  globalThis.document = { createElement: (t) => (t === 'select' ? new FakeSelect(t) : new FakeNode(t)), getElementById: (id) => ids[id] ?? null };
  try {
    const run = new Function('menu', 'form', 'el', 'moneyFormatter', 'location', 'CSS', 'addDays', ORDER_SETUP);
    run(menu, form, el, moneyFormatter, { search }, { escape: (s) => s }, clientAddDays);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
  const select = form.cakeId;
  const choose = (id) => { select.value = String(id); select.listeners.change(); };
  return { form, select, hint: ids['date-hint'], choose, date: form.neededOn };
}
const limits = (f) => [f.date.min, f.date.max, f.hint.textContent];

describe('SPC-FORM order form cake list and date limits (today = 8 Dec 2026)', () => {
  // Updated 2026-12-09: "Design your own cake" and the Cupcakes group now sit between the regular cakes and the specials.
  test('SPC-FORM-P-01 dropdown: regular cakes, design-your-own, cupcakes, then one group per orderable occasion with specials', async () => {
    const f = runOrderForm(await menuAt(at(2026, 12, 8)));
    const top = f.select.children;
    assert.deepEqual(top.slice(0, STARTER_CAKES.length).map((o) => [o.tagName, o.textContent]), STARTER_CAKES.map((c) => ['OPTION', c.name]));
    assert.deepEqual([top[STARTER_CAKES.length].tagName, top[STARTER_CAKES.length].textContent], ['OPTION', `🎨 ${CUSTOM_CAKE.name}`]);
    const cup = top[STARTER_CAKES.length + 1];
    assert.deepEqual([cup.tagName, cup.attributes.label, cup.children.length], ['OPTGROUP', '🧁 Cupcakes', STARTER_CUPCAKES.length]);
    const groups = top.slice(STARTER_CAKES.length + 2);
    assert.deepEqual(groups.map((g) => [g.tagName, g.attributes.label, g.children.map((o) => o.textContent)]), [
      ['OPTGROUP', '🎄 Christmas specials', ['Christmas Plum Cake', 'Chocolate Yule Log']],
      ['OPTGROUP', "🎆 New Year's Eve specials", ['Midnight Sparkle Cake']],
      ['OPTGROUP', "❤️ Valentine's Day specials", ['Red Velvet Heart', 'Strawberry Love Cake']],
    ]);
    assert.equal(f.select.options.some((o) => o.attributes.value === String(ROSE)), false);
  });

  test('SPC-FORM-P-02 no ?cake: normal limits (today + 2 to today + 90) and the normal hint', async () => {
    const f = runOrderForm(await menuAt(at(2026, 12, 8)));
    assert.equal(f.select.value, '1');
    assert.deepEqual(limits(f), ['2026-12-10', '2027-03-08', `(at least ${MIN_LEAD_DAYS} days from today)`]);
    assert.equal(f.date.value, '');
  });

  test('SPC-FORM-P-03 ?cake=<Christmas special>: preselected, window 18–25 Dec, date set to Christmas Day', async () => {
    const f = runOrderForm(await menuAt(at(2026, 12, 8)), { search: `?cake=${PLUM}` });
    assert.equal(f.select.value, String(PLUM));
    assert.deepEqual(limits(f), ['2026-12-18', '2026-12-25', '(Christmas cakes: 18 December – 25 December)']);
    assert.equal(f.date.value, '2026-12-25');
  });

  test('SPC-FORM-N-04 ?cake=<a special that is not orderable yet>, hidden or unknown: not preselected, normal limits', async () => {
    for (const search of [`?cake=${ROSE}`, '?cake=999', '?cake=abc', '?cake=']) {
      const f = runOrderForm(await menuAt(at(2026, 12, 8), (db) => setAvailable(db, YULE, false)), { search });
      assert.equal(f.select.value, '1', search);
      assert.deepEqual(limits(f).slice(0, 2), ['2026-12-10', '2027-03-08'], search);
    }
    const hidden = runOrderForm(await menuAt(at(2026, 12, 8), (db) => setAvailable(db, YULE, false)), { search: `?cake=${YULE}` });
    assert.equal(hidden.select.value, '1');
  });

  test('SPC-FORM-B-05 a date already inside the window is kept; one outside it moves to the occasion date', async () => {
    const menu = await menuAt(at(2026, 12, 8));
    assert.equal(runOrderForm(menu, { search: `?cake=${PLUM}`, neededOn: '2026-12-18' }).date.value, '2026-12-18');
    assert.equal(runOrderForm(menu, { search: `?cake=${PLUM}`, neededOn: '2026-12-17' }).date.value, '2026-12-25');
    assert.equal(runOrderForm(menu, { search: `?cake=${PLUM}`, neededOn: '2026-12-26' }).date.value, '2026-12-25');
  });

  test('SPC-FORM-P-06 switching special -> regular restores the normal limits and keeps the date', async () => {
    const f = runOrderForm(await menuAt(at(2026, 12, 8)), { search: `?cake=${PLUM}` });
    f.choose(1);
    assert.deepEqual(limits(f), ['2026-12-10', '2027-03-08', `(at least ${MIN_LEAD_DAYS} days from today)`]);
    assert.equal(f.date.value, '2026-12-25');
  });

  test('SPC-FORM-P-07 switching Christmas -> New Year\'s Eve: new window, a date inside both is kept', async () => {
    const f = runOrderForm(await menuAt(at(2026, 12, 8)), { search: `?cake=${PLUM}` });
    f.choose(SPARKLE);
    assert.deepEqual(limits(f), ['2026-12-24', '2026-12-31', "(New Year's Eve cakes: 24 December – 31 December)"]);
    assert.equal(f.date.value, '2026-12-25');
    f.choose(HEART);
    assert.deepEqual(limits(f), ['2027-02-07', '2027-02-14', "(Valentine's Day cakes: 7 February – 14 February)"]);
    assert.equal(f.date.value, '2027-02-14');
  });

  test('SPC-FORM-B-08 inside the lead time (today 21 Dec) the minimum is the earliest date, not the window start', async () => {
    const f = runOrderForm(await menuAt(at(2026, 12, 21)), { search: `?cake=${PLUM}` });
    assert.deepEqual(limits(f), ['2026-12-23', '2026-12-25', '(Christmas cakes: 23 December – 25 December)']);
  });

  test('SPC-FORM-B-09 on 24 Dec Christmas specials are no longer in the dropdown (next Christmas is > 90 days away)', async () => {
    const f = runOrderForm(await menuAt(at(2026, 12, 24)), { search: `?cake=${PLUM}` });
    assert.equal(f.select.options.some((o) => o.attributes.value === String(PLUM)), false);
    assert.equal(f.select.value, '1');
  });

  test('SPC-FORM-E-10 an old /api/menu without specials/occasions still builds the form (regular cakes only)', async () => {
    // An API from before occasions also had no cupcakes or design-your-own item.
    const { specials, occasions, cupcakes, customCake, designOptions, cupcakeSizes, ...old } = await menuAt(at(2026, 12, 8));
    assert.ok(specials && occasions && cupcakes && customCake && designOptions && cupcakeSizes);
    const f = runOrderForm(old, { search: `?cake=${PLUM}` });
    assert.equal(f.select.options.length, STARTER_CAKES.length);
    assert.equal(f.select.value, '1');
  });
});

// ================================================================ views/admin-cakes.html badge
describe('SPC-ADM owner\'s cakes page badge', () => {
  const html = read('views/admin-cakes.html');
  const src = (() => {
    const start = html.indexOf('    function render() {');
    const end = html.indexOf('\n    }\n', start) + 6;
    assert.ok(start > 0 && end > start, 'render() not found');
    // render() calls allergenSummary() (added 2026-12-09); the real one is taken from the page too.
    const aStart = html.indexOf('    function allergenSummary(c) {');
    const aEnd = html.indexOf('\n    }\n', aStart) + 6;
    assert.ok(aStart > 0 && aEnd > aStart, 'allergenSummary() not found');
    return html.slice(aStart, aEnd) + html.slice(start, end);
  })();
  async function renderRows() {
    const srv = await server();
    const data = await getJson(srv.base, '/api/admin/cakes', ADMIN_AUTH);
    data.cakes.find((c) => c.id === YULE).occasion = 'diwali'; // unknown key -> plain "Special"
    const rowsEl = new FakeNode('tbody');
    const prev = globalThis.document;
    globalThis.document = { createElement: (t) => new FakeNode(t) };
    try {
      const render = new Function('rowsEl', 'cakes', 'occasionByKey', 'el', 'money', 'editingId', 'setAvailable', 'startEdit', 'allergenList',
        `${src}; return render;`)(rowsEl, data.cakes, new Map(data.occasions.map((o) => [o.key, o])), el,
        moneyFormatter(CURRENCY, LOCALE), null, () => {}, () => {}, ALLERGENS);
      render();
    } finally {
      if (prev === undefined) delete globalThis.document;
      else globalThis.document = prev;
    }
    return rowsEl.children;
  }
  const badgeOf = (row) => row.find(byClass('special'));

  test('SPC-ADM-P-01 specials get "<emoji> <occasion> special"; regular cakes get no badge', async () => {
    const rows = await renderRows();
    assert.equal(rows.length, STARTER_CAKES.length + SPECIAL_CAKES.length + EXTRAS);
    assert.equal(rows.slice(0, STARTER_CAKES.length).some(badgeOf), false);
    const plum = badgeOf(rows[PLUM - 1]);
    assert.deepEqual([plum.className, plum.textContent], ['badge special', '🎄 Christmas special']);
    assert.equal(badgeOf(rows[ROSE - 1]).textContent, "💐 Mother's Day special");
  });

  test('SPC-ADM-E-02 an occasion key the page does not know shows "Special"', async () => {
    const rows = await renderRows();
    assert.equal(badgeOf(rows[YULE - 1]).textContent, 'Special');
  });
});

// ================================================================ SPC-OPEN-01 (resolved): orders open 90 days before
// Before the fix the server accepted e.g. Red Velvet Heart for 8 Feb 2027 on 10 Nov 2026, while the pages
// still showed Valentine's Day as "Coming soon" (14 Feb was 96 days away). Specials can now only be ordered
// once the occasion date itself is within MAX_LEAD_DAYS, the same day the pages switch to "Order now".
// Opening dates below are worked out by hand (occasion date - 90 days).
describe('SPC-OPN special orders open when the occasion is within 90 days (SPC-OPEN-01)', () => {
  const MSG_VAL_OPENS = "Valentine's Day orders open on 16 November.";

  describe('specialDateError(key, neededOn, today)', () => {
    for (const [key, today, neededOn, expected, id] of [
      ['valentines', '2026-11-10', '2027-02-08', MSG_VAL_OPENS, 'N-01 10 Nov, 8 Feb (the reported case)'],
      ['valentines', '2026-11-15', '2027-02-08', MSG_VAL_OPENS, 'B-02 one day before it opens (date - 91)'],
      ['valentines', '2026-11-16', '2027-02-08', null, 'B-03 the day it opens (date - 90)'],
      ['valentines', '2026-11-16', '2027-02-14', null, 'B-04 opening day, ordering for the occasion day itself'],
      ['christmas', '2026-09-25', '2026-12-20', 'Christmas orders open on 26 September.', 'B-05 Christmas, date - 91'],
      ['christmas', '2026-09-26', '2026-12-20', null, 'B-06 Christmas, date - 90'],
      ['new-year', '2026-10-01', '2026-12-30', "New Year's Eve orders open on 2 October.", 'B-07 New Year\'s Eve, date - 91'],
      ['new-year', '2026-10-02', '2026-12-30', null, 'B-08 New Year\'s Eve, date - 90'],
      ['mothers-day', '2027-02-07', '2027-05-05', "Mother's Day orders open on 8 February.", 'B-09 Mother\'s Day 2027 (9 May), date - 91'],
      ['mothers-day', '2027-02-08', '2027-05-05', null, 'B-10 Mother\'s Day 2027, date - 90'],
      ['mothers-day', '2028-02-13', '2028-05-10', "Mother's Day orders open on 14 February.", 'E-11 Mother\'s Day 2028 (14 May), 90 days span 29 Feb'],
      ['mothers-day', '2028-02-14', '2028-05-10', null, 'E-12 Mother\'s Day 2028, opening day'],
      ['fathers-day', '2026-03-22', '2026-06-20', "Father's Day orders open on 23 March.", 'B-13 Father\'s Day 2026 (21 June), date - 91'],
      ['fathers-day', '2026-03-23', '2026-06-20', null, 'B-14 Father\'s Day 2026, date - 90'],
      ['thanksgiving', '2026-08-27', '2026-11-20', 'Thanksgiving orders open on 28 August.', 'B-15 Thanksgiving 2026 (26 Nov), date - 91'],
      ['thanksgiving', '2026-08-28', '2026-11-20', null, 'B-16 Thanksgiving 2026, date - 90'],
    ]) {
      test(`SPC-OPN-${id}: ${key}, today ${today}, for ${neededOn} -> ${expected ?? 'ok'}`, () => {
        assert.equal(specialDateError(key, neededOn, today), expected);
      });
    }

    test('SPC-OPN-N-17 the window message wins when the date is outside the 7 days, even before orders open', () => {
      assert.equal(specialDateError('valentines', '2027-02-06', '2026-11-10'), MSG_VALENTINES);
      assert.equal(specialDateError('christmas', '2026-12-17', '2026-09-20'), MSG_CHRISTMAS);
    });

    test('SPC-OPN-E-18 without today the function behaves as before (window only)', () => {
      assert.equal(specialDateError('valentines', '2027-02-08'), null);
      assert.equal(specialDateError('valentines', '2027-02-08', undefined), null);
      assert.equal(specialDateError('valentines', '2027-02-06'), MSG_VALENTINES);
    });

    test('SPC-OPN-E-19 unknown occasions are still not limited when today is given', () => {
      assert.equal(specialDateError('diwali', '2027-02-08', '2026-11-10'), null);
    });

    test('SPC-OPN-P-20 server and pages agree: the error clears on exactly the day the page says "orders open", every occasion 2026-2030', () => {
      for (const o of OCCASIONS) {
        for (const y of [2026, 2027, 2028, 2029, 2030]) {
          const date = occurrenceInYear(o, y);
          const opens = addDays(date, -MAX_LEAD_DAYS);
          const page = (today) => upcomingOccasions(today).find((x) => x.key === o.key);
          const before = addDays(opens, -1);
          // The page: "Coming soon · orders open <opens>" the day before, "Order now" on the day.
          assert.deepEqual([page(before).date, page(before).orderable, page(before).ordersOpen], [date, false, opens], `${o.key} ${y}`);
          assert.deepEqual([page(opens).date, page(opens).orderable], [date, true], `${o.key} ${y}`);
          // The server: refuses every day of the window the day before, accepts every day of it on the day.
          for (let i = -SPECIAL_WINDOW_DAYS; i <= 0; i++) {
            const neededOn = addDays(date, i);
            if (neededOn < addDays(before, MIN_LEAD_DAYS)) continue; // too soon anyway
            assert.match(specialDateError(o.key, neededOn, before), / orders open on /, `${o.key} ${neededOn} on ${before}`);
            assert.equal(specialDateError(o.key, neededOn, opens), null, `${o.key} ${neededOn} on ${opens}`);
          }
        }
      }
    });
  });

  describe('validateOrder passes today', () => {
    const special = { id: 50, base_price_cents: 115000, available: 1, occasion: 'valentines' };
    const run = (neededOn, today) =>
      validateOrder(order({ cakeId: 50, neededOn }), { findCake: (id) => (id === 50 ? special : undefined), today });

    test('SPC-OPN-N-21 too early to order: only neededOn gets the "orders open" message', () => {
      assert.deepEqual(run('2027-02-08', '2026-11-10').errors, { neededOn: MSG_VAL_OPENS });
    });

    test('SPC-OPN-N-22 a hidden special gets only the cake error, not the "orders open" message', () => {
      const r = validateOrder(order({ cakeId: 50, neededOn: '2027-02-08' }),
        { findCake: () => ({ ...special, available: 0 }), today: '2026-11-10' });
      assert.deepEqual(r.errors, { cakeId: MSG_PICK_CAKE });
    });

    test('SPC-OPN-P-23 a regular cake for the same date is still accepted', () => {
      const r = validateOrder(order({ cakeId: 1, neededOn: '2027-02-08' }),
        { findCake: () => ({ id: 1, base_price_cents: 85000, available: 1, occasion: null }), today: '2026-11-10' });
      assert.equal(r.errors, undefined);
    });
  });

  describe('POST /api/orders', () => {
    const post = async (now, body) => {
      const srv = await server({ now });
      const res = await postOrder(srv.base, body);
      return { srv, status: res.status, body: await res.json() };
    };

    test('SPC-OPN-N-24 10 Nov 2026, Red Velvet Heart for 8 Feb 2027 -> 400 "orders open on 16 November", nothing saved', async () => {
      const r = await post(at(2026, 11, 10), order({ cakeId: HEART, neededOn: '2027-02-08' }));
      assert.equal(r.status, 400);
      assert.deepEqual(r.body, { errors: { neededOn: MSG_VAL_OPENS } });
      assert.equal(r.srv.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
    });

    test('SPC-OPN-B-25 15 Nov 2026 (one day before it opens) -> 400', async () => {
      const r = await post(at(2026, 11, 15), order({ cakeId: HEART, neededOn: '2027-02-08' }));
      assert.deepEqual([r.status, r.body], [400, { errors: { neededOn: MSG_VAL_OPENS } }]);
    });

    test('SPC-OPN-B-26 16 Nov 2026 (the day it opens, date - 90) -> 201', async () => {
      const r = await post(at(2026, 11, 16), order({ cakeId: HEART, neededOn: '2027-02-08' }));
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.match(r.body.ref, /^[0-9a-f-]{36}$/);
    });

    test('SPC-OPN-B-27 Christmas: 25 Sep 2026 -> 400 "Christmas orders open on 26 September."; 26 Sep -> 201', async () => {
      const early = await post(at(2026, 9, 25), order({ cakeId: PLUM, neededOn: '2026-12-20' }));
      assert.deepEqual([early.status, early.body], [400, { errors: { neededOn: 'Christmas orders open on 26 September.' } }]);
      const onTime = await post(at(2026, 9, 26), order({ cakeId: PLUM, neededOn: '2026-12-20' }));
      assert.equal(onTime.status, 201, JSON.stringify(onTime.body));
    });

    test('SPC-OPN-B-28 Mother\'s Day (nth weekday): 7 Feb 2027 -> 400 "orders open on 8 February"; 8 Feb -> 201', async () => {
      const early = await post(at(2027, 2, 7), order({ cakeId: ROSE, neededOn: '2027-05-05' }));
      assert.deepEqual([early.status, early.body], [400, { errors: { neededOn: "Mother's Day orders open on 8 February." } }]);
      const onTime = await post(at(2027, 2, 8), order({ cakeId: ROSE, neededOn: '2027-05-05' }));
      assert.equal(onTime.status, 201, JSON.stringify(onTime.body));
    });

    test('SPC-OPN-P-29 the same day, /api/menu says Valentine\'s is not orderable and opens 16 Nov', async () => {
      const srv = await server({ now: at(2026, 11, 10) });
      const v = (await getJson(srv.base, '/api/menu')).occasions.find((o) => o.key === 'valentines');
      assert.deepEqual([v.orderable, v.ordersOpen], [false, '2026-11-16']);
    });
  });
});

// ================================================================ special cakes with pictures (test cycle 2026-12-08)
// Every special has an imageUrl in SPECIAL_CAKES: the owner's two Christmas photos and, since 2026-12-09, seven
// photos from Wikimedia Commons (they replaced short-lived SVG drawings).
describe('SPIC-PG special cake pictures on specials.html and the main menu (fake DOM)', () => {
  const cardsByName = (page) => new Map(sectionsOf(page).flatMap((s) =>
    s.findAll(byClass('cake-card')).map((c) => [c.find(byTag('H3')).textContent, { card: c, key: s.attributes.id }])));

  test('SPIC-PG-P-01 every special card shows its own picture (src, alt = name, lazy) or else its occasion emoji, never both', async () => {
    const cards = cardsByName(await renderSpecials(await menuAt(at(2026, 12, 8))));
    assert.equal(cards.size, SPECIAL_CAKES.length);
    for (const c of SPECIAL_CAKES) {
      const { card, key } = cards.get(c.name);
      assert.equal(key, c.occasion, c.name);
      const photo = card.find(byClass('cake-photo'));
      const imgs = photo.findAll(byTag('IMG'));
      if (c.imageUrl) {
        assert.equal(imgs.length, 1, c.name);
        assert.deepEqual(imgs[0].attributes, { src: c.imageUrl, alt: c.name, loading: 'lazy' }, c.name);
        assert.equal(photo.ownText, '', `${c.name}: emoji shown next to the picture`);
      } else {
        assert.equal(imgs.length, 0, c.name);
        assert.equal(photo.textContent, occ(c.occasion).emoji, c.name);
      }
    }
    // All nine specials have a photo, so the else branch is only reached by a special without one (SPIC-PG-E-06).
    assert.equal(SPECIAL_CAKES.filter((c) => c.imageUrl).length, SPECIAL_CAKES.length);
  });

  // SPH-PG-*: every special has a photo (test cycle 2026-12-09, docs/test-reports/2026-12-09-special-occasion-photos.md;
  // these were SVG-PG-* while the seven had SVG drawings).
  const occasionEmojis = OCCASIONS.map((o) => o.emoji);
  for (const [label, when] of [['8 Dec 2026 (Christmas orderable)', at(2026, 12, 8)], ['10 Jan 2027 (Valentine\'s orderable, Christmas coming soon)', at(2027, 1, 10)]]) {
    test(`SPH-PG-P-01 on ${label} every one of the nine cards shows exactly one picture and no emoji placeholder`, async () => {
      const page = await renderSpecials(await menuAt(when));
      const cards = sectionsOf(page).flatMap((s) => s.findAll(byClass('cake-card')));
      assert.equal(cards.length, SPECIAL_CAKES.length);
      for (const card of cards) {
        const name = card.find(byTag('H3')).textContent;
        const photo = card.find(byClass('cake-photo'));
        const imgs = photo.findAll(byTag('IMG'));
        assert.equal(imgs.length, 1, name);
        assert.deepEqual(imgs[0].attributes, { src: SPECIAL_CAKES.find((c) => c.name === name).imageUrl, alt: name, loading: 'lazy' });
        assert.equal(photo.textContent, '', `${name}: placeholder text in the photo box`);
        for (const e of occasionEmojis) assert.equal(card.textContent.includes(e), false, `${name}: emoji ${e} in the card`);
      }
    });
  }

  test('SPH-PG-P-02 Rose & Pistachio Cake: alt text is the cake name exactly as typed, with "&" (not escaped or replaced)', async () => {
    const { card } = cardsByName(await renderSpecials(await menuAt(at(2026, 12, 8)))).get('Rose & Pistachio Cake');
    assert.deepEqual(card.find(byTag('IMG')).attributes, { src: '/images/rose-pistachio-cake.jpeg', alt: 'Rose & Pistachio Cake', loading: 'lazy' });
  });

  test('SPH-PG-E-03 the nine cards use nine different pictures, all JPEG photos', async () => {
    const page = await renderSpecials(await menuAt(at(2026, 12, 8)));
    const srcs = sectionsOf(page).flatMap((s) => s.findAll(byTag('IMG'))).map((i) => i.attributes.src);
    assert.equal(srcs.length, SPECIAL_CAKES.length);
    assert.equal(new Set(srcs).size, srcs.length);
    for (const src of srcs) assert.match(src, /^\/images\/[a-z0-9-]+\.jpeg$/);
  });

  // The fallback still matters: a special the owner added or renamed before the pictures has no image_url.
  test('SPIC-PG-E-06 a special whose picture is empty shows its occasion emoji and no <img>', async () => {
    const { card } = cardsByName(await renderSpecials(await menuAt(at(2026, 12, 8), (db) =>
      db.prepare('UPDATE cakes SET image_url = NULL WHERE id = ?').run(SPARKLE)))).get('Midnight Sparkle Cake');
    const photo = card.find(byClass('cake-photo'));
    assert.equal(photo.find(byTag('IMG')), null);
    assert.equal(photo.textContent, occ('new-year').emoji);
  });

  test('SPIC-PG-P-02 the Yule Log card shows /images/chocolate-yule-log.jpeg', async () => {
    const { card } = cardsByName(await renderSpecials(await menuAt(at(2026, 12, 8)))).get('Chocolate Yule Log');
    assert.deepEqual(card.find(byTag('IMG')).attributes, { src: '/images/chocolate-yule-log.jpeg', alt: 'Chocolate Yule Log', loading: 'lazy' });
  });

  test('SPIC-PG-E-03 a "Coming soon" Christmas card (10 Jan 2027) still shows the picture, with a disabled button', async () => {
    const { card } = cardsByName(await renderSpecials(await menuAt(at(2027, 1, 10)))).get('Christmas Plum Cake');
    assert.equal(card.find(byTag('IMG')).attributes.src, '/images/christmas-plum-cake.jpeg');
    assert.equal(card.find(byTag('A')), null);
    assert.equal(card.find(byClass('disabled')).textContent, 'Coming soon');
  });

  test('SPIC-PG-E-04 a renamed plum cake keeps its picture and uses the new name as alt text', async () => {
    const { card } = cardsByName(await renderSpecials(await menuAt(at(2026, 12, 8), (db) =>
      db.prepare("UPDATE cakes SET name = 'Plum Cake' WHERE id = ?").run(PLUM)))).get('Plum Cake');
    assert.deepEqual(card.find(byTag('IMG')).attributes, { src: '/images/christmas-plum-cake.jpeg', alt: 'Plum Cake', loading: 'lazy' });
  });

  test('SPIC-PG-E-05 a hidden Yule Log has no card at all (picture or not)', async () => {
    const cards = cardsByName(await renderSpecials(await menuAt(at(2026, 12, 8), (db) => setAvailable(db, YULE, false))));
    assert.equal(cards.has('Chocolate Yule Log'), false);
    assert.equal(cards.get('Christmas Plum Cake').card.find(byTag('IMG')).attributes.src, '/images/christmas-plum-cake.jpeg');
  });

  test('SPIC-IDX-P-06 the main menu still shows only the six regular cakes, and none of the special pictures', async () => {
    const page = await renderIndex(await menuAt(at(2026, 12, 8)));
    assert.deepEqual(page.menu.children.map((c) => c.find(byTag('H2')).textContent), STARTER_CAKES.map((c) => c.name));
    assert.deepEqual(page.menu.children.map((c) => c.find(byTag('IMG')).attributes.src), STARTER_CAKES.map((c) => c.imageUrl));
  });
});
