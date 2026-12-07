# Test report: Owner's customers page (`/admin/customers`)

| | |
|---|---|
| **Date** | 2026-12-07 |
| **Scope** | New owner feature (uncommitted): `GET /admin/customers` and `GET /api/admin/customers` in `src/app.js`; the new page `views/admin-customers.html`; the Orders / Cakes / Customers links on `views/admin.html`, `views/admin-cakes.html` and `views/admin-customers.html` |
| **Test command** | `node --test` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 947 tests: 946 passed, 0 failed, 0 skipped, 1 todo (the earlier open bug ACC-BUG-03, not part of this feature) |

## Summary
The new customers page for the owner was tested with 30 cases, which run as 63 automated tests in the new file `test/admin-customers.test.js`. Every test used its own in-memory database and a fixed clock, so the shop's real database was not touched. The login protection, the list contents and order, the order counts, and the rule that no secrets are shown all work as intended. One small bug was found and fixed: the page told the owner that passwords are "never stored", which is wrong (they are stored as a secure hash). Ten manual browser cases were added to `TEST_CASES.md` (U-01 to U-10). They were not run in this cycle.

## 1. Test cases

| Category | Cases | Passed | Failed | Not run |
|---|---|---|---|---|
| Positive | 10 | 10 | 0 | 0 |
| Negative | 8 | 8 | 0 | 0 |
| Boundary | 4 | 4 | 0 | 0 |
| Edge | 8 | 8 | 0 | 0 |
| **Total** | **30** | **30** | **0** | **0** |

