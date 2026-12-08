# Test report: Special occasions page and special cakes

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | Uncommitted "Special occasions" feature: `src/occasions.js` (new), `SPECIAL_WINDOW_DAYS` / `OCCASIONS` / `SPECIAL_CAKES` in `src/config.js`, the `cakes.occasion` column, seeding and upgrade in `src/db.js`, the special-date rule in `src/orders.js`, the menu/specials split and admin `occasion` field in `src/app.js`, `public/specials.html` (new), the banner in `public/index.html`, the cake list and date limits in `public/js/order.js`, the header links, and the badge in `views/admin-cakes.html` |
| **Test command** | `node --test` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 1213 tests: 1212 passed, 0 failed, 0 skipped, 1 todo (older open bug ACC-BUG-03). Updated after the SPC-OPEN-01 fix; the first run of this cycle had 1184 tests: 1183 passed, 1 todo |

## Summary
The new Special occasions page lists seasonal cakes, such as the Christmas Plum Cake. Customers can order them only for the 7 days before the occasion, up to and including the day itself. We tested the feature with 139 cases (157 automated tests in a new file). The cases cover the date maths for many years, the edges of the 7-day and 90-day windows, ordering through the API, the database upgrade, and the three pages, which run against a fake browser page.

When the work started, 56 existing tests were failing. 55 of them only expected the old behaviour: 6 seeded cakes instead of 15, admin rows without `occasion`, or a test page that could not show the new banner. Those tests were updated. The 56th failure was a real regression and is now fixed.

We found and fixed three bugs:
- An old database with no cakes lost its starter cakes.
- The upgrade could create a duplicate cake name that differed only in capitals.
- Two days before Christmas, the page offered dates that can't be ordered.

One problem was first reported as needing a decision (SPC-OPEN-01): the server accepted some orders for specials that the page still showed as "Coming soon". The coordinator has since fixed it on the server. A special can now be ordered only once its occasion is within 90 days, otherwise the customer sees e.g. "Valentine's Day orders open on 16 November.". 29 more cases (SPC-OPN-*) cover the fix and all pass. 17 manual browser cases were added to `TEST_CASES.md` but not run in this cycle.

## 1. Test cases

| Category | Cases | Passed | Failed | Not run |
|---|---|---|---|---|
| Positive | 40 | 40 | 0 | 0 |
| Negative | 18 | 18 | 0 | 0 |
| Boundary | 51 | 51 | 0 | 0 |
| Edge | 30 | 30 | 0 | 0 |
| **Total** | **139** | **139** | **0** | **0** |
| Manual (browser, SP-01 to SP-17) | 17 | – | – | 17 |

All automated cases are in `test/specials.test.js`. Some cases run as several tests, one per year or input, so the 139 cases make 157 tests. ID parts:
- `CFG`: config sanity
- `OCC`: `occurrenceInYear` / `occurrenceOnOrAfter`
- `UP`: `upcomingOccasions`
- `WIN`: `specialDateError`
- `OPN`: orders for a special open 90 days before the occasion (the SPC-OPEN-01 fix)
- `VAL`: `validateOrder`
- `API`: `/api/menu` and admin cakes
- `ORD`: `POST /api/orders`
- `DB`: seeding and upgrade
- `PG`: `specials.html`
- `HDR`: header links
- `IDX`: menu banner
- `FORM`: `order.js`
- `ADM`: admin badge

