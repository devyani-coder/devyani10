# Test report: Customer reviews, FAQs, policy pages and the 13-page footer

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | Uncommitted change: `src/reviews.js` (`validateReview`), the `reviews` table in `src/db.js`, `POST/GET /api/reviews`, `reviews` in `GET /api/shop`, `/admin/reviews` + `GET /api/admin/reviews` + `PATCH /api/admin/reviews/:id` in `src/app.js`, `public/reviews.html`, `views/admin-reviews.html`, the Reviews link in the admin nav, the "Leave a review" button on `public/track.html`, the review summary in `public/js/footer.js`, `public/faq.html`, `privacy.html`, `terms.html`, `refunds.html`, and the footer on all 13 customer pages (7 Quick Navigation links, 3 Legal links) |
| **Test command** | `node --test` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 2080 tests: 2078 passed, 0 failed, 0 skipped, 2 todo (open bugs ACC-BUG-03, older, and REV-BUG-01, new) |

## Summary
We tested the new reviews feature end to end (the rules for a review, saving it, the owner approving or hiding it, what the public sees, the star average, the footer summary and the "Leave a review" button on the track page), the FAQ page, the three policy pages and the new footer links on all 13 customer pages. 225 new automated tests were added; all pass except one that is kept as a "todo" for an open bug. Before the new tests were added, 59 existing tests failed; we checked every one, and each failed only because of the five new pages, the new footer links, the new Reviews admin link or the new `reviews` field in `/api/shop`, so those tests were updated (no real regression). **Three bugs were found and fixed**: the owner's reviews page got stuck with no message if the connection dropped while changing a status, the privacy page wrongly said the order page never shows the address, and the terms and FAQ described the special-cake window as "the week before" when the day itself is also allowed. **One small bug is left open** for a decision (a name or review made only of invisible characters is accepted). We also broke the code on purpose in 15 ways; the tests caught all 15 (one only after we strengthened a test).

## 1. Test cases

| Category | Automated tests (new) | Passed | Failed | Todo (open bug) | Not run |
|---|---|---|---|---|---|
| Positive | 67 | 67 | 0 | 0 | 0 |
| Negative | 106 | 106 | 0 | 0 | 0 |
| Boundary | 23 | 23 | 0 | 0 | 0 |
| Edge | 29 | 28 | 0 | 1 (REV-V-E-06 → REV-BUG-01) | 0 |
| **Total** | **225** | **224** | **0** | **1** | **0** |
| Existing tests updated for the new pages/links | 59 that failed before (see section 2) | 59 | 0 | – | – |
| Mutation checks (code broken on purpose) | 15 | 15 caught | 0 missed | – | – |
| Manual cases added to `TEST_CASES.md` | 17 (R-01 to R-17) | – | – | – | 17 by me (see section 2) |

