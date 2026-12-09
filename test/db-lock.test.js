// openDb when another process is using the same database file (test cycle 2026-12-08,
// docs/test-reports/2026-12-08-special-cake-illustrations.md). Case IDs: DBL-*.
// openDb opens SQLite with a 5 s busy timeout: startup writes (the picture fill), and two dev servers
// restarting together on one file used to crash with "database is locked".
// Every database is a fresh file under the OS temp folder, never data/cakes.db. Other "servers" are short
// child processes (each with a hard timeout) because openDb is synchronous and would block this one.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { STARTER_CAKES, SPECIAL_CAKES, STARTER_CUPCAKES } from '../src/config.js';

const BUSY_TIMEOUT_MS = 5000; // the value in src/db.js
const SQLITE_BUSY = 5;
const CHILD_TIMEOUT_MS = 20000;
const SEEDED = STARTER_CAKES.length + SPECIAL_CAKES.length + STARTER_CUPCAKES.length + 1; // + cupcakes + "Design your own cake"

const dirs = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });
function tempFile() {
  const dir = mkdtempSync(join(tmpdir(), 'cake-lock-test-'));
  dirs.push(dir);
  return { dir, file: join(dir, 'cakes.db') };
}

function run(code, env) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...process.env, ...env }, timeout: CHILD_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const exited = new Promise((resolve) => child.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() })));
  return { child, exited, firstLine: () => new Promise((resolve, reject) => {
    child.stdout.once('data', () => resolve());
    child.once('close', () => reject(new Error(`child exited before it was ready: ${err}`)));
  }) };
}

/** Another connection takes the write lock (BEGIN IMMEDIATE), runs `sql`, holds it `ms`, then commits. */
async function holdWriteLock(file, sql, ms) {
  const code = `import { DatabaseSync } from 'node:sqlite';
    const db = new DatabaseSync(process.env.FILE, { timeout: 5000 }); // like a second openDb
    db.exec('BEGIN IMMEDIATE');
    db.exec(process.env.SQL);
    console.log('locked');
    setTimeout(() => { db.exec('COMMIT'); db.close(); }, Number(process.env.MS));`;
  const p = run(code, { FILE: file, SQL: sql, MS: String(ms) });
  await p.firstLine();
  return { done: p.exited }; // wrapped: resolving with the promise itself would wait for the child to exit
}

/** A separate process that calls openDb at `startAt` (ms since epoch) and reports the cake count or the error. */
function openDbInChild(file, startAt) {
  const code = `const { openDb } = await import(process.env.DB_MODULE);
    while (Date.now() < Number(process.env.START_AT)) {}
    try { const db = openDb(process.env.FILE); console.log('ok ' + db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n); db.close(); }
    catch (e) { console.log('error ' + e.errcode + ' ' + e.message); }`;
  return run(code, { FILE: file, START_AT: String(startAt), DB_MODULE: new URL('../src/db.js', import.meta.url).href }).exited;
}

const cakeCount = (file) => {
  const db = new DatabaseSync(file);
  try { return db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n; } finally { db.close(); }
};