The expected dates for Mother's Day, Father's Day and Thanksgiving are the real calendar dates, not values worked out by the code. The clock is fixed in every test; the default "today" is 8 December 2026.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPC-CFG-01 | Occasion config is well formed | `OCCASIONS` | Unique keys; fixed day or weekday 0–6 + nth 1–4; window = 7 | ✅ Pass |
| SPC-CFG-02 | Seeded specials are valid cakes | Each `SPECIAL_CAKES` entry through `validateCake` | Known occasion; no validation errors (so the owner can save them) | ✅ Pass |
| SPC-CFG-03 | Seeded names are unique | Starter + special names, lowercased | No duplicates | ✅ Pass |
| SPC-OCC-P-01 | Fixed-day occasions | 2026, 2027, 2028, 2100 | 12-25, 12-31, 02-14 every year | ✅ Pass |
| SPC-OCC-P-02 | Real nth-weekday dates (10 inputs) | Mother's Day 2024–2027, Father's Day 2024/2027/2028, Thanksgiving 2025/2026 | e.g. 2024-05-12, 2027-06-20, 2026-11-26 | ✅ Pass |
| SPC-UP-P-01 | Full list on 8 Dec 2026 | `upcomingOccasions('2026-12-08')` | Christmas 2026-12-25 (from 12-18, orderable, opens 09-26) … Thanksgiving 2027-11-25 (not orderable, opens 08-27), date order | ✅ Pass |
| SPC-UP-P-02 | Invariants on 4 different days | today = 2026-01-01, 2026-06-30, 2027-11-20, 2028-02-29 | from = date−7, ordersOpen = date−90, date ≥ today+2, sorted | ✅ Pass |
| SPC-WIN-P-03 | Inside the window | christmas, 2026-12-21 | null | ✅ Pass |
| SPC-WIN-P-13 | Leap year, the day itself | valentines, 2028-02-14 | null | ✅ Pass |
| SPC-WIN-P-24 | Exact window for every occasion, 2026–2030 | date−10 … date+3 | Only date−7 … date allowed | ✅ Pass |
| SPC-VAL-P-01 | Special in window | Christmas special, 2026-12-20 | Accepted, total = base price | ✅ Pass |
| SPC-VAL-P-03 | Regular cake has no window | Regular cake, 2026-12-17 | Accepted | ✅ Pass |
| SPC-API-P-01 | Menu split | `GET /api/menu` | `cakes` = 6 starter cakes (no `occasion` key); `specials` = 9 with `occasion`; `specialWindowDays` 7 | ✅ Pass |
| SPC-API-P-02 | Occasions use the injected clock | now = 8 Dec, then 24 Dec | Matches `upcomingOccasions('2026-12-08')`; on 24 Dec Christmas = 2027-12-25, not orderable | ✅ Pass |
| SPC-API-P-05 | Owner-added cake goes on the main menu | POST with `occasion: 'christmas'` in the body | In `cakes`, not in `specials` | ✅ Pass |
| SPC-ORD-P-01 | Order a Christmas special | Plum cake, 8", delivery, 25 Dec, fake `totalCents: 1` | 201; saved total 110000+30000+10000 paise | ✅ Pass |
| SPC-ORD-P-08 | Regular cake any date | Classic Chocolate, 26 Dec | 201 | ✅ Pass |
| SPC-ORD-P-09 | Valentine's special | 14 Feb 2027 / 6 Feb 2027 | 201 / 400 "Valentine's Day cakes are for 7 February to 14 February." | ✅ Pass |
| SPC-DB-P-01 | New DB column and keys | `openDb(':memory:')` | `occasion TEXT` nullable; starters NULL, specials their key | ✅ Pass |
| SPC-DB-P-02 | Reopen a new file | Rename + hide a special, reopen | Still 15 cakes, change kept, nothing re-seeded | ✅ Pass |
| SPC-DB-P-03 | Upgrade a pre-occasion file | Temp file with the old schema, 6 cakes, 1 order | No crash; column added; specials appended as ids 7–15; cakes and order kept (guards the INSERT-before-ALTER crash) | ✅ Pass |
| SPC-DB-P-04 | App runs on the upgraded file | Start app, `GET /api/menu`, old order | 6 cakes, 9 specials, old order total 125000 | ✅ Pass |
| SPC-DB-P-05 | Upgrade runs once | Upgrade, rename/hide a special, reopen | Still 15 cakes; renamed special not re-added | ✅ Pass |
| SPC-PG-P-01 | Sections | Render `specials.html` | 6 sections in date order with ids, "🎄 Christmas", "Friday, 25 December 2026", blurb; footer | ✅ Pass |
| SPC-PG-P-02 | Orderable section | Christmas | "Order now for 18 December – 25 December"; 2 cards, 🎄 placeholder, "New launch", "From ₹1,100", link `/order.html?cake=7` | ✅ Pass |
| SPC-PG-P-03 | Coming soon section | Mother's Day | "Coming soon · orders open Monday, 8 February 2027"; disabled span (aria-disabled), no link | ✅ Pass |
| SPC-PG-P-11 | Specials header | `specials.html` header | Special occasions (aria-current), Track my order, Log in; loads account.js | ✅ Pass |
| SPC-PG-P-12 | Page is served safely | `GET /specials.html` | 200 HTML with `X-Frame-Options: DENY` and `frame-ancestors 'none'` | ✅ Pass |
| SPC-HDR-P-01 | Header link on 5 pages | index, order, confirmation, track, login | `<a href="/specials.html">Special occasions</a>`, not marked current | ✅ Pass |
| SPC-IDX-P-01 | Main menu has regular cakes only | Render `index.html` | 6 starter cards | ✅ Pass |
| SPC-IDX-P-02 | Banner | Render on 8 Dec | "🎄 Christmas specials are here – new cakes for the season.", link `/specials.html#christmas` | ✅ Pass |
| SPC-FORM-P-01 | Dropdown | Run `order.js` set-up | 6 options, then optgroups Christmas (2), New Year's Eve (1), Valentine's (2); no Mother's Day | ✅ Pass |
| SPC-FORM-P-02 | No `?cake` | – | min 2026-12-10, max 2027-03-08, "(at least 2 days from today)" | ✅ Pass |
| SPC-FORM-P-03 | `?cake=7` | – | Preselected; min 12-18, max 12-25, "(Christmas cakes: 18 December – 25 December)", date 12-25 | ✅ Pass |
| SPC-FORM-P-06 | Special → regular | Choose Classic Chocolate | Normal limits and hint back; date kept | ✅ Pass |
| SPC-FORM-P-07 | Christmas → New Year → Valentine's | Change the cake twice | Limits follow; 12-25 kept (in both windows), then moved to 2027-02-14 | ✅ Pass |
| SPC-OPN-P-20 | Server and pages agree on the opening day, every occasion 2026–2030 | For each window day: today = opens − 1 and opens | Page: "Coming soon" with ordersOpen = date − 90, then orderable. Server: " orders open on " the day before, accepted on the day | ✅ Pass |
| SPC-OPN-P-23 | Regular cake unaffected | Classic Chocolate for 8 Feb 2027 on 10 Nov 2026 | Accepted | ✅ Pass |
| SPC-OPN-P-29 | Menu agrees | `/api/menu` on 10 Nov 2026 | Valentine's `orderable: false`, `ordersOpen: '2026-11-16'` | ✅ Pass |
| SPC-ADM-P-01 | Admin badge | Render admin rows | "🎄 Christmas special", "💐 Mother's Day special"; no badge on regular cakes | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPC-WIN-N-06 | Mid-year | christmas, 2027-06-01 | "Christmas cakes are for 18 December to 25 December." | ✅ Pass |
| SPC-WIN-N-23 | Unknown keys (7 inputs) | `diwali`, `''`, undefined, null, `__proto__`, `constructor`, `CHRISTMAS` | null (not limited, no crash) | ✅ Pass |
| SPC-VAL-N-02 | Special outside window | 2026-12-17 | Only `neededOn`: Christmas message | ✅ Pass |
| SPC-VAL-N-04 | Normal date errors win | 2026-02-30; 25 Dec on 24 Dec; Mother's Day >90 days | "Please choose a date." / 2 days' notice / "up to 90 days ahead" | ✅ Pass |
| SPC-VAL-N-05 | Hidden special | Outside window | Cake error only; no special-date message | ✅ Pass |
| SPC-API-N-07 | Duplicate of a special's name | `"  chocolate YULE log "` | 400 "Another cake already has this name." | ✅ Pass |
| SPC-API-N-08 | Admin cakes without login | `GET /api/admin/cakes` | 401 | ✅ Pass |
| SPC-ORD-N-06 | Rejected order saves nothing | Plum cake for 10 Dec | 400; 0 orders | ✅ Pass |
| SPC-ORD-N-07 | Hidden special | 25 Dec and 10 Dec | 400 `{ cakeId: 'Please choose a cake from the menu.' }` only | ✅ Pass |
| SPC-DB-N-10 | Upgrade fails half-way | Trigger aborts the last special's INSERT | `openDb` throws; no column, no specials kept; next open succeeds with all 15 | ✅ Pass |
| SPC-PG-N-06 | Menu can't load | getJson throws | "Sorry, the specials could not be loaded. Please refresh the page." | ✅ Pass |
| SPC-IDX-N-05 | No orderable specials | Hide Christmas, New Year, Valentine's specials | No banner; 6 menu cards | ✅ Pass |
| SPC-FORM-N-04 | `?cake` not in dropdown (5 inputs) | Mother's Day special, hidden special, 999, `abc`, empty | Not preselected (first cake), normal limits | ✅ Pass |
| SPC-OPN-N-01 | The reported case | valentines, today 2026-11-10, 2027-02-08 | "Valentine's Day orders open on 16 November." | ✅ Pass |
| SPC-OPN-N-17 | Window message wins | Valentine's 6 Feb on 10 Nov; Christmas 17 Dec on 20 Sep | Window message ("… cakes are for …") | ✅ Pass |
| SPC-OPN-N-21 | `validateOrder` passes today | Valentine's special for 8 Feb on 10 Nov | Only `neededOn`: "orders open" message | ✅ Pass |
| SPC-OPN-N-22 | Hidden special before it opens | Same, cake hidden | Only the cake error | ✅ Pass |
| SPC-OPN-N-24 | Over HTTP | 10 Nov 2026, Red Velvet Heart for 8 Feb 2027 | 400 `{ neededOn: "Valentine's Day orders open on 16 November." }`; 0 orders saved | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPC-OCC-B-02 | nth weekday on the first/last possible day (6 inputs) | Mother's Day 2028 (14th) / 2033 (8th); Father's Day 2025 (15th) / 2026 (21st); Thanksgiving 2024 (28th, leap) / 2029 (22nd) / 2030 (28th) | Real calendar dates | ✅ Pass |
| SPC-OCC-B-03 | Every year 2024–2060 | All nth-weekday occasions | Right weekday, right month, inside the nth week | ✅ Pass |
| SPC-OCC-B-04 | On / after / before the day | christmas, 12-24, 12-25, 12-26 | 2026-12-25, 2026-12-25, 2027-12-25 | ✅ Pass |
| SPC-UP-B-03 | 90-day edge | today 2026-11-16 / 11-15 | Valentine's orderable true / false; ordersOpen 2026-11-16 | ✅ Pass |
| SPC-UP-B-05 | 2-day lead time | today 23 Dec / 24 Dec | Christmas 2026-12-25 orderable / 2027-12-25 not orderable, last in list | ✅ Pass |
| SPC-WIN-B-01, -02, -04, -05 | Christmas from−1, from, date, date+1 | 12-17, 12-18, 12-25, 12-26 | Message, null, null, message | ✅ Pass |
| SPC-WIN-B-07, -08, -09 | New Year's Eve from−1, from, date | 12-23, 12-24, 12-31 | Message, null, null | ✅ Pass |
| SPC-WIN-B-11, -12, -14 | Valentine's from−1, from; leap-year date+1 | 2027-02-06, 02-07, 2028-02-15 | Message, null, message | ✅ Pass |
| SPC-WIN-B-15, -16 | Mother's Day 2028 from−1, from | 05-06, 05-07 | "Mother's Day cakes are for 7 May to 14 May.", null | ✅ Pass |
| SPC-WIN-B-17, -18 | Mother's Day 2027 from, from−1 | 05-02, 05-01 | null, "… 2 May to 9 May." | ✅ Pass |
| SPC-WIN-B-19 | Father's Day 2026 from | 06-14 | null | ✅ Pass |
| SPC-WIN-B-21, -22 | Thanksgiving 2029 from, from−1 | 11-15, 11-14 | null, "… 15 November to 22 November." | ✅ Pass |
| SPC-API-B-03 | 90-day edge over HTTP | now 15 / 16 Nov | Valentine's orderable false / true | ✅ Pass |
| SPC-ORD-B-02 to -05 | Window edges over HTTP | Yule Log for 12-17, 12-18, 12-25, 12-26 | 400, 201, 201, 400 (Christmas message) | ✅ Pass |
| SPC-ORD-B-10 | Beyond 90 days | Mother's Day special for 2027-05-09 | 400 "Orders can be placed up to 90 days ahead." | ✅ Pass |
| SPC-ORD-B-11 | Two days before Christmas | now 23 Dec: 24 Dec / 25 Dec | 400 lead-time message / 201 | ✅ Pass |
| SPC-PG-B-09 | Window started inside lead time | now 21 Dec | "Order now for 23 December – 25 December" (SPC-BUG-03) | ✅ Pass (after fix) |
| SPC-PG-B-10 | Earliest day = window start | now 16 Dec | "Order now for 18 December – 25 December" | ✅ Pass |
| SPC-FORM-B-05 | Date in / out of the window | Prefilled 12-18, 12-17, 12-26 | Kept, moved to 12-25, moved to 12-25 | ✅ Pass |
| SPC-FORM-B-08 | Min is the earliest date | now 21 Dec | min 12-23, max 12-25, "(Christmas cakes: 23 December – 25 December)" | ✅ Pass |
| SPC-FORM-B-09 | Rolled out of the dropdown | now 24 Dec, `?cake=7` | Christmas specials not listed; not preselected | ✅ Pass |

