# Test report: Login checks the sign-up rules first

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Scope** | Uncommitted change to customer login: `validateLogin` in `src/customers.js` (server), the `POST /api/account/login` route in `src/app.js` (400 vs 401 and the lockout), and `checkLogin` plus the login form wiring in `public/js/login.js` (browser) |
| **Test command** | `node --test` from the project root (`C:\Program Files\nodejs\node.exe`) |
| **Result** | ✅ No failures · 1055 tests: 1054 passed, 0 failed, 0 skipped, 1 todo (older open bug ACC-BUG-03) |

## Summary
Logging in now checks the username and password against the sign-up rules before it checks the password. A badly formed attempt, such as `asha@` or a 5-character password, gets a clear message next to the field. It never counts toward the 5-wrong-passwords lock. We tested this with 59 cases (111 automated tests): 108 tests in a new file and 3 updated tests that expected the old behaviour. All of them pass. No bugs were found in the change. To make sure the tests can catch real mistakes, we deliberately broke the code five ways, and the tests caught every one. Seven manual browser cases were added to `TEST_CASES.md` (L-17 to L-23); they were not run in this cycle.

## 1. Test cases

| Category | Cases | Passed | Failed | Not run |
|---|---|---|---|---|
| Positive | 12 | 12 | 0 | 0 |
| Negative | 16 | 16 | 0 | 0 |
| Boundary | 14 | 14 | 0 | 0 |
| Edge | 17 | 17 | 0 | 0 |
| **Total** | **59** | **59** | **0** | **0** |
| Manual (browser) | 7 | – | – | 7 |

ID parts: `LGN-V` = server rule check (`validateLogin`), `LGN-A` = login over HTTP, including the lock, `LGN-UI` = the browser login form. Many cases run as several tests, one per input. Messages expected in the tests are written out from the requirement, not copied from the code.

### Positive
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| LGN-V-P-01 | Typical login | `" Asha "`, `cake1234` | `{ username: 'asha', password: 'cake1234' }` | ✅ Pass |
| LGN-V-P-02 | Capitals and spaces in the username | `"  ASHA.K_99-X \t"` | Cleaned to `asha.k_99-x`, not refused | ✅ Pass |
| LGN-V-P-03 | Allowed username shapes (7 inputs) | `abc`, `007`, `a.b`, `a_b`, `a-b`, `x..`, `9-_.` | Pass the format check | ✅ Pass |
| LGN-V-P-04 | Unicode letters and digits in passwords (5 inputs) | Devanagari, Arabic + Arabic-Indic digits, Cyrillic, full-width digit `１`, Bengali digit `৩` | Pass | ✅ Pass |
| LGN-V-P-05 | Password kept as typed | `" Cake 1234 "` | Returned unchanged | ✅ Pass |
| LGN-A-P-01 | Correct login, capitals + spaces | `"  ASHA "` / `cake1234` | 200, session cookie, new session row | ✅ Pass |
| LGN-A-P-02 | Accounts at the limits log in | 3-char username + 8-char password; 30-char + 100-char | Sign-up 201, login 200 for both | ✅ Pass |
| LGN-A-P-03 | Unicode password account | `केकपासवर्ड१२३` | Login 200 | ✅ Pass |
| LGN-A-P-04 | Well-formed wrong password | `cake12345` | 401 "Username or password is incorrect." | ✅ Pass |
| LGN-UI-P-01 | Good login is sent | `asha` / `cake1234`, `next=/order.html?cake=3` | One POST to `/api/account/login` with JSON body, then goes to `/order.html?cake=3` | ✅ Pass |
| LGN-UI-P-02 | Capitals and spaces pass the browser check | `"  ASHA "` | Sent as typed; server cleans it | ✅ Pass |
| LGN-UI-P-03 | Input limits | Login form inputs | `maxLength` 30 (username), 100 (password) | ✅ Pass |

