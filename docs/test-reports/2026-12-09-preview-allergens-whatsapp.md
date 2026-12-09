# Test report: Live cake preview, allergens and WhatsApp "Chat to order"

| | |
|---|---|
| **Date** | 2026-12-09 |
| **Scope** | Uncommitted change: `public/js/cake-preview.js` (new), `public/js/whatsapp.js` (new), `public/js/common.js` (`allergenLine`), `public/js/order.js` (`updatePreview`, WhatsApp message), `public/js/footer.js` (floating button), `public/order.html`, `public/index.html`, `public/specials.html`, `public/confirmation.html`, `public/track.html`, `public/styles.css`, `src/config.js` (`ALLERGENS`, `ALLERGEN_NOTE`, `allergens` on cakes and design choices), `src/db.js` (`cakes.allergens` column, upgrade and by-name fill), `src/cakes.js` (`validateCake` allergens), `src/app.js` (allergens in the menu and admin APIs), `views/admin-cakes.html` (allergen tick boxes) |
| **Test command** | `"/c/Program Files/nodejs/node.exe" --test --test-timeout=60000` (same runner as `npm test`) |
| **Result** | ✅ All pass · 2843 tests: 2841 passed, 0 failed, 0 skipped, 2 todo (open bugs ACC-BUG-03 and DBL-BUG-03 from earlier reports, unchanged) |

