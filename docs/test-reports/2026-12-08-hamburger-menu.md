# Test report: Hamburger menu in the customer page headers

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | Uncommitted front-end change: the header links on `index`, `specials`, `track`, `order`, `confirmation` and `login.html` become a ☰ menu (`public/js/nav.js`, new); header markup on the six pages; menu CSS at the end of `public/styles.css`; `account.js` working inside the new header |
| **Test command** | `node --test` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 1340 tests: 1339 passed, 0 failed, 0 skipped, 1 todo (older open bug ACC-BUG-03) |

## Summary
We tested the new ☰ menu: how it opens and closes (mouse, Escape, click outside, tabbing out, choosing a link), the header markup on all six pages, the "Log in" button next to it, and that no code uses `innerHTML`. The 54 cases (126 automated tests) all pass. The tests run the real `nav.js` against each page's real header. They also caught all 8 ways we deliberately broke `nav.js`. A real Chrome browser confirmed the menu works and that no page scrolls sideways at 320 and 375 px wide. One small bug came from the new sticky header: a jump to a section of a page (for example `#valentines` on the specials page) hid the section's heading under the header. A one-line CSS fix solved it. No existing tests broke, and no bugs are left open from this change. After the first round, the coordinator changed `nav.js` to close the menu on `pointerdown` outside it rather than `click` (for iPhones) and removed two CSS rules that no longer matched anything. Eight tests that pretended to click outside were updated, and four new ones added (section 2, "Update"). Screen-reader and real-phone checks still need doing by hand (H-10 to H-12, H-15).

## 1. Test cases

| Category | Cases (IDs) | Automated tests | Passed | Failed | Not run |
|---|---|---|---|---|---|
| Positive | 24 | 79 | 79 | 0 | 0 |
| Negative | 16 | 28 | 28 | 0 | 0 |
| Boundary | 2 | 2 | 2 | 0 | 0 |
| Edge | 12 | 17 | 17 | 0 | 0 |
| **Total** | **54** | **126** | **126** | **0** | **0** |
| Browser checks (headless Chrome, this run) | 6 | – | 5 + 1 fixed | 0 after fix | – |
| Manual cases added to `TEST_CASES.md` | 20 (H-01 to H-20) | – | – | – | 14 (see section 2) |

