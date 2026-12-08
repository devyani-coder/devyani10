# Test report: Pictures for two special cakes

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | Uncommitted change: new `public/images/christmas-plum-cake.svg` and `public/images/chocolate-yule-log.svg` (hand-drawn, 800×600, 4:3 viewBox); `imageUrl` on those two entries of `SPECIAL_CAKES` in `src/config.js`; `src/db.js` stores `image_url` when inserting specials and, on every start-up, fills the picture of a special with that exact name whose `image_url` is still empty. No page changes. |
| **Test command** | `node --test --test-timeout=60000` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 2203 tests: 2202 passed, 0 failed, 0 skipped, 1 todo (older open bug ACC-BUG-03) |

## Summary
The Christmas Plum Cake and Chocolate Yule Log now show pictures on the special occasions page; the other seven specials still show their occasion's emoji. We tested that new databases get the two pictures, that older databases get them when the shop restarts (without replacing a picture set another way, without touching a renamed special or a regular cake with the same name), that the specials page shows a picture or the emoji but never both, that the main menu still shows only the six regular cakes, and that both SVG files are valid, small, 4:3, labelled for screen readers, free of scripts and outside links, and served as `image/svg+xml` with the anti-framing headers.

Before this run, 5 existing tests failed. Each one only assumed that every special has no picture; nothing else in them had changed, so they were updated (not the code). **No bugs were found.** 32 new cases ran as 41 automated tests, and 9 manual checks (SPIC-01 to SPIC-09) were added to `TEST_CASES.md`.

## 1. Test cases

| Category | Cases | Automated tests | Passed | Failed | Not run |
|---|---|---|---|---|---|
| Positive | 13 | 17 | 17 | 0 | 0 |
| Negative | 4 | 6 | 6 | 0 | 0 |
| Boundary | 2 | 3 | 3 | 0 | 0 |
| Edge | 13 | 15 | 15 | 0 | 0 |
| **Total** | **32** | **41** | **41** | **0** | **0** |
| Existing tests updated | 5 | 5 | 5 | 0 | 0 |
| Mutation checks (code broken on purpose) | 3 | – | 3 caught | 0 missed | – |
| Manual cases added to `TEST_CASES.md` | 9 (SPIC-01 to SPIC-09) | – | – | – | 9 (no browser in this run, as asked) |

