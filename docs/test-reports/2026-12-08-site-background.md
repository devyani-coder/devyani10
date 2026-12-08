# Test report: Site background pattern

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | Uncommitted visual change: new `public/images/pattern.svg` (240×240 tile of faint line drawings in #c2546f at opacity 0.10–0.13) and the last rules of `public/styles.css` (`body` gets a solid `--bg` colour, two radial glows and the tiled pattern; the sticky `.site-header` becomes `rgba(255,255,255,0.92)` with `backdrop-filter: blur(6px)`). Admin pages share `styles.css`, so they are in scope too. |
| **Test command** | `node --test` from the project root (`C:\Program Files\nodejs\node.exe`), run with `--test-timeout=60000 --test-reporter=tap` |
| **Result** | ✅ No failures · 2140 tests: 2139 passed, 0 failed, 0 skipped, 1 todo (older open bug ACC-BUG-03) |

## Summary
We tested the new background: that the pattern file is valid, small, safe (no scripts, event handlers, `<foreignObject>` or outside links) and faint; that the app serves it as `image/svg+xml` with the anti-framing headers; that the CSS points at exactly that file with the same tile size, keeps a plain cream fallback colour and a header at least 0.9 opaque; that grey and body text keep at least 4.5:1 contrast on the darkest possible spot of the background; and that all 13 customer pages and 4 admin pages use `styles.css`. 35 cases ran as 60 automated tests. **One bug was found and fixed:** the grey ("muted") text dropped to 3.81:1 on the new background, below the 4.5:1 minimum. It is now a little darker. Eleven manual checks (BG-01 to BG-11) were added to `TEST_CASES.md`.

## 1. Test cases

| Category | Cases | Automated tests | Passed | Failed | Not run |
|---|---|---|---|---|---|
| Positive | 17 | 35 | 35 | 0 | 0 |
| Negative | 6 | 13 | 13 | 0 | 0 |
| Boundary | 5 | 5 | 5 | 0 | 0 |
| Edge | 7 | 7 | 7 | 0 | 0 |
| **Total** | **35** | **60** | **60** | **0** | **0** |
| Mutation checks (code broken on purpose) | 7 | – | 7 caught | 0 missed | – |
| Manual cases added to `TEST_CASES.md` | 11 (BG-01 to BG-11) | – | – | – | 11 (no browser in this run) |

ID parts: `BG-SVG` = the pattern file, `BG-SRV` = served by the app, `BG-CSS` = the style rules, `BG-CON` = text contrast, `BG-PG` = pages that load the stylesheet. "Worst case" for contrast means: `--bg`, then the strongest pattern mark (opacity 0.13), then **both** glows at full strength on top (CSS paints the first layer on top). On a real page the two glows are in opposite corners, so this is stricter than any real spot.

### Positive
| ID | Description | Expected result | Result |
|---|---|---|---|
| BG-SVG-P-01 | Well-formed XML | Parses with a small strict XML checker; one `<svg>` root in the SVG namespace | ✅ Pass |
| BG-SVG-P-02 | Tile size | `width="240"`, `height="240"`, `viewBox="0 0 240 240"` | ✅ Pass |
| BG-SVG-P-03 | Colour and transparency | Every stroke/fill is `none` or `--accent` (#c2546f); no `<rect>`, no `style` on the root (transparent background) | ✅ Pass |
| BG-SVG-P-04 | Only drawing elements | Only `svg`, `g`, `path`, `circle` (and other plain shapes) | ✅ Pass |
| BG-SRV-P-01 | Pattern served | `GET /images/pattern.svg` → 200, `image/svg+xml`, same bytes as the file, `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'` | ✅ Pass |
| BG-SRV-P-02 | Stylesheet served | `GET /styles.css` → 200, `text/css`, both headers, contains `url('/images/pattern.svg')` | ✅ Pass |
| BG-CSS-P-01 | Three layers in order | Blush glow at top-right, warm glow at bottom-left, then the pattern; repeat `no-repeat, no-repeat, repeat` | ✅ Pass |
| BG-CSS-P-02 | Tile size matches | `background-size: auto, auto, 240px 240px`, taken from the SVG's width/height | ✅ Pass |
| BG-CSS-P-03 | Exactly that file | The only `url()` in `styles.css` is `/images/pattern.svg`, once | ✅ Pass |
| BG-CSS-P-04 | Solid fallback | `body { background-color: var(--bg) }`, `--bg` is a solid hex colour, `:root` keeps `background: var(--bg)` | ✅ Pass |
| BG-CSS-P-05 | Header | White, alpha between 0.9 and 1 (0.92), `backdrop-filter: blur(Npx)`, still sticky | ✅ Pass |
| BG-CON-P-01 | Body text contrast | `--text` on the worst-case background ≥ 4.5:1 (9.62:1) | ✅ Pass |
| BG-CON-P-02 | Grey text contrast | `--muted` on the worst-case background ≥ 4.5:1 | ❌ Fail (3.81:1) → fixed, ✅ Pass (4.65:1). See BG-BUG-01 |
| BG-PG-P-01 | Page lists | 13 pages in `public/`, 4 admin views (fails if a page is added, so it gets checked) | ✅ Pass |
| BG-PG-P-02 | Customer pages (×13) | Each links `/styles.css` exactly once; no inline body/header background | ✅ Pass |
| BG-PG-P-03 | Admin views (×4) | Each links `/styles.css` once; their `<style>` doesn't override body/header background | ✅ Pass |
| BG-PG-P-04 | Admin pages served (×4) | `/admin`, `/admin/cakes`, `/admin/customers`, `/admin/reviews` with the owner login → 200, both headers, stylesheet link | ✅ Pass |

### Negative
| ID | Description | Expected result | Result |
|---|---|---|---|
| BG-SVG-N-01 | No active content | No `<script>`, `<foreignObject>`, `<style>`, `<a>`, `<use>`, `<image>`, `<iframe>`, `<animate>`, no `on…=` attributes | ✅ Pass |
| BG-SVG-N-02 | No outside references | No `href`, `url()`, `@import`, `javascript:`, `data:` or `http(s)://` (except the SVG namespace) | ✅ Pass |
| BG-SVG-N-03 | Checker rejects bad XML | Unclosed/mismatched tags, unquoted or duplicate attributes, two roots, text outside root, `&nbsp;`, DOCTYPE/ENTITY, `--` in a comment all rejected | ✅ Pass |
| BG-SRV-N-01 | Mistyped paths (×6) | `/pattern.svg`, `/images/pattern`, `/images/pattern.svgz`, `/images/pattern.svg/`, `/images/`, `/images` → 404 with both headers, no redirect | ✅ Pass |
| BG-SRV-N-02 | Writing the file (×3) | `POST`, `PUT`, `DELETE /images/pattern.svg` → 404 with both headers; file unchanged | ✅ Pass |
| BG-CSS-N-01 | Not undone later | No later `body` rule sets `background`/`background-image`; the `background` shorthand (which would reset the layers) isn't used in the rule | ✅ Pass |

### Boundary
| ID | Description | Expected result | Result |
|---|---|---|---|
| BG-SVG-B-01 | File size | Under 4096 bytes (it is 1127) | ✅ Pass |
| BG-SVG-B-02 | Faint | Every mark drawn at opacity > 0 and ≤ 0.15; the two groups are exactly 0.13 and 0.10 | ✅ Pass |
| BG-CSS-B-01 | Faint glows | Each glow colour alpha > 0 and ≤ 0.10, fading to `transparent` | ✅ Pass |
| BG-CON-B-01 | Body text on plain colours | `--text` ≥ 4.5:1 on `--bg` and on white | ✅ Pass |
| BG-CON-B-02 | Grey text on plain colours | `--muted` ≥ 4.5:1 on `--bg` (6.24) and on white (6.58) | ✅ Pass |

### Edge
| ID | Description | Expected result | Result |
|---|---|---|---|
| BG-SVG-E-01 | No cut-off at tile seams | Every point of every path and circle, plus half the stroke width, lies inside 0–240 | ✅ Pass |
| BG-SVG-E-02 | Path reader self-check | Relative `l v h q z` commands give the right absolute points | ✅ Pass |
| BG-SRV-E-01 | HEAD request | 200, `image/svg+xml`, both headers, empty body | ✅ Pass |
| BG-CSS-E-01 | Cards stay white | `.cake-card`, `.faq`, `.review`, `.contact-item`, `.menu-panel` keep `background: var(--surface)` | ✅ Pass |
| BG-CSS-E-02 | Menu panel position | `.menu-panel` is `absolute`, never `fixed` (a `backdrop-filter` header would trap a fixed panel inside itself) | ✅ Pass |
| BG-CSS-E-03 | Dark-mode browsers | `:root` sets both text colour and background; no `prefers-color-scheme` or dark `color-scheme` that could half-apply | ✅ Pass |
| BG-CON-E-01 | Contrast maths self-check | Worst case is darker than `--bg`; black/white ≈ 21:1, #777 on white < 4.5:1 | ✅ Pass |

## 2. Execution
- **Automated tests:** new `test/background.test.js` (60 tests, Node built-ins only). It reads the real SVG and CSS, parses the SVG with a small strict XML checker, and starts the real app (`createApp` with an `':memory:'` database) on a random local port; every request has a 5-second timeout. `data/cakes.db` is never touched.
- **Existing tests reviewed:** the earlier CSS tests in `footer.test.js` and `nav.test.js` still pass with the new rules; none needed changing. The `--muted` change passed the whole suite unchanged.
- **Mutation checks:** 7 deliberate breakages of the SVG/CSS, each run against `test/background.test.js` and then restored (files compared byte for byte): pattern opacity 0.4 (2 tests failed), `<script>` added (2), a dot moved off the tile edge (1), tile size 200px (1), header alpha 0.8 (1), `background-color` fallback removed (1), blush glow alpha 0.30 (2). All caught.
- **Manual checks:** the coordinator checked 1280 px and 375 px (menu, about, specials) before this run: pattern faint, text readable, no sideways scroll, no console errors. No browser was used in this run. BG-01 to BG-11 were added to `TEST_CASES.md` (desktop, header while scrolling, phone, grey text, dark-mode browser, slow connection, pattern blocked, admin pages, short pages, the SVG on its own, print).

Test run output (last lines):
```
# tests 2140
# suites 194
# pass 2139
# fail 0
# cancelled 0
# skipped 0
# todo 1
# duration_ms 8172.5872
```
Before this run: 2080 tests, 2079 pass, 1 todo (as reported by the coordinator).

## 3. Bugs

### Fixed
| ID | Problem | Cause | Fix | Regression test |
|---|---|---|---|---|
| BG-BUG-01 | Grey text (heading intros, "Orders need at least 2 days' notice.", hints, review dates, step labels) fell to **3.81:1** contrast on the worst spot of the new background, below the 4.5:1 minimum. Even over a single pattern line with no glow it was 4.35:1. | `--muted` (#7a6660) only had 5.11:1 on plain cream; the pink pattern and glows used up that margin. | `public/styles.css`: `--muted` changed from `#7a6660` to `#6c5953` (slightly darker grey-brown), with a comment. Now 4.65:1 worst case, 6.24:1 on cream, 6.58:1 on white. Side effect: the disabled "Coming soon" button text goes from 4.04:1 to 4.94:1. | BG-CON-P-02 |

Alternative if the owner prefers the old grey: make the pattern and glows fainter instead; the same test will tell whether it is enough.

### Open (not fixed)
None in the requested scope.

## 4. Notes and risks
- **Link colour (outside the requested check):** `--accent-dark` (#9e3f57, used for links) is **4.49:1** in the strict worst case (both glows at full strength plus a pattern line), just under 4.5:1; 6.03:1 on plain cream. On a real page the glows don't overlap, so real spots are above 4.5:1. Changing the brand colour is a design decision, so it was left alone; no test enforces it.
- The bottom-left warm glow sits mostly behind the dark footer on customer pages (the footer is at the bottom of `body`), so it is only visible on admin pages, which have no footer. Cosmetic.
- `backdrop-filter` makes the header the containing box for any `position: fixed` element inside it. The menu panel is `absolute`, so nothing changes today; BG-CSS-E-02 guards it.
- Older browsers without `backdrop-filter` simply show the 0.92 white header, which is still readable.
