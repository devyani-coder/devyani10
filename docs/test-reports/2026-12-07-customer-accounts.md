# Test report: Customer accounts (log in to order)

| | |
|---|---|
| **Date** | 2026-12-07 |
| **Scope** | New customer accounts (uncommitted): rules and password hashing in `src/customers.js`; login settings in `src/config.js`; the `customers` and `customer_sessions` tables and the `orders.customer_id` upgrade in `src/db.js`; the `/api/account` routes and the link from orders to customers in `src/app.js`; `public/login.html`, `public/js/login.js`, `public/js/account.js`, the header "Log in" button on four pages, and the name/email/phone prefill in `public/js/order.js` |
| **Test command** | `node --test` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 883 tests: 882 passed, 0 failed, 0 skipped, 1 todo (open bug ACC-BUG-03) |

## Summary
The new customer accounts were tested with 90 cases (166 automated tests in the new file `test/accounts.test.js`). Every test used an in-memory or temporary database and a fixed clock that the tests move forward, so the shop's real database and the running server were not touched. Two bugs were found and fixed. The first (ACC-BUG-01): a damaged password entry in the database would have accepted **any** password. The second (ACC-BUG-02): a crafted login link could send a customer to another website after they logged in. One small question needs the owner's decision (ACC-BUG-03: emoji count as two characters in the password length). It is kept as a `todo` test. Sixteen manual browser cases were added to `TEST_CASES.md` (L-01 to L-16). They were not run in this cycle; you had already checked most of these flows by hand.

## 1. Test cases

| Category | Cases | Passed | Failed | Open (todo) | Not run |
|---|---|---|---|---|---|
| Positive | 25 | 25 | 0 | 0 | 0 |
| Negative | 26 | 26 | 0 | 0 | 0 |
| Boundary | 15 | 15 | 0 | 0 | 0 |
| Edge | 24 | 23 | 0 | 1 | 0 |
| **Total** | **90** | **89** | **0** | **1** | **0** |

