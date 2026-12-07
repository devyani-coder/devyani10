import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { STARTER_CAKES } from './config.js';

const SCHEMA = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS cakes (
    id               INTEGER PRIMARY KEY,
    name             TEXT    NOT NULL,
    description      TEXT    NOT NULL,
    flavour          TEXT    NOT NULL,
    base_price_cents INTEGER NOT NULL,
    image_url        TEXT,
    recipe           TEXT    NOT NULL DEFAULT '',
    available        INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS orders (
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
    created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    customer_id    INTEGER REFERENCES customers(id)
  );

  CREATE INDEX IF NOT EXISTS orders_needed_on ON orders(needed_on);

  -- Repeat customers who made an account. username is stored lowercase.
  CREATE TABLE IF NOT EXISTS customers (
    id             INTEGER PRIMARY KEY,
    username       TEXT    NOT NULL UNIQUE,
    password_hash  TEXT    NOT NULL,
    name           TEXT    NOT NULL,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  -- Logged-in browsers. Only a SHA-256 of the cookie token is stored.
  CREATE TABLE IF NOT EXISTS customer_sessions (
    token_hash     TEXT    PRIMARY KEY,
    customer_id    INTEGER NOT NULL REFERENCES customers(id),
    expires_at     TEXT    NOT NULL
  );
`;

/** Opens (and if needed creates + seeds) the database. Pass ':memory:' for tests. */
export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);

  // Databases made before recipes existed: add the column once, and give the starter cakes
  // (matched by name) their photo and recipe. Runs only that one time, so later edits stay.
  // One transaction: if any step fails, nothing is kept and the next start tries again (BUG-15).
  const columns = db.prepare('PRAGMA table_info(cakes)').all().map((c) => c.name);
  if (!columns.includes('recipe')) {
    db.exec('BEGIN');
    try {
      db.exec("ALTER TABLE cakes ADD COLUMN recipe TEXT NOT NULL DEFAULT ''");
      const fill = db.prepare(
        'UPDATE cakes SET image_url = COALESCE(image_url, ?), recipe = ? WHERE name = ?',
      );
      for (const c of STARTER_CAKES) fill.run(c.imageUrl, c.recipe, c.name);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      db.close();
      throw err;
    }
  }

  // Databases made before customer accounts existed: link orders to customers.
  const orderColumns = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  if (!orderColumns.includes('customer_id')) {
    db.exec('ALTER TABLE orders ADD COLUMN customer_id INTEGER REFERENCES customers(id)');
  }

  const { n } = db.prepare('SELECT COUNT(*) AS n FROM cakes').get();
  if (n === 0) {
    const insert = db.prepare(
      'INSERT INTO cakes (name, description, flavour, base_price_cents, image_url, recipe) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const c of STARTER_CAKES) {
      insert.run(c.name, c.description, c.flavour, c.basePriceCents, c.imageUrl, c.recipe);
    }
  }
  return db;
}