### Negative
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| LGN-V-N-01 | Whole input not an object (7 inputs) | `undefined`, `null`, string, number, array, `true`, `{}` | "Please enter your username." + "Please enter your password." | ✅ Pass |
| LGN-V-N-02 | Non-string field values (5 inputs) | number, `true`, array, object with `toString`, `null` | Both "Please enter …" (no coercion) | ✅ Pass |
| LGN-V-N-03 | Bad username characters (14 inputs) | `asha@`, `asha!`, `as ha`, `.asha`, `-asha`, `_asha`, `ásha`, Cyrillic а, zero-width space, `<script>`, email, new line, `' OR 1=1`, `आशा` | "Usernames only use letters, numbers, dots, dashes and underscores, and start with a letter or number." | ✅ Pass |
| LGN-V-N-04 | No letter or no digit (9 inputs) | `abcdefgh`, `12345678`, `!!!!!!!!`, 8 spaces, `abc_def-`, full-width digits only, superscripts `²³`, Roman numerals `Ⅻ` + digits, emoji + digit | "Passwords contain at least one letter and one number." | ✅ Pass |
| LGN-V-N-05 | Both fields wrong at once | `asha@` / `short`; `''` / `''` | Both messages together | ✅ Pass |
| LGN-A-N-01 | `@` in username over HTTP | `asha@` | 400 character message, no cookie, no session | ✅ Pass |
| LGN-A-N-02 | 5-character password | `cak12` | 400 "Passwords are 8–100 characters long.", not 401 | ✅ Pass |
| LGN-A-N-03 | No number in password | `cakecake` | 400 letter-and-number message | ✅ Pass |
| LGN-A-N-04 | Both wrong | `a` / `x` | 400 with both length messages | ✅ Pass |
| LGN-A-N-05 | Too long | 101-char password; 31-char username | 400 length message (password never hashed) | ✅ Pass |
| LGN-A-N-06 | Non-string JSON | `["asha"]` / `12345678`; `{a:1}` / `null` | 400 "Please enter …", no crash | ✅ Pass |
| LGN-A-N-07 | No hint whether an account exists | `asha` / `short` vs `ghost` / `short` | Identical status and body | ✅ Pass |
| LGN-UI-N-01 | Empty login form | Submit empty | No request; both messages next to the fields; nothing at the top; button enabled; no navigation | ✅ Pass |
| LGN-UI-N-02 | Bad username + short password | `asha@` / `cak12` | No request; character + length messages | ✅ Pass |
| LGN-UI-N-03 | No number in password | `asha` / `cakecake` | No request; only the password message | ✅ Pass |
| LGN-UI-N-04 | Server says 401 | Well-formed wrong password | "Username or password is incorrect." at the top; button re-enabled | ✅ Pass |

