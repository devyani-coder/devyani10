# Test report: Smaller, even cake photos and bakery background

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | Uncommitted visual change in `public/styles.css` and `public/images/pattern.svg`. (1) Cake photos: `.menu-grid` cards at least 200px wide with an 18px gap; `.cake-photo` gets `overflow: hidden` so its 4:3 shape wins over the photo's own size; the photo is `display: block`; at 480px and below the box is 16:10 and the emoji placeholder 3.2rem. Used by the menu (`/`) and specials (`/specials.html`) cards. (2) Background: the pattern is redrawn as a 280×280 tile of bakery items in cocoa brown #8b5e3c (lines at opacity 0.14, dots 0.10); the glows are now honey `rgba(214,160,92,0.12)` top-right and rose `rgba(194,84,111,0.06)` bottom-left. Header unchanged. |
| **Test command** | `node --test --test-timeout=60000 --test-reporter=tap` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 2162 tests: 2161 passed, 0 failed, 0 skipped, 1 todo (older open bug ACC-BUG-03) |

## Summary
We checked that every cake photo now sits in a box of the same shape (4:3, or 16:10 on phones), that four cards fit across a wide screen and one on a phone, that nothing makes the page scroll sideways from 320px to 1920px, and that the menu and specials pages both use these rules. For the new background we kept all the earlier safety checks (valid, small file; no scripts, event handlers, `<foreignObject>` or outside links; nothing cut off at the tile edges, now including rotated items; served as `image/svg+xml` with the anti-framing headers; solid cream fallback) and updated the values to the new tile and glows. Text contrast still passes: body text 9.43:1, grey text 4.56:1 on the strictest worst case. **No bugs were found in the change; nothing in the site's code was changed.** One thing to know: the link colour passes on every real spot of the page (4.68:1) but only reaches 4.41:1 on the strict "both glows on one spot" test, which can't happen on a real page.

## 1. Test cases

New and updated cases in this cycle (the other 51 background tests were re-run unchanged and pass).

| Category | Cases | Automated tests | Passed | Failed | Not run |
|---|---|---|---|---|---|
| Positive | 11 | 12 | 12 | 0 | 0 |
| Negative | 4 | 5 | 5 | 0 | 0 |
| Boundary | 8 | 8 | 8 | 0 | 0 |
| Edge | 6 | 6 | 6 | 0 | 0 |
| **Total** | **29** | **31** | **31** | **0** | **0** |
| Mutation checks (code broken on purpose, then restored) | 13 | – | 10 caught | 3 not real breaks (see section 2) | – |
| Manual cases in `TEST_CASES.md` | 10 new (PH-01 to PH-08, BG-12, BG-13), 3 updated (BG intro, BG-01, BG-04) | – | – | – | 10 (no browser in this run, as asked) |

ID parts: `PH` = cake photos (`test/cake-photos.test.js`), `BG-SVG` = pattern file, `BG-CSS` = background rules, `BG-CON` = text contrast (`test/background.test.js`). Layout numbers are worked out from the CSS itself: `main` is at most 1000px wide with 16px padding each side, cards have a 1px border, and the grid fits as many 200px columns (18px gaps) as there is room for.

