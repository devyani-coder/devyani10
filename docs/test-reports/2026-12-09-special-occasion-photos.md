# Test report: photos for the seven special-occasion cakes

| | |
|---|---|
| **Date** | 2026-12-09 |
| **Scope** | Seven new photos from Wikimedia Commons in `public/images/` (`midnight-sparkle-cake`, `red-velvet-heart`, `strawberry-love-cake`, `rose-pistachio-cake`, `coffee-walnut-cake`, `pumpkin-spice-cake`, `pecan-caramel-cake`, all `.jpeg`) replacing the uncommitted SVG drawings; their `imageUrl` in `SPECIAL_CAKES` (`src/config.js`); the seven `.svg` paths added to `RETIRED_PICTURE_REPLACEMENTS` (`src/db.js`); the new `docs/image-credits.md`. |
| **Test command** | `node --test --test-timeout=60000` (project root) |
| **Result** | ✅ All pass · 2312 tests, 2310 passed, 0 failed, 0 skipped, 2 todo (open bugs ACC-BUG-03 and DBL-BUG-03 from earlier cycles) |

## Summary
All nine special cakes now show a JPEG photo. The tests confirm each new photo is a real JPEG of exactly 1024×768 with no hidden camera data and under 250 KB. They also check that the site serves each photo correctly, that a database still pointing at an old drawing switches to the right photo, that nothing links to a deleted drawing, and that every photo has a line in the credits file. Before the tests were updated, 81 tests failed. I checked each one, and all of them only expected the SVG drawings, so none was a regression. No bugs were found in the code. One thing needs the owner's judgement: some of the photos don't quite match their descriptions (see section 4).

## 1. Test cases

New or reworked case IDs in this cycle. A case that runs once per photo (7 times), once per retired drawing (9 times), once per date (2 times) or once per bad input (5 or 6 times) is counted once here. Automated cases live in `test/special-photos.test.js` (SPH-*) and `test/specials.test.js` (SPH-PG-*).

| Category | Cases | Passed | Failed | Not run |
|---|---|---|---|---|
| Positive | 14 | 14 | 0 | 0 |
| Negative | 13 | 13 | 0 | 0 |
| Boundary | 3 | 3 | 0 | 0 |
| Edge | 5 | 5 | 0 | 0 |
| **Total** | **35** | **35** | **0** | **0** |