ID parts: `REV-V` = `validateReview`, `REV-API` = `POST /api/reviews`, `REV-PUB` = public list and summary, `REV-ADM` = owner's page and API, `REV-DB` = table, `REV-UI` = `reviews.html`, `REV-AUI` = `admin-reviews.html`, `TRK-REV` = track page button, `FTR-REV` = footer summary, `FTR-M-P-09` = Legal column, `FAQ` = FAQ page, `POL` = policy pages. "×N" means the case runs N times with different inputs. Expected results come from the change description and `CLAUDE.md`, not from the code.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| REV-V-P-01 | Valid review | Ref, name, rating "4", comment with spaces around | `{ review: { ref, name, rating: 4, comment } }`, all trimmed | ✅ Pass |
| REV-V-P-02 | Every rating (×5) | 1–5 as number and as string | Accepted as that number | ✅ Pass |
| REV-V-P-03 | Ref inside text (×5) | Confirmation link, track link with #hash, sentence, upper case, upper-case link | Bare lower-case UUID | ✅ Pass |
| REV-API-P-01 | Review a completed order | POST valid JSON | 201 `{ok:true}`; one row, `pending`, trimmed, rating stored as integer | ✅ Pass |
| REV-API-P-02 | Whole link in capitals | Upper-case confirmation link as ref | 201, linked to the right order | ✅ Pass |
| REV-API-P-03 | Statuses pinned | `ORDER_STATUSES` | Exactly new, confirmed, ready, completed, cancelled (only completed allows a review) | ✅ Pass |
| REV-PUB-P-01 | Only approved shown | 3 approved (1 then hidden) + 1 pending | 2 listed, newest first; count 2; average 4.5 | ✅ Pass |
| REV-PUB-P-02 | Public fields | GET /api/reviews | Each review exactly name, rating, comment, created_at, cake_name | ✅ Pass |
| REV-PUB-P-03 | Shop summary | 3 approved, 1 hidden | `/api/shop.reviews` = `{count: 2, average: 4.5}` | ✅ Pass |
| REV-ADM-P-01 | Admin list order and fields | 2 pending (oldest and newest), approved, hidden | Pending first (newest first), then the rest newest first; ref, customer_name, cake_name, status | ✅ Pass (strengthened, see 4) |
| REV-ADM-P-02 | Admin list extras | GET with login | statuses, locale, `Cache-Control: no-store`; no email/phone/notes/address | ✅ Pass |
| REV-ADM-P-03 | Every status (×3) | PATCH pending / approved / hidden | 200 `{ok:true}`, saved | ✅ Pass |
| REV-ADM-P-04 | Admin page | GET /admin/reviews with password | 200, the file from `views/`, anti-framing headers | ✅ Pass |
| REV-DB-P-01 | New database | `openDb(':memory:')` | `reviews` with id, order_id, name, rating, comment, status, created_at | ✅ Pass |
| REV-DB-P-02 | Old database | Temp file DB without `reviews`, reopen | Table added, orders kept, default status pending | ✅ Pass |
| REV-UI-P-01 | Review form markup | Read page | 4 fields in order, radios 5…1, hidden error/thanks, `#write`, `novalidate` | ✅ Pass |
| REV-UI-P-02 | List and summary | 2 reviews, avg 4.5 | "★ 4.5 out of 5 from 2 reviews"; "★★★★★"/"★★★★☆", aria-labels, comment, "Asha K. · Red Velvet · December 2026" | ✅ Pass |
| REV-UI-P-03 | maxLength | Load page | Name input 60, comment 600 (via `elements.namedItem`, not `form.name`) | ✅ Pass |
| REV-UI-P-04 | ?ref= prefill | `?ref=<uuid>` | Reference box filled | ✅ Pass |
| REV-UI-P-05 | Send | Fill form, submit | POST JSON with ref, name, rating, comment; thanks shown; form reset; button enabled | ✅ Pass |
| REV-AUI-P-01 | Admin rows | 2 reviews | Name + comment, stars, "Red Velvet by …", "8 Dec 2026", select with "Waiting for approval / Approved (shown) / Hidden", current one selected; "2 reviews, 1 waiting for approval" | ✅ Pass |
| REV-AUI-P-02 | Change status | Select "approved" | PATCH `/api/admin/reviews/1` JSON `{status}`, list reloaded, no alert | ✅ Pass |
| TRK-REV-P-00 | Button markup | Read track.html | Hidden `#review-cta` with link to `/reviews.html`, inside the result panel after the details | ✅ Pass |
| TRK-REV-P-01 | Completed order (×2) | Pickup and delivery | Button shown, href `/reviews.html?ref=<ref>#write` | ✅ Pass |
| FTR-REV-P-01 | Footer summary (×5) | count/average 1/5, 1/1, 2/4.5, 3/4.3, 1234/4.7 | One link to /reviews.html: "★ 5.0 from 1 review", "★ 1.0 from 1 review", "★ 4.5 from 2 reviews", … | ✅ Pass |
| FTR-M-P-09 | Legal column (×13) | Parse footer | Privacy policy, Terms of use, Refunds & cancellations, then the copyright | ✅ Pass |
| FAQ-P-01 | 11 questions | Read page | 11 `<details class="faq">`, unique questions ending in "?" | ✅ Pass |
| FAQ-P-02 | Numbers from the real API | Real `/api/menu` | 2, 90, '6" (serves 8), 8" (serves 12) (+₹300), 10" (serves 20) (+₹600).', ₹100, 40 | ✅ Pass |
| FAQ-P-03 | Numbers follow settings | Fake menu with other values | 3, 60, '6" (serves 8).', ₹150.50, 25 | ✅ Pass |
| POL-P-01 | Page basics (×3) | Each policy page | One h1, "Last updated 8 December 2026", contact link, links to real pages | ✅ Pass |
| POL-P-02 | Terms facts | Compare with config | `MIN_LEAD_DAYS` notice, `MAX_LEAD_DAYS` ahead, ₹100 delivery, pay on pickup/delivery | ✅ Pass |
| POL-P-03 | Specials window | Compare with `SPECIAL_WINDOW_DAYS` | "the 7 days before their occasion or the day itself" | ✅ Pass (after fix, BUG POL-BUG-02) |
| POL-P-04 | Cookie text | Privacy vs `LOGIN_DAYS`, app.js | One cookie, 30 days, removed on log out; app sets exactly one cookie | ✅ Pass |
| POL-P-05 | Cookie behaviour | Real app | Guests get no Set-Cookie on 5 paths; sign-up sets only `cake_session` with Max-Age 30 days; log out expires it | ✅ Pass |
| POL-P-06 | What pages show | Privacy vs confirmation/track scripts | No email/phone anywhere; order page shows name and address, track page doesn't | ✅ Pass (after fix, POL-BUG-01) |
| POL-P-07 | Review privacy | Privacy vs review API | "name, rating, comment, cake and the month it was written" | ✅ Pass (after fix) |
| POL-P-08 | What we collect | Privacy vs forms | Order fields, name + username, review name/rating/comment; password stored only scrambled | ✅ Pass |
| POL-P-09 | Refunds | Text vs app | Nothing charged in advance; no payment code in app.js | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| REV-V-N-01 | Empty form | `{}` | All four errors at once, exact messages | ✅ Pass |
| REV-V-N-02 | Not an object (×6) | null, undefined, string, number, [], [review] | Four errors, no exception | ✅ Pass |
| REV-V-N-03 | Bad ref (×9) | "", spaces, "hello", 1 char short, no dashes, number, null, array, object | Only "Please enter the order reference…" | ✅ Pass |
| REV-V-N-04 | Bad name (×6) | "", spaces, tabs, null, number, array | Only "Please enter the name…" | ✅ Pass |
| REV-V-N-05 | Bad rating (×23) | 0, 6, −1, 4.5, "0", "6", "5.0", "4.5", "", " ", "+5", "-1", "five", "５", true, false, null, undefined, [5], ["5"], {v:5}, MAX_SAFE_INTEGER, 20-digit string | Only "Please choose a rating from 1 to 5 stars." | ✅ Pass |
| REV-API-N-01 | Order not completed (×4) | new, confirmed, ready, cancelled | 400 "You can review this order once it has been picked up or delivered."; nothing saved | ✅ Pass |
| REV-API-N-02 | Unknown ref | Valid UUID with no order | 400 "We couldn't find an order…" | ✅ Pass |
| REV-API-N-03 | All fields bad | Bad ref, name, rating, comment | 400 with all four errors | ✅ Pass |
| REV-API-N-04 | Lookup waits for valid input | Unknown ref + empty name | Only the name error | ✅ Pass |
| REV-API-N-05 | Second review | Same order twice | 400 "This order has already been reviewed. Thank you!"; first unchanged | ✅ Pass |
| REV-API-N-06 | Duplicate after moderation | Approve, then hide, resubmit | "already reviewed" each time | ✅ Pass |
| REV-API-N-07 | Not JSON (×4) | text/plain, form post, multipart, no type | 415 `{error:"Send JSON."}`, nothing saved | ✅ Pass |
| REV-API-N-08 | Broken JSON | `{"ref": ` | 400 `{error:"Bad request."}` | ✅ Pass |
| REV-API-N-09 | Other methods | PUT, PATCH, DELETE /api/reviews | 404 JSON | ✅ Pass |
| REV-PUB-N-01 | No private data | /api/reviews and /api/shop text | No ref (any case), customer name, email, phone, notes, address, status, ids, "customer" | ✅ Pass |
| REV-ADM-N-01 | No/wrong login (×3) | none, wrong password, Bearer | 401 + `WWW-Authenticate` on page, list and PATCH; status unchanged | ✅ Pass |
| REV-ADM-N-02 | No ADMIN_PASSWORD | Page and API | 503 | ✅ Pass |
| REV-ADM-N-03 | Bypass paths | /admin-reviews.html, /views/admin-reviews.html, /admin/reviews.html, /admin-reviews, /js/../views/… | 404, page not leaked | ✅ Pass |
| REV-ADM-N-04 | PATCH not JSON (×3) | text/plain, form post, no type | 415, unchanged | ✅ Pass |
| REV-ADM-N-05 | Bad PATCH (×10) | ids abc, 1.5; statuses deleted, Approved, "", missing, [..]; ids 999, 0, −1 | 400 "Invalid review id." / "Invalid status." or 404 "Review not found."; unchanged | ✅ Pass |
| REV-DB-N-01 | Table rules | Ratings 0 and 6, status "deleted", unknown order, second review | CHECK, FOREIGN KEY and UNIQUE errors | ✅ Pass |
| REV-UI-N-01 | List fails (×2) | 500, network error | "Sorry, reviews could not be loaded…"; form still sends | ✅ Pass |
| REV-UI-N-02 | Field errors | 400 with 3 errors, no rating chosen | Each message under its field, "Please check the highlighted fields.", no rating key sent, typed text kept | ✅ Pass |
| REV-UI-N-03 | Send fails (×3) | 415, 500 non-JSON, network | "Sorry, something went wrong…"; text kept; button enabled | ✅ Pass |
| REV-AUI-N-01 | Admin list fails | 401 | "Sorry, the reviews could not be loaded…" | ✅ Pass |
| REV-AUI-N-02 | PATCH refused | 400 | One alert; list reloaded with the saved status | ✅ Pass |
| REV-AUI-N-03 | PATCH network failure | fetch throws | Alert; select enabled with the saved status; no unhandled rejection | ✅ Pass (after fix, REV-BUG-02) |
| TRK-REV-N-01 | Not completed (×5) | new, confirmed, ready, cancelled, unknown "baking" | No review button | ✅ Pass |
| FTR-REV-N-01 | /api/shop fails (×2) | 500, network | Plain "Read customer reviews" link stays | ✅ Pass |
| FAQ-N-01 | Menu fails (×4) | 500, network, HTML, JSON without sizes | Every number "…" | ✅ Pass |
| POL-N-01 | No contact details (×3) | Each policy page | No @, 5+ digit numbers, +country codes, URLs, mailto/tel links | ✅ Pass |
| POL-N-02 | Scripts (×3) | Each policy page | Only account.js, nav.js, footer.js; no innerHTML | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| REV-V-B-01 | Name 59 / 60 / 61 | Repeated "a" | 59 and 60 ok; 61 "Name can be at most 60 characters." | ✅ Pass |
| REV-V-B-02 | Name 60 + spaces | 3 spaces each side | Accepted, trimmed | ✅ Pass |
| REV-V-B-03 | Comment 9 / 10 / 600 / 601 | Repeated "x" | 9 "at least 10"; 10 and 600 ok; 601 "at most 600" | ✅ Pass |
| REV-V-B-04 | Spaces don't count | 9 chars + spaces; 50 spaces | "at least 10" | ✅ Pass |
| REV-API-B-01 | Max lengths saved | Name 60, comment 600 | 201, stored in full | ✅ Pass |
| REV-API-B-02 | Body over 10 kB | 20,000-char comment | 413, nothing saved | ✅ Pass |
| REV-PUB-B-01 | No reviews | Empty DB | `{reviews:[], count:0, average:null, limits, locale}` | ✅ Pass |
| REV-PUB-B-02 | Average rounding (×9) | 5; 1; 4,5; 4,4,5; 4,5,5; 4,4,4,5; 4,5,5,5; 1,2; 1,5,5,5,5,5 | 5, 1, 4.5, 4.3, 4.7, 4.3 (4.25 rounds up), 4.8, 1.5, 4.3 | ✅ Pass |
| REV-UI-B-01 | One review | count 1, avg 5 | "★ 5.0 out of 5 from 1 review" | ✅ Pass |
| REV-UI-B-02 | Rating 1 | rating 1 | "★☆☆☆☆" | ✅ Pass |
| REV-UI-B-03 | No reviews | count 0 | "No reviews yet. Be the first…", empty list | ✅ Pass |
| REV-AUI-B-01 | Singular / empty | 1 review; none | "1 review, 0 waiting for approval"; "No reviews yet…", table hidden | ✅ Pass |
| FTR-REV-B-01 | No summary (×3) | count 0, no `reviews` key, null | "Read customer reviews" stays | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| REV-V-E-01 | Two refs | Two UUIDs | First one | ✅ Pass |
| REV-V-E-02 | Digit forms | "  5 ", "05" | 5 (digits-only string) | ✅ Pass |
| REV-V-E-03 | Unicode/HTML | Devanagari, emoji, `<b>`, `<script>`, new line | Kept exactly | ✅ Pass |
| REV-V-E-04 | Extra fields | status, id, order_id | Not passed through | ✅ Pass |
| REV-V-E-05 | Constants | REVIEW_LIMITS, REVIEW_STATUSES | 60/10/600; pending, approved, hidden | ✅ Pass |
| REV-V-E-06 | Invisible-only text | Name of 3 × U+200B; comment of 20 × U+200B | Rejected as empty / too short | ⚠ Todo – open bug REV-BUG-01 |
| REV-API-E-01 | Double submit | 5 identical POSTs at once | Exactly one 201, four "already reviewed", one row | ✅ Pass |
| REV-API-E-02 | Race past the pre-check | Pre-check forced to say "not reviewed" | UNIQUE index → 400 "already reviewed", not 500; one row | ✅ Pass |
| REV-API-E-03 | Self-approval | Body with status "approved", id, another order_id | Saved as pending on the ref's order; not public | ✅ Pass |
| REV-API-E-04 | Unicode/HTML round trip | Devanagari, emoji, `<img onerror>`, `<script>` | Returned exactly | ✅ Pass |
| REV-API-E-05 | Headers | GET and POST /api/reviews | X-Frame-Options DENY, CSP frame-ancestors 'none', no CORS | ✅ Pass |
| REV-PUB-E-01 | Hidden / renamed cake | Hide, then rename Red Velvet | Name still shown; then the new name | ✅ Pass |
| REV-PUB-E-02 | Approve → hide → approve | One review | Shown, gone, back | ✅ Pass |
| REV-PUB-E-03 | Order moved back | Completed → ready after approval | Review still shown | ✅ Pass |
| REV-UI-E-01 | Second try | Two failing sends | Old errors removed, one message per field | ✅ Pass |
| REV-UI-E-02 | HTML in reviews | `<img onerror>` in name/comment/cake | Shown as text; no innerHTML in page | ✅ Pass |
| REV-UI-E-03 | End to end | Real app: track link in ?ref=, send, approve, reload | Thanks; then "★ 5.0 out of 5 from 1 review" and the comment | ✅ Pass |
| REV-AUI-E-01 | HTML in admin | `<img onerror>` everywhere | Text only; no innerHTML | ✅ Pass |
| REV-AUI-E-02 | Admin markup | Read page | noindex; the only change request sends JSON | ✅ Pass |
| TRK-REV-E-01 | Completed then ready | Two lookups | Button shown, then hidden | ✅ Pass |
| TRK-REV-E-02 | Odd ref from API | `<ref>&x=1#y` | URL-encoded in the link | ✅ Pass |
| TRK-REV-E-03 | Opened with ?ref= | Completed order | Button shows on load | ✅ Pass |
| FTR-REV-E-01 | Only the reviews line | Footer with just `#footer-reviews` | Still fetches /api/shop and fills it | ✅ Pass |
| FTR-REV-E-02 | End to end | Real app: 2 approved, 1 pending, 1 hidden | "★ 4.5 from 2 reviews" | ✅ Pass |
| FTR-REV-E-03 | No innerHTML | footer.js | None | ✅ Pass |
| FAQ-E-01 | FAQ facts | Text | Pay on pickup/delivery, guest orders, review after completion, specials "7 days before … or the day itself" | ✅ Pass (after fix, POL-BUG-02) |
| FAQ-E-02 | FAQ links | Links in answers | Real same-site pages; `/reviews.html#write` and its anchor exist | ✅ Pass |
| FAQ-E-03 | FAQ script | Read | Only `textContent`, no innerHTML | ✅ Pass |
| POL-E-01 | Served | 3 policy pages, FAQ, reviews | 200, the file, anti-framing headers | ✅ Pass |