## Summary
Three features were tested: the live drawing of a "Design your own cake", allergen information (data, database, API, menu/specials/designer lines and the owner's tick boxes), and the WhatsApp "Chat to order" buttons. Before this run, 178 existing tests failed. None of them were regressions. They failed because test harnesses remove the known `import` lines from page scripts before running them in a fake DOM, and because some tests check the exact list of fields the API sends. Those tests were updated to use the real new modules and to expect the new `allergens` field. They check as much as they did before, and a few check more. Then 191 new tests were added. They found three real bugs, and all three were fixed with small changes. The most important one: a cake card could say "No gluten (wheat), milk, egg or nuts in the recipe." when it did not have the allergen labels to show, which is a false allergy-safety claim. No new open bugs. The 14 manual browser checks are listed in `TEST_CASES.md` but were not run here (see section 2).

## 1. Test cases

New automated cases (`test/allergens.test.js` 76, `test/cake-preview.test.js` 39, `test/whatsapp.test.js` 76):

| Category | Cases | Passed | Failed | Not run |
|---|---|---|---|---|
| Positive | 62 | 62 | 0 | 0 |
| Negative | 70 | 70 | 0 | 0 |
| Boundary | 18 | 18 | 0 | 0 |
| Edge | 41 | 41 | 0 | 0 |
| **Total** | **191** | **191** | **0** | **0** |

Many negative cases are one test per bad value (15 bad `allergens` values, 18 rejected chat links, 5 non-string chat links, 5 blank messages and so on). There are also 14 manual cases (PAW-M-01 … PAW-M-14) in `TEST_CASES.md`.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| ALG-CFG-P-01…03 | Config data | ALLERGENS; every starter/special/cupcake; every design choice | gluten, milk, egg, nuts with label + icon; every item and choice has a list of known keys, each once | ✅ Pass |
| ALG-VAL-P-01, 02, 04 | validateCake | allergens left out / null / `['nuts','gluten']` | key absent / null / `['gluten','nuts']` (ALLERGENS order) | ✅ Pass |
| ALG-DB-P-01, 02, 05 | Database | new DB; DB without the column; owner-set `''` and lists then restart | config allergens stored as comma keys (design item NULL); column added and filled by name; set values never overwritten | ✅ Pass |
| ALG-API-P-01, 02, 04 | API output | GET /api/menu, /api/admin/cakes | cakes, cupcakes, specials carry lists; `allergens` = ALLERGENS, `allergenNote` = ALLERGEN_NOTE; admin sends lists (design item null) | ✅ Pass |
| ALG-API-P-06 ×4 | POST a cake | list / [] / null / left out | saved `milk,nuts` / `''` / NULL / NULL; shown as list / [] / null / null in admin and menu | ✅ Pass |
| ALG-API-P-08, 09 | PUT | allergens left out; null; list; [] | left out keeps the saved value (list, `''` or NULL); null → NULL; `['egg','gluten','egg']` → `gluten,egg`; [] → `''` | ✅ Pass |
| ALG-LINE-P-01…03 | allergenLine | `['gluten','milk']`, out-of-order keys, all four | `<strong>Contains: </strong>🌾 Gluten (wheat) · 🥛 Milk`, always in ALLERGENS order | ✅ Pass |
| ALG-PAGE-P-01…03, 06, 07 | Menu and specials | real /api/menu | one line per cake/cupcake/special after the description (Carrot & Walnut and Plum Cake with nuts, vegan cupcakes only gluten); kitchen note `<p class="lead-note allergen-note">` after `#footer`; CSS present | ✅ Pass |
| ALG-ADM-P-01…03, 05…07 | Owner's page | allergen block of admin-cakes.html run in a fake DOM | 4 boxes + "Not checked yet" ticked by default (sends null); ticking an allergen unticks it and vice versa; edit sets the boxes; table text; Hide/Show keeps allergens | ✅ Pass |
| PRV-P-01…06, 13, 14 | drawCakePreview | each sponge, filling, flour, topping, size, message, diet | own colour on 3 layers + bottom; filling ×2 + top + drip; 50 speckles (70 at 10") for 4 flours, none for regular; 24 circles + leaf / 16 / 34 (5 colours) / 14 shapes; widths 150/180/210 within the 320 viewBox; trimmed message as text; "🌱 Vegan" / "Eggless"; role=img, aria-label "Preview of your cake: …" | ✅ Pass |
| PRV-UI-P-01…04 | Preview on the order form | real order.js + order.html + app | svg and `#design-allergens` in the designer (aria-live); default drawing labelled with every group; each change redraws; Vegan shows the label and the swapped filling | ✅ Pass |
| PRV-ALG-P-01…04 | Designer allergen union | defaults; vegan+ragi+strawberry+fruit; eggless+almond+almonds; vegan+oat+coconut+almonds | "Gluten · Milk · Egg"; "No gluten (wheat), milk, egg or nuts in the recipe."; "Milk · Nuts"; "Gluten · Nuts"; plus the kitchen note | ✅ Pass |
| WA-P-01, 02, 11 | whatsapp.js | valid chat link; addWhatsappLink; padded message | link shown with `?text=<greeting>`; target _blank, rel noopener noreferrer; message trimmed | ✅ Pass |
| WA-FTR-P-01…03, 07 | Floating button | shipped config; test number `+91 98765 43210` | shipped `whatsapp: ''` → button after the footer, hidden, no href; with a number shown with the greeting; label, icon aria-hidden; CSS #0f6e56 / white = 6.2:1, icon-only under 480px, hidden in print | ✅ Pass |
| WA-CNF-P-01, WA-TRK-P-01 | Confirmation / track | real orders | "…question about my order <ref> (<cake>)." / "…my order <ref>." | ✅ Pass |
| WA-ORD-P-01, 03…06 | Order form message | regular cake; all fields; design item; cupcakes | exact lines: cake, Size/Box, design choices, quoted message, "Date needed: <day month>", Delivery/Pickup, "Total shown on the website: <page total>" | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| ALG-VAL-N-06 ×15 | Bad allergens | `'gluten'`, `['soy']`, `['gluten','soy']`, `['Gluten']`, `['gluten ']`, `[1]`, `[null]`, `[['gluten']]`, `{}`, true, false, 0, '', `['__proto__']`, `['constructor']` | `errors.allergens` = "Please tick allergens from the list." | ✅ Pass |
| ALG-VAL-N-07 | Reported with others | empty name + bad allergens | both errors | ✅ Pass |
| ALG-API-N-05, 07, 10, 11, 12 | API refusals | no login; POST unknown key; PUT `'nuts'`; PUT id 9999; form-encoded PUT | 401; 400 + nothing saved; 400 + value unchanged; 404; 415 + unchanged | ✅ Pass |
| ALG-LINE-N-05 ×4 | Not checked yet | null, undefined, string, object | "Allergens: please ask us before ordering." | ✅ Pass |
| PRV-N-09 ×4, 15, 16 | Preview fallbacks | blank/missing message; unknown keys; `constructor`/`__proto__`/`toString` keys | no topper; vanilla sponge, buttercream, 150 wide, no speckles/topping | ✅ Pass (N-16 after fix PRV-BUG-02) |
| WA-N-03, 05 ×18, 06 ×5, 10 ×5 | whatsapp.js | no number; http://, extra path, trailing slash, letters, +, spaces, own ?text=, #, other/look-alike host, user-info, api.whatsapp.com, upper case, leading space, trailing newline, Arabic-Indic digits, javascript:, ''; undefined/null/number/object/URL; blank/null/number messages | hidden with no href; blank message → greeting | ✅ Pass |
| WA-FTR-N-04 ×3, 05 | Bad number / server down | words, 5 digits, 19 digits; /api/shop throws | server drops it → hidden; hidden, nothing thrown | ✅ Pass |
| WA-CNF-N-02, 03; WA-TRK-N-03; WA-ORD-N-02, 07, 10 | Privacy and missing data | personal details filled in; unknown/missing ref; shipped config; blank message | never name, email, phone (also digits only), address or notes; greeting; link hidden; no message line | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| ALG-VAL-B-03, ALG-API-B-03, ALG-LINE-B-04, B-06 | Empty list | `[]`; stored `''`/NULL; one and two labels | [] = "none of these" → "No gluten (wheat), milk, egg or nuts in the recipe."; "No gluten (wheat) in the recipe."; "No gluten (wheat) or milk in the recipe." | ✅ Pass |
| ALG-ADM-B-04 | All boxes unticked | untick the only allergen | "Not checked yet" stays off; sends [] | ✅ Pass |
| PRV-B-07 ×5, B-08 | Topper text | 1, 21, 22, 23, 40 characters; 40 W's | whole up to 22; 21 + "…" from 23; sign width 182.4 (≤ 240) | ✅ Pass |
| WA-B-04 ×4 | Number length | 7, 15, 6, 16 digits | shown, shown, hidden, hidden | ✅ Pass |
| WA-ORD-B-08 ×3 | Date | '', 'tomorrow', '25/12/2026' | no "Date needed" line | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| ALG-CFG-E-04 | Consistency | "contains nuts" notes; vegan cupcakes | list nuts; no milk/egg | ✅ Pass |
| ALG-VAL-E-05 | Duplicates | `['milk','milk','egg','milk']` | `['milk','egg']` | ✅ Pass |
| ALG-DB-E-03, 04, 06, 07 | Upgrade details | renamed/added cakes; open twice; NULL on a config cake; case-changed name | stay NULL; column once; refilled from config on restart (documented rule, see Observations); exact-name match only | ✅ Pass |
| ALG-API-E-13 | Restart keeps "none" | PUT [] → close → reopen | menu shows [] | ✅ Pass |
| ALG-LINE-E-07…09, ALG-PAGE-E-05, PRV-ALG-E-07 | Missing labels (ALG-BUG-01) | keys but no label list; unknown key; [] with no list; older /api/menu on menu and designer | "Allergens: please ask us before ordering.", never "No …" | ✅ Pass (after fix) |
| ALG-LINE-E-10, ALG-ADM-E-08, PRV-E-10, E-18, WA-E-15 | No HTML injection | HTML in labels and messages; source scan | text only, no elements; no innerHTML; only SVG elements | ✅ Pass |
| ALG-PAGE-E-04 | Owner set none / not checked | `''` and NULL | the "No …" and "please ask us" lines | ✅ Pass |
| PRV-E-11, E-12 | Emoji at the cut (PRV-BUG-01) | 20 letters + 🎂🎉🎈; 20 + 🎂🎉; Devanagari | `aaaa…🎂…` well-formed; 22 code points fit whole; script kept | ✅ Pass (after fix) |
| PRV-E-17 | Redraw | same choices twice; then plain | identical drawing, no pile-up; topper and label removed | ✅ Pass |
| PRV-UI-E-05…07, PRV-ALG-E-05, E-06 | Form details | regular cake; opened on a regular cake; cupcakes; every sponge; every recipe × flour × filling | preview left alone / empty until the design item; sponge never changes allergens; every combination equals the config union | ✅ Pass |
| WA-E-07…09, 12…14 | Module state and encoding | valid then invalid; links added early/late; message before number; `' " 🎂 \n & # ? % + = \r\n` and Devanagari; 2,000 characters; two imports | hidden again; all links updated; used once the number arrives; decodes exactly, no raw `& # ? " + = whitespace`; kept whole; shared state | ✅ Pass |
| WA-FTR-E-06, E-08 | Pages | no `.site-footer`; all 13 customer pages | no button; each loads footer.js | ✅ Pass |
| WA-CNF-E-04, WA-TRK-E-02 | Odd input | cake name `Mum's "Best" Cake & Co #1 🎂`; `?ref=` in capitals | exact text; lower-case ref | ✅ Pass |
| WA-TRK-E-04, E-05 | Stale message (WA-BUG-01) | order A found, then unknown ref / text with no ref | plain greeting, not order A | ✅ Pass (after fix) |
| WA-ORD-E-09, E-11, E-12 | Order form | message `Happy "30th" & #1 🎂`; empty menu; cake switched | exact text, no raw `#`/`&` in the link; greeting; old cake gone | ✅ Pass |

### Existing tests changed (178 failures before this run, all outdated test assumptions)
| File | Change | Why |
|---|---|---|
| `test/design-pages.test.js` | Order-form harness strips and passes the 4 new imports, using the **real** `allergenLine`, `drawCakePreview` and a fresh copy of the real `whatsapp.js` per form; fake DOM gained `after()` and `createElementNS`; menu and confirmation harnesses pass `allergenLine` / `setWhatsappMessage`; the admin `render()` slice also takes the real `allergenSummary()`; DADMP-P-02 now also checks that `startEdit` sets the allergen boxes from the saved value | import lines changed; `render`/`startEdit` call new functions |
| `test/specials.test.js` | Import lines for specials and index pages; `runInlineScript` passes `allergenLine`; FakeNode `after()`; admin `render()` slice adds the real `allergenSummary()`; SPC-API-P-01 field list + `allergens` | same |
| `test/recipes-photos.test.js` | Menu import line, `allergenLine` passed, FakeNode `after()`; REC-P-05 field list + `allergens`; MENU-E-03 card order now `H2, P, P.allergens, DETAILS, DIV, A` (checks the class too) | same; the allergen line sits between description and recipe |
| `test/track.test.js` | Strips the whatsapp import and passes a fresh real `setWhatsappMessage`; `page.whatsappHref()` added for inspection | import line changed |
| `test/footer.test.js` | `FOOTER_IMPORT` has both lines; runs with a fresh real `whatsapp.js`; fake DOM gained `querySelector('.site-footer')`, `after()` and `classList.add/toggle/contains`; index/specials imports pass `allergenLine` | footer.js now imports whatsapp.js and adds the floating button |
| `test/design.test.js` | DAPI-P-01 cupcake field list + `allergens` | new API field |

No assertion was removed or loosened.

## 2. Execution
- Command: `"/c/Program Files/nodejs/node.exe" --test --test-timeout=60000` in the project folder.
- Before any change: `tests 2652, pass 2472, fail 178, todo 2`.
- Final run: `tests 2843, suites 250, pass 2841, fail 0, cancelled 0, skipped 0, todo 2, duration_ms 14163.2263`.
- The two todo tests are the open bugs ACC-BUG-03 and DBL-BUG-03 from earlier reports. They are unchanged.
- All tests use in-memory databases or temporary files under the OS temp folder. Nothing touched `data/cakes.db`, the servers on ports 3000/3001, the network outside 127.0.0.1, or the live site. The phone numbers in the tests are made up.
- Manual cases PAW-M-01 … PAW-M-14 (`TEST_CASES.md`): **Not run.** They need a real browser, and the WhatsApp ones need a test number on a separate test server. The running dev servers were off-limits for this task.

## 3. Bugs

### Fixed
| ID | Where | Problem | Fix | Regression tests |
|---|---|---|---|---|
| ALG-BUG-01 | `public/js/common.js:38-41` (`allergenLine`) | If the cake had allergen keys but there was no label list (e.g. an older `/api/menu`) or a key was not in the list, the line said "No gluten…" or "No  in the recipe.". That is a **false allergy-safety claim**. The designer had the same problem through `menu.allergens ?? []`. | It only names allergens when every key has a label. Otherwise it shows "Allergens: please ask us before ordering.". The wording is unchanged. | ALG-LINE-E-07, E-08, E-09, ALG-PAGE-E-05, PRV-ALG-E-07 |
| PRV-BUG-01 | `public/js/cake-preview.js:137-138` | The topper cut long messages at 21 UTF-16 units, so an emoji at the cut was split in half and showed as a broken character. | Count characters by code point (`[...text]`). | PRV-E-11, PRV-E-12 |
| PRV-BUG-02 | `public/js/cake-preview.js:20-21, 48-50, 79` | Unknown keys that are also object property names (`constructor`, `toString`) did not fall back. The sponge was drawn with `fill="function Object() { [native code] }"`. This can't be reached from the real form; it is a robustness fix. | Own-key `lookup()` for the colour, width and speckle tables. | PRV-N-16 |
| WA-BUG-01 | `public/track.html:140` | After finding order A, a failed lookup (wrong reference, text with no reference, network error) showed the error, but the WhatsApp button still opened "a question about my order A". | Each lookup starts from the greeting; the order message is set again only when an order is found. | WA-TRK-E-04, E-05 |

### Open
None new.

### Observations (no change made; owner or product decision)
- **ALG-DB-E-06:** On `/admin/cakes`, if the owner sets a *starter, special or starter-cupcake* cake to "Not checked yet" (NULL), the next server start fills it again from `config.js`. This matches the rule as specified ("config cakes whose allergens IS NULL get theirs by name"). The owner may still be surprised by it. If "Not checked yet" should stick, the fill must run only once (e.g. when the column is added). That is a schema/data decision, so it was not changed.
- `/admin/cakes` `allergenSummary` shows "none of these" for a cake whose stored keys are all unknown. The server never stores unknown keys (`validateCake`), so this can't happen today.
- The topper sign's width estimate still uses `shown.length` (UTF-16). With emoji the sign is a few pixels wider than needed. This is cosmetic only.
- A cake added on `/admin/cakes` before allergens existed (or renamed starter cakes) stays "not checked yet" after the upgrade. Its card shows "please ask us", which is the safe default.

## 4. Files
- New tests: `test/allergens.test.js` (76), `test/cake-preview.test.js` (39), `test/whatsapp.test.js` (76)
- Updated tests: `test/design-pages.test.js`, `test/specials.test.js`, `test/recipes-photos.test.js`, `test/track.test.js`, `test/footer.test.js`, `test/design.test.js`
- Source fixes: `public/js/common.js`, `public/js/cake-preview.js`, `public/track.html`
- Manual checks: `TEST_CASES.md` section "Live cake preview, allergens and WhatsApp" (PAW-M-01 … PAW-M-14); G-03 count updated to 2843
