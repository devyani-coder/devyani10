# Test report: Cupcakes and "Design your own cake"

| | |
|---|---|
| **Date** | 2026-12-09 |
| **Scope** | Uncommitted change: `src/design.js` (new), `src/config.js` (CUPCAKE_SIZES, ALL_SIZES, STARTER_CUPCAKES, CUSTOM_CAKE, DESIGN_OPTIONS), `src/db.js` (cakes.category/vegan, orders.design, seeding and old-database upgrade), `src/orders.js` (box sizes, design, price), `src/cakes.js` + `src/app.js` (menu/order/admin APIs), `public/index.html`, `public/order.html` + `public/js/order.js`, `public/confirmation.html`, `public/track.html`, `views/admin.html`, `views/admin-cakes.html`. The logo/font change in the same tree was tested earlier (`2026-12-09-logo.md`). |
| **Test command** | `node --test --test-timeout=60000` (same runner as `npm test`) |
| **Result** | ✅ All pass · 2622 tests: 2619 passed, 0 failed, 0 skipped, 3 todo (open bugs) |

## Summary
Cupcakes (sold by the box) and "Design your own cake" (recipe, sponge, flour, filling, topping, with a vegan rule) were tested at every level: the design rules, order validation and pricing, the menu/order/admin APIs, the database seeding and the upgrade of older databases (including four processes upgrading at once), and the menu, order form, confirmation and owner's pages run in a fake DOM against a real in-memory app. Before this run 101 existing tests failed; every one was checked and all were outdated assumptions (15 seeded cakes, old API shapes, `customer_id` being the last column), not regressions, so the tests were updated. One real bug was found and fixed (a special-occasion cake could be switched to "Cupcakes" and then nobody could order it). One small bug is left open because it needs a decision from the owner (editing a cake through the API without sending the new fields resets them).

## 1. Test cases

New automated cases (`test/design.test.js`, `test/design-pages.test.js`):

| Category | Cases | Passed | Failed | Not run |
|---|---|---|---|---|
| Positive | 56 | 56 | 0 | 0 |
| Negative | 128 | 128 | 0 | 0 |
| Boundary | 4 | 4 | 0 | 0 |
| Edge | 27 | 26 | 0 | 1 todo (open bug DES-BUG-02; fails as expected) |
| **Total** | **215** | **214** | **0** | **1** |

