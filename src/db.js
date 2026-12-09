import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES, CUSTOM_CAKE } from './config.js';

// Pictures we used to ship and have since replaced (the files are gone), each with its replacement.
// A special still pointing at one of these gets a working picture on startup.
export const RETIRED_PICTURE_REPLACEMENTS = {
  '/images/christmas-plum-cake.svg': '/images/christmas-plum-cake.jpeg',
  '/images/chocolate-yule-log.svg': '/images/chocolate-yule-log.jpeg',
  // Drawings briefly used for the other specials (never deployed, but local databases picked them up).
  '/images/midnight-sparkle-cake.svg': '/images/midnight-sparkle-cake.jpeg',
  '/images/red-velvet-heart.svg': '/images/red-velvet-heart.jpeg',
  '/images/strawberry-love-cake.svg': '/images/strawberry-love-cake.jpeg',
  '/images/rose-pistachio-cake.svg': '/images/rose-pistachio-cake.jpeg',
  '/images/coffee-walnut-cake.svg': '/images/coffee-walnut-cake.jpeg',
  '/images/pumpkin-spice-cake.svg': '/images/pumpkin-spice-cake.jpeg',
  '/images/pecan-caramel-cake.svg': '/images/pecan-caramel-cake.jpeg',
};
export const RETIRED_PICTURES = Object.keys(RETIRED_PICTURE_REPLACEMENTS);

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
    available        INTEGER NOT NULL DEFAULT 1,
    occasion         TEXT,   -- key from OCCASIONS in config.js for special cakes; NULL for the main menu
    category         TEXT    NOT NULL DEFAULT 'cake' CHECK (category IN ('cake', 'cupcake', 'custom')),
    vegan            INTEGER NOT NULL DEFAULT 0,  -- 1 = shown with a "Vegan" badge
    allergens        TEXT    -- comma-separated keys from ALLERGENS in config.js ('' = none of them); NULL = not set yet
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
    customer_id    INTEGER REFERENCES customers(id),
    design         TEXT    NOT NULL DEFAULT ''  -- for "Design your own cake": the choices, as readable text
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

  -- Customer reviews: one per completed order, shown once the owner approves it.
  CREATE TABLE IF NOT EXISTS reviews (
    id             INTEGER PRIMARY KEY,
    order_id       INTEGER NOT NULL UNIQUE REFERENCES orders(id),
    name           TEXT    NOT NULL,
    rating         INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment        TEXT    NOT NULL,
    status         TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'hidden')),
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
  // Wait up to 5 s for a lock instead of failing at once: startup writes (picture fill), and two
  // servers on the same file (e.g. two dev servers restarting together) would otherwise collide.
  const db = new DatabaseSync(file, { timeout: 5000 });
  try {
    setUp(db);
  } catch (err) {
    // E.g. still locked after 5 s: close, so a failed open doesn't keep the file open (DBL-BUG-02).
    if (db.isOpen) db.close();
    throw err;
  }
  return db;
}