Manual cases SPH-01 to SPH-11 and DBL-01 are in `TEST_CASES.md` and are not counted above.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPH-CHK-P-01 | The JPEG checker reads a real photo | `red-velvet-heart.jpeg` | 1024×768, JFIF (APP0) block first, no metadata | ✅ Pass |
| SPH-CFG-P-01 | The seven specials point at their new photo | `SPECIAL_CAKES` | Exactly `/images/<name>.jpeg` for each of the seven (expected list written out in the test) | ✅ Pass |
| SPH-CFG-P-02 | Every special's `imageUrl` exists | All 9 `SPECIAL_CAKES` | Lowercase, hyphenated `.jpeg` under `/images/`; the file exists | ✅ Pass |
| SPH-FILE-P-01 | Each photo is a real JPEG (×7) | File bytes | Starts `FF D8 FF`, ends `FF D9`, has a size marker and image data | ✅ Pass |
| SPH-HTTP-P-01 | Every special photo is served correctly | `GET` each of the 9 `imageUrl`s | 200, `image/jpeg`, same bytes as the file, `X-Frame-Options: DENY`, `frame-ancestors 'none'` | ✅ Pass |
| SPH-HTTP-P-04 | The menu API lists the photos | `GET /api/menu` | All nine specials with their `imageUrl` | ✅ Pass |
| SPH-RET-CFG-02 | Replacements are real special photos | `RETIRED_PICTURE_REPLACEMENTS` values | Each one is a `SPECIAL_CAKES` `imageUrl` that exists; no two keys share a value | ✅ Pass |
| SPH-RET-CFG-04 | Each drawing maps to its own cake's photo | All 9 keys | `<name>.svg` → `<name>.jpeg` of the same cake | ✅ Pass |
| SPH-DB-P-01 | Old database: a special on its drawing (×9) | Temp DB, one special set to its `.svg` path | It gets its `.jpeg`; the other specials keep theirs | ✅ Pass |
| SPH-DB-P-03 | Database like the dev one (all nine on drawings) | Temp DB with all nine `.svg` paths and an order | All nine get photos; other columns, regular cakes and the order are unchanged; a second open changes nothing | ✅ Pass |
| SPH-CRED-P-01 | Every photo has a credit | Every `.jpeg` in `public/images`, and every special photo | Each is named in `docs/image-credits.md` | ✅ Pass |
| SPH-CRED-P-02 | Photos not taken by the owner have a full credit row | Every non-owner `.jpeg` | Row with the right cake name, a Wikimedia Commons `File:` link, an author, and "CC0" or "Public domain" | ✅ Pass |
| SPH-PG-P-01 | Specials page shows nine photos (×2 dates) | Fake DOM, 8 Dec 2026 and 10 Jan 2027 | Each card has one `<img>` (src = `imageUrl`, alt = name, lazy) and no emoji | ✅ Pass |
| SPH-PG-P-02 | Alt text keeps "&" as typed | Rose & Pistachio Cake card | `src` `/images/rose-pistachio-cake.jpeg`, `alt` "Rose & Pistachio Cake" | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPH-CHK-N-02 | The JPEG checker rejects files that aren't JPEGs (×5) | PNG header, SVG text, a JPEG cut short, a header with no image data, an empty file | Each is rejected | ✅ Pass |
| SPH-CHK-N-03 | The checker finds EXIF | Real photo with an `APP1 "Exif"` block put in | Reported as `APP1 EXIF/XMP` | ✅ Pass |
| SPH-CHK-N-04 | The credits checker finds a missing line | `new-cake.jpeg` mentioned only bare or inside `my-new-cake.jpeg` | `new-cake.jpeg` reported missing | ✅ Pass |
| SPH-CFG-N-05 | The deleted drawings stay deleted | Seven `.svg` paths | None exists on disk | ✅ Pass |
| SPH-FILE-N-03 | No camera data in any photo (×7) | Header markers and raw bytes | No APP1 (EXIF/XMP), APP2, APP3–13, APP15 or comment block; no "Exif" or XMP text | ✅ Pass |
| SPH-HTTP-N-02 | Near misses | `.jpg`, `.jpeg.svg`, `.jpegx`, `..%2f`, `%2e%2e`, `../../docs/…` | 404 with the anti-framing headers | ✅ Pass |
| SPH-HTTP-N-03 | The credits file isn't served | `/docs/image-credits.md`, `/image-credits.md` | 404 | ✅ Pass |
| SPH-RET-CFG-01 | Exactly the nine retired drawings | `RETIRED_PICTURE_REPLACEMENTS` keys | Nine lowercase `/images/*.svg` paths, none on disk; `RETIRED_PICTURES` lists the same keys | ✅ Pass |
| SPH-RET-CFG-03 | Keys and values never overlap | Keys vs values vs every current `imageUrl`, ignoring case | No overlap | ✅ Pass |
| SPH-DB-N-04 | The owner's own pictures are kept | Pumpkin Spice set to `/images/my-pumpkin.jpeg`; Red Velvet Heart renamed with no picture | Pumpkin keeps its picture; the renamed cake stays empty (shows the emoji) | ✅ Pass |
| SPH-DB-N-05 | Regular cakes are never switched | Regular "Red Velvet" on `red-velvet-heart.svg`; a regular cake named "Coffee Walnut Cake" on its `.svg` | Both untouched; the special Coffee Walnut Cake still gets its photo | ✅ Pass |
| SPH-REF-N-01 | Nothing links to a retired drawing | Every html/js/css/svg/json file in `public/`, `views/`, `src/` (apart from the map in `src/db.js`) | No retired `.svg` file name appears | ✅ Pass |
| SPH-CRED-N-03 | No out-of-date credit lines | Every picture file named in the credits | Each exists in `public/images` | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPH-FILE-B-02 | Exact size (×7) | Size marker | Exactly 1024×768 (4:3) | ✅ Pass |
| SPH-FILE-B-04 | File size limits (×7) | Bytes on disk | 20 KB to 250 KB (the real sizes are 95,572 to 172,134 bytes) | ✅ Pass |
| SPH-DB-B-06 | Only the exact retired path counts | Renamed special on `/images/Red-Velvet-Heart.svg`, `…svg?v=1`, `…heart.SVG` | Left as it is | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPH-CFG-E-03 | Every special has a distinct picture | All 15 starter and special `imageUrl`s | No shared path (also ignoring case) and no two files with the same bytes | ✅ Pass |
| SPH-CFG-E-04 | No stray files | `public/images` listing | Exactly the 15 cake photos plus `pattern.svg` | ✅ Pass |
| SPH-DB-E-02 | Renamed special still on its drawing (×9) | Temp DB, special renamed and set to its `.svg` | Gets the mapped photo by path; no new copy of the special is added | ✅ Pass |
| SPH-CRED-E-04 | One credit row per photo | The seven photos | Exactly one table row each | ✅ Pass |
| SPH-PG-E-03 | Nine different pictures on the page | Fake DOM, 8 Dec 2026 | 9 `<img>`, 9 different `src`s, all `/images/*.jpeg` | ✅ Pass |