Guards for all 13 pages come from the existing per-page tests, which now include the 5 new pages: shared header with no `aria-current` on the new pages (HDR-P-*, HDR-G-01/02, HDR-E-02), `account.js`/`nav.js`/`footer.js` each loaded once (HDR-P-10, FTR-M-P-08, FTR-M-E-02), identical footer (FTR-M-E-01), no innerHTML in any inline script (HDR-SEC-02), every footer link served with the anti-framing headers (FTR-SRV-P-01).

## 2. Execution
- **Automated tests, new files:** `test/reviews.test.js` (REV-*, 160 tests: validation, API, admin API, table, and both pages in a fake DOM running the real page scripts), `test/info-pages.test.js` (FAQ-*, POL-*, 28 tests).
- **Automated tests, added to existing files:** `test/track.test.js` (TRK-REV-*, 11 tests), `test/footer.test.js` (FTR-REV-*, 13 tests; FTR-M-P-09, 13 tests).
- **Existing tests updated (59 failed before; each checked to be only the new pages/links):**
  - `test/footer.test.js`: PAGES 8 → 13; Quick Navigation now 7 links and the header menu must equal it minus Reviews/FAQs (FTR-M-P-04); column 4 now has the `#footer-reviews` link (FTR-M-P-06); the forbidden-words list no longer forbids FAQ/privacy/terms/refund/review, and every footer link must open an existing page (FTR-M-N-05).
  - `test/nav.test.js`: the 5 new pages added to PAGES with no current link (HDR-G-01 and all per-page header tests).
  - `test/track.test.js`: the fake DOM now has `#review-cta` and `#review-link` (the 29 TRK failures were the script stopping at the missing element).
  - `test/admin-customers.test.js`: admin nav now Orders / Cakes / Customers / Reviews, also checked on `admin-reviews.html` (CUS-NAV-P-01/02).
  - `test/about-contact.test.js`: `/api/shop` keys now include `reviews`, checked to be `{count: 0, average: null}` (SHOP-P-01).
