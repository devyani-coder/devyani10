# Test report: owner's photos for the Christmas specials (replacing the SVG drawings)

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | `public/images/christmas-plum-cake.jpeg` (cropped 335×251) and `chocolate-yule-log.jpeg` (447×447) replace the two SVG drawings (deleted); `SPECIAL_CAKES` `imageUrl`s in `src/config.js`; the start-up switch in `src/db.js`. Step 1, by name: a special whose `image_url` is NULL or a retired drawing gets its photo. Step 2, by path: a special still on a retired drawing gets the photo mapped in `RETIRED_PICTURE_REPLACEMENTS`. |
| **Test command** | `node --test --test-timeout=60000` (project root) |
| **Result** | ✅ All pass · 2218 tests, 2217 passed, 0 failed, 0 skipped, 1 todo (the existing open ACC-BUG-03) |

## Summary
The two Christmas specials now use the owner's photos. Before the tests were updated, 8 tests failed and `test/special-pictures.test.js` could not load (it read the deleted SVG files at start-up). Each failure was checked: all came only from the expected path change (`.svg` → `.jpeg`) or the photo count in `public/images` (6 → 8). None was a regression. The SVG checks were replaced with JPEG file checks, and 13 tests were added for the switch away from the retired drawings. The first round found no production bug, only one open item (SPIC-OPEN-01). One small production change was made so the tests can read the list: `RETIRED_PICTURES` in `src/db.js` is now exported. Second round: the coordinator fixed SPIC-OPEN-01, where a renamed special kept the link to a deleted drawing. The fix adds a path-based step (`RETIRED_PICTURE_REPLACEMENTS`). SPIC-RET-E-07 now expects the photo, and 5 tests were added for the fix. Nothing is left open.

## 1. Test cases

New or rewritten case IDs in this cycle. Parametrised cases count once here; they run once per photo.

| Category | Cases | Passed | Failed | Not run |
|---|---|---|---|---|
| Positive | 7 | 7 | 0 | 0 |
| Negative | 6 | 6 | 0 | 0 |
| Boundary | 3 | 3 | 0 | 0 |
| Edge | 12 | 12 | 0 | 0 |
| **Total (automated)** | 28 | 28 | 0 | 0 |
| Manual (TEST_CASES.md SPIC-01…11) | 11 | 0 | 0 | 11 |

