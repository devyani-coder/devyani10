# Test report: illustrations for the other seven specials, and the database busy timeout

> **Superseded (2026-12-09):** the seven SVG illustrations were replaced by photos before they were committed, and their SVG-* tests were removed; see [2026-12-09-special-occasion-photos.md](2026-12-09-special-occasion-photos.md). The database busy-timeout part (DBL-*) still applies.

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | 1. Seven new SVG illustrations in `public/images/` (`midnight-sparkle-cake`, `red-velvet-heart`, `strawberry-love-cake`, `rose-pistachio-cake`, `coffee-walnut-cake`, `pumpkin-spice-cake`, `pecan-caramel-cake`) and their `imageUrl` in `SPECIAL_CAKES` (`src/config.js`), so all nine specials have a picture; the existing start-up picture fill in `src/db.js`. 2. `openDb` in `src/db.js` now opens SQLite with a 5 s busy timeout. |
| **Test command** | `node --test --test-timeout=60000` (project root) |
| **Result** | ✅ All pass · 2317 tests, 2315 passed, 0 failed, 0 skipped, 2 todo (the existing ACC-BUG-03 and the new open DBL-BUG-03) |

## Summary
Every special cake now has a picture, and the tests confirm the seven new drawings are valid, small, safe SVG files of the right shape, labelled with the cake's name, served correctly and given to older databases on startup. Before the tests were updated, 13 tests failed; each was checked and all 13 only assumed that just the two Christmas cakes had pictures, so none was a regression. Testing the new busy timeout found two real bugs, both fixed in `src/db.js`: a second server starting at the same moment could add a second copy of every cake, and a failed open (lock held too long) left the database file open. One minor, older problem is left open (DBL-BUG-03).

## 1. Test cases

New case IDs in this cycle. A parametrised case counts once here; it runs once per SVG (7×), per date (2×) or per bad input (14×).

| Category | Cases | Passed | Failed | Not run |
|---|---|---|---|---|
| Positive | 12 | 12 | 0 | 0 |
| Negative | 5 | 5 | 0 | 0 |
| Boundary | 3 | 3 | 0 | 0 |
| Edge | 11 | 10 | 1 (todo, open bug DBL-BUG-03) | 0 |
| **Total (automated)** | 31 | 30 | 1 (todo) | 0 |
| Manual (TEST_CASES.md SVG-01…10) | 10 | 0 | 0 | 10 |