## 2. Execution
- **Failures checked first.** Before any test changes, the full run gave 2324 tests, 2241 passed, 81 failed, 2 todo. The failures by file were 67 in `test/special-svgs.test.js`, 11 in `test/special-pictures.test.js`, 2 in `test/specials.test.js` and 1 in `test/cake-photos.test.js`. I read each one. All of them expected the SVG files or `.svg` paths, the old count of 8 JPEGs (PH-E-01), or only two retired drawings (SPIC-RET-CFG-01). None pointed to a real regression.
- **Automated tests:**
  - `test/special-svgs.test.js`: **removed** (the SVG files, XML, viewBox and safety checks no longer apply). The parts that still matter were moved to the new file: retired-path handling, no stray files, every `imageUrl` exists, no shared pictures, served with the anti-framing headers, and older databases.
  - `test/special-photos.test.js`: **new**, 76 tests (SPH-CHK, SPH-CFG, SPH-FILE, SPH-HTTP, SPH-RET, SPH-DB, SPH-REF, SPH-CRED). Includes self-tests showing that the JPEG and credits checkers do reject bad input.
  - `test/special-pictures.test.js`: the seven expected pictures are now `.jpeg`. SPIC-CFG-P-01 now requires every special to be a JPEG. SPIC-RET-CFG-01 now expects all nine retired drawings. The existing SPIC-API-N-06 (404 for each retired drawing) and SPIC-JPG-N-07 (no file links to a retired drawing) loop over `RETIRED_PICTURES`, so they now also cover the seven new paths.
  - `test/specials.test.js`: SPC-PG-P-02 now expects the Midnight Sparkle photo. SVG-PG-* were renamed SPH-PG-*, with `.jpeg` paths, and SPH-PG-E-03 now also requires every `src` to be a JPEG.
  - `test/cake-photos.test.js`: PH-E-01 now expects one photo per starter and special cake (15), all specials landscape except the square yule log. PH-E-04 now requires every cake picture to be a JPEG.
- **Checking the tests would catch mistakes:** in a scratch copy of the project (not the real files) I broke things one at a time and ran the three picture test files. Each break was caught:

  | Break | Failing tests |
  |---|---|
  | Remove the `red-velvet-heart.svg` mapping | 6 |
  | Map `pumpkin-spice-cake.svg` to the pecan photo | 3 |
  | Remove the credits row for the pecan photo | 3 |
  | Add an EXIF block to the rose photo | 1 |
  | Point Strawberry Love Cake back at its `.svg` | 19 |
  | Put a stray `red-velvet-heart.svg` back in `public/images` | 4 |
  | Mention `coffee-walnut-cake.svg` in `specials.html` | 2 |

  The unchanged copy passed all 300 tests.
- **Manual checks:** I opened all seven photos and looked at them. Each is a sharp, upright photo of a cake at 4:3. Notes on how well they match are in section 4. The browser cases SPH-01 to SPH-11 and DBL-01 in `TEST_CASES.md` were not run: no browser was launched and the dev servers were not used, as instructed.
- **Not run:** the manual cases listed above, for the same reason.

Test run output (last lines):
```
ℹ tests 2312
ℹ suites 213
ℹ pass 2310
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 2
ℹ duration_ms 14077.569
```

## 3. Bugs

### Fixed
None. No code bugs were found. Every failure was a test that still expected the SVG drawings.

### Open (not fixed)
None new. ACC-BUG-03 and DBL-BUG-03 from earlier cycles are still open, marked todo.

## 4. Notes and risks
- **Photos versus descriptions (owner's decision, SPH-07).** The photos are of similar cakes from cafés, not this shop's bakes, and some differ from what the card promises:
  - Red Velvet Heart is a round cake with crumb on top (the description says heart-shaped with rose petals).
  - Midnight Sparkle Cake is a plain chocolate fudge slice with no gold shimmer.
  - Rose & Pistachio, Pumpkin Spice and Pecan Caramel are single portions or slices, not whole cakes.
  - The Pumpkin Spice photo shows pecans and pumpkin seeds that the description doesn't mention, which matters for nut allergies.

  Customers may expect what they see. I'd suggest replacing these with the shop's own photos, or adjusting the descriptions.
- `docs/image-credits.md` repeats the Commons title "Vegan coffe and walnut cake" as the source name. That is fine there, because the file isn't served (SPH-HTTP-N-03). Make sure the claim never makes it onto the site.
- `docs/test-reports/2026-12-08-special-cake-illustrations.md` now has a note at the top saying the SVG part was replaced. Its DBL-* part (the database busy timeout) still applies.
- The credits check (SPH-CRED-P-01/P-02) fails if a photo is added to `public/images` without a credit line. It also fails for a non-owner photo whose licence isn't CC0 or public domain, so a photo with any other licence needs a test update too.
- Case-sensitivity: on Windows, `/images/RED-VELVET-HEART.JPEG` would be served, but on Render (Linux) it would not. The tests only use the exact lowercase paths, which work on both.

## Update (9 December 2026): Pumpkin Spice photo replaced

The Pumpkin Spice photo showed pecans and pumpkin seeds that the cake's description doesn't mention (a nut-allergy concern, raised under SPH-07). It was replaced by a CC0 photo of a pumpkin loaf with a cinnamon-sugar crust and no nuts or seeds (Flickr, "Nutrition, Food Safety & Health", found via Openverse), re-saved at 1024×768 without camera data under the same file name. Changes: SPH-CRED-P-02 now accepts a Wikimedia Commons or Flickr link (a note may follow it); new SPH-REG-01 checks the file is not the old photo (SHA-256 of the previous version); new manual case SPH-12. Full suite: 2313 tests, 2311 pass, 0 fail, 2 todo (ACC-BUG-03, DBL-BUG-03).