The WIN rows above are grouped. Each listed ID is its own test, 17 boundary IDs in total.
| SPC-OPN-B-02 to -10, -13 to -16 | Opening day − 1 / opening day for each occasion | Valentine's (15/16 Nov 2026, incl. ordering for 14 Feb), Christmas (25/26 Sep), New Year's Eve (1/2 Oct), Mother's Day 2027 (7/8 Feb), Father's Day 2026 (22/23 Mar), Thanksgiving 2026 (27/28 Aug) | "<Occasion> orders open on <date − 90>." the day before; null on the opening day | ✅ Pass |
| SPC-OPN-B-25, -26 | Over HTTP, Valentine's | 15 Nov / 16 Nov 2026, Red Velvet Heart for 8 Feb | 400 / 201 | ✅ Pass |
| SPC-OPN-B-27 | Over HTTP, Christmas | 25 Sep / 26 Sep 2026, Plum cake for 20 Dec | 400 "Christmas orders open on 26 September." / 201 | ✅ Pass |
| SPC-OPN-B-28 | Over HTTP, nth-weekday occasion | 7 Feb / 8 Feb 2027, Rose & Pistachio for 5 May | 400 "Mother's Day orders open on 8 February." / 201 | ✅ Pass |

The OPN boundary rows are grouped too. There are 17 OPN boundary IDs.

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SPC-OCC-E-05 | Year rollover | new-year from 12-31 / 01-01; valentines from 12-31 / 01-01 | 2026-12-31 / 2027-12-31; 2027-02-14 both | ✅ Pass |
| SPC-OCC-E-06 | Next year's nth weekday differs | Mother's Day after 2027-05-09; Thanksgiving after 2028-11-23 | 2028-05-14; 2029-11-22 | ✅ Pass |
| SPC-OCC-E-07 | Leap day as start | 2028-02-29 | Valentine's 2029-02-14; Mother's Day 2028-05-14 | ✅ Pass |
| SPC-UP-E-04 | Leap day inside the 90 days | Mother's Day 2028 / 2027 | ordersOpen 2028-02-14 / 2027-02-08 | ✅ Pass |
| SPC-UP-E-06 | Year end | today 29, 30, 31 Dec | NYE this year / next year, Valentine's first | ✅ Pass |
| SPC-WIN-E-10 | 1 Jan after NYE | new-year, 2027-01-01 | "New Year's Eve cakes are for 24 December to 31 December." | ✅ Pass |
| SPC-WIN-E-20 | Day after Father's Day 2026 | 2026-06-22 | "Father's Day cakes are for 13 June to 20 June." (2027 window) | ✅ Pass |
| SPC-VAL-E-06 | Unknown occasion on a cake | `occasion: 'diwali'` | Not limited | ✅ Pass |
| SPC-API-E-04 | Hidden special | Hide Plum cake | Gone from `specials`; admin list has it with `available: false`, `occasion: 'christmas'` | ✅ Pass |
| SPC-API-E-06 | Edit a special | PUT with new name and `occasion: null` | Still a Christmas special with the new name | ✅ Pass |
| SPC-ORD-E-12 | After NYE | now 30 Dec, Sparkle cake for 1 Jan | 400 New Year's Eve message | ✅ Pass |
| SPC-ORD-E-13 | All errors at once | Special out of window + bad size + bad email | `email`, `neededOn` (Christmas message), `size` | ✅ Pass |
| SPC-ORD-E-14 | Unknown occasion in the DB | `occasion = 'diwali'`, 12 Dec | 201 | ✅ Pass |
| SPC-DB-E-06 | Name already used, exact | Old DB has a regular "Chocolate Yule Log" | Special skipped; owner's cake stays regular | ✅ Pass |
| SPC-DB-E-07 | Name already used, other case | Old DB has "chocolate yule log", "PUMPKIN SPICE CAKE" | Neither duplicated (SPC-BUG-02) | ✅ Pass (after fix) |
| SPC-DB-E-08 | Owner can still save that cake | PUT the owner's "chocolate yule log" | 200 (SPC-BUG-02) | ✅ Pass (after fix) |
| SPC-DB-E-09 | Old DB with an empty cakes table | Pre-occasion schema, no cakes | 6 starters then 9 specials (SPC-BUG-01) | ✅ Pass (after fix) |
| SPC-PG-E-04 | Occasion with all specials hidden | Hide the only New Year special | No New Year section | ✅ Pass |
| SPC-PG-E-05 | No specials at all | Hide all | "No special cakes right now. Check back soon!" | ✅ Pass |
| SPC-PG-E-07 | HTML in name/description | `<img src=x onerror=…>` | Shown as text; no IMG created; no innerHTML | ✅ Pass |
| SPC-PG-E-08 | Special with a photo | `image_url` set | IMG with alt and lazy loading | ✅ Pass |
| SPC-IDX-E-03 | Christmas specials hidden | – | Banner links `#new-year` | ✅ Pass |
| SPC-IDX-E-04 | Christmas rolled over | now 24 Dec | Banner links `#new-year` | ✅ Pass |
| SPC-IDX-E-06 | HTML in occasion name | `<b>X</b>` | Shown as text | ✅ Pass |
| SPC-FORM-E-10 | Old menu response | No `specials`/`occasions` | Regular cakes only, no crash | ✅ Pass |
| SPC-ADM-E-02 | Unknown occasion on the admin page | `occasion: 'diwali'` | Badge "Special" | ✅ Pass |
| SPC-OPN-E-11, -12 | Leap day inside the 90 days | Mother's Day 2028 (14 May): today 13 / 14 Feb 2028 | "Mother's Day orders open on 14 February." / null | ✅ Pass |
| SPC-OPN-E-18 | Called without `today` | Valentine's 8 Feb / 6 Feb | null / window message, as before | ✅ Pass |
| SPC-OPN-E-19 | Unknown occasion with today | `diwali` | null | ✅ Pass |