ID parts: `NAV` = `nav.js` behaviour, `HDR` = header markup, `HDR-ACC` = `account.js` in the new header, `HDR-SEC` = no `innerHTML`, `HDR-CSS` = styles, `HDR-SRV` = served by the app. Cases marked "×6" run once per page. Expected results come from the change description, not from the code.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| NAV-P-01 | Starts closed | Load the page | No `.open`, `aria-expanded="false"`, label "Open menu" | ✅ Pass |
| NAV-P-02 | Button opens | Click ☰ | `.open`, `aria-expanded="true"`, label "Close menu", focus on "Our cakes" | ✅ Pass |
| NAV-P-03 | Button closes | Click ☰ twice | Closed state again; focus stays on the button | ✅ Pass |
| NAV-P-04 | Escape closes | Open, focus "Special occasions", Escape | Closed, focus back on ☰ | ✅ Pass |
| NAV-P-05 | Click or tap outside closes | Open, press on `<main>` (pointerdown, then click) | Closed; nav.js moves no focus | ✅ Pass |
| NAV-P-06 | Focus leaving closes | Open, focus last link, then a button in the page | Closed; focus stays on the page button | ✅ Pass |
| NAV-P-07 | Choosing a link closes (×3 links) | Open, click each link | Closed | ✅ Pass |
| NAV-P-08 | Works with each page's header (×6) | Open, then Escape, on each page | Opens with focus on "Our cakes"; Escape closes, focus on ☰ | ✅ Pass |
| HDR-P-01 | Header order (×6) | Parse header | logo → Log in → nav (login: logo → nav); logo goes to `/` | ✅ Pass |
| HDR-P-02 | Nav landmark (×6) | – | `<nav aria-label="Main">` | ✅ Pass |
| HDR-P-03 | Toggle button (×6) | – | `type="button"`, `aria-expanded="false"`, `aria-controls="site-menu"`, `aria-label="Open menu"`, 3 `.bar` spans, no text | ✅ Pass |
| HDR-P-04 | Button ↔ panel link (×6) | Follow `aria-controls` | Points to the `<ul class="menu-panel">` inside the same nav | ✅ Pass |
| HDR-P-05 | Menu links (×6) | – | Exactly Our cakes `/`, Special occasions `/specials.html`, Track my order `/track.html`, each in an `<li>` | ✅ Pass |
| HDR-P-06 | Current page (×6) | – | `aria-current="page"` only on index → Our cakes, specials, track; none on order, confirmation, login | ✅ Pass |
| HDR-P-07 | No stray header links (×6) | – | Only the logo and Log in outside the menu | ✅ Pass |
| HDR-P-08 | Script tag (×6) | – | `<script type="module" src="/js/nav.js">` exactly once, after the header | ✅ Pass |
| HDR-P-09 | Log in link (×5, not login) | – | One `#account-link` "Log in" → `/login.html`, outside the nav; `account.js` loaded | ✅ Pass |
| HDR-ACC-P-01 | Logged in (×5) | Run real `account.js`, customer "Asha" | Link replaced by "Hi, Asha" + Log out, before the nav; menu still opens; clicking Log out closes it | ✅ Pass |
| HDR-ACC-P-02 | Logged out | `order.html?cake=3` | Stays "Log in", `href=/login.html?next=%2Forder.html%3Fcake%3D3` | ✅ Pass |
| HDR-CSS-01 | Panel hidden until open | Read CSS | `.menu-panel` `visibility: hidden`; `.site-nav.open .menu-panel` visible | ✅ Pass |
| HDR-CSS-02 | Reduced motion | Read CSS | `prefers-reduced-motion` turns transitions off | ✅ Pass |
| HDR-CSS-03 | Phones | Read CSS | Under 480 px: `.account .hello` hidden, panel `left/right: 16px` | ✅ Pass |
| HDR-CSS-04 | Sticky header | Read CSS | `.site-header { position: sticky; top: 0` | ✅ Pass |
| HDR-SRV-01 | Served | GET `/js/nav.js` and the 6 pages from an in-memory app | 200, JavaScript type, `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, same bytes as the file; every page has the nav | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| NAV-N-01 | Escape while closed | Focus a page button, Escape | Nothing changes; focus not moved to ☰ | ✅ Pass |
| NAV-N-02 | Other keys (×6) | `Enter`, space, `Tab`, `ArrowDown`, `Esc`, `escape` while open | Menu stays open | ✅ Pass |
| NAV-N-03 | Click inside the panel, not on a link | Click the panel, then an `<li>` | Stays open | ✅ Pass |
| NAV-N-04 | Focus moves within the nav | Link → link → ☰ | Stays open | ✅ Pass |
| NAV-N-05 | Window loses focus | `focusout` with no new target | Stays open | ✅ Pass |
| NAV-N-06 | Events while closed | Outside click, focusout | Nothing changes, no focus moved | ✅ Pass |
| NAV-N-08 | Plain click outside, no pointerdown | Open; a `click` alone on a page button and on `<main>` (what keyboard Enter sends) | Stays open; no `click` listener on the document | ✅ Pass |
| NAV-N-09 | Pointerdown inside the nav | Open; `pointerdown` on the button, a bar, the panel, a list item, a link, the nav | Stays open each time | ✅ Pass |
| NAV-N-10 | Pressing the open button | Open, press the button again | Closed (the pointerdown doesn't close it, so the click doesn't open it again) | ✅ Pass |
| NAV-N-07 | Markup missing (×3) | No nav / nav without button / nav without panel | No error, no page-wide listeners, button does nothing | ✅ Pass |
| HDR-N-01 | Login page | – | No `#account-link`, no `account.js` | ✅ Pass |
| HDR-N-02 | Old link removed | `order.html` header | No "← Back to menu"; "Our cakes" in the menu instead | ✅ Pass |
| HDR-ACC-N-01 | `account.js` on the login header | Logged-in reply | Header unchanged (logo, nav) | ✅ Pass |
| HDR-SEC-01/03 | `nav.js` is safe | Read source | No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`; never creates elements or sets text | ✅ Pass |
| HDR-SEC-02 | Page scripts (×6) | Read each page | None of the above in any inline script | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| NAV-B-01 | Panel with no links | Remove all `<li>`, click ☰ | Opens without error; focus stays on ☰ | ✅ Pass |
| NAV-B-02 | First link is the current page | `index.html`, open | Focus goes to "Our cakes" (`aria-current="page"`) | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| NAV-E-01 | Opening press bubbles to `document` | Press ☰ (pointerdown and click both reach the document listeners) | Still open; the document listens for `pointerdown` | ✅ Pass |
| NAV-E-02 | Click lands on a bar `<span>` | Click a `.bar` twice | Opens, then closes | ✅ Pass |
| NAV-E-03 | Click lands inside a link | Click a child of "Track my order" | Closes | ✅ Pass |
| NAV-E-04 | Fast repeated clicks | 7 clicks | Class, `aria-expanded` and label always agree | ✅ Pass |
| NAV-E-05 | Mixed sequence | Open → Escape → open → press outside → open | Open, focus on "Our cakes" | ✅ Pass |
| NAV-E-06 | Escape with focus outside the open menu | Focus on `<body>`, Escape | Closes, focus on ☰ | ✅ Pass |
| NAV-E-07 | Links untouched | Use the menu on `track.html` | Link text, `href`, `aria-current` unchanged | ✅ Pass |
| NAV-E-08 | Tap on the bare page | Open, `pointerdown` on `<body>` | Closed | ✅ Pass |
| HDR-E-01 | Unique ids (×6) | All `id="…"` in the page | No duplicates; `site-menu` present | ✅ Pass |
| HDR-E-02 | Same header everywhere | Compare 6 headers minus `aria-current` and Log in | Identical | ✅ Pass |
| HDR-ACC-E-01 | Name with HTML | Name `<img src=x onerror=alert(1)>` | Shown as text, no child elements | ✅ Pass |
| HDR-CSS-05 | Sticky header vs. jumps (regression NAV-BUG-01) | Read CSS | `html { scroll-padding-top }` ≥ 74 px (header height) | ✅ Pass (failed before fix) |

## 2. Execution
- **Automated tests:** new file `test/nav.test.js` (122 tests). It parses each page's real `<header>` into a small fake DOM, where events bubble up to `document` and `focus()` fires `focusout` like a browser. The real `nav.js` and `account.js` then run against it. The fake elements throw if `innerHTML`, `outerHTML` or `insertAdjacentHTML` is used. One test starts the app on an in-memory database. No existing tests needed changes. The older header tests (ACC-UI-P-02, SPC-PG-P-11, SPC-HDR-P-01, TRK-P-03/03b) all still pass, because they look for link fragments that still exist inside the menu. The new HDR tests add checks on where those links sit and how they are wired up.
- **Update (coordinator change to `pointerdown`):** with the new `nav.js`, 8 tests failed (1336 tests: 1327 passed, 8 failed, 1 todo). They were NAV-P-05, NAV-E-01, NAV-E-05 and HDR-ACC-P-01 ×5. Each one only pretended to click outside the menu, or (NAV-E-01) expected a document `click` listener. None of them showed a real problem. In the tests, a mouse click or tap now sends `pointerdown`, then focus, then `click`, in the same order as a browser. Keyboard Enter or Space still sends only `click`. New: NAV-N-08, NAV-N-09, NAV-N-10 and NAV-E-08. We broke the new code 3 ways, one at a time, and restored it afterwards: put back the document `click`, closed on a pointerdown inside the nav, ignored pointerdown. Every one made tests fail (3, 5 and 3 failures). In headless Chrome at 375 px, with mouse and with touch emulation: ☰ opens; a click or tap on plain text (`.lead`) closes; touching down on a menu link keeps it open; pressing ☰ twice leaves it closed. All pass. Removing the two CSS rules broke no tests.
- **Mutation check:** we broke `nav.js` 8 ways, one at a time, and restored it afterwards: no focus on open, no focus back on Escape, outside-click check removed, focusout without a target closes, link click doesn't close, label never changes, Escape when closed moves focus, `aria-expanded` stuck on "true". Every one made tests fail (2 to 30 failures each).
- **Browser checks (headless Chrome via the DevTools protocol, throwaway server on an in-memory database, port 3917):**

  | Check | What was seen | Result |
  |---|---|---|
  | No sideways scroll, all 6 pages at 320 / 375 / 1000 px | `scrollWidth` = `clientWidth` on every page; header 74 px tall; ☰ 16 px from the right edge | ✅ Pass |
  | Click ☰ at 375 px | Open, `aria-expanded="true"`, "Close menu", focus on "Our cakes", panel visible from x 16 to 359 | ✅ Pass |
  | Tab, then Escape | Focus "Special occasions"; Escape → closed, focus on ☰ | ✅ Pass |
  | Click outside; Tab out past the last link | Closed both times; Tab out lands on "See special occasions" | ✅ Pass |
  | Tab from ☰ while closed | Goes to "See special occasions" (hidden links are skipped) | ✅ Pass |
  | Jump to `#valentines` on `/specials.html` | Before the fix: section top 0.36 px, under the 74 px header (heading hidden). After: section top 90 px at 320, 375 and 1000 px | ❌ → ✅ Fixed |