describe('DBL openDb with another process on the same file', () => {
  test('DBL-P-01 a write lock held ~1.5 s by another process: openDb waits, then succeeds and sees that process\'s change', async () => {
    const { file } = tempFile();
    openDb(file).close();
    const lock = await holdWriteLock(file, 'UPDATE cakes SET base_price_cents = 12345 WHERE id = 1', 1500);
    const started = Date.now();
    const db = openDb(file); // without the busy timeout this threw "database is locked" at once
    const waited = Date.now() - started;
    try {
      assert.ok(waited >= 1000 && waited < BUSY_TIMEOUT_MS, `waited ${waited} ms`);
      assert.equal(db.prepare('SELECT base_price_cents FROM cakes WHERE id = 1').get().base_price_cents, 12345);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, SEEDED);
    } finally {
      db.close();
    }
    assert.equal((await lock.done).code, 0);
  });

  test('DBL-P-02 four processes open the same new file at the same moment: all succeed, seeded exactly once', async () => {
    const { file } = tempFile();
    const startAt = Date.now() + 1500; // after all four have loaded
    const results = await Promise.all([1, 2, 3, 4].map(() => openDbInChild(file, startAt)));
    for (const r of results) assert.deepEqual([r.code, r.out], [0, `ok ${SEEDED}`], r.err);
    assert.equal(cakeCount(file), SEEDED);
  });

  test('DBL-B-03 a lock held past the 5 s timeout: openDb fails cleanly with SQLITE_BUSY after about 5 s, leaving the file intact and no open handle', async () => {
    const { dir, file } = tempFile();
    openDb(file).close();
    const lock = await holdWriteLock(file, 'UPDATE cakes SET base_price_cents = 777 WHERE id = 2', BUSY_TIMEOUT_MS + 2500);
    const started = Date.now();
    assert.throws(() => openDb(file), (e) => {
      assert.equal(e.errcode, SQLITE_BUSY);
      assert.match(e.message, /database is locked/);
      return true;
    });
    const waited = Date.now() - started;
    assert.ok(waited >= BUSY_TIMEOUT_MS - 500 && waited < BUSY_TIMEOUT_MS + 2000, `failed after ${waited} ms`);
    assert.equal((await lock.done).code, 0);

    // The lock is gone: the file opens normally, with the other process's change and nothing added.
    const db = openDb(file);
    assert.equal(db.prepare('SELECT base_price_cents FROM cakes WHERE id = 2').get().base_price_cents, 777);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, SEEDED);
    db.close();
    // DBL-BUG-02 (fixed): the failed openDb left its connection open, so on Windows the file could not be deleted.
    assert.doesNotThrow(() => rmSync(dir, { recursive: true }));
  });

  // DBL-BUG-01 (fixed): openDb counted the cakes and then inserted the starter cakes in separate steps. With the busy
  // timeout, a second process that counted 0 while another was mid-write waited for the lock and then seeded on top,
  // giving duplicate menus. Counting and seeding now happen in one write transaction.
  test('DBL-E-04 a cake added by another process while openDb is starting is not followed by a second, duplicate seed', async () => {
    const { file } = tempFile();
    const setup = openDb(file);
    setup.exec('DELETE FROM cakes');
    setup.close();
    const lock = await holdWriteLock(file,
      "INSERT INTO cakes (name, description, flavour, base_price_cents) VALUES ('Owner cake', 'Added elsewhere.', 'Mixed', 99900)", 1000);
    const db = openDb(file);
    try {
      assert.deepEqual(db.prepare('SELECT name FROM cakes').all().map((r) => r.name), ['Owner cake']);
    } finally {
      db.close();
    }
    assert.equal((await lock.done).code, 0, 'the other process committed');
  });

  test('DBL-E-05 an in-memory database is unaffected: still seeded once per call', () => {
    const a = openDb(':memory:');
    const b = openDb(':memory:');
    assert.deepEqual([a.prepare('SELECT COUNT(*) AS n FROM cakes').get().n, b.prepare('SELECT COUNT(*) AS n FROM cakes').get().n], [SEEDED, SEEDED]);
    a.close();
    b.close();
  });

  // DBL-BUG-03 (open, low): the one-time upgrades read the column list before taking the write lock. If another
  // process is adding the same column at that moment, openDb waits for it and then tries to add the column again:
  // "duplicate column name". The failure is clean (rolled back, connection closed) and the next start works, and it
  // can only happen when two servers start together on a database from before recipes/accounts/occasions.
  test('DBL-E-06 an old database being upgraded by another process: openDb waits and succeeds without re-adding the column',
    { todo: 'DBL-BUG-03: migrations check columns outside their transaction' }, async () => {
      const { file } = tempFile();
      const setup = openDb(file);
      setup.exec('ALTER TABLE orders DROP COLUMN customer_id');
      setup.close();
      const lock = await holdWriteLock(file, 'ALTER TABLE orders ADD COLUMN customer_id INTEGER REFERENCES customers(id)', 1000);
      try {
        const db = openDb(file);
        assert.ok(db.prepare('PRAGMA table_info(orders)').all().some((c) => c.name === 'customer_id'));
        db.close();
      } finally {
        await lock.done;
      }
    });
});