## 2. Execution
- **New file `test/specials.test.js`** (157 tests: 128 in the first round, plus 29 SPC-OPN tests for the SPC-OPEN-01 fix) covers everything above:
  - Unit tests on `src/occasions.js` and `validateOrder`.
  - HTTP tests on a real app with an in-memory database and a fixed clock.
  - Database upgrade tests on temp files built from the pre-occasion schema, plus a temp file where a trigger forces the upgrade to fail half-way.
  - The real page scripts (`specials.html`, `index.html`, the set-up part of `js/order.js`, `render()` in `admin-cakes.html`) run against a fake DOM. The fake DOM throws if `innerHTML` is used.
- **Existing tests updated.** Before this work the suite had 1056 tests: 999 passed, 56 failed, 1 todo. One test more than your 1055, probably from a test that loops over the public pages. I checked each failure:

  | File | Failing tests | Cause | Change |
  |---|---|---|---|
  | `test/admin-cakes.test.js` | 35 | Counted 6 seeded cakes (now 15); new cake id 7 (now 16); admin list without `occasion` | `SEEDED_CAKES = STARTER_CAKES.length + SPECIAL_CAKES.length`; admin list test now also checks `occasion` and `occasions` |
  | `test/app-edge.test.js` | 9 | Counted 6 seeded cakes | Same `SEEDED_CAKES` |
  | `test/db.test.js` | 2 | Expected only the 6 starter cakes | Now expects starters (occasion NULL), then the specials |
  | `test/recipes-photos.test.js` | 10 | REC-P-06 and MIG-P-03 counted only starters (intended change). MENU-* (7): the test's fake DOM had no `before()`, which the new banner uses. MIG-E-06: **real regression** (SPC-BUG-01) | Expectations updated; `before()` added to the fake DOM; MIG-E-06 now also expects the specials and guards SPC-BUG-01 |

  The menu page tests (MENU-*) failed because the test's fake DOM was missing a method. Nothing was wrong with the page.