- **Mutation checks:** 15 deliberate breakages, each applied to a backup-and-restore copy and the relevant test file re-run: approved filter loosened (2 failures), completed check weakened (3), rating max 6 (2), ref not lowercased (3), ref added to public list (2), footer plural always "reviews" (2), `#write` dropped from track link (3), UNIQUE catch disabled (1), comment minimum off by one (1), average not rounded (5), "pending first" dropped (0 at first → test strengthened → 1), form not reset after send (1), FAQ fallback "…" dropped (4), `requireAdmin` removed from /admin/reviews (4), name maximum off by one (1). All files were restored byte for byte (checked with `cmp`).
- **Manual or browser checks:** 17 manual cases R-01 to R-17 added to `TEST_CASES.md` (plus F-01/F-15 and the footer intro updated to 13 pages and the Reviews admin page). I did not run them in a browser: the only running server uses your local database, which I must not change. You reported checking R-01, R-03, R-08, R-10, R-14, R-15 and R-16 at 1024 and 375 px before this cycle; R-11 (admin page offline) covers the bug fixed here and is worth a quick look.
- **Not run:** none of the automated cases.

Test run output (last lines):
```
ℹ tests 2080
ℹ suites 189
ℹ pass 2078
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 2
ℹ duration_ms 7663.7854
⚠ ACC-V-E-04 password length counts characters, not UTF-16 units (3.4541ms) # ACC-BUG-03 open: emoji count as 2
⚠ REV-V-E-06 a name or comment made only of invisible characters is rejected (2.6078ms) # REV-BUG-01 open: invisible-only text passes
```
Before this cycle the suite was 1719 tests, 1659 pass, 59 fail, 1 todo; after updating only the existing tests for the new pages and links it was 1868 tests, 1867 pass, 0 fail, 1 todo.

