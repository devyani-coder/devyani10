# Test report: Site footer on every customer page

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | Uncommitted front-end change: a five-column `<footer class="site-footer">` on the 8 customer pages (`index`, `specials`, `track`, `order`, `confirmation`, `login`, `about`, `contact`), the new `public/js/footer.js` (fills contact rows, social links and the year from `GET /api/shop`), the old `<footer id="footer">` on index and specials turned into `<p class="lead-note" id="footer">`, and the footer CSS at the end of `public/styles.css` (incl. `body` as a flex column) |
| **Test command** | `node --test` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 1708 tests: 1707 passed, 0 failed, 0 skipped, 1 todo (older open bug ACC-BUG-03) |

> **Update 2026-12-08:** the footer is now on 13 pages with 7 Quick Navigation links, a reviews line in column 4 and three Legal links; FTR-M-P-04, FTR-M-P-06, FTR-M-N-05 and FTR-M-E-02 were updated and FTR-M-P-09 and FTR-REV-* added. See `2026-12-08-reviews-faq-policies.md`.

## Summary
We tested the new footer on all eight customer pages: the headings, links, badges and copyright line in each page, the script that fills in contact details and social links, what happens when there are no details or the server can't be reached, that every footer link is served with the anti-framing headers, the lead-time note that used to be the old footer, and the footer styles (phone layout, colour contrast, footer at the bottom of short pages). 48 test cases, run as 168 automated tests, all pass. We also broke the code on purpose in 15 different ways (wrong row order, missing `rel`, fixed year, missing link on one page, low-contrast colour and so on); the tests caught every one. **No bugs were found in the change**, so no production code was changed. Two of our own first-draft tests were wrong and were corrected (section 3). Visual and screen-reader checks are listed as manual cases F-01 to F-16 in `TEST_CASES.md`.

## 1. Test cases

| Category | Cases (IDs) | Automated tests | Passed | Failed | Not run |
|---|---|---|---|---|---|
| Positive | 20 | 88 | 88 | 0 | 0 |
| Negative | 10 | 56 | 56 | 0 | 0 |
| Boundary | 5 | 10 | 10 | 0 | 0 |
| Edge | 13 | 14 | 14 | 0 | 0 |
| **Total** | **48** | **168** | **168** | **0** | **0** |
| Mutation checks (code broken on purpose) | 15 | – | 15 caught | 0 missed | – |
| Manual cases added to `TEST_CASES.md` | 16 (F-01 to F-16) | – | – | – | 16 (see section 2) |

