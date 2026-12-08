# Test report: About us and Contact us pages (and the 5-link header menu)

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | Uncommitted change: `SHOP_INFO` in `src/config.js`; `GET /api/shop` and `contactRows` in `src/app.js`; new `public/about.html` and `public/contact.html`; the header menu on all 8 customer pages now has About us and Contact us; new CSS at the end of `public/styles.css` |
| **Test command** | `node --test` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 1539 tests: 1537 passed, 0 failed, 0 skipped, 2 todo (open bugs IG-BUG-01, new and low, and ACC-BUG-03, older) |

## Summary
We tested the new About us and Contact us pages, the `/api/shop` data behind them, the rules that decide which contact details are shown as links, and the header menu, which now has five links on eight pages. The tests found three real bugs in the contact rules, and all three are fixed:
- A phone number with a note such as "(after 5pm)" turned the note's digits into part of the call link.
- An email address containing `?` could quietly add a subject, body or hidden copy (bcc) to the customer's new email.
- `contact: null` in the settings made the About and Contact pages fail with a server error.

One small issue is left open: an Instagram handle made only of dots (`..`) is accepted. Before this change, the only failing tests were the six old menu tests that expected three links. Their only fault was the link count, so they were updated. Real-phone, screen-reader and visual checks are listed as manual cases (H-21 to H-27, AC-01 to AC-08).

## 1. Test cases

| Category | Cases (IDs) | Automated tests | Passed | Failed | Not run / todo |
|---|---|---|---|---|---|
| Positive | 27 | 34 | 34 | 0 | 0 |
| Negative | 51 | 73 | 73 | 0 | 0 |
| Boundary | 25 | 25 | 25 | 0 | 0 |
| Edge | 17 | 19 | 18 | 0 | 1 todo (open bug IG-BUG-01) |
| **Total, `test/about-contact.test.js`** | **120** | **151** | **150** | **0** | **1** |
| Header menu, `test/nav.test.js` (section 1b) | 7 new IDs + 28 existing cases extended to the new pages and links | 172 (was 126) | 172 | 0 | 0 |
| Manual cases added to `TEST_CASES.md` | 15 (H-21 to H-27, AC-01 to AC-08) | – | – | – | 15 (need a browser/phone, see section 2) |