### Boundary
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| LGN-V-B-01 | Username 2 / 3 | `aa`, `aaa` | Length message / passes | ✅ Pass |
| LGN-V-B-02 | Username 30 / 31 | 30 and 31 × `a` | Passes / length message | ✅ Pass |
| LGN-V-B-03 | Outer spaces not counted | 30 chars with spaces around; 2 chars with spaces around | Passes / length message | ✅ Pass |
| LGN-V-B-04 | Password 7 / 8 | `a1xxxxx`, `a1xxxxxx` | Length message / passes | ✅ Pass |
| LGN-V-B-05 | Password 100 / 101 | | Passes / length message | ✅ Pass |
| LGN-V-B-06 | Spaces count in password | `" a1xxxx "` (8), `" a1xxx "` (7), `a` (1) | Passes / length / length | ✅ Pass |
| LGN-V-B-07 | Very long input | 10 000-character username and password | Length messages, under 200 ms | ✅ Pass |
| ACC-V-B-08 | (updated) username max / max+1 | 30 / 31 × `a` | Passes / "Usernames are 3–30 characters long." (was "incorrect") | ✅ Pass |
| ACC-V-B-09 | (updated) password max / max+1 | 100 / 101 chars with a letter and digit | Passes / "Passwords are 8–100 characters long." (was "incorrect") | ✅ Pass |
| LGN-A-B-01 | Malformed attempts never lock | 8 malformed passwords (more than 5), then the right one | Each 400; then 200 | ✅ Pass |
| LGN-A-B-02 | Malformed attempts don't reset the count | 4 wrong + 10 malformed + 1 wrong | 5th wrong is 401, then 429 "Too many wrong passwords. Please try again in 15 minutes." | ✅ Pass |
| LGN-A-B-03 | 7- vs 8-character wrong passwords | 5 × 7 chars, then 5 × 8 chars | 7: all 400, right password still 200; 8: all 401, then 429 | ✅ Pass |
| LGN-A-B-04 | Malformed attempt while locked | Locked; 1 ms before unlock try `short` | 400 length message; lock not lengthened (429 until exactly 15:00, then 200) | ✅ Pass |
| LGN-UI-B-01 | Browser limits (8 inputs) | Username 2/3/30/31, password 7/8/100/101 | 2, 31, 7, 101 blocked with the length message; 3, 30, 8, 100 sent | ✅ Pass |

### Edge
| ID | Description | Input / steps | Expected result | Result |
|---|---|---|---|---|
| LGN-V-E-01 | Whitespace-only username (4 inputs) | `''`, spaces, tab/new line, ideographic space U+3000 | "Please enter your username." (not "too short") | ✅ Pass |
| LGN-V-E-02 | Length checked before characters | `a!`, 31 × `@`, `!!!` | Length message only, one per field | ✅ Pass |
| LGN-V-E-03 | Case-folding tricks | Kelvin sign `Ksha`; Turkish `İsha` | `ksha` (same as sign-up); `İsha` refused by character rule | ✅ Pass |
| LGN-V-E-04 | Password equal to username | `asha1234` / `asha1234` | Passes the check (sign-up-only rule) | ✅ Pass |
| LGN-V-E-05 | Emoji count as 2 at login too | `😀😀😀a1` | Passes, consistent with sign-up (ACC-BUG-03) so no account is shut out | ✅ Pass |
| LGN-V-E-06 | Spaces between letter and digit | `a      1` | Passes as typed | ✅ Pass |
| ACC-V-E-05 | (updated) spaces-only password | `"   "`, 8 spaces | Length message / letter-and-number message (was passed on to the password check) | ✅ Pass |
| LGN-A-E-01 | Malformed look-alikes don't lock the real account | 5 × each of `asha@`, `asha!`, ` .asha`, `as ha`, `ásha`, `asha` + zero-width space | All 400; `asha` still logs in | ✅ Pass |
| LGN-A-E-02 | Kelvin sign over HTTP | Account `ksha`, log in as `Ksha` | 200 | ✅ Pass |
| LGN-A-E-03 | HTML in username | `<img src=x onerror=alert(1)>` | 400 fixed message; input never echoed | ✅ Pass |
| LGN-UI-E-01 | Browser and server agree | 18 usernames × 16 passwords = 288 combinations | `checkLogin` errors deep-equal `validateLogin` errors every time | ✅ Pass |
| LGN-UI-E-02 | Same words | Every message the browser produced | Exactly the 6 expected server messages | ✅ Pass |
| LGN-UI-E-03 | Missing keys | `checkLogin({})` | Both "Please enter …" | ✅ Pass |
| LGN-UI-E-04 | Fix and resubmit | Bad values, then good values | Old messages and red edges gone; one request sent | ✅ Pass |
| LGN-UI-E-05 | Sign-up form unchanged | Register with `a` / `x` | Still sent to the server; server message shown | ✅ Pass |
| LGN-UI-E-06 | HTML as username in the browser | `<img src=x onerror=alert(1)>` | Message as plain text (fake DOM throws on `innerHTML`); no request | ✅ Pass |
| LGN-UI-E-07 | Limits failed to load | `GET /api/account` fails; try `a@`, then `ab` | `a@` still blocked by the format rule; `ab` sent, server's length message shown next to the field | ✅ Pass |