### Positive
| ID | Description | Expected result | Result |
|---|---|---|---|
| PH-P-01 | Grid rule | `.menu-grid`: `display: grid`, `repeat(auto-fill, minmax(200px, 1fr))`, `gap: 18px`; no other rule changes it | ✅ Pass |
| PH-P-02 | Photo box | `.cake-photo`: `aspect-ratio: 4 / 3`, `overflow: hidden`, placeholder `4rem` | ✅ Pass |
| PH-P-03 | Photo fills box | `.cake-photo img`: `display: block`, `width`/`height: 100%`, `object-fit: cover` (desktop and phone) | ✅ Pass |
| PH-P-04 | Phone rule | Exactly one `@media (max-width: 480px)` rule for `.cake-photo`: `aspect-ratio: 16 / 10`, `font-size: 3.2rem`; it comes after the base rule so it wins; `overflow: hidden` still applies | ✅ Pass |
| PH-P-05 | Both pages (×2) | `index.html` and `specials.html` build `article.cake-card` inside `.menu-grid` with `div.cake-photo` as its first child | ✅ Pass |
| BG-SVG-P-02 | Tile size (updated) | `width`/`height` 280, `viewBox="0 0 280 280"` | ✅ Pass |
| BG-SVG-P-03 | Colour (updated) | At least 20 marks; every stroke/fill is `none` or cocoa #8b5e3c; rects are unfilled outlines no bigger than 70×70; no `style`/`fill` on the root (transparent) | ✅ Pass |
| BG-SVG-P-04 | Elements (updated) | Only `svg`, `g`, `path`, `circle`, `rect` | ✅ Pass |
| BG-CSS-P-01 | Layers (updated) | Exactly `radial-gradient(900px 520px at 100% 0%, rgba(214, 160, 92, 0.12), transparent 65%)`, then `radial-gradient(800px 480px at 0% 100%, rgba(194, 84, 111, 0.06), transparent 65%)`, then the pattern | ✅ Pass |
| BG-CSS-P-02 | Tile size in CSS (updated) | `background-size: auto, auto, 280px 280px` (taken from the SVG) | ✅ Pass |
| BG-CON-P-03 | Link colour (new) | `--accent-dark` ≥ 4.5:1 on the darkest real spot (strongest pattern line plus both glows as they really fall, sampled on 32 page sizes from 320×600 to 1920×3000): 4.68:1 | ✅ Pass |

### Negative
| ID | Description | Expected result | Result |
|---|---|---|---|
| PH-N-01 | No fixed photo height | No rule gives `.cake-photo` a `height`/`min-height`/`max-height` or any `overflow` other than `hidden`; admin `<style>` blocks don't touch `.cake-photo`/`.menu-grid` | ✅ Pass |
| PH-N-02 | Cards line up | `.cake-card` has no fixed height, keeps `overflow: hidden`, flex column; the grid doesn't override `align-items` | ✅ Pass |
| PH-N-03 | No inline size (×2) | On both pages the photo `<img>` gets only `src`, `alt`, `loading`; no inline `style`, no page `<style>` | ✅ Pass |
| BG-SVG-N-04 | Only rotations (new) | Every `transform` in the tile is `rotate(…)`, which the seam check understands; `translate`, `scale`, `matrix`, `skewX` and chained transforms are rejected by the checker | ✅ Pass |

### Boundary
| ID | Description | Expected result | Result |
|---|---|---|---|
| PH-B-01 | 1280px wide | 968px of content → 4 columns, photo 226.5 × ~170px (owner measured 227×170) | ✅ Pass |
| PH-B-02 | 375px wide | 1 column, photo 341 × ~213px, 16:10 (owner measured 342×214) | ✅ Pass |
| PH-B-03 | Breakpoint | 480px → 16:10 and 3.2rem; 481px → 4:3 and 4rem | ✅ Pass |
| PH-B-04 | No sideways scroll | Every width from 320 to 1920px fits; 232px is the narrowest that fits one card, 231px would not | ✅ Pass |
| PH-B-05 | Column steps | 1 column up to 449px, 2 from 450, 3 from 668, 4 from 886; still 4 at 1000 and 1920 | ✅ Pass |
| BG-SVG-B-02 | Faint (updated) | Every mark at opacity > 0 and ≤ 0.15; groups exactly 0.14 and 0.10 | ✅ Pass |
| BG-CSS-B-01 | Faint glows (updated) | Each glow alpha > 0 and ≤ 0.12, fading to `transparent` | ✅ Pass |
| BG-CON-B-03 | Link colour on plain colours (new) | `--accent-dark` ≥ 4.5:1 on `--bg` (6.03) and white (6.36) | ✅ Pass |

### Edge
| ID | Description | Expected result | Result |
|---|---|---|---|
| PH-E-01 | Mixed photo shapes | Read from the JPEG headers: 6 starter photos, Red Velvet portrait, and portrait, square and landscape all present (so the fixed box really matters) | ✅ Pass |
| PH-E-02 | 450–480px band | Two cards per row, each ≥ 200px wide, photos 16:10 | ✅ Pass |
| PH-E-03 | Placeholder | No photo → 🎂 on the menu, the occasion emoji on specials, in the same `.cake-photo` box | ✅ Pass |
| BG-SVG-E-01 | No cut-off (updated) | Every path point (incl. curve control points), circle and rect corner, after its `rotate()`, plus half the stroke, stays inside 0–280 | ✅ Pass |
| BG-SVG-E-02 | Checker self-test (updated) | Path reader handles `C`/`c` curves; rotation maths correct; a rect rotated off its place is reported where it really lands | ✅ Pass |
| BG-CON-E-02 | Glows meeting (new) | On small pages (e.g. 320×600) the two glows do overlap a little, but at every sampled point the background is no darker than the honey corner alone | ✅ Pass |