- **Mutation check.** To make sure the new tests can catch real mistakes, I broke the code 12 ways, one at a time, and restored it byte for byte afterwards. Every break was caught; the number in brackets is how many tests failed:
  - window `>=` changed to `>` (9)
  - "on or after" changed to "after" (12)
  - wrong nth-week maths (31)
  - `<=` changed to `<` in the orderable check (2)
  - lead time ignored (5)
  - special-date check removed from orders (7)
  - `occasion IS NULL` removed from the menu query (9)
  - real clock used instead of the injected one (4)
  - window start no longer clamped in `order.js` (1)
  - non-orderable occasions listed in the dropdown (3)
  - date no longer moved into the window (4)
  - `orderable` check removed from the banner (1)

  For the SPC-OPEN-01 fix, I broke the code 3 more ways, and every break was caught:
  - `validateOrder` no longer passes `today` (5)
  - `>` changed to `>=` in the opening check (12)
  - opening date in the message off by one day (13)
- **Manual or browser checks.** I started the real server on a throwaway database in the scratchpad (port 3917), not the dev server or `data/`, then stopped it.
  - `/specials.html` returned 200.
  - `/api/menu` returned today 2026-12-08, 6 cakes, 9 specials, and Christmas, New Year's Eve and Valentine's as orderable.