Files: `test/special-pictures.test.js` (config, database, API, SVG files) and the `SPIC-PG` block at the end of `test/specials.test.js` (page markup, using that file's fake DOM). The SVG files are checked per file, so the SVG cases count as two tests each.

### Positive
| ID | Description | Expected result | Result |
|---|---|---|---|
| SPIC-CFG-P-01 | Config | Exactly Plum Cake and Yule Log have an `imageUrl` (both Christmas), each file exists; the other 7 have none | ✅ Pass |
| SPIC-DB-P-01 | New in-memory database | Plum and Yule get their `.svg`; other 7 specials `NULL`; starter photos unchanged | ✅ Pass |
| SPIC-DB-P-02 | New file, reopened 3 times | Same pictures; no new cakes; nothing changes | ✅ Pass |
| SPIC-DB-P-03 | Database from before the pictures | Both pictures filled at start-up; every other column of every cake unchanged; the old order kept | ✅ Pass |
| SPIC-DB-P-04 | Database from before special occasions | The 9 specials are added, the two with their pictures | ✅ Pass |
| SPIC-API-P-01 | `GET /api/menu` | `specials` carry the two `image_url`s, others `null`; `cakes` = the 6 regular cakes with their photos, no `.svg` | ✅ Pass |
| SPIC-API-P-02 | `GET` each SVG (×2) | 200, `image/svg+xml`, `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, same bytes as the file | ✅ Pass |
| SPIC-SVG-P-01 | Well-formed (×2) | Strict XML check passes; one `<svg>` root in the SVG namespace | ✅ Pass |
| SPIC-SVG-P-02 | Size and shape (×2) | `width="800" height="600"`; viewBox width:height exactly 4:3 (620×465, 560×420) | ✅ Pass |
| SPIC-SVG-P-03 | Accessible name (×2) | `role="img"`, `aria-label` is the cake name | ✅ Pass |
| SPIC-PG-P-01 | Every special card on `/specials.html` | With `imageUrl`: one `<img src alt=name loading=lazy>` and no emoji; without: the occasion emoji and no `<img>` | ✅ Pass |
| SPIC-PG-P-02 | Yule Log card | `<img src="/images/chocolate-yule-log.svg" alt="Chocolate Yule Log">` | ✅ Pass |
| SPIC-IDX-P-06 | Main menu page | Only the 6 regular cakes, each with its own photo; no special picture | ✅ Pass |

### Negative
| ID | Description | Expected result | Result |
|---|---|---|---|
| SPIC-API-N-03 | Missing picture | 404, still with both anti-framing headers | ✅ Pass |
| SPIC-SVG-N-00 | The XML checker itself | Rejects an unclosed tag, a DOCTYPE and a stray `<` (so P-01 means something) | ✅ Pass |
| SPIC-SVG-N-05 | No active content (×2) | No `script`, `foreignObject`, `style`, `a`, `image`, `iframe`, `object`, `embed`, animation elements; no `on…` attributes; no `javascript:`, `data:` or `http(s)` except the SVG namespace | ✅ Pass |
| SPIC-SVG-N-06 | No outside references (×2) | Every `href` and `url()` is `#id` and that id exists in the file | ✅ Pass |

### Boundary
| ID | Description | Expected result | Result |
|---|---|---|---|
| SPIC-DB-B-07 | Name differs only in case ("christmas plum cake") | Not filled: the match is exact, like the starter-photo upgrade (MIG-E-02) | ✅ Pass |
| SPIC-SVG-B-04 | File size (×2) | Above 0 and at most 8 KB (actual: 4,335 and 4,425 bytes) | ✅ Pass |

### Edge
| ID | Description | Expected result | Result |
|---|---|---|---|
| SPIC-DB-E-05 | Hidden plum cake, old database | Gets its picture and stays hidden | ✅ Pass |
| SPIC-DB-E-06 | Owner renamed plum to "Plum Cake" | Renamed cake keeps no picture; no new plum cake inserted; Yule Log still filled | ✅ Pass |
| SPIC-DB-E-08 | Yule Log already has `/images/my-yule.jpeg` | Kept, also after a second start; plum still filled | ✅ Pass |
| SPIC-DB-E-09 | Pre-occasion database where the owner had a regular "Chocolate Yule Log" | Special skipped (existing rule); the regular cake gets no picture | ✅ Pass |
| SPIC-DB-E-10 | Regular cake named "Christmas Plum Cake" next to the special | Special filled, regular cake untouched | ✅ Pass |
| SPIC-DB-E-11 | Owner edits after the fill (text, price, hidden) | Survive reopening; picture stays | ✅ Pass |
| SPIC-API-E-04 | Yule Log hidden | Gone from `specials`; the rest unchanged | ✅ Pass |
| SPIC-API-E-05 | Owner saves the plum cake on `/admin/cakes` with a new price | New price saved; picture kept (the update does not touch `image_url`) | ✅ Pass |
| SPIC-SVG-E-07 | Cropped viewBox (×2) | First drawn shape is a full-opacity `<rect>` covering the whole viewBox (no blank edges) | ✅ Pass |
| SPIC-SVG-E-08 | Ids (×2) | All `id`s unique | ✅ Pass |
| SPIC-PG-E-03 | "Coming soon" Christmas (today 10 Jan 2027) | Picture still shown; disabled "Coming soon" button, no link | ✅ Pass |
| SPIC-PG-E-04 | Plum renamed to "Plum Cake" | Picture kept; `alt` is the new name | ✅ Pass |
| SPIC-PG-E-05 | Yule Log hidden | No Yule card; plum still has its picture | ✅ Pass |

### Existing tests updated
All 5 failed before this run only because they expected every special to have `image_url = null` or the emoji. Each was checked line by line: every other expectation still held.

| Test | File | Was | Now |
|---|---|---|---|
| DB-P-01 seed order | `test/db.test.js` | specials `image_url: null` | `c.imageUrl ?? null` from config |
| REC-P-06 | `test/recipes-photos.test.js` | specials `null` in `/api/admin/cakes` | `c.imageUrl ?? null` |
| MIG-E-06 | `test/recipes-photos.test.js` | specials `null` after seeding an old empty file | `c.imageUrl ?? null` |
| SPC-PG-P-02 | `test/specials.test.js` | plum card shows 🎄 and no `<img>` | plum card shows its `<img>`; the emoji check moved to Midnight Sparkle Cake (New Year, no picture) |
| SPC-PG-E-07 | `test/specials.test.js` | 0 `<img>` in a card whose name is `<img src=x onerror=…>` | exactly 1 `<img>`, the real picture, with the hostile name only as its `alt` text; no `<b>` element created. Still proves the name is not parsed as HTML |

### Mutation checks
`src/db.js` was changed on purpose, the tests run, then the file restored (byte-for-byte compared).

| Change | Caught by |
|---|---|
| Drop `AND occasion IS NOT NULL` from the fill | SPIC-DB-E-09, SPIC-DB-E-10 |
| Drop `AND image_url IS NULL` from the fill | SPIC-DB-E-08 |
| Skip the start-up fill entirely | SPIC-DB-P-03, E-05, E-06, E-08, E-10 |

Not covered: removing `image_url` from `insertSpecial` alone is not detectable, because the start-up fill then sets the same pictures. Both paths give the same result, so this is harmless.

## 2. Test run

```
node --test --test-timeout=60000
ℹ tests 2203
ℹ suites 205
ℹ pass 2202
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 1
ℹ duration_ms 7391.546
```

Before the test updates: 2162 tests, 2156 passed, 5 failed (the five above), 1 todo. The only "failing tests" entry left is the known todo ACC-V-E-04 (ACC-BUG-03, emoji in passwords), unrelated to this change.

## 3. Bugs

**Fixed:** none. **Open:** none.

Notes for the owner (not bugs):
- The start-up fill matches the exact name. A special renamed before the upgrade (even only in case) keeps the emoji; the owner can add the picture by hand in the database, as CLAUDE.md describes for other cakes.
- Because the fill runs on every start, a picture can't be removed from those two cakes by setting `image_url` to empty in the database; it comes back on the next start. The admin page has no way to change pictures yet, so this only matters if someone edits the database by hand.
- `CLAUDE.md` still says specials "have no photo yet"; you said you're updating it.

## 4. Manual checks
SPIC-01 to SPIC-09 in `TEST_CASES.md` (look on desktop and phone, style next to the photos, the files opened directly, alt text, a blocked picture, the menu, an old database copy in a temp folder, saving the cake on `/admin/cakes`). Not run: no browser was used, as asked.