ID parts: `FTR-M` = footer markup in the pages, `FTR-JS` = `footer.js`, `FTR-SRV` = served by the app, `FTR-LEAD` = lead-time note, `FTR-CSS` = styles. "×8" means the case runs once per page. Expected results come from the change description, not from the code.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| FTR-M-P-01 | One footer, in the right place (×8) | Read page | Exactly one `<footer>`, the site footer, after `</main>`, before the first `<script>` | ✅ Pass |
| FTR-M-P-02 | Columns and headings (×8) | Parse footer | 5 columns: section, nav, section, section, section, each `.footer-col` with `aria-labelledby` = its own first-child `h2.footer-heading`; texts exactly "Hours, Location & Contact", "Quick Navigation", "Newsletter & Socials", "Trust & Ingredient Badges", "Legal & Copyright" | ✅ Pass |
| FTR-M-P-03 | Column 1 (×8) | Parse footer | Empty `ul#footer-contact.footer-list`, then "Order a cake" → `/`, "Contact us" → `/contact.html` | ✅ Pass |
| FTR-M-P-04 | Quick Navigation (×8) | Parse footer and header | Our cakes `/`, Special occasions `/specials.html`, Track my order `/track.html`, About us `/about.html`, Contact us `/contact.html`, each in an `<li>`, identical to that page's header menu, no `aria-current` | ✅ Pass |
| FTR-M-P-05 | Column 3 (×8) | Parse footer | Heading and an empty `ul#footer-socials`, nothing else | ✅ Pass |
| FTR-M-P-06 | Badges (×8) | Parse footer | Exactly "🧁 Baked fresh to order", "💵 Pay on pickup or delivery"; no links | ✅ Pass |
| FTR-M-P-07 | Copyright (×8) | Parse footer | "© 2026 Cake Shop. All rights reserved." with `span#footer-year` holding 4 digits | ✅ Pass |
| FTR-M-P-08 | Script tag (×8) | Read page | `<script type="module" src="/js/footer.js">` once, after nav.js, last script | ✅ Pass |
| FTR-JS-P-01 | Contact rows | All 6 sample details, real `/api/shop` | 4 `<li>`: hours, address, phone, email; classes `footer-item <key>`; labels "Opening hours: ", "Visit us: ", "Phone: ", "Email: "; hours/address as `<span>`; phone `tel:+910000011111`, email `mailto:…`, both with no target/rel; one request to `/api/shop` | ✅ Pass |
| FTR-JS-P-02 | Social rows | All 6 sample details | Instagram then WhatsApp, `<a>` with `target="_blank" rel="noopener noreferrer"`, exact hrefs; no coming-soon line | ✅ Pass |
| FTR-JS-P-03 | Year | Clock set to 15 Jun 2031 | `#footer-year` = "2031" | ✅ Pass |
| FTR-JS-P-04 | Every page's footer | Run footer.js on each of the 8 real footers | 4 contact rows, 2 social rows, year set, on every page | ✅ Pass |
| FTR-SRV-P-01 | Anti-framing headers (11 paths) | GET each footer link (`/`, `/contact.html`, `/specials.html`, `/track.html`, `/about.html`), the 8 pages, `/js/footer.js`, `/styles.css` | 200, `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, no redirect | ✅ Pass |
| FTR-SRV-P-02 | Script served | GET `/js/footer.js` | JavaScript content type, same bytes as the file | ✅ Pass |
| FTR-SRV-P-03 | Pages served with footer | GET the 8 pages | Each body has the site footer | ✅ Pass |
| FTR-LEAD-P-01 | Lead note (×2: index, specials) | Run the page script with the real `/api/menu` | `#footer` is a `<p>`, text "Orders need at least 2 days' notice." (`MIN_LEAD_DAYS`); menu loads | ✅ Pass |
| FTR-LEAD-P-02 | Lead note not hard-coded (×2) | API sends `minLeadDays: 5` | "Orders need at least 5 days' notice."; no "N days' notice" in the HTML | ✅ Pass |
| FTR-CSS-P-01 | Old CSS rule replaced | Read CSS | No bare `footer` selector left; `.lead-note` has the old footer look plus `margin: 0` | ✅ Pass |
| FTR-CSS-P-02 | Colour contrast | Compute from CSS | Footer text, links, labels, copyright, coming-soon and headings all ≥ 4.5:1 on `#3b2a24` | ✅ Pass |
| FTR-CSS-P-03 | Desktop grid | Read CSS | `.footer-inner` grid, `max-width: 1000px`, `repeat(auto-fit, minmax(…px, 1fr))` | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| FTR-M-N-01 | Unique ids (×8) | All `id="…"` in the page | No duplicates across header, main and footer; all footer ids present | ✅ Pass |
| FTR-M-N-02 | Label targets exist (×8) | Every `aria-labelledby` in the page | Each points to exactly one element | ✅ Pass |
| FTR-M-N-03 | Lead note only where it belongs (×8) | Read page | index/specials: one `p.lead-note#footer` between `</main>` and the footer; other pages: none; never inside the site footer | ✅ Pass |
| FTR-M-N-04 | Safe links (×8) | Footer `<a>`s | Only `href`, a same-site path; no `target`, `on…=`, `javascript:` or `style=` | ✅ Pass |
| FTR-M-N-05 | Nothing unbuilt (×8) | Footer markup and text | No form/input/button/iframe/img; no subscribe, TikTok, Pinterest, Facebook, pastries, breads, FAQ, catering, gift cards, privacy/terms/refund, reviews/ratings, eggless/vegan/gluten/organic claims | ✅ Pass |
| FTR-JS-N-01 | Failed `/api/shop` (×7) | 500, 404, network error, not JSON, no `contact`, `contact: null`, `contact` a string | No error thrown; both lists left empty; year still set; one request | ✅ Pass |
| FTR-JS-N-02 | Unknown row keys | Server sends `facebook`, `hours`, empty key | Only the hours row; socials show coming soon | ✅ Pass |
| FTR-JS-N-03 | No HTML strings | Read footer.js | No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function` | ✅ Pass |
| FTR-SRV-N-01 | Mistyped paths (×5) | `/contact`, `/about`, `/js/footer`, `/js/footer.js.map`, `/footer.html` | 404 with both anti-framing headers, no redirect | ✅ Pass |
| FTR-LEAD-N-01 | Menu fails (×2) | `/api/menu` returns 500 | Lead note stays empty; status shows "…could not be loaded…" | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| FTR-JS-B-01 | Zero details (shipped config) | Real `/api/shop` | Contact list empty; socials exactly one `li.footer-soon` "Follow us: coming soon." | ✅ Pass |
| FTR-JS-B-02 | Contact details, zero socials | Phone and email only | Phone, email rows; coming-soon line | ✅ Pass |
| FTR-JS-B-03 | Exactly one detail (×6) | Only hours / address / phone / email / instagram / whatsapp | One row in the right list; the other list empty (or coming soon) | ✅ Pass |
| FTR-JS-B-04 | Year change | 31 Dec 2026 23:59:59 and 1 Jan 2027 00:00:00 local | "2026" then "2027" | ✅ Pass |
| FTR-CSS-B-01 | Phone width (≤ 480 px) | Read the 480 px media block | `1fr 1fr`; columns 1, 4, 5 `grid-column: 1 / -1`; badges `display: flex; flex-wrap: wrap` | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| FTR-M-E-01 | One copy | Compare footers | Byte-identical on all 8 pages | ✅ Pass |
| FTR-M-E-02 | Guard for new pages | Every `public/*.html` with a site header | Exactly the 8 known pages; each has the footer and loads footer.js once | ✅ Pass |
| FTR-M-E-03 | Heading levels | Compare h1 count with and without the footer | Footer adds no `<h1>`; the page's h1 comes before the footer | ✅ Pass |
| FTR-JS-E-01 | HTML in values | Server sends `<img onerror>` / `<script>` as value and label | Shown as text; no IMG/SCRIPT elements; no `innerHTML` | ✅ Pass |
| FTR-JS-E-02 | Server order ignored | Rows sent reversed | Footer order still hours, address, phone, email / instagram, whatsapp | ✅ Pass |
| FTR-JS-E-03 | Unicode and long text | Devanagari address, "Mon–Sat · 9 am – 8 pm 🎂", 192-character email | Exact text; correct `mailto:` | ✅ Pass |
| FTR-JS-E-04 | Page without the lists | Empty footer; footer with only the year | No request, no error; year still set | ✅ Pass |
| FTR-JS-E-05 | Only one list on the page | Only `#footer-contact`, then only `#footer-socials` | That list filled (4 / 2 rows), no error | ✅ Pass |
| FTR-JS-E-06 | Non-https link | Server sends `http://…` and `tel:` | No `target` on either | ✅ Pass |
| FTR-LEAD-E-01 | Note goes to the paragraph (×2) | Read page | Script writes to `#footer`, which is `<p class="lead-note">` | ✅ Pass |
| FTR-CSS-E-01 | Long text wraps | Read CSS | `.footer-item a, .footer-item span { overflow-wrap: anywhere }` | ✅ Pass |
| FTR-CSS-E-02 | Footer at the bottom | Read CSS | `body { min-height: 100vh; display: flex; flex-direction: column }`, `body > main { flex: 1 0 auto; width: 100% }`, `* { box-sizing: border-box }` | ✅ Pass |
| FTR-CSS-E-03 | Visible focus | Read CSS | Footer links underline on focus; no `outline: none/0` in the footer CSS | ✅ Pass |

## 2. Execution
- **Automated tests:**
  - `test/footer.test.js` (new, 168 tests): parses each page's real footer into a small fake DOM and runs the real `footer.js` against it, with `/api/shop` answered by the real app (in-memory database, random port) or a fake server for failures. The clock is passed in as a fixed `Date`. `SHOP_INFO.contact` is set to made-up details in memory and restored after every test; `src/config.js` is untouched.
  - `test/specials.test.js` and `test/recipes-photos.test.js`: the fake `#footer` element in the existing lead-note tests is now a `<p>`, matching the new markup (3 lines; the tests passed before and after).
- **Existing tests reviewed:** the lead-note tests in `specials.test.js` (SPC-PG-P-01) and `pages.test.js` (UI-E-03) still check the right thing. UI-E-03 only looks at `index.html` for a hard-coded "2 days"; FTR-LEAD-P-02 now covers both pages and proves the number comes from the API.
- **Mutation checks:** 15 deliberate breakages, each run against `test/footer.test.js` and then reverted (files compared byte for byte afterwards): row order, `rel`, `target` on every link, coming-soon text, missing `catch`, fixed year, label without ": ", coming-soon never shown, `<span>` turned into `<a>`, phone grid one column, `main` without `width: 100%`, low-contrast label colour, missing About us link on one page, missing footer.js on one page, broken `aria-labelledby`. All 15 were caught (1 to 11 failing tests each).
- **Manual or browser checks:** done by the coordinator before this run (1024 px and 375 px: footer renders, no sideways scroll, empty-contact state, order page layout unchanged). No browser was available to this test run. 16 manual cases were added to `TEST_CASES.md` (F-01 to F-16).
- **Not run:** F-01 to F-16 by this run (no browser). Most important to do: F-12 (screen reader), F-09 (API blocked), F-15 (admin pages, because the `body` flex change also applies there).

Test run output (last lines, `node --test --test-reporter=tap`):
```
# tests 1708
# suites 168
# pass 1707
# fail 0
# cancelled 0
# skipped 0
# todo 1
# duration_ms 7208.5121
```
Before adding tests (with the footer change already in place): `# tests 1540`, `# pass 1539`, `# fail 0`, `# todo 1`.

## 3. Bugs

### Fixed
None. No case failed because of the production code.

Two of our own first-draft tests were wrong and were corrected (not bugs):
- FTR-M-E-03 first expected exactly one `<h1>` per page; `login.html` has had two (logged-in panel and login panel, one shown at a time) since before this change. The case now checks that the footer adds no `<h1>`.
- FTR-SRV-N-01 first included `/js/Footer.js`; it returns 200 on Windows because file names ignore case there, but 404 on Render (Linux). Dropped, because the result depends on the computer.

### Open (not fixed)
None.

## 4. Notes and risks
- **Headings that promise more than exists (product decision, not a bug):** with the shipped config, "Hours, Location & Contact" shows no hours or location (only two links), and "Newsletter & Socials" shows only "Follow us: coming soon." with no newsletter. When `/api/shop` fails, that column is a heading with nothing under it. Consider filling in `SHOP_INFO` before launch or renaming the headings.
- **`body` is a flex column on every page, admin too**, because admin pages share `styles.css`. `main` keeps `width: 100%` and its max-width (1200 px on admin), so tables should look the same, but this has only been checked by reading the CSS (manual case F-15).
- The year in the HTML is a fixed "2026"; without JavaScript it will be out of date from 2027. Minor.
- `/about.html` and `/contact.html` now request `/api/shop` twice (page script and footer). Harmless at this size.
- The footer markup is copied into 8 pages; FTR-M-E-01 fails if one copy drifts, and FTR-M-E-02 fails if a new customer page is added without it.
