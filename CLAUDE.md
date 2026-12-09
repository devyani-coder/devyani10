# Cake Ordering Website

Instructions for Claude Code when working in this project. Claude reads this file at the start of every session here.

## Project overview
A small website where customers can browse cakes and place orders.

Keep it small and simple. Avoid adding features that weren't asked for.

## Features (built)
All limits and prices below come from `src/config.js`; change them there, not in page code.

### 0. Header and hamburger menu (customer pages)
- Every customer page (menu, specials, order, confirmation, track, login, about, contact, reviews, faq, privacy, terms, refunds) has the same sticky header: logo on the left (the owner's cake badge `public/images/logo-mark.png`, a round 96×96 crop of the cake drawing in `cake logo.jpeg` in the project root, plus "Cake Shop" in Playfair Display italic, loaded from Google Fonts with only those letters and a Georgia fallback; the badge is also the browser-tab icon; admin pages use the same logo), then the "Log in" button (or "Hi, <name>" + "Log out"; not on the login page) and a ☰ menu button.
- The ☰ button opens a panel with **Our cakes** (`/`), **Special occasions**, **Track my order**, **About us** and **Contact us**; the current page's link has `aria-current="page"`. The bars turn into an ✕ while open. Escape, a click outside, tabbing out or choosing a link closes it (`public/js/nav.js`).
- Under 480px wide the greeting is hidden (Log out stays) and the panel spans the screen under the header.
- When adding a customer page, copy the header and footer markup from an existing page and load `/js/nav.js`, `/js/account.js` and `/js/footer.js`.

### 0b. Site footer (customer pages)
- Every customer page ends with the same footer in five columns, on a soft peach band (`.site-footer` background `#fadcc8`, text in `--text`/`--muted`, all at least 4.5:1 on it), headings only as the owner asked: **Hours, Location & Contact** (hours, address, phone, email from `SHOP_INFO.contact` when filled in, plus "Order a cake" and "Contact us" links), **Quick Navigation** (Our cakes, Special occasions, Track my order, Reviews, FAQs, About us, Contact us), **Newsletter & Socials** (Instagram and WhatsApp when filled in, otherwise "Follow us: coming soon."), **Trust & Ingredient Badges** ("Baked fresh to order", "Pay on pickup or delivery", and "★ 4.5 from 2 reviews" once approved reviews exist, else "Read customer reviews"), **Legal & Copyright** (Privacy policy, Terms of use, Refunds & cancellations, "© <year> Cake Shop. All rights reserved.").
- The markup is static in each page; `public/js/footer.js` fills in the details and review summary from `GET /api/shop` and the year.
- Only things that exist are shown. Not built yet (ask the owner first): newsletter signup, TikTok/Pinterest, pastries/breads/catering/gift cards, and claims such as eggless/vegan/gluten-free.

### 0c. Reviews (`/reviews.html`, owner: `/admin/reviews`)
- Only real customers can review: the form needs the reference of a **completed** order (the whole confirmation/track link works too), one review per order. Fields: name to show (max 60), rating 1–5 stars, comment (10–600 characters). Invisible characters are handled like cake names, so blank-looking text is refused. Rules in `src/reviews.js`.
- New reviews are `pending`; the owner approves or hides them on `/admin/reviews` (same login, "Reviews" in the admin nav). Only `approved` reviews appear on `/reviews.html` (with the average and count) and in the footer summary. Never invent or seed reviews.
- The track page shows "Leave a review" for completed orders, opening the form with the reference filled in.
- Public output shows only name, rating, comment, cake and month; never the order reference, customer name, email or phone.
- API: `GET /api/reviews`, `POST /api/reviews` (JSON only, else 415), `GET /api/admin/reviews`, `PATCH /api/admin/reviews/:id { status }` (`pending`, `approved`, `hidden`).

### 0d. FAQs and policy pages
- `/faq.html`: 11 questions and answers in folding sections. Numbers (notice, max days, sizes, delivery fee, message length) are filled in from `GET /api/menu`, so they follow `src/config.js`.
- `/privacy.html`, `/terms.html`, `/refunds.html`: static text written from how the site actually works (data collected, one login cookie, pay on pickup/delivery, special-cake window, allergens). They are **drafts for the owner to review**; the 24-hour change/cancel and quality-complaint windows in the refunds page are suggestions, not settled shop policy. Update "Last updated" when the text changes, and keep them in line with the code.
- **Background (every page, incl. admin):** a warm bakery look: cream `--bg` with a faint tiled pattern of hand-drawn bakery items (`public/images/pattern.svg`, 280px tile: cupcake, croissant, rolling pin, wheat, whisk, cake on a stand, in cocoa brown at ~14% opacity) and a honey glow top-right and soft rose glow bottom-left, set on `body` at the end of `public/styles.css`. Panels and cards stay white for contrast; the sticky header is 92% white with a slight blur. Keep the pattern faint if you change it.
- The body is a flex column so the footer stays at the bottom of short pages. The menu and specials pages keep their "Orders need at least N days' notice." line as `<p class="lead-note" id="footer">`.

### 0a. About us (`/about.html`) and Contact us (`/contact.html`)
- Both read `SHOP_INFO` in `src/config.js` through `GET /api/shop`; edit the text and details there.
- **About us:** the tagline and a short story (`story`, one paragraph per line; the current text is a starting draft for the owner to rewrite), with buttons to the menu and Contact us.
- **Contact us:** one card per filled-in detail in `SHOP_INFO.contact`: phone (call link), WhatsApp (opens `wa.me` chat), Instagram (handle without @), email, address, opening hours. Empty or malformed values are left out on the server (`contactRows` in `src/app.js`), so a typo never becomes a broken link; with none filled in the page says "We're adding our contact details soon." All contact values currently ship empty.

### 1. Menu (`/`)
- Shows every regular cake (`occasion` is NULL) with `available = 1`, in id order, in cards at least 200px wide (four across on a wide screen; specials use the same cards): name, description, photo at 4:3 (16:10 on phones; `.cake-photo` has `overflow: hidden` so every photo keeps that shape) (or 🎂 placeholder when `image_url` is null), "From ₹X" (6" price).
- If the cake has a recipe, a folded "Short recipe" section shows it (one step per line).
- Six starter cakes are seeded on first run: Classic Chocolate ₹850, Vanilla Berry ₹800, Red Velvet ₹950, Lemon Drizzle ₹750, Carrot & Walnut ₹900, Salted Caramel ₹990. Each has a photo in `public/images/` and a short recipe (both set in `STARTER_CAKES` in `src/config.js`).
- Databases created before recipes existed get the `recipe` column once on startup, and the starter cakes (matched by name) get their photo and recipe at that moment only (`src/db.js`).
- "Order this cake" opens `/order.html?cake=<id>` with that cake preselected.
- A banner above the cakes points to the next occasion whose specials can be ordered now (`/specials.html#<key>`).

### 1b. Design your own cake, vegan options and cupcakes
- **Design your own cake:** a cake row with `category = 'custom'` (seeded from `CUSTOM_CAKE`, ₹700 for 6"). The menu shows it as a banner above the cakes ("Customise your cake"). On the order form a "Design your cake" section offers one choice per group in `DESIGN_OPTIONS` (`src/config.js`): **Recipe** (regular, eggless, vegan), **Sponge**, **Flour** (regular, whole wheat, ragi, oat, almond "contains nuts"), **Filling**, **Topping**. Each choice has `extraCents` (added to the price, shown live in the summary) and `vegan`.
- **Vegan rule:** a vegan cake may only use fillings and toppings with `vegan: true` (every sponge and flour can be made vegan). Checked on the server (`validateDesign` in `src/design.js`, errors on `design-<group>`); the form disables and swaps the others and marks vegan ones with 🌱. Notes like "contains nuts" are shown with the choice and kept in the saved design.
- The order stores the design as readable text in `orders.design` (e.g. "Vegan (no eggs or dairy) · Chocolate sponge · Ragi (finger millet) flour · Strawberry compote filling · Fresh fruit topping"), shown on confirmation, track and the owner's orders page. Price = base + size + design extras + delivery, all on the server.
- **Vegan products:** `cakes.vegan = 1` shows a "🌱 Vegan" badge on the menu; the owner sets it with the Vegan tick box on `/admin/cakes`. An edit that leaves out `category` or `vegan` keeps the saved values; specials and the design-your-own item keep their type.
- **Cupcakes:** cakes with `category = 'cupcake'`, shown in a "Cupcakes" section under the cakes, seeded from `STARTER_CUPCAKES` (4, one vegan) with the owner's photos (`public/images/*-cupcakes.jpeg`, 640×480, set by `imageUrl`; older databases get them on startup while a cupcake's `image_url` is empty). They are ordered by the box (`CUPCAKE_SIZES`: box of 6 = the price, box of 12 +₹400) and have no message. The owner can add more with Type "Cupcakes" on `/admin/cakes`.
- Older databases get `cakes.category`, `cakes.vegan` and `orders.design` once on startup, plus the cupcakes and the design-your-own item if they already have cakes.
- Prices and choices are starting values set by Claude, not the shop's confirmed prices; change them in `src/config.js`.
- **Live cake preview:** above the design choices a drawn cake (`<svg id="cake-preview">`, `drawCakePreview` in `public/js/cake-preview.js`, SVG built with DOM methods, no images) updates on every change: sponge colour per layer, filling between the layers and as the frosting, speckles for whole wheat/ragi/oat/almond flour, the topping (fruit, chocolate shavings, sprinkles, almonds), width by size, the message on a topper (cut to 21 characters + "…") and a "🌱 Vegan"/"Eggless" label. Colours live in that file and are presentation only; choices and prices still come from `DESIGN_OPTIONS`.

### 1c. Allergens
- Four allergens in `ALLERGENS` (`src/config.js`): gluten (wheat), milk, egg, nuts, each with a label and icon; `ALLERGEN_NOTE` says the kitchen handles all four, so traces are possible.
- Every cake row has `cakes.allergens`: comma-separated keys (`''` = none of the four; NULL = not checked yet). Starter cakes, specials and cupcakes get theirs from `allergens` in `src/config.js` by name while still NULL (on startup; older databases get the column once); a value that is set, even `''`, is never changed there. These are **starting values set by Claude from the recipes; the owner must check them against the real recipes**.
- Menu and specials cards show "Contains: 🌾 Gluten (wheat) · 🥛 Milk · …" (`allergenLine` in `public/js/common.js`), "No gluten (wheat), milk, egg or nuts in the recipe." for none, or "Allergens: please ask us before ordering." when not checked yet; the kitchen note is under the "Orders need …" line. The designer shows the allergens of the chosen recipe, flour, filling and topping together, live, with the note (each `DESIGN_OPTIONS` choice has `allergens`).
- `/admin/cakes` has a tick box per allergen plus "Not checked yet" (ticked for a new cake; the two clear each other). API: `allergens` is a list of keys or `null`; left out on a PUT keeps the saved value; unknown keys → `errors.allergens` (`validateCake`).

### 1d. WhatsApp "Chat to order"
- Shown only when `SHOP_INFO.contact.whatsapp` is a valid number (the same `contactRows` check as the Contact page); it currently ships empty, so on the live site nothing shows yet.
- Every customer page gets a floating "💬 Chat to order" button (added by `public/js/footer.js`; icon only under 480px; deep green `#0f6e56`, white text 6.2:1). It opens `https://wa.me/<number>?text=…` in a new tab.
- `public/js/whatsapp.js` holds the link and message for the page: the order form also shows "Send these choices on WhatsApp" in the summary, and both buttons carry the cake, size/box, design choices, message, date, pickup/delivery and website total, never the name, email, phone, address or notes. Confirmation and track pages ask about the order reference.

### 1a. Special occasions (`/specials.html`)
- Reached from the "Special occasions" link in the header menu.
- Occasions in `OCCASIONS` (`src/config.js`): Christmas (25 Dec), New Year's Eve (31 Dec), Valentine's Day (14 Feb), Mother's Day (2nd Sunday of May), Father's Day (3rd Sunday of June), Thanksgiving (4th Thursday of November). Each has a key, name, emoji and blurb, and a fixed day (`month`, `day`) or an nth weekday (`month`, `weekday` 0=Sun, `nth`). Date maths in `src/occasions.js`.
- Special cakes are cakes with `occasion` set to an occasion key. Nine are seeded from `SPECIAL_CAKES` (new databases, and once on databases made before occasions existed). They don't appear on the main menu. Christmas Plum Cake and Chocolate Yule Log have the owner's photos (`public/images/christmas-plum-cake.jpeg`, cropped to 4:3 from the original `christmas plum cake.jpeg` in the project root, and `chocolate-yule-log.jpeg` from `yule log.jpeg`), set by `imageUrl` in `SPECIAL_CAKES`. On startup a special gets its picture (matched by name) when its `image_url` is empty or still one of the earlier SVG drawings, and any special still on a drawing after that (e.g. renamed) gets that drawing's replacement from `RETIRED_PICTURE_REPLACEMENTS` in `src/db.js`; any other picture is left alone; the other seven have real photos of similar cakes from Wikimedia Commons, all CC0 or public domain (`public/images/midnight-sparkle-cake.jpeg`, `red-velvet-heart.jpeg`, `strawberry-love-cake.jpeg`, `rose-pistachio-cake.jpeg`, `coffee-walnut-cake.jpeg`, `pumpkin-spice-cake.jpeg`, `pecan-caramel-cake.jpeg`, cropped to 4:3 at 1024×768 with camera data removed). Sources, authors and licences are in `docs/image-credits.md`; add a line there for every new photo, and only use photos whose licence allows commercial use. Swap in the shop's own photos when available. A special with no picture would show its occasion's emoji. To change a special's picture, add the file to `public/images/`, point `imageUrl` at it and add the old path with its replacement to `RETIRED_PICTURE_REPLACEMENTS`. They are and are edited/hidden on `/admin/cakes` like any cake (marked with a "… special" badge; the occasion itself isn't editable there).
- The page lists every occasion with specials, soonest first: emoji + name, its next date (the first on or after today + 2 days), blurb, and the cakes. If that date is within 90 days, "Order now for <date − 7> – <date>" and an "Order this cake" button; otherwise "Coming soon · orders open <date − 90>" and a disabled button.
- **Ordering a special:** the needed date must be within the 7 days before its occasion, up to the day itself (`SPECIAL_WINDOW_DAYS`), checked on the server (`specialDateError`) after the usual date rules. The server also refuses specials until the occasion day itself is within 90 days ("Valentine's Day orders open on 16 November."), so it accepts exactly what the page offers. The order form lists specials under "🎄 Christmas specials" etc. (only occasions within 90 days), and when one is picked it limits the date picker to that week and preselects the occasion's date.

### 2. Order form (`/order.html`)
| Field | Rule |
|---|---|
| Cake | Required; must exist and be available |
| Size | Required; `6in` (serves 8, base price), `8in` (serves 12, +₹300), `10in` (serves 20, +₹600) |
| Message on cake | Optional; max 40 characters after trimming |
| Date needed | Required; real `YYYY-MM-DD` date, from today + 2 days to today + 90 days (shop's local date) |
| Pickup / delivery | Required; `pickup` or `delivery` |
| Delivery address | Required only for delivery, max 300 characters; ignored (saved empty) for pickup |
| Name | Required; max 100 characters |
| Email | Required; must look like `a@b.c`, max 200 characters |
| Phone | Required; 7–20 characters of digits, spaces (incl. the no-break spaces U+00A0, U+2007, U+202F), `+ ( ) -`, with at least 7 digits |
| Notes | Optional; max 500 characters (allergies, decorations) |

- **Price** = cake base price + size extra + ₹100 if delivery. Calculated on the server; the live total in the browser is only a preview.
- All text is trimmed. Every invalid field is reported at once, shown next to that field.
- Payment is on pickup or delivery; there is no online payment.

### 3. Confirmation (`/confirmation.html?ref=<uuid>`)
- Shows cake, size, message, date, pickup/delivery (+ address), total and current status.
- The page link is the customer's way to check their order later. It never shows email or phone.

### 3a. Track your order (`/track.html`)
- Reached from the "Track my order" link in the header menu.
- Customer enters the order reference or pastes the whole confirmation link; the page takes the first UUID in it (lowercased) and calls `GET /api/orders/:ref`.
- Shows a status headline and explanation (ready wording differs for pickup/delivery), progress steps Received → Confirmed → Ready → Completed (hidden when cancelled), and cake, size, message, date, total, reference. No name, address, email or phone.
- `/track.html?ref=<uuid>` looks the order up on load; after a lookup the URL is set to that form so it can be bookmarked.

### 3b. Customer login (`/login.html`)
- A "Log in" button in the header of the menu, specials, order, confirmation and track pages opens `/login.html?next=<this page>`. Logged in, the header shows "Hi, <name>" and a "Log out" button.
- Logging in is optional; guests order exactly as before.
- **Create account:** name (required, max 100), username (3–30 characters, letters, numbers, `. _ -`, starts with a letter or number, saved lowercase, unique), password (8–100 characters, at least one letter and one number, not the same as the username). Rules live in `src/customers.js`.
- **Log in:** the username and password are first checked against the sign-up rules (username 3–30 characters, letters, numbers, `. _ -`, starting with a letter or number; password 8–100 characters with a letter and a number), each with its own message next to the field (`validateLogin` in `src/customers.js`, repeated in `public/js/login.js` so the form shows them without sending). These only repeat the public rules and don't count as wrong passwords. Then a wrong username or password both say "Username or password is incorrect." After 5 wrong passwords in a row a username is locked for 15 minutes (`MAX_LOGIN_ATTEMPTS`, `LOCKOUT_MINUTES` in `src/config.js`; counted in memory, so a restart clears it).
- Passwords are stored only as a salted scrypt hash. The login is an HttpOnly, SameSite=Lax cookie (`cake_session`, Secure on https) lasting 30 days (`LOGIN_DAYS`); the database stores only a SHA-256 of it (`customer_sessions`).
- After login, the browser goes back to `next` (same-site paths only). The order form fills in the customer's name, and email and phone from their latest order, when those fields are empty. Orders placed while logged in save `customer_id`.
- API: `GET /api/account`, `POST /api/account/register`, `POST /api/account/login`, `POST /api/account/logout` (POSTs must be JSON, else 415).

### 4. Owner's orders page (`/admin`)
- HTTP Basic login: any username, password = `ADMIN_PASSWORD` from `.env`. If unset, `/admin` returns 503.
- Table of orders sorted by date needed (soonest first): date, cake + size + message, name/email/phone, pickup/delivery + address, notes, total, status.
- Filter: open orders (default; hides completed and cancelled), all orders, or new only.
- Status can be changed per order: `new` → `confirmed` → `ready` → `completed`, or `cancelled`. New orders have a coloured left edge.
- Links at the top switch between **Orders** (`/admin`), **Cakes** (`/admin/cakes`), **Customers** (`/admin/customers`) and **Reviews** (`/admin/reviews`).

### 5. Manage cakes (`/admin/cakes`)
- Same login as the orders page. Lists every cake, including hidden ones, with price, menu status and number of orders.
- **Add a cake:** name (required, max 60, unique ignoring case), flavour (required, max 40), description (required, max 300), short recipe (optional, max 800, line breaks kept), 6" price in rupees (₹1 to ₹1,00,000; accepts `850`, `850.50`, `1,050`), "Show on the menu" checkbox. Rules live in `src/cakes.js`.
- **Edit** fills the form with that cake; Save updates it. Price changes apply to new orders only; existing orders keep the total they were placed with. A name change also changes the name shown on that cake's past orders.
- **Hide from menu / Show on menu:** hidden cakes disappear from the menu and can't be ordered; past orders are kept.
- Cakes are never deleted, because orders point to them.
- API: `GET /api/admin/cakes`, `POST /api/admin/cakes`, `PUT /api/admin/cakes/:id` (full cake as JSON).

### 6. Customers (`/admin/customers`)
- Same login as the orders page. Read-only table of customer accounts, newest first: name, username, joined date, number of orders placed while logged in, last order date.
- Never shows password hashes or login sessions; email and phone stay on each order.
- API: `GET /api/admin/customers`.

## Planned features (not built yet; confirm with the user before building)
- **Photo upload for new cakes:** the starter cakes have photos; cakes added on `/admin/cakes` still show the 🎂 placeholder. Upload or choose a photo there and set `image_url`.
- **Eggless/vegan for menu cakes:** today eggless and vegan can only be chosen for "Design your own cake".
- **Daily order limit:** block dates that already have N open orders (N in `config.js`); the form shows the date as full.
- **Closed days:** list of dates/weekdays the shop is closed; those dates can't be chosen.
- **Order emails:** email the owner on each new order and the customer on status change (needs an email provider; secrets in `.env`).
- **Online payment:** e.g. Razorpay/UPI; order stays `new` until payment succeeds. Never handle card details ourselves.
- **Delivery area check:** accept delivery only for listed PIN codes, with a clear message otherwise.

## Tech stack
- **Node.js 26** (ESM, `"type": "module"`) + **Express 5**
- **SQLite** via Node's built-in `node:sqlite` (no extra DB package). Database file: `data/cakes.db` (git-ignored, created and seeded on first run)
- Plain HTML/CSS/JS front end in `public/`, no build step or framework
- Tests: Node's built-in `node:test` runner

## Commands
- Install: `npm install`
- Run: `npm start` (or `npm run dev` to restart on file changes). Site: http://localhost:3000, orders page: http://localhost:3000/admin
- Test: `npm test`
- Settings live in `.env` (copy `.env.example`): `ADMIN_PASSWORD` (required for /admin), `PORT`, `DB_FILE`

## Project structure
- `server.js`: entry point; opens the DB and starts Express
- `src/config.js`: shop settings: currency, sizes and prices, delivery fee, lead time, order statuses, starter cakes, login limits, occasions and special cakes, About/Contact details (`SHOP_INFO`), cupcakes, design choices (`DESIGN_OPTIONS`) and allergens (`ALLERGENS`, `ALLERGEN_NOTE`)
- `src/db.js`: schema and seeding (`openDb(file)`, use `':memory:'` in tests); opens SQLite with a 5 s busy timeout because startup writes (two dev servers on one file would otherwise crash with "database is locked")
- `src/orders.js`: order validation and pricing (pure functions)
- `src/cakes.js`: cake validation for the owner's cakes page (pure function) and its limits
- `src/customers.js`: customer account rules and password hashing
- `src/occasions.js`: special occasion dates (next occurrence, order window) and the special-cake date rule
- `src/reviews.js`: review validation and its limits/statuses
- `src/design.js`: "Design your own cake" choices: validation, vegan rule, price extras and the saved summary
- `src/app.js`: `createApp({ db, adminPassword, now })`, all routes
- `public/`: customer pages: `index.html` (menu), `order.html` + `js/order.js`, `confirmation.html`, `track.html` (order status lookup), `specials.html` (special occasions), `about.html` and `contact.html` (About us, Contact us), `reviews.html`, `faq.html`, `privacy.html`, `terms.html`, `refunds.html`, `login.html` + `js/login.js` (customer login and sign-up), `js/account.js` (header Log in button), `js/nav.js` (header hamburger menu), `js/footer.js` (site footer details and the floating WhatsApp button), `js/whatsapp.js` (WhatsApp chat link and message), `js/cake-preview.js` (live drawing of a designed cake), `js/common.js` (shared helpers incl. `allergenLine`); `images/` holds the cake photos
- `views/admin.html`: owner's orders page, served only at `/admin` behind HTTP Basic auth
- `views/admin-cakes.html`: owner's cakes page, served only at `/admin/cakes` behind the same login
- `views/admin-customers.html`: owner's customers page, served only at `/admin/customers` behind the same login
- `views/admin-reviews.html`: owner's reviews page (approve/hide), served only at `/admin/reviews` behind the same login
- `test/`: tests

## API
- `GET /api/shop`: shop name, tagline, story and the filled-in contact details (with safe links) for About us / Contact us
- `GET /api/menu`: regular `cakes`, special-occasion `specials`, upcoming `occasions`, plus sizes, fees and date limits for the order form
- `POST /api/orders`: place an order → `201 { ref }` or `400 { errors: { field: message } }`
- `GET /api/orders/:ref`: customer's order by its random reference (UUID)
- `GET /api/admin/orders`, `PATCH /api/admin/orders/:id { status }`: owner only

## Conventions
- Keep changes small and focused; match the style of surrounding code.
- For any testing work (after implementing a feature or fixing a bug, or when asked to test), use the `test-writer-reviewer` agent. It follows the `test-cycle` skill: positive/negative/boundary/edge cases → run them → fix bugs → report in `docs/test-reports/`. Manual browser checks are listed in `TEST_CASES.md`.
- Don't commit secrets (.env, API keys, credentials).
- Currency is Indian rupees (INR, set in `src/config.js`). Money is stored as integer paise (₹1 = 100 paise); columns named `*_cents` mean "smallest currency unit". Prices display without decimals when whole (₹850). Prices are always calculated on the server; never trust a total sent by the browser.
- Validate all order input on the server (`src/orders.js`); browser checks are only for convenience.
- Insert user text with `textContent` (the `el()` helper in `public/js/common.js`), never `innerHTML`.
- Customers look up orders only by the random `ref`, never by the numeric id.
- Keep admin pages out of `public/` (they live in `views/`) so they can't be served without the login. Add each new admin page as an explicit route with `requireAdmin`.
- Customer accounts are never shown to other customers or by numeric id; `/api/account` only ever returns the logged-in customer's own details.
- Every admin change (POST/PUT/PATCH under `/api/admin`) must send JSON; other content types get 415. This stops other websites using the browser's saved login to submit forms. Don't add CORS headers to admin routes.
- Every response sends `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'` so no other site can frame the pages. Keep these. That includes 404s: the app has its own final 404 handler and `express.static` runs with `redirect: false`, because Express's built-in 404 and folder redirect replace the CSP header.
- Cake names, flavours and descriptions (`src/cakes.js`): invisible characters are removed before trimming (U+00AD, U+034F, U+115F, U+1160, U+180E, U+200B, U+2060–U+2064, U+2800, U+3164, U+FEFF, U+FFA0). Direction marks (U+200E/F, U+202A–E, U+2066–9) and the joiners U+200C/U+200D are kept as typed (Arabic, Hebrew and Hindi need them) but ignored when checking for an empty value or a duplicate name (`withoutIgnorable`, also used by `foldName` in `src/app.js`).
- Test report for the whole site: `docs/test-reports/2026-12-04-cake-shop.md`.

## Notes
- Node was installed with winget. Shells opened before the install may not have it on PATH; use `C:\Program Files\nodejs\node.exe` or restart the terminal.
- No payments online: customers pay on pickup or delivery.
- Cake photos live in `public/images/` (lowercase, hyphenated names such as `red-velvet.jpeg`). The originals the owner supplied are still in the project root. A cake added later gets a photo by adding the file there and setting `image_url` in the database.

## Deployment
- Code: GitHub `devyani-coder/devyani10`, branch `main`. Local git identity is `devyani-coder` with the GitHub noreply email (keeps the real email private).
- Hosting: Render Blueprint from `render.yaml`, free plan. Live at https://cake-shop-y9a8.onrender.com. Every push to `main` redeploys automatically.
- `ADMIN_PASSWORD` is generated by Render: Dashboard → cake-shop → Environment.
- Free plan is a demo only: the site sleeps when idle and `data/cakes.db` is wiped on every restart or deploy (orders and cake changes are lost). A real shop needs a persistent disk or a hosted database.