- **Manual cases:** `TEST_CASES.md` has a new "Header menu" section, H-01 to H-20: mouse, keyboard (H-05 to H-09), screen reader (H-10 to H-12), logged in, phones, iPhone tap outside, sticky header, the NAV-BUG-01 jump, reduced motion, 200% zoom, and the old link being gone. T-01, SP-01, L-01 and L-16 now say to open the ☰ menu, and the G-03 count is now 1340. H-04 and H-15 were updated for the `pointerdown` change.
- **Not run (14 of H-01 to H-20):** H-10, H-11 and H-12 (no screen reader here), H-15 (no real phone), H-18 (system reduced-motion setting), H-19 (zoom), and H-01, H-02, H-03, H-05, H-06, H-13, H-16 and H-20, which were not walked through step by step this cycle (you checked open/close, links and `aria-current` yourself). The browser checks above cover H-04, H-07, H-08, H-09, H-14 and H-17.

Test run output (last lines, after the `pointerdown` update):
```
ℹ tests 1340
ℹ suites 144
ℹ pass 1339
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 1
ℹ duration_ms 11204.7264
```
Before this cycle the suite was 1214 tests: 1213 passed, 0 failed, 1 todo.

## 3. Bugs

### Fixed
| Bug ID | Found by case | What was wrong | Root cause | Fix (file) | Regression test |
|---|---|---|---|---|---|
| NAV-BUG-01 | Browser check "Jump to `#valentines`", H-17 | With the new sticky header, a jump to a section of a page left its heading hidden under the 74 px header | The change made the header `position: sticky`, but the browser still scrolled targets to the very top of the window | Added `html { scroll-padding-top: 90px; }` next to the sticky rule in `public/styles.css` | `test/nav.test.js` HDR-CSS-05 |