- **Not run:** manual cases SP-01 to SP-17 in `TEST_CASES.md`, which cover the visual layout and real-browser date pickers. No browser was used in this cycle.

Test run output (last lines), final run after the SPC-OPEN-01 tests:
```
# tests 1213
# suites 132
# pass 1212
# fail 0
# cancelled 0
# skipped 0
# todo 1
# duration_ms 11659.2074
```

## 3. Bugs

### Fixed
| Bug ID | Found by case | What was wrong | Root cause | Fix (file) | Regression test |
|---|---|---|---|---|---|
| SPC-BUG-01 | MIG-E-06 (existing), SPC-DB-E-09 | A database made before this feature with an **empty** cakes table got only the 9 specials. The 6 starter cakes were never seeded, so the main menu was empty. | The upgrade inserted the specials first, so the "table is empty → seed" step afterwards saw 9 cakes and did nothing | `src/db.js`: the upgrade adds the column but inserts specials only if the table already has cakes; otherwise the normal seeding adds starters then specials | `test/specials.test.js` SPC-DB-E-09; `test/recipes-photos.test.js` MIG-E-06 |
| SPC-BUG-02 | SPC-DB-E-07, SPC-DB-E-08 | If the owner already had e.g. "chocolate yule log", the upgrade added a second "Chocolate Yule Log". Names must be unique ignoring case, so afterwards **neither** cake could be saved on `/admin/cakes` ("Another cake already has this name.") | The "skip existing name" check compared names exactly (`name = ?`) | `src/db.js`: compare `lower(trim(name)) = lower(?)` | SPC-DB-E-07, SPC-DB-E-08 |
| SPC-BUG-03 | SPC-PG-B-09 | Within the 2-day notice period, e.g. on 21 December, the page said "Order now for 18 December – 25 December", but the earliest date the order form and server allow is 23 December | `specials.html` showed `from` (occasion date − 7) without clamping it to today + 2, unlike `order.js` | `public/specials.html`: the window shown starts at max(`from`, today + `minLeadDays`) | SPC-PG-B-09 (and SPC-PG-B-10 for the unclamped case) |