Existing tests updated (same intent, now expect nine pictures): PH-E-04 (`test/cake-photos.test.js`); SPIC-CFG-P-01, SPIC-DB-P-01/03/04, SPIC-API-P-01, SPIC-API-E-04, SPIC-RET-P-01, SPIC-RET-P-02 (×2), SPIC-RET-E-11 (`test/special-pictures.test.js`); SPC-PG-P-02, SPIC-PG-P-01 (`test/specials.test.js`). See section 2 for the check of each.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SVG-CFG-P-01 | Every special has a picture file | each `SPECIAL_CAKES` entry | `imageUrl` matches `/images/<a-z0-9->.jpeg\|svg` and the file exists | ✅ Pass |
| SVG-CFG-P-02 | The seven SVG specials point at their own file | `SPECIAL_CAKES` with `.svg` | exactly the 7 names → 7 paths from the change request | ✅ Pass |
| SVG-XML-P-01 | The hand-written XML checker accepts valid XML | small valid SVG | parsed tree returned | ✅ Pass |
| SVG-FILE-P-06 | Well-formed SVG (×7) | each file | one `<svg>` root, SVG namespace, tags balanced, attributes quoted and unique, valid entities | ✅ Pass |
| SVG-FILE-P-09 | Accessible name (×7) | root attributes | `role="img"`, `aria-label` = cake name ("Rose and Pistachio Cake" accepted for "&") | ✅ Pass |
| SVG-HTTP-P-14 | Served correctly (×7) | `GET /images/<file>.svg` (createApp, `:memory:`) | 200, `image/svg+xml`, bytes identical to the file, `X-Frame-Options: DENY`, `frame-ancestors 'none'` | ✅ Pass |
| SVG-HTTP-P-16 | Menu API | `GET /api/menu` | 9 specials, each `image_url` as in config, each URL answers 200 | ✅ Pass |
| SVG-DB-P-17 | Older database, no special pictures | temp file, all specials' `image_url` NULL, reopen | all 9 get their picture (2 photos + 7 SVGs) | ✅ Pass |
| SVG-PG-P-01 | Specials page, every card (×2 dates: 8 Dec 2026, 10 Jan 2027) | fake DOM render of `specials.html` | 9 cards, each exactly one `<img>` (src, alt = name, lazy), no emoji anywhere in the card | ✅ Pass |
| SVG-PG-P-02 | "&" in the alt text | Rose & Pistachio card | `alt="Rose & Pistachio Cake"` | ✅ Pass |
| DBL-P-01 | Lock held briefly by another process | child holds `BEGIN IMMEDIATE` 1.5 s, then `openDb` | waits ≥ 1 s, then succeeds and sees the other process's committed change | ✅ Pass |
| DBL-P-02 | Four processes open one new file at once | 4 children call `openDb` at the same instant | all succeed; 15 cakes (seeded once) | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SVG-CFG-N-04 | Not confused with the retired drawings | new SVG paths vs `RETIRED_PICTURES` and replacement targets | no overlap (also ignoring case); `christmas-plum-cake.svg` / `chocolate-yule-log.svg` not on disk | ✅ Pass |
| SVG-XML-N-02 | Checker rejects bad XML (×14) | unclosed/mismatched tags, unquoted/duplicate/run-together attributes, bare `&` (text and attribute), `&nbsp;`, two roots, trailing text, DOCTYPE/ENTITY, `--` in a comment, empty | each rejected | ✅ Pass |
| SVG-FILE-N-10 | Nothing active or external (×7) | elements, attributes, raw text | no `script`, `foreignObject`, `use`, `image`, `a`, `style`, animation, `on*` handlers; `href`/`url()` only `#id`; no `javascript:`, `data:`, `http(s):` except the SVG namespace; no DOCTYPE/ENTITY | ✅ Pass |
| SVG-HTTP-N-15 | Near misses | `.svgz`, `..%2f` and `%2e%2e/` traversal under `/images/` | 404 with anti-framing headers; no source file served | ✅ Pass |
| SVG-DB-N-19 | Fill doesn't overwrite or guess | owner picture on Pumpkin Spice; Red Velvet Heart renamed; a regular cake named Coffee Walnut Cake | owner picture kept; renamed special stays empty (shows emoji); regular cake untouched; the special gets its SVG | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SVG-FILE-B-07 | File size (×7) | byte size | 1 024 – 8 192 bytes (actual 2 908 – 6 381) | ✅ Pass |
| SVG-FILE-B-08 | Shape (×7) | `width`, `height`, `viewBox` | `800`, `600`, `100 90 600 450`; both exactly 4:3 | ✅ Pass |
| DBL-B-03 | Lock held past the 5 s timeout | child holds the lock 7.5 s | `openDb` throws `errcode` 5 "database is locked" after ≈5 s (before the lock is released); then the file opens normally, unchanged; the folder can be deleted (no handle left open) | ✅ Pass (after fix DBL-BUG-02) |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SVG-CFG-E-03 | No shared pictures | all 15 cakes' `imageUrl` | 15 different paths (also ignoring case) and 15 different file contents | ✅ Pass |
| SVG-CFG-E-05 | No stray SVGs | `public/images/*.svg` | exactly the 7 plus `pattern.svg` | ✅ Pass |
| SVG-FILE-E-11 | Gradient ids (×7) | ids and `url(#…)` | ids unique; every reference defined in the same file; `bg` is a gradient; `side`, where present, a gradient | ✅ Pass |
| SVG-FILE-E-12 | Background covers the picture (×7) | first drawn element | a fully opaque `rect` filled `url(#bg)` covering the whole viewBox | ✅ Pass |
| SVG-FILE-E-13 | Clean text encoding (×7) | raw bytes | valid UTF-8, no BOM, no control characters | ✅ Pass |
| SVG-DB-E-18 | Database from the photo-only days | 2 Christmas photos set, other 7 NULL | just the 7 SVGs are added | ✅ Pass |
| SVG-PG-E-03 | Nine different pictures on the page | specials page | 9 `<img>`, 9 distinct `src` | ✅ Pass |
| SPIC-PG-E-06 | Emoji fallback still works | Midnight Sparkle `image_url` NULL | no `<img>`, the 🎆 New Year's Eve emoji shown | ✅ Pass |
| DBL-E-04 | Another process adds a cake while `openDb` starts on an empty table | child holds an uncommitted insert 1 s | no second seed: only "Owner cake" | ✅ Pass (after fix DBL-BUG-01; failed 3/3 before) |
| DBL-E-05 | In-memory databases unaffected | two `openDb(':memory:')` | 15 cakes each | ✅ Pass |
| DBL-E-06 | Old database being upgraded by another process | child holds an uncommitted `ADD COLUMN customer_id`; `openDb` | waits and succeeds | ❌ todo: "duplicate column name: customer_id" (DBL-BUG-03, open) |