/** Schema, one-time upgrades of older databases, seeding and the special-cake picture fill. */
function setUp(db) {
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

  // Prepared only once the occasion column exists (older databases get it just below).
  const insertSpecial = (c) => db
    .prepare('INSERT INTO cakes (name, description, flavour, base_price_cents, occasion, image_url) VALUES (?, ?, ?, ?, ?, ?)')
    .run(c.name, c.description, c.flavour, c.basePriceCents, c.occasion, c.imageUrl ?? null);

  // Databases made before special occasions existed: add the column and the special cakes, once.
  // An empty cakes table is left to the seeding below, so the starter cakes come first.
  // Names are matched ignoring case, like the owner's cakes page (names are unique ignoring case).
  const cakeColumns = db.prepare('PRAGMA table_info(cakes)').all().map((c) => c.name);
  if (!cakeColumns.includes('occasion')) {
    db.exec('BEGIN');
    try {
      db.exec('ALTER TABLE cakes ADD COLUMN occasion TEXT');
      const hasCakes = db.prepare('SELECT 1 FROM cakes LIMIT 1').get();
      const nameExists = db.prepare('SELECT 1 FROM cakes WHERE lower(trim(name)) = lower(?)');
      for (const c of hasCakes ? SPECIAL_CAKES : []) {
        if (!nameExists.get(c.name)) insertSpecial(c);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      db.close();
      throw err;
    }
  }

  // Databases made before cupcakes and "Design your own cake" existed: add the columns, and (if the
  // table already has cakes) the cupcakes and the design-your-own item, once. Same pattern as above.
  const insertExtras = () => {
    const nameExists = db.prepare('SELECT 1 FROM cakes WHERE lower(trim(name)) = lower(?)');
    const insertCupcake = db.prepare(
      "INSERT INTO cakes (name, description, flavour, base_price_cents, category, vegan, image_url) VALUES (?, ?, ?, ?, 'cupcake', ?, ?)",
    );
    for (const c of STARTER_CUPCAKES) {
      if (!nameExists.get(c.name)) insertCupcake.run(c.name, c.description, c.flavour, c.basePriceCents, c.vegan ? 1 : 0, c.imageUrl ?? null);
    }
    if (!nameExists.get(CUSTOM_CAKE.name)) {
      db.prepare("INSERT INTO cakes (name, description, flavour, base_price_cents, category) VALUES (?, ?, ?, ?, 'custom')")
        .run(CUSTOM_CAKE.name, CUSTOM_CAKE.description, CUSTOM_CAKE.flavour, CUSTOM_CAKE.basePriceCents);
    }
  };
  const cakeColumnsNow = db.prepare('PRAGMA table_info(cakes)').all().map((c) => c.name);
  const orderColumnsNow = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  if (!cakeColumnsNow.includes('category') || !orderColumnsNow.includes('design')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      // Read again inside the lock, in case another server added them meanwhile.
      const cols = db.prepare('PRAGMA table_info(cakes)').all().map((c) => c.name);
      if (!cols.includes('category')) {
        db.exec("ALTER TABLE cakes ADD COLUMN category TEXT NOT NULL DEFAULT 'cake' CHECK (category IN ('cake', 'cupcake', 'custom'))");
        db.exec('ALTER TABLE cakes ADD COLUMN vegan INTEGER NOT NULL DEFAULT 0');
        if (db.prepare('SELECT 1 FROM cakes LIMIT 1').get()) insertExtras();
      }
      const ocols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
      if (!ocols.includes('design')) db.exec("ALTER TABLE orders ADD COLUMN design TEXT NOT NULL DEFAULT ''");
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Count and seed in one write transaction, so a second server starting on the same file can't
  // see an empty table, wait for the first one's lock and then seed a second copy (DBL-BUG-01).
  db.exec('BEGIN IMMEDIATE');
  try {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM cakes').get();
    if (n === 0) {
      const insert = db.prepare(
        'INSERT INTO cakes (name, description, flavour, base_price_cents, image_url, recipe) VALUES (?, ?, ?, ?, ?, ?)',
      );
      for (const c of STARTER_CAKES) {
        insert.run(c.name, c.description, c.flavour, c.basePriceCents, c.imageUrl, c.recipe);
      }
      for (const c of SPECIAL_CAKES) insertSpecial(c);
      insertExtras();
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  // Special cakes made before they had pictures get theirs (matched by name, only while still empty
  // or still showing one of our retired pictures, so a picture set some other way is never replaced).
  const fillPicture = db.prepare(`
    UPDATE cakes SET image_url = ? WHERE name = ? AND occasion IS NOT NULL
      AND (image_url IS NULL OR image_url IN (SELECT value FROM json_each(?)))`);
  const retired = JSON.stringify(RETIRED_PICTURES);
  for (const c of SPECIAL_CAKES) if (c.imageUrl) fillPicture.run(c.imageUrl, c.name, retired);
  // Anything still on a retired picture after that (a special renamed before the switch, so the name
  // match missed it) gets that picture's replacement, so no card is left with a broken image.
  const swapRetired = db.prepare('UPDATE cakes SET image_url = ? WHERE image_url = ? AND occasion IS NOT NULL');
  for (const [oldUrl, newUrl] of Object.entries(RETIRED_PICTURE_REPLACEMENTS)) swapRetired.run(newUrl, oldUrl);

  // Databases made before allergens existed get the column (once; read again under the lock in case
  // another server on the same file adds it meanwhile).
  if (!db.prepare('PRAGMA table_info(cakes)').all().some((c) => c.name === 'allergens')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!db.prepare('PRAGMA table_info(cakes)').all().some((c) => c.name === 'allergens')) {
        db.exec('ALTER TABLE cakes ADD COLUMN allergens TEXT');
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  // Starter, special and cupcake items whose allergens aren't set yet get theirs from config.js, by name.
  // Once set (also when the owner saves them on /admin/cakes, even as "none"), they are never changed here.
  const fillAllergens = db.prepare('UPDATE cakes SET allergens = ? WHERE name = ? AND allergens IS NULL');
  for (const c of [...STARTER_CAKES, ...SPECIAL_CAKES, ...STARTER_CUPCAKES]) {
    if (c.allergens) fillAllergens.run(c.allergens.join(','), c.name);
  }

  // Starter cupcakes made before they had photos get theirs (matched by name, only while still empty).
  const fillCupcakePhoto = db.prepare(
    "UPDATE cakes SET image_url = ? WHERE name = ? AND category = 'cupcake' AND image_url IS NULL",
  );
  for (const c of STARTER_CUPCAKES) if (c.imageUrl) fillCupcakePhoto.run(c.imageUrl, c.name);
}