### Open (not fixed)
None.

### Resolved after the first report
| Bug ID | Found by case | What was wrong | Fix (file, by the coordinator) | Regression tests |
|---|---|---|---|---|
| SPC-OPEN-01 | Exploratory, then SPC-OPN-N-24 | On 10 Nov 2026 the page showed Valentine's specials as "Coming soon" (14 Feb was 96 days away). But the server accepted "Red Velvet Heart" for 8 Feb 2027, because that date was inside both the 90-day limit and the 7-day window. | `src/occasions.js`: `specialDateError(key, neededOn, today)` also returns "<Occasion> orders open on <date − 90>." when the occasion date is later than today + 90. If the date is outside the 7-day window, that message still wins. `src/orders.js`: `validateOrder` passes `today`. | SPC-OPN-* (29 cases). SPC-OPN-P-20 checks that the server and the pages switch on the same day for every occasion, 2026–2030. |

## 4. Notes and risks
- **The order form hint can name the same day twice.** If only the occasion day is left, e.g. on 23 December, the hint reads "(Christmas cakes: 25 December – 25 December)". The page now shows "Order now for 25 December – 25 December". This is correct but reads oddly. It's a small wording choice for later.
- **Name matching in the upgrade ignores capitals only for A–Z.** SQLite's `lower()` changes only A–Z. All 9 special names are ASCII, so this is enough. It would not match an owner's name that differs only by accented capitals or hidden characters. The app's full `foldName` lives in `src/app.js`.
- **The owner can't change a cake's occasion.** The admin page can't make a cake special or move it between occasions; `POST` and `PUT` ignore `occasion` (tested). The only ways are seeding or editing the database by hand. Specials have no photos yet; the occasion emoji is the placeholder.
- **The real-server check used today's date.** Every automated test uses a fixed clock. The run on port 3917 depended on today, which was 2026-12-08.
- **Testing order.js.** The tests run only the set-up block of `order.js`, from `const money` to `const addressField`. If that code moves outside those markers, the test fails with "set-up block not found" rather than silently passing.
- **Docs.** CLAUDE.md (which you are updating) should mention:
  - the new `/specials.html` page
  - `cakes` versus `specials` in `/api/menu`
  - the 7-day rule for special cakes
  - the 15 seeded cakes
- **Manual cases.** SP-01 to SP-17 were added to `TEST_CASES.md`, and the G-03 count there was updated to 1213 tests.
- **Docs.** CLAUDE.md should also say that special cakes can only be ordered once the occasion is within 90 days (the "orders open on …" message).