ID parts: `CUS-P/N/B/E` = server (HTTP), `CUS-UI` = the page's script and markup, `CUS-NAV` = the admin links. Some cases run as several tests, one per input. CUS-UI-E-04 failed at first and passes now that CUS-BUG-01 is fixed.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| CUS-P-01 | Page with login | `GET /admin/customers` with the admin password | 200 HTML, title "Cake Shop – Customers", `noindex`, `X-Frame-Options: DENY`, `frame-ancestors 'none'` | ✅ Pass |
| CUS-P-02 | Empty list | `GET /api/admin/customers`, no accounts | Exactly `{ customers: [], locale: "en-IN" }`; `Cache-Control: no-store` | ✅ Pass |
| CUS-P-03 | Fields and order | Sign up asha, `"  Ravi "`, meera | Usernames `meera, ravi, asha` (ids 3, 2, 1); each has exactly `id, username, name, created_at, order_count, last_order_at`; date format `YYYY-MM-DD HH:MM:SS`; 0 orders, last order `null` | ✅ Pass |
| CUS-P-04 | Order counts | asha 2 orders logged in, ravi 1, meera 0, plus 2 guest orders (one with meera's name) | asha 2 / latest time, ravi 1, meera 0 / `null`; guest orders never count | ✅ Pass |
| CUS-P-05 | Last order is by time | Second order given an earlier time than the first | `last_order_at` is the later time, not the later id | ✅ Pass |
| CUS-UI-P-01 | Page shows rows | Fake DOM, India time zone, 2 customers | Rows `Ravi S, ravi, 6 Dec 2026, 3, 7 Dec 2026` and `Asha K, asha, 5 Dec 2026, 0, —`; Orders cell has class `num`; "2 customers"; table shown; one `no-store` request | ✅ Pass |
| CUS-UI-P-02 | Empty state | `customers: []` | "No customers have made an account yet."; table stays hidden; no rows | ✅ Pass |
| CUS-UI-P-03 | Starting markup | `views/admin-customers.html` | "Loading customers…", hidden table, headings Name / Username / Joined / Orders / Last order | ✅ Pass |
| CUS-NAV-P-01 | Nav on 3 pages | `admin.html`, `admin-cakes.html`, `admin-customers.html` | Links Orders `/admin`, Cakes `/admin/cakes`, Customers `/admin/customers` in that order; `aria-current="page"` only on the page's own link | ✅ Pass |
| CUS-NAV-P-02 | Nav targets open | Each link's URL with the login | 200 and the right page title | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| CUS-N-01 | No login (5 paths) | `/admin/customers`, `/api/admin/customers`, `/ADMIN/Customers`, `/API/admin/CUSTOMERS`, `/admin/customers/` | 401, `Basic realm="Cake orders"`, frame headers, no customer data | ✅ Pass |
| CUS-N-02 | Bad login (4 kinds × 5 paths) | Wrong password, password in other case, empty password, `Bearer` token | 401 | ✅ Pass |
| CUS-N-03 | Customer cookie | Logged-in customer's `cake_session` cookie | 401 on page and API | ✅ Pass |
| CUS-N-04 | No secrets | Customer with an order (private email/phone) | Response has none of: password hash (or its parts), session token or its hash, password, email, phone; no field names like password/token/hash/email/phone/expires | ✅ Pass |
| CUS-N-05 | Not a static file | `/admin-customers.html`, `/views/admin-customers.html` (even with login) | 404 | ✅ Pass |
| CUS-N-06 | Read-only API | POST/PUT/DELETE/PATCH as a form, then as JSON | 415 for the form, 404 for JSON; customers table unchanged | ✅ Pass |
| CUS-N-07 | Admin disabled | `ADMIN_PASSWORD` unset, and empty | 503 "…disabled…" on both routes | ✅ Pass |
| CUS-UI-N-01 | Fetch fails (5 ways) | Network error, 401, 500, non-JSON 200, 200 without `customers` | "Sorry, the customers could not be loaded. Please refresh the page."; no table, no rows | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| CUS-B-01 | Exactly one order | One logged-in order | Count 1; last order = that order's `created_at` | ✅ Pass |
| CUS-B-02 | Same joining second | Two accounts with identical `created_at` | Newer id first (ravi, asha) | ✅ Pass |
| CUS-UI-B-01 | One customer | 1 customer | "1 customer" (singular), table shown | ✅ Pass |
| CUS-UI-B-02 | Day change in India (4 inputs) | UTC `2026-12-04 18:29:59`, `18:30:00`, `2026-12-31 18:30:00`, `2028-02-28 20:00:00` | 4 Dec 2026, 5 Dec 2026, 1 Jan 2027, 29 Feb 2028 (Joined and Last order) | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| CUS-E-01 | HTML and Unicode names | `<img src=x onerror=alert(1)>`, `आशा कुलकर्णी 🎂` | Returned exactly as typed in JSON | ✅ Pass |
| CUS-E-02 | Cancelled/completed orders | 2 orders, one cancelled, one completed | Count 2 (all linked orders count) | ✅ Pass |
| CUS-E-03 | Logged out customer | Order, log out, guest order | Still listed; count 1 | ✅ Pass |
| CUS-E-04 | HEAD request | `HEAD /api/admin/customers`, no login | 401 | ✅ Pass |
| CUS-UI-E-01 | Browser west of UTC | Los Angeles time zone, UTC `2026-12-05 03:00:00` | 4 Dec 2026 | ✅ Pass |
| CUS-UI-E-02 | HTML shown as text | Name `<img …>`, username `<script>…` | Shown literally via `textContent`; no child elements; no `innerHTML`/`insertAdjacentHTML`/`outerHTML`/`document.write` in the script | ✅ Pass |
| CUS-UI-E-03 | Unicode and zero | Devanagari name with emoji, 0 orders | Name as typed; Orders "0" | ✅ Pass |
| CUS-UI-E-04 | Truthful intro text | Page intro | Does not say passwords are "never stored" | ✅ Pass (failed before fix, CUS-BUG-01) |

## 2. Execution
- **Automated tests:** new file `test/admin-customers.test.js` (63 tests). Server tests start the real app on a random port with an in-memory database. The page script is read from `views/admin-customers.html` and run against a small fake DOM that throws if `innerHTML` is used. Date tests set the time zone (Asia/Kolkata, America/Los_Angeles) only for that test.
- **Checking the tests bite:** four deliberate breakages were tried and then undone: removing the `Z` (UTC) from the page's date parsing (4 tests failed), adding `password_hash` to the query (2 failed), removing the login from `/admin/customers` (18 failed), counting guest orders too (2 failed).
- **Manual or browser checks:** U-01 to U-10 added to `TEST_CASES.md` (login, nav, empty state, new customer, counts, order, special characters, late-evening sign-up, no private data, narrow screen). Not run in this cycle.
- **Existing tests reviewed:** the admin login and frame-header tests in `test/app.test.js` and `test/app-edge.test.js` list `/admin` and `/admin/cakes` only; the new file covers `/admin/customers` the same way, so no changes were needed there.

Test run output (last lines):
```
ℹ tests 947
ℹ suites 109
ℹ pass 946
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 1
ℹ duration_ms 10959.3343
```

## 3. Bugs

### Fixed
| Bug ID | Found by case | What was wrong | Root cause | Fix (file) | Regression test |
|---|---|---|---|---|---|
| CUS-BUG-01 | CUS-UI-E-04 | The page told the owner "Passwords are never stored or shown." Passwords are stored, as a salted hash. | Wording | Now "Passwords are never shown." (`views/admin-customers.html`) | `test/admin-customers.test.js` CUS-UI-E-04 |

One first-run failure was a mistake in the test, not the code: CUS-N-07 "unset" passed `adminPassword: undefined`, which the test helper's default value turned back into the real password. The helper now checks whether the option was given.

### Open (not fixed)
None.

## 4. Notes and risks
- When `ADMIN_PASSWORD` is not set, `/admin/customers` says "Orders page is disabled…" (the shared message). It is correct but mentions the orders page; harmless.
- Order counts include cancelled and completed orders (all orders linked to the account). If the owner wants only active orders, that is a product decision.
- `created_at` comes from SQLite's own clock, not the app's `now`, so tests set times directly in the database.
- The 1 todo test is ACC-BUG-03 from the customer accounts report (emoji count as 2 characters in a password); still open.
