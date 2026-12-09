// Tests for src/db.js (test cycle 2026-12-04). Case IDs (DB-*) match the test report.
// File-based tests use a fresh folder under the OS temp directory, never data/cakes.db.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES, CUSTOM_CAKE } from '../src/config.js';

const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});

function tempDbPath() {
  const dir = mkdtempSync(join(tmpdir(), 'cake-db-test-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'nested', 'deeper', 'cakes.db');
}

const insertOrder = (db, overrides = {}) => {
  const o = { ref: 'r-1', cake_id: 1, fulfilment: 'pickup', ...overrides };
  return db
    .prepare(`INSERT INTO orders (ref, cake_id, size, needed_on, fulfilment, customer_name, email, phone, total_cents)
              VALUES (?, ?, '6in', '2026-12-06', ?, 'A', 'a@b.c', '1234567', 100)`)
    .run(o.ref, o.cake_id, o.fulfilment);
};

describe('DB-P-01 a new in-memory database', () => {
  test('is seeded with the six starter cakes in order (photo, recipe, no occasion), then the special cakes, cupcakes and the design-your-own item', () => {
    const db = openDb(':memory:');
    const rows = db
      .prepare('SELECT id, name, description, flavour, base_price_cents, available, image_url, recipe, occasion FROM cakes ORDER BY id')
      .all();
    const extrasFrom = STARTER_CAKES.length + SPECIAL_CAKES.length;
    assert.deepEqual(
      rows.map((r) => ({ ...r })),
      [
        ...STARTER_CAKES.map((c, i) => ({
          id: i + 1, name: c.name, description: c.description, flavour: c.flavour, base_price_cents: c.basePriceCents,
          available: 1, image_url: c.imageUrl, recipe: c.recipe, occasion: null,
        })),
        ...SPECIAL_CAKES.map((c, i) => ({
          id: STARTER_CAKES.length + i + 1, name: c.name, description: c.description, flavour: c.flavour,
          base_price_cents: c.basePriceCents, available: 1, image_url: c.imageUrl ?? null, recipe: '', occasion: c.occasion,
        })),
        ...STARTER_CUPCAKES.map((c, i) => ({
          id: extrasFrom + i + 1, name: c.name, description: c.description, flavour: c.flavour,
          base_price_cents: c.basePriceCents, available: 1, image_url: c.imageUrl, recipe: '', occasion: null,
        })),
        {
          id: extrasFrom + STARTER_CUPCAKES.length + 1, name: CUSTOM_CAKE.name, description: CUSTOM_CAKE.description,
          flavour: CUSTOM_CAKE.flavour, base_price_cents: CUSTOM_CAKE.basePriceCents, available: 1, image_url: null, recipe: '', occasion: null,
        },
      ],
    );
    assert.deepEqual(
      rows.slice(0, STARTER_CAKES.length).map((r) => r.base_price_cents / 100),
      [850, 800, 950, 750, 900, 990],
    );
    // The owner's cupcake photos (2026-12-09), one per starter cupcake.
    assert.deepEqual(
      rows.slice(extrasFrom, extrasFrom + STARTER_CUPCAKES.length).map((r) => r.image_url),
      ['/images/vanilla-sprinkle-cupcakes.jpeg', '/images/chocolate-fudge-cupcakes.jpeg', '/images/red-velvet-cupcakes.jpeg', '/images/vegan-chocolate-cupcakes.jpeg'],
    );
    db.close();
  });

  test('new orders default to status "new", empty message/address/notes and a created_at time', () => {
    const db = openDb(':memory:');
    insertOrder(db);
    const row = db.prepare('SELECT status, message, address, notes, created_at FROM orders').get();
    assert.equal(row.status, 'new');
    assert.deepEqual([row.message, row.address, row.notes], ['', '', '']);
    assert.match(row.created_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    db.close();
  });
});

describe('DB-P-02 a database file', () => {
  test('is created with its missing folders, and reopening it does not seed again or lose orders', () => {
    const file = tempDbPath();
    const first = openDb(file);
    insertOrder(first);
    first.prepare('UPDATE cakes SET name = ? WHERE id = 1').run('Renamed');
    first.close();
    assert.ok(existsSync(file));

    const second = openDb(file);
    assert.equal(second.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, STARTER_CAKES.length + SPECIAL_CAKES.length + STARTER_CUPCAKES.length + 1);
    assert.equal(second.prepare('SELECT name FROM cakes WHERE id = 1').get().name, 'Renamed');
    assert.equal(second.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
    second.close();
  });

  test('two in-memory databases are independent', () => {
    const a = openDb(':memory:');
    const b = openDb(':memory:');
    insertOrder(a);
    assert.equal(b.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
    a.close();
    b.close();
  });
});

describe('DB-N-01 the schema rejects bad rows', () => {
  test('an order for a cake that does not exist (foreign key)', () => {
    const db = openDb(':memory:');
    assert.throws(() => insertOrder(db, { cake_id: 999 }), /FOREIGN KEY constraint failed/);
    db.close();
  });

  test('a fulfilment other than pickup or delivery (CHECK)', () => {
    const db = openDb(':memory:');
    assert.throws(() => insertOrder(db, { fulfilment: 'drone' }), /CHECK constraint failed/);
    db.close();
  });

  test('two orders with the same ref (UNIQUE)', () => {
    const db = openDb(':memory:');
    insertOrder(db, { ref: 'same' });
    assert.throws(() => insertOrder(db, { ref: 'same' }), /UNIQUE constraint failed/);
    db.close();
  });
});