## 3. Bugs

### Fixed
| Bug ID | Found by case | What was wrong | Root cause | Fix (file) | Regression test |
|---|---|---|---|---|---|
| REV-BUG-02 | REV-AUI-N-03 | On the owner's reviews page, if the connection dropped while changing a status, nothing was shown, the select stayed greyed out and the error was thrown away (unhandled promise rejection). | The `fetch` in the change handler had no `.catch`, unlike `views/admin.html`. | `views/admin-reviews.html`: `.catch(() => null)`, re-enable the select, on failure put back the saved status and show the alert (same pattern as the orders page). | `test/reviews.test.js` REV-AUI-N-03 |
| POL-BUG-01 | POL-P-06, POL-P-07 | Privacy page said "Your order page and the track page never show your email, phone or address", but the confirmation (order) page shows the name and, for delivery, the address. It also said reviews show "only the name, rating, comment and cake", but the month is shown too. | Text didn't match `public/confirmation.html` and `public/reviews.html`. | `public/privacy.html`: "…never show your email or phone number. The order page shows your name and delivery address, so keep its link to yourself; the track page doesn't. Published reviews show only the name you chose, the rating, the comment, the cake and the month it was written." | `test/info-pages.test.js` POL-P-06, POL-P-07 |
| POL-BUG-02 | POL-P-03, FAQ-E-01 | Terms and FAQ said specials can be ordered "for the week before" the occasion; the server (`SPECIAL_WINDOW_DAYS`, `specialDateError`) also accepts the day itself. | Text didn't match the rule. | `public/terms.html`, `public/faq.html`: "for the 7 days before their/the occasion or the day itself". | `test/info-pages.test.js` POL-P-03, FAQ-E-01 |