Many negative cases are one test per bad value (e.g. each design group × 13 bad values, each non-vegan filling/topping, each bad category/vegan value). Plus 12 manual cases (DES-M-01 … DES-M-12) in `TEST_CASES.md`.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| DES-CFG-01…05 | Config sanity | DESIGN_GROUPS order; unique keys, whole non-negative extras; every sponge/flour vegan; flours incl. ragi/oat/whole wheat/almond ("contains nuts"); box sizes; ALL_SIZES | As configured; ALL_SIZES has no key clash | ✅ Pass |
| DES-P-01 | Regular design | regular/vanilla/regular/vanilla-buttercream/none | extra 0, not vegan, summary "Regular · Vanilla sponge · Regular (refined wheat) flour · Vanilla buttercream filling · No topping" | ✅ Pass |
| DES-P-02 | Vegan example | vegan/chocolate/ragi/strawberry-compote/fresh-fruit | extra ₹400, vegan, summary "Vegan (no eggs or dairy) · Chocolate sponge · Ragi (finger millet) flour · Strawberry compote filling · Fresh fruit topping" | ✅ Pass |
| DES-P-03 | All 2,250 combinations | every diet × sponge × flour × filling × topping | extras add up; only vegan + non-vegan filling/topping refused | ✅ Pass |
| DES-P-04…06 | Eggless +₹50; notes in brackets; choiceLabel | e.g. almond flour + toasted almonds | "Almond flour (contains nuts) flour", "Toasted almonds (contains nuts) topping" | ✅ Pass |
| DORD-P-01…03, 07 | sizesFor, priceCents, designed order, cupcake box prices | pure functions | boxes only for cupcakes; base + size + design extras + delivery | ✅ Pass |
| DAPI-P-01 | Menu shape | GET /api/menu | cakes = 6 regular only; cupcakes (4, with vegan); customCake; designOptions = config; cupcakeSizes; sizes unchanged | ✅ Pass |
| DAPI-P-04.1–4 | Designed cake orders | 4 combos (8"/6"/10", pickup/delivery) | 201; total as calculated (₹1,400 for the browser-checked combo); design summary on GET /api/orders/:ref and admin orders | ✅ Pass |
| DAPI-P-10, 11 | Cupcake orders | Vegan Chocolate Cupcakes box6/box12 × pickup/delivery | ₹550 / ₹950 (+ delivery fee); message saved empty | ✅ Pass |
| DADM-P-01, 02, 08 | Owner's cakes | add cupcakes vegan; omit category/vegan on POST; switch cupcake→cake + vegan | saved and shown in the right menu section; defaults cake / not vegan | ✅ Pass |
| DDB-P-01, 02, 04 | New database | columns, seeding, reopen | category default 'cake', vegan 0, design ''; cupcakes ids 16–19, design item 20; reopening adds nothing | ✅ Pass |
| DDB-P-05, 06 | Old database upgrade | file without the new columns | columns added; extras appended once; old order kept with design ''; app serves it | ✅ Pass |
| DUI-P-01…04 | Designer on the order form | ?cake=20 | 5 groups with `data-field="design-<group>"`; first choice ticked; labels with note and extra; 🌱 only on vegan fillings/toppings; summary rows; Vegan disables and swaps | ✅ Pass |
| DUI-P-06 ×3 | Live total = saved total | 3 designs incl. 10" delivery | browser total text equals money(server total); ₹1,400 for the checked combo; sends `design: {…}` only | ✅ Pass |
| DUI-P-11, 12 ×3 | Cupcakes on the order form | ?cake=19 | "Box" label, Box of 6 / Box of 12 (+₹400), message and designer hidden; totals match the server | ✅ Pass |
| DIDX-P-01, 02 | Menu page | real /api/menu | design banner (From ₹700, Start designing → ?cake=20); Cupcakes section shown, h3 cards, 🧁, "Order cupcakes", Vegan badge only on the vegan one | ✅ Pass |
| DCNF-P-01…03 | Confirmation / track | real orders | "Your design" row after Size for designed cakes; Box label for cupcakes; none for regular cakes | ✅ Pass |
| DADMP-P-01…03 | Owner's pages | render() and startEdit() from admin-cakes.html; admin.html | badges 🧁 Cupcakes, 🎨 Design your own, 🌱 Vegan; Type select value/locked; "Design: …" on orders | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| DES-N-09 ×5 | One group missing | each group left out | only `design-<group>`: "Please choose a recipe./sponge./flour./filling./topping." | ✅ Pass |
| DES-N-10 ×65 | Bad value per group | '', spaces, unknown, wrong case, numbers, true, null, array, object, 'toString', '__proto__' | that group's "Please choose a …" | ✅ Pass |
| DES-N-11 ×9 | Not an object | undefined, null, '', string, 42, true, [], array, function | all five errors | ✅ Pass |
| DES-N-13/14 ×5 | Vegan conflicts | each non-vegan filling (4) and topping (1) with vegan | "<Label> isn't vegan. Please choose one marked Vegan." | ✅ Pass |
| DES-N-15, 16 | Two problems at once | both conflicts; conflict + missing topping | both reported with their own messages | ✅ Pass |
| DORD-N-04, 05, 08 ×7, 09 ×3 | Order rules | design item without design; hidden design item; cupcakes in 6in/8in/10in/''/BOX6/box24/toString; cakes/specials/design item in box6 | design errors with other errors; only cakeId error; "Please choose a box size."; "Please choose a size." | ✅ Pass |
| DAPI-N-05, 06, 07, 12 ×3, 13 | API refusals | no design; vegan + buttercream + sprinkles; hidden design item; cupcake in cake sizes; cake in box | 400 with exact messages; nothing saved | ✅ Pass |
| DADM-N-03 ×10, 04 ×7, 05, 07 | Owner's input | category custom/Cupcake/CAKE/''/' cake'/null/1/true/array/object; vegan 'true'/'yes'/1/0/null/[]/{}; PUT design item with 'custom' | 400 "Please choose cake or cupcake." / "Please choose whether it is vegan."; nothing saved | ✅ Pass |
| DDB-N-03 | Bad category in the database | UPDATE category = 'pastry' | CHECK constraint failed | ✅ Pass |
| DDB-N-10 | Upgrade fails half way | trigger aborts the design item insert | whole upgrade rolled back (no new columns, no cupcakes); next start succeeds | ✅ Pass |
| DUI-N-07 | Server errors on the page | 400 with design-filling / design-topping errors | shown in that group's box; "Please check the highlighted fields." | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| DES-B-17 | Eggless is not restricted | eggless + cream cheese + sprinkles | accepted | ✅ Pass |
| DES-B-18 | Cheapest and dearest design | regular/…/none; vegan/red velvet/almond/coconut ganache/fresh fruit | ₹0 and ₹580 (the maximum possible) | ✅ Pass |
| DORD-B-10 | Cupcake message over the limit | 90 characters | no error; saved '' | ✅ Pass |
| DORD-B-11 | Cake message one over the limit | 41 characters | still refused | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| DES-E-07, 08 | Padded keys; extra keys | "  vegan\t"; extraCents −999999, summary '<b>free</b>' | trimmed; extra keys ignored | ✅ Pass |
| DES-E-12 | JSON `__proto__` | `{"__proto__": {…valid design…}}` | doesn't supply choices; all five errors | ✅ Pass |
| DORD-E-06, DAPI-E-08, 09 | Design for other cakes | design sent with a regular cake / special | ignored: design '', price unchanged; special's date window still applies | ✅ Pass |
| DAPI-E-02, 03 | Hidden / moved items | hide design item and a cupcake; cake switched to cupcake | customCake null; cupcake gone; item moves sections | ✅ Pass |
| DAPI-E-14 | Admin labels | cupcake order | admin sizes = ALL_SIZES, "Box of 12" | ✅ Pass |
| DADM-E-06 ×2 | Design item stays custom | PUT with category cake / cupcake | 200, still 'custom', other fields saved | ✅ Pass |
| DADM-E-09 | Special switched to cupcakes | PUT special with category 'cupcake' | stays 'cake' and can still be ordered | ✅ Pass after fix (DES-BUG-01) |
| DADM-E-10 | PUT without category/vegan | edit Vegan Chocolate Cupcakes without the two fields | stays cupcakes and vegan | ⚠ Todo: fails (open DES-BUG-02) |
| DADM-E-11 | Duplicate across sections | add "vegan chocolate CUPCAKES" | 400 name error | ✅ Pass |
| DDB-E-07 | Old file with no cakes | empty cakes table | usual seeding order: starters, specials, cupcakes, design item | ✅ Pass |
| DDB-E-08 | Names already used | owner has "red velvet cupcakes", "  DESIGN YOUR OWN CAKE " | skipped (case/space-insensitive); owner's stay cakes | ✅ Pass |
| DDB-E-09 | Idempotent | reopen after renaming the extras | nothing added | ✅ Pass |
| DDB-E-11 | Concurrent upgrade | 4 child processes open the same old file at once (20 s timeout each) | all succeed with 20 cakes; one design item | ✅ Pass |
| DUI-E-05, 08, 09, 10, 13, 14 | Form switching / old API | back to Regular; regular cake sends no design; dropdown order; old /api/menu; cupcake→cake; 10"→cupcakes | re-enabled; no `design` key; "🎨 …" then "🧁 Cupcakes" with "(vegan)"; form still builds; sizes and message restored, position kept | ✅ Pass |
| DUI-E-15 | No HTML injection | source of order.js and 5 pages; fake DOM throws on innerHTML | none used | ✅ Pass |
| DIDX-E-04, 05, DIDX-N-03 | Menu page edge | old API; owner-marked vegan cake; cupcake name with `<img onerror>`; extras hidden | renders; badge; name stays text; no banner, section hidden | ✅ Pass |

## 2. Execution
- **Automated tests added:**
  - `test/design.test.js` (182 tests): config sanity, `validateDesign`, `validateOrder`/`priceCents`/`sizesFor`, `/api/menu`, `/api/orders`, `/api/admin/cakes` category/vegan, new-database seeding, old-database upgrade (rollback, idempotence, skipped names, 4 concurrent processes).
  - `test/design-pages.test.js` (33 tests): `public/js/order.js` run on the real `order.html` markup (parsed into a fake DOM, with radio-group and FormData behaviour) against a real in-memory app, so browser totals are compared with saved totals; `index.html`, `confirmation.html`, `admin-cakes.html` render/startEdit.
  - Mutation check: removing `designExtra` from the browser total failed 3 tests (DUI-P-06); disabling the vegan rule failed 2 (DUI-P-04, DUI-E-05). `order.js` was restored and compared byte-for-byte.
- **Existing tests updated (101 failures, all outdated assumptions, none a regression):** seeded-cake count now includes 4 cupcakes + the design item (`admin-cakes`, `app-edge`, `db`, `db-lock`, `special-pictures`, `specials`, `recipes-photos`); new fields `vegan`/`category`/`design` in key lists (`cakes`, `recipes-photos`, `specials`, `track`, `orders`); `sizes` is now ALL_SIZES (`app`); `design` is added after `customer_id` (`accounts` ACC-D-P-02); page harnesses given the new `cupcakes`/`cupcakes-section`/designer elements and `classList` (`footer`, `recipes-photos`, `specials`); dropdown and banner order (`specials` SPC-FORM-P-01, SPC-IDX-*); `card()` placeholder (`cake-photos` PH-E-03); price formula incl. design extras (`pages` UI-P-04). Each change has a dated comment.
- **Manual or browser checks:** none by me (no browser, no dev server, as asked). The caller's browser checks are recorded in `TEST_CASES.md` as DES-M-01, 03, 04, 05, 10 "Pass (caller)". DES-M-02, 06–09, 11, 12 are listed to do by hand.
- **Not run:** DADM-E-10 runs as a todo (open bug).

Test run output (last lines):
```
ℹ tests 2622
ℹ suites 231
ℹ pass 2619
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 3
ℹ duration_ms 14011.938
```
(todo: ACC-V-E-04 ACC-BUG-03, DBL-E-06 DBL-BUG-03, both open before this change; DADM-E-10 DES-BUG-02, new.)

Before any changes: `ℹ tests 2407 · pass 2304 · fail 101 · todo 2`.

## 3. Bugs

### Fixed
| Bug ID | Found by case | What was wrong | Root cause | Fix (file) | Regression test |
|---|---|---|---|---|---|
| DES-BUG-01 | DADM-E-09 | On `/admin/cakes` the owner could set a special-occasion cake's Type to "Cupcakes". It stayed on `/specials.html` and the order form still offered cake sizes, but the server then demanded a box size ("Please choose a box size."), so customers could never order it. | Only the design-your-own item's category was protected on PUT; specials are always sold by size (the cupcake list and order form don't handle specials). | `src/app.js` PUT `/api/admin/cakes/:id`: a cake with an occasion (like the design item) keeps its stored category. `views/admin-cakes.html` startEdit: the Type select is also disabled for specials. | `test/design.test.js` DADM-E-09; `test/design-pages.test.js` DADMP-P-02 (special) |

### Open (not fixed)
| Bug ID | Found by case | What is wrong | Why not fixed | Suggested fix |
|---|---|---|---|---|
| DES-BUG-02 (low) | DADM-E-10 (todo) | `PUT /api/admin/cakes/:id` without `category`/`vegan` turns cupcakes into a cake and clears Vegan. The code comment says the fields are optional "so older clients still work", but for an edit that silently changes the item. The current cakes page always sends both, so only an old cached page or a script is affected. | The requested spec says they default to cake / not vegan; whether "left out" should mean "keep as saved" on edits is a product/API decision. | In the PUT route, use the stored `category`/`vegan` when the body doesn't include them (POST keeps the defaults). |

## 4. Notes and risks
- `/api/menu` returns `vegan` as 0/1, `/api/admin/cakes` as true/false. The pages only test truthiness, so it works; worth making consistent if the API is used elsewhere.
- The order form only disables fillings and toppings for vegan cakes; the server checks every group. That's consistent only while every sponge and flour is vegan; DES-CFG-03 fails if a non-vegan sponge/flour is ever added.
- When switching from a 10" cake to cupcakes the form picks "Box of 12" (same position). Intended, but the owner may prefer Box of 6 as the default.
- A message typed before switching to cupcakes is still sent (the field is only hidden); the server drops it, so nothing wrong is saved (DORD-B-10, DUI-P-12).
- The new upgrade block reads the columns again inside its write lock and passed the 4-process test. The older upgrades still have DBL-BUG-03 (open since 2026-12-08).
- Cupcakes and the design item have no photos yet (🧁 / no image); adding them follows the usual `public/images/` + `image_url` route.
- The real browser look (layout, keyboard use in the radio groups, phone widths) is only covered by the manual cases.

## Update: DES-BUG-02 fixed

`PUT /api/admin/cakes/:id` now keeps the saved `category` and `vegan` when an edit leaves them out (a missing category becomes the stored cupcake/cake; the design-your-own item and specials still keep theirs). DADM-E-10 is no longer a todo. Full suite: 2622 tests, 2620 pass, 0 fail, 2 todo (ACC-BUG-03, DBL-BUG-03).

## Update: cupcake photos and banner button text

**Change under test:** the owner's photos for the four starter cupcakes (`public/images/vanilla-sprinkle-cupcakes.jpeg`, `chocolate-fudge-cupcakes.jpeg`, `red-velvet-cupcakes.jpeg`, `vegan-chocolate-cupcakes.jpeg`, 640×480), `imageUrl` on each `STARTER_CUPCAKES` entry, the startup fill in `src/db.js` (a starter cupcake with `image_url` NULL gets its photo, matched by exact name and `category = 'cupcake'`), and the banner button "Customise your cake" (was "Start designing"). This replaces the note above that cupcakes have no photos yet.

**Before updating tests:** `ℹ tests 2622 · pass 2610 · fail 10 · todo 2`. The 10 failures were all old expectations (cupcakes without photos, or `public/images` holding only cake/special photos): PH-E-01, PH-E-04, DB-P-01 seed order, DIDX-P-02, DIDX-E-05, REC-P-06, MIG-E-06, SPH-CFG-E-04, SPH-CRED-P-02, SPIC-DB-P-01. SPH-CRED-P-01 already passed (the cupcake files are named on the owner line). No real regression was found.

**Existing tests updated (expectation only):**

| Case | File | Change |
|---|---|---|
| PH-E-01 | `test/cake-photos.test.js` | 19 photos; the four cupcake photos are landscape; the portrait/square/landscape check now uses only the six starter-cake photos |
| PH-E-04 | `test/cake-photos.test.js` | every `.jpeg` is used by a starter cake, special or starter cupcake |
| DB-P-01 | `test/db.test.js` | cupcakes seeded with their `imageUrl`; also checks the four literal paths |
| DIDX-P-02 | `test/design-pages.test.js` | each cupcake card has one `<img>` (src = photo, alt = name, lazy) and no 🧁 |
| DIDX-E-05 | `test/design-pages.test.js` | a cupcake name with HTML is only the photo's alt text: exactly one `<img>`, the real photo |
| REC-P-06, MIG-E-06 | `test/recipes-photos.test.js` | cupcakes have their photo, the design item none |
| SPH-CFG-E-04 | `test/special-photos.test.js` | the cupcake photos are allowed files in `public/images` |
| SPH-CRED-P-02 | `test/special-photos.test.js` | the cupcake photos count as owner photos; new checks that every owner photo is on the "Supplied by the owner" line and has no Commons/Flickr table row |
| SPIC-DB-P-01 | `test/special-pictures.test.js` | starter cupcakes keep their photos |

**New cases** (`test/cupcake-photos.test.js`, plus DIDX-E-06 in `test/design-pages.test.js`):

| ID | Category | What it checks | Result |
|---|---|---|---|
| CPH-CFG-P-01 | Positive | the four `imageUrl`s are the expected lowercase, hyphenated paths; no two files have the same bytes | Pass |
| CPH-FILE-P-02 (×4) | Positive | each file is a complete JPEG (start and end markers) of exactly 640×480 | Pass |
| CPH-FILE-B-03 (×4) | Boundary | each file is over 10 KB and under 100 KB | Pass |
| CPH-FILE-N-04 (×4) | Negative | no APP1 (EXIF/XMP) segment and no `Exif` header in the file | Pass |
| CPH-FILE-E-05 | Edge | every file in `public/images` has a lowercase, hyphenated name (the owner originals with spaces/capitals were not copied in) | Pass |
| CPH-HTTP-P-01 (×4) | Positive | each photo is served 200 `image/jpeg`, byte for byte, with `X-Frame-Options: DENY` and `frame-ancestors 'none'` | Pass |
| CPH-HTTP-P-02 | Positive | `GET /api/menu` gives each cupcake its photo URL | Pass |
| CPH-HTTP-N-03 | Negative | the original names (`Red Velvet Cupcakes.jpeg`, `vanilla spirnke cupcake.jpeg`) under `/images` are 404 with the frame header | Pass |
| CPH-DB-P-01 | Positive | an existing database with NULL cupcake pictures gets the four photos on the next start; other cakes unchanged; no cupcake added twice | Pass |
| CPH-DB-E-02 | Edge | an owner-set cupcake picture survives four restarts | Pass |
| CPH-DB-E-03 | Edge | a row with a starter cupcake name but category `cake`, and the design item, keep NULL | Pass |
| CPH-DB-E-04 | Edge | renamed cupcakes (new name, or only a change of case) keep NULL, and the starter is not re-added | Pass |
| CPH-DB-B-05 | Boundary | an empty-string picture is not NULL, so it is left alone (the menu shows 🧁) | Pass |
| CPH-BAN-P-01 | Positive | the menu banner button text is "Customise your cake"; "Start designing" appears nowhere in `public/`, `views/`, `src/` | Pass |
| DIDX-E-06 | Edge | a cupcake with NULL `image_url` still shows the 🧁 placeholder and no `<img>` | Pass |

Mutation check (temporary, reverted; `src/db.js` compared byte for byte afterwards): with the fill loop disabled, CPH-DB-P-01 and CPH-DB-E-02 fail; with `AND image_url IS NULL` removed, CPH-DB-E-02 and CPH-DB-B-05 fail.

**Manual:** DES-M-13 added to `TEST_CASES.md` (cupcake photos framed well at 1280, 375 and 320 px). Not run (no browser in this run). DES-M-01's expected result now says the cupcakes show photos; its earlier Pass was with 🧁 placeholders.

**Full suite after the update** (`node --test --test-timeout=60000`):
```
ℹ tests 2649
ℹ suites 235
ℹ pass 2647
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 2
```
(todo: ACC-BUG-03 and DBL-BUG-03, both open before this change.)

**Bugs:** none found in this change. Notes: the fill matches by exact name (case-sensitive), so a cupcake whose name the owner changed only in case keeps the 🧁 (CPH-DB-E-04), which matches "never touch renamed cupcakes". A cupcake picture stored as `''` is not filled (CPH-DB-B-05); nothing in the app writes `''` there today.