## 2. Execution
- **Automated tests:**
  - New `test/cake-photos.test.js` (18 tests): reads `styles.css` with a small reader that understands `@media` blocks and works out the final value of each property at a given screen width, then does the grid maths; reads the menu and specials page scripts and the JPEG headers of the starter photos. No server, browser or database.
  - Updated `test/background.test.js` (60 → 64 tests): new tile size, cocoa colour, `rect` and `rotate()` support in the seam check (with a self-test), new glow values, and the new contrast checks. The app still runs with `createApp` and an `':memory:'` database on a random local port, 5-second timeout per request. All safety checks kept unchanged.
  - The old failures were checked one by one before updating: all 7 were pinned values (240 tile, `--accent` stroke, no `<rect>`, opacity 0.13, glow colours, glow alpha ≤ 0.10) or the seam checker not knowing `<rect>`. None was a real problem in the new pattern.
- **Mutation checks** (files copied aside, broken, tests run, copied back; `cmp` confirmed both files restored byte for byte): remove `overflow: hidden` → PH-P-02/P-04 fail; grid back to 240px → 5 PH tests fail; remove the phone rule → 4 fail; drop `display: block` → PH-P-03 fails; a sprinkle pushed past the right edge → BG-SVG-E-01 fails at 282,189; whisk rotated off the tile → E-01 fails at -14,-3; a `translate()` → E-01 and N-04 fail; stroke back to rose → P-03 fails; opacity 0.3 → B-02, CON-P-02, CON-P-03 fail; lighter link colour #a8455e → CON-P-03 fails. Three tries were not caught because the item really stayed inside the tile, so they are not misses: rolling pin turned −90°, whisk rotated about a different centre (120,20), and a sprinkle moved only to x=279.65.
- **Not run:** the manual cases PH-01 to PH-08, BG-12, BG-13 (no browser launches in this run, as asked). The owner's own measurements (227×170 at 1280px, 342×214 at 375px, no sideways scroll) agree with PH-B-01 and PH-B-02 to within a pixel.

Test run output (last lines):
```
1..168
# tests 2162
# suites 197
# pass 2161
# fail 0
# cancelled 0
# skipped 0
# todo 1
# duration_ms 12672.2676
```

## 3. Bugs

### Fixed
None. No production code was changed in this cycle.

### Open (not fixed)
None from this change. Notes for the owner below.

## 4. Notes and risks
- **Contrast, as asked.** Strict worst case (strongest pattern line plus both glows at full strength on one spot): body text 9.43:1, grey text `--muted` 4.56:1 (was 4.65:1), link colour `--accent-dark` **4.41:1** (was 4.49:1 with the old background, so it was already under 4.5 on this measure). On real spots of the page (glows as they actually fall) the worst is the honey corner over a pattern line: `--muted` 4.84:1, `--accent-dark` 4.68:1. So neither falls below 4.5:1 anywhere on a real page, but `--accent-dark` has little room: a slightly stronger honey glow or darker pattern would push it under. Darkening it to e.g. #963c54 would give 4.74:1 even on the strict measure; that is a brand-colour choice, so it was left alone.
- **Older, outside this change:** `--accent` (#c2546f) is 4.38:1 on white, used for the bold "Short recipe" link on cake cards and the logo accent. Slightly under 4.5:1 for normal-size text. Not caused by this change; worth a look if the colours are revisited.
- **Comment wording:** the CSS comment says "Phones show one card per row", but from 450 to 480px wide there are two cards per row (with 16:10 photos, each at least 200px wide, see PH-E-02). It looks fine by the numbers; PH-05 checks it by eye.
- The layout maths assumes no vertical scrollbar width; on desktop browsers with a classic scrollbar the content is ~15px narrower, which only moves the column steps a little (e.g. 4 columns from ~901px instead of 886px).
- The previous background report (`2026-12-08-site-background.md`) describes the old 240px rose pattern; this report supersedes its values.