ID parts: `SHOP` = `/api/shop`; `SHOP-PH`, `-WA`, `-IG`, `-EM`, `-TX` = phone, WhatsApp, Instagram, email, address and hours rules; `ABOUT`, `CON` = the pages run in a fake DOM; `SEC` = security. SEC cases are counted as Positive (SEC-02, SEC-04), Negative (SEC-01, SEC-03) or Edge (SEC-05). Cases marked "×N" run N times. Expected results come from the change description, not from the code.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SHOP-P-01 | Shipped config | GET `/api/shop` | `{ name, tagline, story, contact }` from SHOP_INFO; `contact: []`; config ships all six details as `''` | ✅ Pass |
| SHOP-P-02 | All six details | Sample (made-up) details | Six rows with exact key/label/value/href: `tel:+910000011111`, `https://wa.me/910000022222`, `@test.cake_shop` → `https://www.instagram.com/test.cake_shop/`, `mailto:hello@example.com`, Visit us / Opening hours with `href: null` | ✅ Pass |
| SHOP-P-03 | Fixed order | Keys written in reverse | phone, whatsapp, instagram, email, address, hours | ✅ Pass |
| SHOP-P-04 | Each detail alone (×6) | One field set | Exactly that one row | ✅ Pass |
| SHOP-P-05 | Read per request | Change SHOP_INFO after start | Next response shows the change | ✅ Pass |
| SHOP-P-06 | Headers on the API | GET `/api/shop` | `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, no CORS header | ✅ Pass |
| SHOP-PH-P-01..03 | Phone formats | `+91 00000 11111`, `+91-00000-11111`, `(020) 1234-5678` | Value as typed; href keeps only digits and the leading + | ✅ Pass |
| SHOP-WA-P-01..02 | WhatsApp formats | `+91 00000 22222`, dashes | `https://wa.me/910000022222` (no +) | ✅ Pass |
| SHOP-IG-P-01..03 | Instagram | `test.cake_shop`, `@test.cake_shop`, `Cake_Shop.99` | `@handle`, `https://www.instagram.com/<handle>/`, case kept | ✅ Pass |
| SHOP-EM-P-01..02 | Email | `hello@example.com`, `orders+cakes@mail.example.co.in` | `mailto:` + address | ✅ Pass |
| SHOP-TX-P-01 | Address / hours (×2) | `x` | Row with label "Visit us" / "Opening hours", `href: null` | ✅ Pass |
| ABOUT-P-01 | About page | Tagline + 3-line story | Tagline in `#tagline`; three `<p>` in `#story`; one request to `/api/shop` | ✅ Pass |
| ABOUT-P-02 | Shipped story | Default SHOP_INFO | One `<p>` per line of the story | ✅ Pass |
| ABOUT-P-03 | Markup | Read file | `h1` About us, `.lead#tagline`, `.panel.story#story` with "Loading…", buttons to `/` and `/contact.html` | ✅ Pass |
| CON-P-01 | Contact list | All six details | Six `li.contact-item <key>` with icon (📞 💬 📸 ✉️ 📍 🕒, `aria-hidden="true"`), label, value; "Loading…" removed | ✅ Pass |
| CON-P-02 | tel: / mailto: links | – | `<a>` with that href, no `target`, no `rel` | ✅ Pass |
| CON-P-03 | https links | WhatsApp, Instagram | `target="_blank"`, `rel="noopener noreferrer"` | ✅ Pass |
| CON-P-04 | Plain text | Address, hours | `<span>`, no href | ✅ Pass |
| CON-P-05 | Markup | Read file | `h1` Contact us, `#status` "Loading…", `ul#contact`, link to `/track.html` | ✅ Pass |
| SEC-02 | Pages served (×2) | GET `/about.html`, `/contact.html` | 200 HTML, the file's bytes, XFO DENY, CSP `frame-ancestors 'none'` | ✅ Pass |
| SEC-04 | No real details shipped | Read `src/config.js` | All six contact values are `''` | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SHOP-N-01 | Other methods (×4) | POST/PUT/PATCH/DELETE `/api/shop` with JSON | 404 `{ error: 'Not found.' }`; SHOP_INFO unchanged | ✅ Pass |
| SHOP-N-02 | Empty / not a string (×11) | Every field `''`, `' '`, tabs/newlines, no-break spaces, `null`, `undefined`, `0`, a number, `true`, an array, an object | No rows | ✅ Pass |
| SHOP-PH-N-01..07 | Bad phones | `call me`, `12`, `++911234567`, `91+1234567`, `1234567+`, `javascript:alert(1)`, `"><script>…` | No phone row | ✅ Pass |
| SHOP-PH-N-08..12 | Phone with letters or other text (**PH-BUG-01**) | `tel:+911234567`, `00000 11111 (after 5pm)`, `call 0000011111`, `javascript:alert(1234567)`, `1234567\n<script>` | No phone row | ❌ Failed → fixed → ✅ Pass |
| SHOP-WA-N-01..04 | Bad WhatsApp | `++91…`, `91+…`, `message us`, `javascript:alert(1)` | No row | ✅ Pass |
| SHOP-WA-N-05..07 | Links or HTML with digits (**PH-BUG-01**) | `https://wa.me/91…`, `https://evil.example/0000022222`, `"><img … alert(1234567)>` | No row | ❌ Failed → fixed → ✅ Pass |
| SHOP-IG-N-01..08 | Bad handles | `@@cakeshop`, `bad handle!`, `cake-shop`, full URL, `cakeshop/../../evil`, `?next=…`, `javascript:alert(1)`, `"><script>` | No row | ✅ Pass |
| SHOP-EM-N-01..13 | Bad emails | No @, no dot, empty parts, trailing dot, two @, space, `<…>`, quotes, HTML, `javascript:alert(1)`, newline and CRLF header injection | No row | ✅ Pass |
| SHOP-EM-N-14..18 | mailto header injection (**EM-BUG-01**) | `…?subject=Refund`, `…?bcc=x`, `…?body=…`, `…%0Abcc:x`, `…#x` | No row | ❌ Failed → fixed → ✅ Pass |
| ABOUT-N-01 | Load fails (×4) | 500, 404, network error, reply without `story` | `#story` shows one `<p>` "Sorry, this page could not be loaded. Please refresh." | ✅ Pass |
| CON-N-01 | Load fails (×3) | 500, network error, reply without `contact` | `#status` shows the same error; list empty | ✅ Pass |
| SEC-01 | No innerHTML (×2) | Read both pages | No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval(` | ✅ Pass |
| SEC-03 | Wrong paths (×4) | `/about`, `/contact`, `/about.html/`, `/ABOUT.HTML/x` | 404 with XFO DENY and CSP `frame-ancestors 'none'` | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SHOP-PH-B-01..04 | Phone length limits | 7 and 15 digits, with and without + | Row shown | ✅ Pass |
| SHOP-PH-B-05..08 | Just past | 6 and 16 digits, with and without + | No row | ✅ Pass |
| SHOP-WA-B-01..03 | WhatsApp limits | 7, 15, +15 digits | Row shown | ✅ Pass |
| SHOP-WA-B-04..06 | Just past | 6, 16, +16 digits | No row | ✅ Pass |
| SHOP-IG-B-01..03 | Handle limits | 1 char, 30 chars, `@` + 30 | Row shown | ✅ Pass |
| SHOP-IG-B-04..06 | Just past | 31 chars, `@` + 31, only `@` | No row | ✅ Pass |
| SHOP-EM-B-01 | Shortest email | `a@b.c` | Row shown | ✅ Pass |
| ABOUT-B-01 | Story length | One line; empty story | One `<p>`; no paragraphs and "Loading…" gone | ✅ Pass |
| CON-B-01 | No details | Shipped config | Empty list, "We're adding our contact details soon." | ✅ Pass |
| CON-B-02 | Only bad details | `call me`, `12`, `bad handle!`, `javascript:alert(1)`, `' '`, `''` | Same "adding soon" message | ✅ Pass |
| CON-B-03 | Exactly one detail | Hours only | One item, status removed | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| SHOP-E-01 | Odd `contact` value (**CFG-BUG-01**) | `undefined`, `null`, a string, an array, `{}` | No rows, 200 (not 500) | ❌ Failed (null → 500) → fixed → ✅ Pass |
| SHOP-E-02 | Unknown keys | `facebook`, `fax` | Ignored | ✅ Pass |
| SHOP-E-03 | Trimming | Spaces, tabs, newlines, U+00A0 around every value | Same rows as untrimmed sample | ✅ Pass |
| SHOP-PH-E-01 | No-break spaces in a number | `+91\u00A000000\u202F11111` | `tel:+910000011111` | ✅ Pass |
| SHOP-PH-E-02 | Full-width digits | `１２３４５６７` | No row | ✅ Pass |
| SHOP-IG-E-01..03 | Non-Latin, zero-width space, space | `केक_शॉप`, `cake\u200Bshop`, `cake shop` | No row | ✅ Pass |
| SHOP-IG-E-04 | Dot-only handles (**IG-BUG-01**, open) | `.`, `..`, `...` | No row | ⚠ Todo: currently accepted |
| SHOP-EM-E-01 | href matches value | Each valid email with spaces around | `href === 'mailto:' + value` | ✅ Pass |
| SHOP-TX-E-01 | Injection in text (×2) | `<img … onerror>`, `javascript:alert(1)`, `https://evil.example` | Kept as plain text, `href: null` | ✅ Pass |
| SHOP-TX-E-02 | Unicode (×2) | `दुकान 4, एमजी रोड 🎂` | Kept exactly | ✅ Pass |
| ABOUT-E-01 | Blank lines | `'\n  One  \n\n \t \nTwo\n\n'` | Two paragraphs: One, Two | ✅ Pass |
| ABOUT-E-02 | HTML in tagline/story | `<b>`, `<img onerror>`, `<script>` | Shown as text; no child elements | ✅ Pass |
| CON-E-01 | HTML in address | `<img src=x onerror=alert(1)>` | Text only, no child elements | ✅ Pass |
| CON-E-02 | Page fallback | Fake reply: key `fax`, `http://` link | Icon `•`; link without target/rel | ✅ Pass |
| SEC-05 | Long values on phones | Read CSS | `overflow-wrap: anywhere` on values, `min-width: 0` on `.contact-text` | ✅ Pass |

## 1b. Header menu (5 links, 8 pages), `test/nav.test.js`

The coordinator also asked for full menu checks. `MENU_LINKS` now has 5 links and `PAGES` has 8 pages, so every existing per-page and per-link case also runs on About us and Contact us. Six old HDR-P-05 tests (one per old page) failed before this update. Each failure was only that the list now has 5 links instead of 3, so the expected list was updated. No other existing test needed changing.

| ID | Description | Expected result | Tests | Result |
|---|---|---|---|---|
| HDR-P-05 (×8) | Menu links | Exactly Our cakes `/`, Special occasions `/specials.html`, Track my order `/track.html`, About us `/about.html`, Contact us `/contact.html`, in that order, each in an `<li>`, 5 items | 8 | ✅ Pass (updated from 3 links) |
| HDR-P-06 (×8) | aria-current | Exactly one on index, specials, track, about, contact (its own link); none on order, confirmation, login | 8 | ✅ Pass |
| HDR-P-01..04, 07, 08, HDR-E-01 (×8 each) | Header order, nav label, toggle ARIA (`aria-expanded="false"`, `aria-controls="site-menu"`, `aria-label="Open menu"`), aria-controls → panel, no stray links, nav.js loaded once after the header, unique ids | As named | 56 | ✅ Pass |
| HDR-P-09 (×7) / HDR-N-01 | Log in link + account.js on every page except login; none on login | As named | 8 | ✅ Pass |
| **HDR-P-10** (×7, new) | account.js loaded exactly once, as a module, after the header | One tag | 7 | ✅ Pass |
| HDR-E-02 | All 8 headers identical apart from aria-current and Log in | Identical | 1 | ✅ Pass |
| **HDR-G-01** (new) | Guard: every `public/*.html` with a site header is in the test's page list and has exactly the 5 links | Lists match | 1 | ✅ Pass |
| **HDR-G-02** (new) | Each non-home link is aria-current on its own page; no two pages mark the same link | As named | 1 | ✅ Pass |
| NAV-P-07 (×5) | Choosing each link (incl. About us, Contact us) closes the menu | Closed | 5 | ✅ Pass |
| NAV-P-08 (×8) | Real nav.js on each page's header: opens with focus on Our cakes; Escape closes, focus on ☰ | As named | 8 | ✅ Pass |
| **NAV-P-09** (×2, new) | about/contact: open → Escape returns focus to ☰; pointerdown outside closes | As named | 2 | ✅ Pass |
| **NAV-P-10** (×4, new) | about/contact: choosing About us or Contact us closes the menu | Closed | 4 | ✅ Pass |
| **NAV-E-09** (×2, new) | about/contact: Tab past the new last link (Contact us) closes it | Closed | 2 | ✅ Pass |
| HDR-ACC-P-01 (×7) | Logged in: "Hi, Asha" + Log out before the nav, on about and contact too | As named | 7 | ✅ Pass |
| HDR-SEC-02 (×8) | No innerHTML in any page | None | 8 | ✅ Pass |
| **HDR-SRV-02** (new) | Every menu link is served: 200 HTML, the page's own file, XFO DENY, CSP `frame-ancestors 'none'` | As named | 1 | ✅ Pass |

`nav.test.js`: 126 → 172 tests (18 tests in new cases, 28 from existing cases now covering 2 more pages and 2 more links). All 172 pass.

## 2. Execution
- **Automated tests:**
  - `test/about-contact.test.js` (new, 151 tests): `/api/shop` and every contact rule via the real app on a random port with an in-memory database; both pages' real inline scripts run in a fake DOM whose `innerHTML` setter throws, with `getJson` calls sent to the real app; security headers. SHOP_INFO is changed in memory only and restored after every test.
  - `test/nav.test.js` (updated, 172 tests): see section 1b.
- **Manual cases:** added H-21 to H-27 (new links on desktop, phone, keyboard, current page, logged in, real phone tap) and AC-01 to AC-08 (About and Contact pages) to `TEST_CASES.md`. Updated H-01, H-02, H-03, H-06, H-08, H-11, H-12 and G-03 for five links and the new counts. None were run by hand in this cycle (no browser here). The developer had already checked desktop, 375 px and the empty state in a browser before testing started.
- **Baseline before this cycle** (with the uncommitted feature): 1342 tests, 1335 pass, 6 fail (the six HDR-P-05 link-count tests), 1 todo. After adding the new tests and before the fixes, `about-contact.test.js` had 14 failures, all from the three bugs below.

Test run output (last lines of `node --test`):
```
ℹ tests 1539
ℹ suites 155
ℹ pass 1537
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 2
ℹ duration_ms 6960.3203
```

## 3. Bugs

### Fixed
| Bug ID | Found by case | What was wrong | Root cause | Fix (file) | Regression test |
|---|---|---|---|---|---|
| PH-BUG-01 | SHOP-PH-N-08..12, SHOP-WA-N-05..07 | `00000 11111 (after 5pm)` became `tel:00000111115`; `https://wa.me/91…` or another site's URL with digits became a WhatsApp chat link; `javascript:alert(1234567)` became `tel:1234567` | All non-digits were removed before the check, so letters and text never made a value invalid | Phone and WhatsApp must now contain only digits, spaces, `+ ( ) -` (same characters as the order form's phone) before the digits are taken (`src/app.js`, `contactRows`) | `test/about-contact.test.js` SHOP-PH-N-08..12, SHOP-WA-N-05..07 |
| EM-BUG-01 | SHOP-EM-N-14..18 | `hello@example.com?subject=Refund` (or `?bcc=`, `?body=`, `%0A`, `#`) was accepted, so the Email link opened a new email with extra fields | The pattern allowed `?`, `%` and `#`, which mean query, encoding and fragment in a `mailto:` URL | Those three characters are no longer allowed in the email (`src/app.js`) | SHOP-EM-N-14..18 |
| CFG-BUG-01 | SHOP-E-01 | `contact: null` in config.js made every `/api/shop` request return 500, so the About page broke too | The default parameter `c = {}` covers `undefined` only, not `null` | `const c = contact ?? {}` (`src/app.js`) | SHOP-E-01 |