## 2. Execution
- **Automated tests:**
  - `test/special-svgs.test.js` (new, 88 tests): config and files, a small strict XML well-formedness checker with its own self-tests (so it can't silently pass everything), per-SVG file checks, HTTP serving, and the start-up fill on older databases (temp files under the OS temp folder).
  - `test/db-lock.test.js` (new, 6 tests incl. 1 todo): other "servers" are short child processes (`node -e`, 20 s hard timeout each), because `openDb` is synchronous and would block the test process. Temp files only. Adds ≈10 s to the run (DBL-B-03 must wait out the 5 s timeout).
  - `test/specials.test.js`: SVG-PG-P-01 (×2), SVG-PG-P-02, SVG-PG-E-03, SPIC-PG-E-06 added; SPC-PG-P-02 and SPIC-PG-P-01 updated.
  - `test/special-pictures.test.js`, `test/cake-photos.test.js`: updated as below.
- **Check of the 13 tests that failed on the change** (each re-read before changing; all were assumption-only, no regression):
  - PH-E-04 compared the `.jpeg` files with *every* `imageUrl`, so the 7 `.svg` paths broke it. The JPEG list itself is unchanged (8 files = 8 JPEG `imageUrl`s). Now it compares only JPEG `imageUrl`s and separately checks every `imageUrl` exists.
  - SPIC-CFG-P-01 asserted exactly 2 specials have `imageUrl` and 7 don't; now expects all 9, with the JPEGs still on the 2 Christmas cakes.
  - SPIC-DB-P-01/03/04, SPIC-API-P-01, SPIC-API-E-04, SPIC-RET-P-01, SPIC-RET-P-02 (×2): all compare against `expectedSpecials()`, which mapped the 7 to `null`. It now uses a hard-coded map of all 9 (`ALL_PICTURES`), not read from config. The rest of each test (orders kept, other columns unchanged, hidden cake absent) is unchanged and passed.
  - SPIC-RET-E-11 expected only the 2 photo URLs in `/api/menu`; now all 9, each answering 200.
  - SPC-PG-P-02 expected the Midnight Sparkle card to show 🎆 and no `<img>`; now expects its SVG. The emoji fallback moved to the new SPIC-PG-E-06 so it is still covered.
  - SPIC-PG-P-01 ended by asserting only the 2 Christmas cakes have pictures; now asserts all 9 do.
- **Existing tests reviewed:** the remaining SPIC-RET/SPIC-JPG cases still test only the two photos and the retired drawings, which is correct. One test-side flaw found and fixed while writing DBL-E-04: the lock-holding child first had no busy timeout, so its own `COMMIT` could lose to `openDb`'s reads and roll back, hiding the bug; it now uses the same 5 s timeout and the test checks it committed.
- **Manual or browser checks:** none run (no browser launched, as requested). Ten manual cases added to `TEST_CASES.md` (SVG-01…10); SPIC-01, the section intro and G-03 counts updated.
- **Not run:** SVG-01…10 (manual). The dev servers on ports 3000/3001 and `data/cakes.db` were not used.

Test run output (last lines):
```
ℹ tests 2317
ℹ suites 210
ℹ pass 2315
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 2
ℹ duration_ms 13883.3991
```
Before any test change: `ℹ tests 2218`, `ℹ pass 2204`, `ℹ fail 13`, `ℹ todo 1`.

## 3. Bugs

### Fixed
| Bug ID | Found by case | What was wrong | Root cause | Fix (file) | Regression test |
|---|---|---|---|---|---|
| DBL-BUG-01 | DBL-E-04 | A server starting while another process was writing to an empty database added all 15 cakes on top of what the other wrote (16 cakes instead of 1; 3/3 runs) | `openDb` counted cakes, then inserted the seed in separate autocommit steps. With the new busy timeout, the insert waits for the other writer instead of failing, then seeds anyway | `src/db.js`: count + seed now run in one `BEGIN IMMEDIATE` transaction (rolled back on error) | `test/db-lock.test.js` DBL-E-04 |
| DBL-BUG-02 | DBL-B-03 | After `openDb` failed with "database is locked", the connection stayed open; on Windows the file could not be deleted (EPERM) | Only the two migration blocks closed the connection on error; any later failure (e.g. the picture fill timing out) left it open | `src/db.js`: the set-up steps moved into `setUp(db)`; `openDb` closes the connection (if still open) and rethrows on any error | `test/db-lock.test.js` DBL-B-03 |

### Open (not fixed)
| Bug ID | Found by case | What is wrong | Why not fixed | Suggested fix |
|---|---|---|---|---|
| DBL-BUG-03 (low) | DBL-E-06 (todo) | Two servers starting together on a database from before recipes/accounts/occasions: the second can fail with "duplicate column name" | Older than this change (before it, the second server failed with "database is locked" instead); only on a one-time upgrade, fails cleanly, next start works. Changes the schema-upgrade code, so left for a decision | Take `BEGIN IMMEDIATE` before reading `PRAGMA table_info` in each upgrade block, and re-check the column inside the transaction |

## 4. Notes and risks
- The change request said each SVG defines both `bg` and `side` gradients. `red-velvet-heart.svg` defines only `bg`; it also never references `side`, so nothing is broken. The test requires `bg` and checks every reference is defined, rather than requiring `side`.
- `openDb` now takes a brief write lock on every start (the seed check). That is harmless next to the picture-fill updates, which already did.
- The duplicate-seed race (DBL-BUG-01) did not show up when four real processes raced on a new file (8 rounds, earlier experiment); it needed a writer holding a lock at the right moment. DBL-E-04 sets that up deterministically.
- SVGs from the same origin could run script if opened directly; SVG-FILE-N-10 guards that for these seven. Any SVG added later should be checked the same way (the SVG-CFG-E-05 list must then be updated on purpose).
- Not verified: that DBL-P-01 fails without the timeout (I did not edit the code back to check). Its "waited ≥ 1 s" assertion shows the lock was really in the way.