Low impact today: arriving at `/specials.html#…` from another page doesn't scroll at all, because the sections are drawn after the page loads (that was already true before this change). In Chrome, Shift+Tab already scrolled focused items to mid-screen. Other browsers may scroll focus to the top edge, so the fix protects those cases too.

### Open (not fixed)
None from this change. ACC-BUG-03 (emoji counted as 2 characters in passwords) is still open from an earlier cycle.

## 4. Notes and risks
- **iPhone tap outside (H-15): addressed.** `nav.js` now closes the menu on `pointerdown` outside it instead of `click`, because iOS Safari may not send a `click` to the document for taps on plain text. Automated tests and headless Chrome (touch emulation) pass. A real iPhone check (H-15) is still needed. Side effect: a finger that touches outside the menu to start scrolling now closes it too. That is normal for menus like this.
- **Without JavaScript** the three links can't be reached, because the panel stays hidden. This is a design choice; making the menu work without JavaScript would need a decision.
- **Specials banner link:** "See special occasions" goes to `/specials.html#christmas`, but the browser can't scroll there, because the section doesn't exist yet when the page loads. This was already true before this change. Christmas is the first section, so it doesn't show today. It would matter once a later occasion is the "next" one.
- **Leftover CSS:** the coordinator has removed `.site-header .inner > a:not(.logo)` and `.inner > a[aria-current]`, which no longer matched anything. No tests changed as a result.
- Changing the button's `aria-label` between "Open menu" and "Close menu" *and* setting `aria-expanded` gives screen readers two signals, for example "Close menu, expanded". It is valid; H-10 is there to check how it sounds.