Behaviour change to note: phone numbers written with dots (`98765.43210`) or words are now hidden instead of shown. Write numbers with spaces or dashes.

### Open (not fixed)
| Bug ID | Found by case | What is wrong | Why not fixed | Suggested fix |
|---|---|---|---|---|
| IG-BUG-01 (low) | SHOP-IG-E-04 (todo) | Handles `.`, `..`, `...` are accepted; `..` links to `https://www.instagram.com/../`, which is Instagram's home page | Harmless (still instagram.com) and only reachable through a config typo; the exact handle rule (no leading/trailing dot, no `..`) is a product decision | Also require `(?!.*\.\.)(?!\.)(?!.*\.$)` or at least one letter or digit in the handle |
| ACC-BUG-03 | ACC-V-E-04 | Older, unrelated: emoji count as 2 characters in password length | Already open | See `2026-12-07-customer-accounts.md` |

## 4. Notes and risks
- Contact details still ship empty, as asked. When the owner fills them in, run AC-03 to AC-07 by hand (a real tap on tel:, WhatsApp and Instagram).
- `/api/shop` returns `name`, but neither page uses it (the header logo is fixed text). That's harmless and left as is.
- HDR-G-01 means a new customer page with a site header fails the tests until it is added to the menu tests and has all five links.
- Not covered: visual layout (drop cap, card spacing), real screen readers and real phones. These are listed as manual cases.

## Update: IG-BUG-01 fixed

`contactRows` in `src/app.js` now follows Instagram's handle rules: letters, numbers, `.` and `_`, 1–30 characters, no dot at the start or end and no two dots in a row. SHOP-IG-E-04 is no longer a todo; it checks `.`, `..`, `...`, `.cake`, `cake.` and `cake..shop` give no Instagram row. Full suite: 1539 tests, 1538 pass, 0 fail, 1 todo (ACC-BUG-03). No bugs from this change are left open.