Existing tests updated only for the new paths (same intent): SPIC-DB-P-01…E-11 (now expect `.jpeg`), SPC-PG-P-02, SPC-PG-E-07, SPIC-PG-P-02, SPIC-PG-E-03/04/05 (`test/specials.test.js`), PH-E-01 (`test/cake-photos.test.js`). The 17 SVG checks (SPIC-SVG-*) were removed because their files no longer exist.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPIC-CFG-P-01 | Only the plum cake and yule log have an `imageUrl`, and each file exists | `SPECIAL_CAKES` | The two `.jpeg` paths; 7 specials without one | ✅ Pass |
| SPIC-API-P-02 | Each photo is served correctly (×2) | `GET /images/<name>.jpeg` | 200, `content-type: image/jpeg`, same bytes as the file, `X-Frame-Options: DENY`, `frame-ancestors 'none'` | ✅ Pass |
| SPIC-JPG-P-01 | Each file is a real JPEG (×2) | Read the bytes | Starts `FF D8 FF`, ends `FF D9`, has a size (SOF) marker | ✅ Pass |
| SPIC-RET-P-01 | A database where both specials still point at their SVG | Temp file, then `openDb` | Both get their JPEG; all other cake columns, regular cakes' pictures and an existing order are unchanged | ✅ Pass |
| SPIC-RET-P-02 | Only one special still on its SVG; the other already switched (×2) | Temp file | That one gets its JPEG; the other is unchanged | ✅ Pass |
| SPIC-RET-P-03 | NULL is still filled | Plum on its SVG, yule NULL | Both get their JPEG | ✅ Pass |
| SPIC-RET-CFG-02 | Replacement map is sound | `RETIRED_PICTURE_REPLACEMENTS` | `RETIRED_PICTURES` is its keys; each value is an existing `public/images/*.jpeg`, one of the `SPECIAL_CAKES` imageUrls, and not itself retired; each drawing maps to its own cake's photo | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPIC-API-N-06 | The retired drawings are gone from the site (×2) | `GET /images/christmas-plum-cake.svg`, `/images/chocolate-yule-log.svg` | 404 "Not found." with both anti-framing headers | ✅ Pass |
| SPIC-JPG-N-06 | The SVG files are deleted | Look in `public/images` | Neither file exists | ✅ Pass |
| SPIC-JPG-N-07 | Nothing refers to a retired drawing | Scan every html/js/css/svg/json/txt file in `public/` and `views/` for either file name | No matches | ✅ Pass |
| SPIC-RET-N-04 | A picture the owner set some other way is kept | Plum `/images/my-plum.jpeg`, yule `/images/my-yule.svg` (an SVG path that isn't retired) | Both unchanged | ✅ Pass |
| SPIC-RET-N-06 | A regular cake (no occasion) on a retired path is kept | Red Velvet set to the plum SVG; a regular "Chocolate Yule Log" with the yule SVG | Both regular cakes unchanged; the special yule log still switches | ✅ Pass |
| SPIC-RET-CFG-01 | The retired list never overlaps the current pictures | `RETIRED_PICTURES` vs every `imageUrl` in `STARTER_CAKES` and `SPECIAL_CAKES` | The list is exactly the two old SVGs; no overlap | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPIC-JPG-B-02 | Reasonable file size (×2) | `stat` and the SOF marker | 5–200 KB, shorter side at least 250 px (actual: plum 30,838 B and 335×251; yule 42,467 B and 447×447) | ✅ Pass |
| SPIC-JPG-B-04 | Plum is 4:3 | 335×251 | Landscape, and the height is within 1 px of the 4:3 height (251.25) | ✅ Pass |
| SPIC-RET-B-05 | Only an exact match counts as retired | Plum `image_url` = `/images/Christmas-Plum-Cake.svg`, `…svg?v=2`, `…svg ` (trailing space), `christmas-plum-cake.svg`, `""` | Each is left as it is; the yule log still switches | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPIC-JPG-E-03 | No EXIF/XMP (APP1) block (×2) | JPEG markers | No APP1, so the browser applies no hidden rotation and no camera or location data is published | ✅ Pass |
| SPIC-JPG-E-05 | The yule log is square and the card crops it | 447×447; `.cake-photo img` in `styles.css` | Width = height; `object-fit: cover` present | ✅ Pass |
| SPIC-JPG-E-08 | No photo is a copy of another | Compare file bytes with all 8 cake photos | Both specials' photos are unique | ✅ Pass |
| SPIC-RET-E-07 | A renamed special on its drawing (×2) (regression test for SPIC-OPEN-01) | Each special renamed "Renamed special", still on its SVG | Gets the mapped photo; the other special switches as usual; no new special inserted | ✅ Pass (first round: recorded the old "keeps the SVG" behaviour; rewritten after the fix) |
| SPIC-RET-E-08 | Crossed drawings; checks the order of the two steps | Plum points at the *yule* SVG | Plum gets the plum JPEG (step 1 by name wins; if step 2 ran first it would get the yule photo) | ✅ Pass |
| SPIC-RET-E-12 | A renamed, hidden special | Yule renamed "Old Yule", hidden, on its SVG | Gets the yule photo and stays hidden | ✅ Pass |
| SPIC-RET-E-13 | A renamed special on the other cake's drawing | "Plum Cake" pointing at the yule SVG | Gets the yule photo: when the name doesn't match, the path decides | ✅ Pass |
| SPIC-RET-E-14 | Renamed special: running the switch again changes nothing | Renamed plum on its SVG; open 3 times; then the owner sets a picture and the file is opened again | Photo after the first open; no change after that; the owner's picture survives | ✅ Pass |
| SPIC-RET-E-09 | A hidden special | Yule `available = 0` on its SVG | Gets its JPEG and stays hidden | ✅ Pass |
| SPIC-RET-E-10 | Running the switch again changes nothing | Open the same file 3 times, then the owner sets the plum picture and the file is opened again | No change after the first open; the owner's picture survives; the cake count is unchanged | ✅ Pass |
| SPIC-RET-E-11 | End to end after the switch | Switched DB → `createApp` → `/api/menu`, then fetch each special `image_url` | Specials list only the two JPEGs; each answers 200 | ✅ Pass |
| PH-E-04 | Photos and config match | List the `.jpeg` files in `public/images` vs every `imageUrl` in config | The same 8 files, no orphan and none missing | ✅ Pass |

## 2. Execution
- **Automated tests:**
  - `test/special-pictures.test.js`: SVG paths changed to JPEG; the SVG XML checks were replaced by SPIC-JPG-* (file checks with a small JPEG marker reader); SPIC-API-N-06 and SPIC-RET-* added (temp-file databases from `openDb`, deleted after each test).
  - `test/specials.test.js`: 5 failing page-rendering tests now expect `.jpeg` (path change only).
  - `test/cake-photos.test.js`: PH-E-01 now expects 8 photos, with the plum landscape and the yule square; the "three shapes" check still applies to the starter photos. PH-E-04 added.
  - **Do the tests catch real breakage?** Three deliberate breaks of the SQL in `src/db.js`, each restored afterwards: (1) retired-path match removed: 10 tests failed; (2) `occasion IS NOT NULL` filter removed: 3 failed; (3) every special picture overwritten: 4 failed. All three breaks were caught. Second round, breaking step 2: (4) steps run in the opposite order: 1 failed (SPIC-RET-E-08); (5) `occasion IS NOT NULL` dropped from step 2: 1 failed (SPIC-RET-N-06); (6) step 2 removed: 5 failed (SPIC-RET-E-07 ×2, E-12, E-13, E-14). All were caught, and `src/db.js` was restored each time.
- **Manual or browser checks:** SPIC-01…SPIC-11 updated or added in `TEST_CASES.md` (look on desktop and phone, plum crop compared with the original, missing photo, old SVG links, check after deploy).
- **Not run:** all 11 manual cases. The caller asked for no browser launches or long-running servers. The dev database and the running preview server were not used.

Before (with the change, tests not yet updated):
```
ℹ tests 2169
ℹ pass 2160
ℹ fail 8
ℹ todo 1
✖ PH-E-01 … ✖ test\special-pictures.test.js … ✖ SPC-PG-P-02, SPC-PG-E-07, SPIC-PG-P-02, SPIC-PG-E-03, SPIC-PG-E-04, SPIC-PG-E-05
```
After the first round: 2213 tests, 2212 pass, 0 fail, 1 todo. After the coordinator's fix, before E-07 was updated (as the coordinator reported it): 2213 tests, 2211 pass, 1 fail (SPIC-RET-E-07), 1 todo. Final run:
```
ℹ tests 2218
ℹ suites 204
ℹ pass 2217
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 1
```

## 3. Bugs

### Fixed
| Bug ID | Found by case | What was wrong | Root cause | Fix (file) | Regression test |
|---|---|---|---|---|---|
| SPIC-OPEN-01 (resolved) | SPIC-RET-E-07 | A special renamed while it still pointed at a drawing kept the deleted `.svg` path, so its card showed a broken image | The switch matched specials only by their exact name | Fixed by the coordinator: `src/db.js` adds `RETIRED_PICTURE_REPLACEMENTS` (old path → photo) and a second step, `UPDATE cakes SET image_url = <photo> WHERE image_url = <old> AND occasion IS NOT NULL`, which runs after the name-based step | `test/special-pictures.test.js` SPIC-RET-E-07 (×2), E-12, E-13, E-14, CFG-02; step order guarded by E-08 |

Production change for testing (first round): `src/db.js` exports `RETIRED_PICTURES`. It is now `Object.keys(RETIRED_PICTURE_REPLACEMENTS)`. Apart from the fix above, all first-round failures came only from the path change.

### Open (not fixed)
None.

## 4. Notes and risks
- The plum photo is 335 px wide, the smallest of the 8 photos. A card on a wide screen is about 260 CSS px, so on a 2× (retina) screen it may look a little soft. Manual case SPIC-03 covers this. A larger crop from the owner's original would fix it, if a bigger original exists.
- The tests can't check whether the plum crop (rows 200–451 of the 335×597 original) frames the cake well, because there is no image decoder without adding a dependency. Manual case SPIC-04 covers it.
- Neither photo has EXIF metadata, so there is no hidden rotation and no location data. SPIC-JPG-E-03 keeps it that way if the photos are replaced.
- The earlier report `2026-12-08-special-cake-pictures.md` describes the SVG checks (SPIC-SVG-*), which no longer exist. This report replaces it for the pictures.
- The owner's originals in the project root (`christmas plum cake.jpeg`, `yule log.jpeg`) are untracked and were left untouched. The yule log in `public/images` is byte-identical to its original.