ID parts: `V` = validation, `H` = password hashing, `A` = HTTP API, `D` = database, `UI` = pages and browser scripts. Many cases run as several tests, one per input. ACC-H-N-01 and ACC-UI-N-01 failed at first and pass now that ACC-BUG-01 and ACC-BUG-02 are fixed.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| ACC-V-P-01 | Valid sign-up is cleaned up | `"  Asha.K_99-x "`, `" My cake 1 "`, `"  Asha Kulkarni  "` | Username `asha.k_99-x`, password unchanged, name trimmed | ✅ Pass |
| ACC-V-P-02 | Allowed usernames (7 inputs) | `abc`, `007`, `a.b`, `a_b`, `a-b`, `x..`, `9-_.` | Accepted as typed | ✅ Pass |
| ACC-V-P-03 | Unicode letters and digits count (4 inputs) | Devanagari with Devanagari digits, Arabic with Arabic-Indic digits, Cyrillic, `a      1` | Accepted | ✅ Pass |
| ACC-V-P-04 | "Taken?" check uses the cleaned name | `" ASHA "` | `usernameTaken` asked about `asha` only | ✅ Pass |
| ACC-V-P-05 | Login input cleaned | `" Asha "`, `" Cake 1234 "` | `asha`; password kept as typed | ✅ Pass |
| ACC-H-P-01 | Hash format | `hashPassword('cake1234')` | `<32 hex>:<64 hex>`, does not contain the password | ✅ Pass |
| ACC-H-P-02 | Password check is exact | Right password vs other case, trailing space, missing space, empty, extra digit | Only the exact password matches | ✅ Pass |
| ACC-A-P-01 | Sign-up over HTTP | `POST /api/account/register` | 201, `{customer}`, stored hash checks out, cookie `cake_session=<64 hex>; Max-Age=2592000; Path=/; Expires=…; HttpOnly; SameSite=Lax` | ✅ Pass |
| ACC-A-P-02 | Session row | After sign-up | Only SHA-256 of the token stored; expires exactly 30 days later | ✅ Pass |
| ACC-A-P-03 | `GET /api/account` | Without and with cookie | `{customer:null, limits}` / the customer; `Cache-Control: no-store` both times | ✅ Pass |
| ACC-A-P-04 | Login in any letter case | Two orders, then login as `"  ASHA "` | 200; new token; email and phone from the **latest** order; first browser still logged in | ✅ Pass |
| ACC-A-P-05 | Logout | `POST /api/account/logout` with cookie | 204; session row deleted; cookie cleared (expires 1970); token no longer works | ✅ Pass |
| ACC-A-P-06 | Orders linked to account | Order with cookie, order without | `customer_id` set / `NULL` | ✅ Pass |
| ACC-A-P-07 | Lookup by ref stays private | `GET /api/orders/:ref` of a customer's order | No `customer_id` field | ✅ Pass |
| ACC-A-P-08 | Secure cookie on https | `X-Forwarded-Proto: https` | Set and clear cookies have `Secure`; plain http does not | ✅ Pass |
| ACC-A-P-09 | No orders yet | Logged-in customer, only someone else's guest order exists | Empty email and phone (no one else's details) | ✅ Pass |
| ACC-D-P-01 | New database tables | `openDb(':memory:')` | `customers`, `customer_sessions` and `orders.customer_id` with the planned columns | ✅ Pass |
| ACC-D-P-02 | Old database upgraded | File with the pre-accounts `orders` table and one order | Column added; old order kept unchanged with `customer_id` NULL | ✅ Pass |
| ACC-UI-P-01 | Login page markup | `public/login.html` | Both forms `novalidate`; password inputs; `current-password` / `new-password` autocomplete; error boxes with `role="alert"`; loads `login.js` | ✅ Pass |
| ACC-UI-P-02 | Header button on 4 pages | index, order, confirmation, track | `<a … id="account-link" href="/login.html">Log in</a>` in the header and `account.js` loaded | ✅ Pass |
| ACC-UI-P-03 | Return to the page you came from (5 inputs) | `next=` missing, `%2Forder.html%3Fcake%3D3`, `/track.html?ref=abc`, encoded track link with `#top`, `/` | `/`, `/order.html?cake=3`, `/track.html?ref=abc`, `/track.html?ref=abc#top`, `/` | ✅ Pass |
| ACC-UI-P-04 | Header when logged out | Real `account.js`, fake page `/order.html?cake=3` | Stays "Log in", link becomes `/login.html?next=%2Forder.html%3Fcake%3D3`; one `no-store` request | ✅ Pass |
| ACC-UI-P-05 | Header when logged in | Customer "Asha" | "Hi, Asha" + "Log out" button; click disables it, POSTs JSON to `/api/account/logout`, reloads once | ✅ Pass |
| ACC-UI-P-06 | Order form prefill | Real prefill code from `order.js`, empty form | Name, email, phone filled | ✅ Pass |
| ACC-UI-P-07 | Fields exist | `order.html` | `customerName`, `email`, `phone` inputs present | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| ACC-V-N-01 | Not an object (5 inputs) | `undefined`, `null`, string, `[]`, `{}` | All three "Please enter …" errors | ✅ Pass |
| ACC-V-N-02 | Wrong types | Number username/password, array name | Treated as missing | ✅ Pass |
| ACC-V-N-03 | Bad username characters (10 inputs) | `asha!`, `as ha`, `.asha`, `-asha`, `_asha`, `asha@x.in`, `ásha`, Cyrillic `а`sha, zero-width space, `<b>x</b>` | "Username can use letters, numbers, dots…" | ✅ Pass |
| ACC-V-N-04 | Taken username | `Asha` when `asha` exists | "That username is already taken…" | ✅ Pass |
| ACC-V-N-05 | No lookup for invalid names | `a!` | `usernameTaken` not called | ✅ Pass |
| ACC-V-N-06 | No letter or no digit (6 inputs) | `abcdefgh`, `12345678`, `!!!!!!!!`, 8 spaces, `abc_def-`, full-width `１２３４!!!!` | "Password must contain at least one letter and one number." | ✅ Pass |
| ACC-V-N-07 | Password = username (4 inputs) | Same, other case, outer spaces, capitalised username | "Password must not be the same as your username." | ✅ Pass |
| ACC-V-N-08 | Empty name (3 inputs) | `''`, spaces, `\n\t` | "Please enter your name." | ✅ Pass |
| ACC-V-N-09 | Spaces-only username | `'    '` | "Please enter a username." (not "too short") | ✅ Pass |
| ACC-V-N-10 | Empty login (4 inputs) | `undefined`, `null`, `{}`, spaces-only username | Both "Please enter your …" errors | ✅ Pass |
| ACC-V-N-11 | Login wrong types | Number, object | Treated as missing | ✅ Pass |
| ACC-H-N-01 | Damaged stored hash (11 inputs) | `zz:zz`, `x:y`, `salt:hash`, `00:zz`, `''`, `nocolon`, `:`, `abcd:`, `:abcd`, `null`, `undefined` | Never matches, never throws | ✅ Pass (4 failed before the ACC-BUG-01 fix) |
| ACC-A-N-01 | Invalid sign-up | `a` / `short` / spaces | 400 with all three errors; no cookie; nothing saved | ✅ Pass |
| ACC-A-N-02 | Username taken in other case | Sign up `ASHA` after `asha` | 400 "already taken"; first account still logs in | ✅ Pass |
| ACC-A-N-03 | No username guessing | Unknown user vs wrong password | Both 401 `{"errors":{"form":"Username or password is incorrect."}}`, no cookie | ✅ Pass |
| ACC-A-N-04 | Empty login over HTTP | Spaces / empty | 400 with both field errors | ✅ Pass |
| ACC-A-N-05 | Not JSON (9 tests) | register / login / logout × text/plain, form post, no type | 415 `{"error":"Send JSON."}`; no account made; **logout from another site can't end the session** | ✅ Pass |
| ACC-A-N-06 | Broken JSON | `{"username": "asha",` | 400 `{"error":"Bad request."}` | ✅ Pass |
| ACC-A-N-07 | Huge body | 11 kB name | 413; no account | ✅ Pass |
| ACC-A-N-08 | Fake cookies (5 inputs) | Made-up 64-hex token, short token, SQL text, empty, similar cookie name | Logged out; order placed as guest (`customer_id` NULL) | ✅ Pass |
| ACC-A-N-09 | Token case | Real token in capitals | Not accepted | ✅ Pass |
| ACC-A-N-10 | Unknown path | `POST /api/account/delete` | 404 `{"error":"Not found."}` | ✅ Pass |
| ACC-D-N-01 | Schema guards | Duplicate username; session or order for customer 99 | UNIQUE / FOREIGN KEY errors | ✅ Pass |
| ACC-UI-N-01 | Open redirect after login (12 inputs) | `https://evil.example`, `//…`, `/\…`, `javascript:`, `evil.example`, `/%09/…`, `/%0A/…`, `/%0D%0A/…`, `/%09%5C…`, `%2F%2F…`, `/%5C%09…`, ` //…` | Always stays on the shop's own site | ✅ Pass (4 failed before the ACC-BUG-02 fix) |
| ACC-UI-N-02 | Account check fails (2 inputs) | Network error, 500 | "Log in" link stays; no crash | ✅ Pass |
| ACC-UI-N-03 | Logged out, order form | Customer `null` | Nothing filled | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| ACC-V-B-01 | Username min | 2 / 3 chars | Error "Username must be 3–30 characters." / OK | ✅ Pass |
| ACC-V-B-02 | Username max | 30 / 31 chars | OK / same error | ✅ Pass |
| ACC-V-B-03 | Outer spaces | 30 chars + spaces | OK | ✅ Pass |
| ACC-V-B-04 | Password min | 7 / 8 chars | "Password must be at least 8 characters." / OK | ✅ Pass |
| ACC-V-B-05 | Password max | 100 / 101 chars | OK / "Password can be at most 100 characters." | ✅ Pass |
| ACC-V-B-06 | Spaces count | `' a1xxxx '` (8) / `' a1xxx '` (7) | OK / too short | ✅ Pass |
| ACC-V-B-07 | Name max | 100 / 101 chars | OK / "Name can be at most 100 characters." | ✅ Pass |
| ACC-V-B-08 | Login username max | 30 / 31 chars | Checked / "Username or password is incorrect." | ✅ Pass |
| ACC-V-B-09 | Login password max | 100 / 101 chars | Checked / "incorrect" (no slow hash of huge input) | ✅ Pass |
| ACC-A-B-01 | One under the lock | 4 wrong, then right (twice) | 200 both times; success resets the count | ✅ Pass |
| ACC-A-B-02 | At the lock | 5 wrong, then right | 5th is 401; 6th is 429 "…try again in 15 minutes.", no cookie | ✅ Pass |
| ACC-A-B-03 | Lock countdown | Clock at +1 ms, +13:59.999, +14:00, +14:59.999, +15:00 | 15 minutes, 2 minutes, "1 minute", 429, then 200 | ✅ Pass |
| ACC-A-B-04 | After the lock | +15 min, one wrong password | 401 (count restarted), then right password 200 | ✅ Pass |
| ACC-A-B-05 | Session expiry | Clock at +30 days − 1 ms / exactly +30 days | Logged in / logged out; order is a guest order | ✅ Pass |
| ACC-A-B-06 | Expired sessions cleaned | Login at +30 days | Old session row gone; only the new one is left | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| ACC-V-E-01 | Password contains the username | `asha12345`, `asha 1234` for `asha1234` | Accepted (only an exact match is refused) | ✅ Pass |
| ACC-V-E-02 | All errors at once | Bad username, password and name | Three errors together | ✅ Pass |
| ACC-V-E-03 | Kelvin sign `K` | `\u212Asha` | Becomes plain `ksha` | ✅ Pass |
| ACC-V-E-04 | Emoji in password | `😀😀😀a1` (5 visible characters) | "at least 8 characters" | ⏸ Open (ACC-BUG-03, `todo`) |
| ACC-V-E-05 | Spaces-only login password | `'   '` | Passed through as typed (just wrong) | ✅ Pass |
| ACC-H-E-01 | Random salt | Hash the same password twice | Different hashes, both match | ✅ Pass |
| ACC-H-E-02 | Unicode round-trip | `केक१२३४५` | Matches | ✅ Pass |
| ACC-A-E-01 | Lock is per username | 5 wrong for `asha` in mixed case | `asha` locked (one shared counter); `ravi` still logs in | ✅ Pass |
| ACC-A-E-02 | Unknown username locks too | 5 wrong for `ghost` | 429, same message (no hint the user doesn't exist) | ✅ Pass |
| ACC-A-E-03 | Empty fields don't count | 7 empty-password logins | All 400; right password still 200 | ✅ Pass |
| ACC-A-E-04 | HTML in name | `<img src=x onerror=alert(1)> Asha` | Stored and returned as text | ✅ Pass |
| ACC-A-E-05 | Double sign-up at once | Two parallel requests, `asha` / `ASHA` | One 201, one 400; one account | ✅ Pass |
| ACC-A-E-06 | Several cookies | `theme=dark; cake_session=…; lang=hi` | Session found | ✅ Pass |
| ACC-A-E-07 | Two browsers | Log out in one | Other still logged in | ✅ Pass |
| ACC-A-E-08 | Logout without a session | No cookie / bogus cookie | 204; real session untouched | ✅ Pass |
| ACC-A-E-09 | JSON that isn't an object | `[]` to register, `"asha"` to login | Clean 400 | ✅ Pass |
| ACC-A-E-10 | Login page headers | `GET /login.html` | 200 HTML, `X-Frame-Options: DENY`, `frame-ancestors 'none'` | ✅ Pass |
| ACC-D-E-01 | Upgrade runs once | Open the upgraded file again | No "duplicate column" error; data unchanged | ✅ Pass |
| ACC-D-E-02 | Two upgrades together | File from before recipes **and** accounts | Both `recipe` and `customer_id` added; recipe filled | ✅ Pass |
| ACC-D-E-03 | Upgraded file with the app | Sign up and order on the upgraded file | New order linked; old order still NULL | ✅ Pass |
| ACC-UI-E-01 | No `innerHTML` | `login.html`, `login.js`, `account.js` | None of innerHTML/outerHTML/insertAdjacentHTML/document.write | ✅ Pass |
| ACC-UI-E-02 | Password box styling | `styles.css` | `input[type='password']` styled with the other inputs | ✅ Pass |
| ACC-UI-E-03 | HTML in header name | Name `<img src=x onerror=alert(1)>` | Shown as text via `textContent` | ✅ Pass |
| ACC-UI-E-04 | Prefill doesn't overwrite | Email already typed; phone empty in account | Name filled; typed email kept; phone stays empty | ✅ Pass |

## 2. Execution
- **Automated tests:** new file `test/accounts.test.js` (166 tests). It covers the validation and hashing functions, every `/api/account` route over real HTTP (in-memory DB, random port, movable clock starting 2026-12-07 12:00 local), the database upgrade using temporary files built with the old schema, and the browser scripts. `login.js`'s `nextPage`, the whole of `account.js` and the prefill block of `order.js` are read from the real files and run against a small fake DOM, so the tests exercise the code that ships rather than a copy. No existing tests needed changes. The header-link test in `track.test.js` (TRK-P-03) still checks the "Track my order" link with the new button beside it.
- **Manual or browser checks:** 16 cases added to `TEST_CASES.md` under "Customer accounts" (L-01 to L-16), and G-03 updated to 883. Not run in this cycle (no browser available to this run). You reported checking sign-up errors, password = username, the redirect back to the order form, prefill, logout, the wrong-password message and login by hand before this cycle.
- **Not run:** L-01 to L-16 (manual, see above). Before this cycle the suite had **717** tests, not 714: I ran the 10 existing files on their own and got 717 tests, 717 passed.

Test run output (last lines, full suite after the fixes):
```
ℹ tests 883
ℹ suites 106
ℹ pass 882
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 1
ℹ duration_ms 14712.2931
```
New file alone (TAP summary): `# tests 166`, `# pass 165`, `# fail 0`, `# skipped 0`, `# todo 1`.

First run of the new file, before the fixes (the failures were the bug reproductions plus one test mistake, ACC-A-B-05, which ordered for a date that was already past after moving the clock 30 days; the test was corrected):
```
ℹ tests 166
ℹ pass 156
ℹ fail 9
ℹ todo 1
```

## 3. Bugs

### Fixed
| Bug ID | Found by case | What was wrong | Root cause | Fix (file) | Regression test |
|---|---|---|---|---|---|
| ACC-BUG-01 | ACC-H-N-01 | If a stored password entry was damaged (e.g. `zz:zz` or `x:y`), **every** password was accepted for that account. | `Buffer.from('zz', 'hex')` gives zero bytes, so the check compared two empty hashes, and they are always "equal". | `src/customers.js`, `checkPassword`: return `false` unless the hash part is real hex of at least one byte (`if (!expected.length \|\| expected.length * 2 !== hashHex.length) return false;`). | `test/accounts.test.js` ACC-H-N-01 (11 inputs) |
| ACC-BUG-02 | ACC-UI-N-01 | `/login.html?next=/%09/evil.example` sent the customer to `evil.example` after logging in (open redirect, useful for phishing). Also `%0A`, `%0D%0A`, `/%09%5C…`. | `nextPage` checked the text for `//` and `/\`, but browsers drop tabs and new lines from addresses, so `/<tab>/evil` becomes `//evil` only when it is used. | `public/js/login.js`, `nextPage`: resolve `next` with `new URL(next, location.origin)` as the browser would, and use it only if it stays on the same origin (returns path + query + hash, else `/`). | `test/accounts.test.js` ACC-UI-N-01 (12 inputs), ACC-UI-P-03 |

### Open (not fixed)
| Bug ID | Found by case | What is wrong | Why not fixed | Suggested fix |
|---|---|---|---|---|
| ACC-BUG-03 (low) | ACC-V-E-04 | Lengths count UTF-16 units, so an emoji counts as 2. `😀😀😀a1` (5 visible characters) passes the 8-character minimum. | Needs a decision: the rest of the site (order fields, cake names) counts the same way, and the browser's `maxLength` does too. | Count with `[...password].length` for the minimum (one line in `src/customers.js`), and decide whether names should follow. |
| ACC-BUG-04 (low, risk) | Code review | The wrong-password counter lives in memory. It starts empty after every restart; on the free Render plan that is every deploy or wake-up. It also keeps one entry for every username ever tried and never removes it. | Storing it in the database is a schema change; a size cap is a design choice. | Remove entries whose lock has expired (or cap the map), or keep the counts in a small table. |

## 4. Notes and risks
- **By design, worth knowing:** anyone can lock a customer's username for 15 minutes by typing wrong passwords 5 times (ACC-A-E-01). The sign-up form tells whether a username exists ("already taken"); the login form does not.
- **Order form on a slow connection:** `order.js` now waits for `/api/account` (after `/api/menu`) before it attaches the submit handler. If someone presses "Place order" before both answers arrive, the browser does a plain form submit to `order.html?…` with the details in the address bar. This was already possible while the menu loaded; the extra request makes the window a little longer. Suggestion: attach the submit handler before awaiting `account`.
- A name made only of invisible characters (e.g. U+200B) is accepted, the same as the order form's Name field. The invisible-character cleanup used for cake names (`withoutIgnorable`) is not applied to customer names.
- `app.set('trust proxy', 1)` lets the `X-Forwarded-Proto` header decide the `Secure` flag. That is right behind Render's proxy. Run locally without a proxy, a visitor can only change their own cookie.
- Only `customer_id` links an order to an account. The owner's pages don't show it yet, which wasn't asked for.
- The tests never touched `data/cakes.db`, the running preview server or the network.