### Open (not fixed)
| Bug ID | Found by case | What is wrong | Why not fixed | Suggested fix |
|---|---|---|---|---|
| REV-BUG-01 | REV-V-E-06 (todo) | A review name or comment made only of invisible characters (e.g. zero-width spaces) passes, so a review can show a blank name. Low risk: the owner approves every review first. | Product decision: should reviews follow the cake-name rule in `CLAUDE.md` (invisible characters removed, direction marks/joiners ignored for the empty check)? | In `validateReview`, check emptiness/length on `withoutIgnorable(...)` from `src/cakes.js`; then remove the `todo` from REV-V-E-06. |

## 4. Notes and risks
- **Our own test mistakes, corrected:** the fake-page helper first used the faked `fetch` for setup calls (REV-UI-E-03); two markup checks also read text inside the script (REV-UI-P-01, REV-UI-P-03); `/admin/reviews/` (trailing slash, with login) is the same admin page, not a bypass, so it was dropped from REV-ADM-N-03; a footer case expecting a string `count` to be ignored was removed (the server always sends a number). REV-ADM-P-01 first had the pending review as the newest, so it couldn't tell "pending first" from "newest first"; it now has an older pending review too.
- **Counting characters:** limits count UTF-16 units (an emoji counts as 2), the same as the browser's `maxLength`, so the form and server agree. This matches the older open ACC-BUG-03 for passwords.
- **Concurrency:** `node:sqlite` is synchronous, so two requests can't really interleave inside the handler; REV-API-E-02 forces the "race" path to prove the UNIQUE index still gives the friendly message.
- **Wording left as is:** `public/specials.html` (not part of this change) still says specials are "baked for the week before its occasion"; consider the same "or the day itself" wording there. The "not completed" message is also shown for cancelled orders ("…once it has been picked up or delivered"), which is accurate but may never become true for that order.
- **Policy pages are drafts** for the owner; the tests only pin facts that come from the code (notice, days ahead, delivery fee, cookie, payment, specials window, what pages and reviews show).
- **Admin PATCH ids** are parsed with `Number()`, so `/api/admin/reviews/0x1` means review 1 (same as the orders route). Owner-only, harmless; noted only.

## Update: REV-BUG-01 fixed

`validateReview` now cleans the name and comment the same way as cake names (`cleanText`/`isBlankText`, exported from `src/cakes.js`): always-invisible characters are removed, and direction marks/joiners are ignored when checking for a blank name or a too-short comment. REV-V-E-06 is no longer a todo. The specials page intro now says "the 7 days before its occasion or the day itself", matching the terms and FAQ. Full suite: 2080 tests, 2079 pass, 0 fail, 1 todo (ACC-BUG-03). No bugs from this change are left open.