### Manual browser cases (added to `TEST_CASES.md`, not run)
L-17 rule hints before sending · L-18 empty form · L-19 no number in password · L-20 capitals and spaces · L-21 rule mistakes never lock · L-22 fix and retry · L-23 sign-up form unchanged.

## 2. Execution
- **Automated tests:**
  - `test/login-checks.test.js` (new, 108 tests): server rule checks, login over HTTP on an in-memory database with a fixed clock (the lock is checked by moving the clock, without waiting), and the real `public/js/login.js` run against a small fake page with a fake `fetch`, so we can see whether a request was sent and where each message appeared. It also has one guard test (`LGN-0`) that fails if the limits in `src/customers.js` change.
  - `test/accounts.test.js`: three tests updated (ACC-V-B-08, ACC-V-B-09, ACC-V-E-05). They expected the old behaviour, where a too-long value got "Username or password is incorrect." and a spaces-only password was passed on. Three login message strings were added to that file's `MSG` table. Its other login tests (ACC-A-B-01 to B-04, ACC-A-E-01 to E-03) already use well-formed passwords like `wrong1234`, so they still test the lock correctly.
- **Do the tests catch real mistakes?** We changed the code five ways on purpose, ran the tests, and then put the original files back (checked byte for byte):

  | Mistake put into the code | Tests that failed |
  |---|---|
  | Server no longer checks the minimum password length | 12 |
  | Server accepts any number character (`\p{N}`), not just digits | 1 |
  | Login form no longer runs the browser check | 10 |
  | Browser forgets to lowercase the username | 2 |
  | Browser message worded differently from the server's | 3 |
- **Existing accounts:** `git log -p src/customers.js` shows the sign-up rules have not changed since accounts were added. Every account was created under the same rules that login now checks, so no existing customer gets locked out.
- **Not run:** manual cases L-17 to L-23 (no browser available in this session).

Test run output (last lines, full suite):
```
ℹ tests 1055
ℹ suites 113
ℹ pass 1054
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 1
ℹ duration_ms 11490.4502
```
The single todo is the older ACC-V-E-04 (open bug ACC-BUG-03). Before the test updates, the suite showed 947 tests with 3 failing: ACC-V-B-08, ACC-V-B-09 and ACC-V-E-05, the old-behaviour tests described above.

## 3. Bugs

### Fixed
None. No production code was changed.

### Open (not fixed)
| Bug ID | Found by case | What is wrong | Why not fixed | Suggested fix |
|---|---|---|---|---|
| ACC-BUG-03 (older, unchanged) | ACC-V-E-04, LGN-V-E-05 | Emoji count as 2 characters in password length | Needs a decision; login must stay consistent with sign-up, which it is | Decide once, then change sign-up and login together |

## 4. Notes and risks
- **Two copies of the same rules.** The username pattern and the six messages are written in both `src/customers.js` and `public/js/login.js`. LGN-UI-E-01/E-02 fail if the two copies ever drift apart. The server is still the one that decides.
- **If the limits can't be loaded** (`GET /api/account` fails), the browser skips the two length checks and lets the server catch them (LGN-UI-E-07). The format checks still run in the browser. Nothing gets through unchecked, because the server has the final say.
- **The order of checks matters:** the rule check runs before the lock check. A locked customer who types a malformed password sees the field message, not the lock message (LGN-A-B-04). This doesn't reveal whether the account exists or is locked, and the lock still holds.
- **CLAUDE.md** still says a wrong username or password always gets "Username or password is incorrect." It should also mention the new 400 field messages and that they don't count toward the lock. You said you're updating it yourself.
