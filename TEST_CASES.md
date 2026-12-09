# Manual test cases: Cake Shop

Start the site with `npm start`, then open http://localhost:3000.
Use made-up details (for example `test@example.com`) and mark each case Pass or Fail.
Prices assume the starter settings in `src/config.js`.

## Menu

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| M-01 | Menu loads | Open `/` | 6 cakes show with name, description, photo and "From ₹…" price | |
| M-02 | Prices in rupees | Look at Classic Chocolate | Shows "From ₹850" (no decimals) | |
| M-03 | Order button | Click "Order this cake" on Red Velvet | Order form opens with Red Velvet already selected | |
| M-04 | Phone layout | Open `/` on a phone or a narrow window | Cards stack in one column, no sideways scrolling | |
| M-05 | Cake photos | Open `/` and look at each card | Each of the 6 cakes shows its own photo (chocolate on Classic Chocolate, berries on Vanilla Berry, and so on), filling the 4:3 box without being stretched or squashed; no broken-image icons | |
| M-06 | Photos load as you scroll | Open `/` in a narrow window, open the browser's Network tab, scroll down slowly | Lower photos load when they come into view (lazy loading); every photo request returns 200 | |
| M-07 | Short recipe folded | Look at any card, then click "Short recipe" | Closed at first; opens to show "Ingredients: …" and steps 1 to 4, **each on its own line**; clicking again closes it | |
| M-08 | Cake without photo or recipe | In `/admin/cakes` add a cake and leave "Short recipe" empty, then open `/` | New cake shows the 🎂 placeholder and no "Short recipe" link; the other cards are unchanged | |
| M-09 | Recipe with HTML | In `/admin/cakes` set a recipe to `<b>Bake</b> <script>alert(1)</script>`, then open `/` and open its recipe | The text shows literally (no bold, no pop-up) | |

## Order form

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| O-01 | Happy path, pickup | Choose a cake and 6", a date 3 days ahead, Pickup, fill name, email, phone → Place order | Goes to the confirmation page showing the order | |
| O-02 | Happy path, delivery | Same as O-01 but choose Delivery and enter an address | Order placed; confirmation shows "Delivery on" and the address | |
| O-03 | Live total | Classic Chocolate, 10", Delivery | Summary shows ₹850 + ₹600 + ₹100 = **₹1,550** | |
| O-04 | Size prices | Switch between 6", 8", 10" | Total changes by +₹0, +₹300, +₹600 | |
| O-05 | Address appears only for delivery | Switch Pickup ↔ Delivery | Address box shows only for Delivery | |
| O-06 | Empty form | Clear name, email, phone → Place order | "Please check the highlighted fields" and a message under each empty field | |
| O-07 | Date too soon | Pick today or tomorrow (type it if the picker blocks it) | Error: "We need at least 2 days' notice. The earliest date is …" | |
| O-08 | Earliest allowed date | Pick exactly today + 2 days | Order is accepted | |
| O-09 | Date too far | Pick a date more than 90 days ahead | Error: "Orders can be placed up to 90 days ahead." | |
| O-10 | Delivery without address | Choose Delivery, leave address empty | Error: "Please enter a delivery address." | |
| O-11 | Bad email | Enter `abc` as email | Error: "Please enter a valid email address." | |
| O-12 | Bad phone | Enter `12ab` or fewer than 7 digits | Error: "Please enter a valid phone number." | |
| O-13 | Phone formats | Enter `+91 98765-43210` | Accepted | |
| O-14 | Cake message limit | Type more than 40 characters in the message | Box stops at 40 characters | |
| O-15 | Optional fields | Leave message and notes empty | Order is accepted | |
| O-16 | Double click | Click Place order twice quickly | Only one order is created (button shows "Placing order…") | |
| O-17 | Hidden cake | Hide a cake in `/admin/cakes`, then open `/order.html?cake=<its id>` | That cake isn't in the list; ordering it is not possible | |

## Confirmation page

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| C-01 | Order details | Place an order | Shows name, cake, size, message, date, total and status "New" | |
| C-02 | Bookmark works | Copy the confirmation link, open it in a new tab | Same order shows | |
| C-03 | No private data | Look at the confirmation page | Email and phone are **not** shown | |
| C-04 | Wrong link | Change a few letters of `ref=` in the address bar | "Sorry, we couldn't find that order." | |
| C-05 | Status updates | Change the order to "Ready" in `/admin`, refresh confirmation | Status shows "Ready" | |

## Track your order (`/track.html`)

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| T-01 | Header link | On `/` and on a confirmation page, open the ☰ menu at the top right and click "Track my order" | `/track.html` opens with an empty box; on that page "Track my order" in the menu is marked as the current page | |
| T-02 | Link in the confirmation hint | On a confirmation page, click "Track my order" in the grey hint under the reference | `/track.html` opens | |
| T-03 | Look up by reference | Copy the reference from a confirmation page, paste it, click Check status | "Order received", progress bar with "Received" highlighted, cake, size, message, date, total, reference; address bar changes to `/track.html?ref=<reference>` | |
| T-04 | Paste the whole link | Paste the full confirmation link (`http://localhost:3000/confirmation.html?ref=…`) and press Enter | Same result as T-03 | |
| T-05 | Bookmark / reload | After T-03, reload the page (or open the bookmarked address in a new tab) | The order shows straight away without clicking | |
| T-06 | Wrong reference | Change one letter of a real reference (keep the same length) and check | "We couldn't find an order with that reference. Please check it and try again." | |
| T-07 | Nothing useful typed | Click Check status with an empty box, then with `hello` | Red message "Please enter your order reference. It looks like …"; nothing else changes | |
| T-08 | Every status | In `/admin`, set a pickup order to Confirmed, Ready, Completed, Cancelled, checking the track page after each; repeat Ready and Completed for a delivery order | Headline and text match the status; Ready says "pickup" or "delivery" correctly; the bar fills step by step (all ticked when Completed); no bar when Cancelled | |
| T-09 | No private data | Look up a delivery order | Name, address, email and phone are **not** shown anywhere on the page | |
| T-10 | Server down | Look up an order, stop the server, click Check status again | "Something went wrong. Please try again in a moment."; the old result disappears; the button works again after restarting the server | |
| T-11 | Phone width | Open the page at 375 px wide (browser dev tools) with a Ready order | Box, button, the four steps and the details fit without sideways scrolling; the long reference wraps | |
| T-12 | Keyboard and screen reader | Use Tab and Enter only; with a screen reader on, check a wrong reference | Form works without a mouse; the error and the result are read out | |

## Customer accounts (`/login.html`)

Use a made-up username such as `testcake1`. Accounts are kept in the same database as orders.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| L-01 | Log in button | Open `/`, `/order.html`, a confirmation page, `/track.html` and `/specials.html` while logged out | Each header shows a "Log in" button on the right, just left of the ☰ menu button (not inside the menu) | |
| L-02 | Sign up from the order form | Open `/order.html?cake=3`, click Log in, fill "Create an account" (name, username, password like `cake1234x`) → Create account | Back on the order form with the same cake chosen; header shows "Hi, <name>" and "Log out"; the Name box is filled in | |
| L-03 | Sign-up errors | Click Create account with everything empty; then try username `a`, password `short` | A message under each field; nothing else changes | |
| L-04 | Username taken | Sign up again with the same username in capitals (`TESTCAKE1`) | "That username is already taken. Please choose another, or log in." | |
| L-05 | Password same as username | Username `cake1234`, password `CAKE1234` | "Password must not be the same as your username." | |
| L-06 | Wrong password / unknown user | Log in with a wrong password; then with a username that doesn't exist | Both show exactly "Username or password is incorrect." at the top of the form | |
| L-07 | Too many wrong passwords | Enter a wrong password 5 times, then the right one | 6th try: "Too many wrong passwords. Please try again in 15 minutes."; the right password works again after 15 minutes (or after restarting the server) | |
| L-08 | Repeat order fills contact details | While logged in, place an order; open the order form again | Name, email and phone are filled in from the last order; anything you type first is not overwritten | |
| L-09 | Log out | Click "Log out" in the header, then reload | Header shows "Log in" again; the order form is empty | |
| L-10 | Stays logged in | Log in, close the browser completely, open `/` again | Still "Hi, <name>" (login lasts 30 days) | |
| L-11 | Already logged in | While logged in, open `/login.html` | "You're logged in" with your name and an "Order a cake" button; no forms | |
| L-12 | Safe redirect | Open `/login.html?next=/%09/example.com` and log in | You land on this site (`/` or a page of it), never on example.com (ACC-BUG-02) | |
| L-13 | Cookie settings | After logging in, open DevTools → Application → Cookies | `cake_session` is HttpOnly, SameSite Lax, expires in 30 days; on the live (https) site it is also Secure | |
| L-14 | Name with HTML | Sign up with name `<b>Asha</b>` | Header shows `Hi, <b>Asha</b>` as plain text, not bold | |
| L-15 | Guests still order | In a private window (not logged in), place an order | Works exactly as before; no login asked for | |
| L-16 | Phone width | Open `/order.html` at 375 px wide, logged in and logged out | Header stays on one line (logo, Log in / Log out, ☰); logged in, "Hi, <name>" is hidden under 480 px; no sideways scrolling | |
| L-17 | Login: rule hints before sending | On the **Log in** form type username `asha@` and password `cake1`, click Log in | Under Username: "Usernames only use letters, numbers, dots, dashes and underscores, and start with a letter or number."; under Password: "Passwords are 8–100 characters long."; DevTools → Network shows **no** request to `/api/account/login` | |
| L-18 | Login: empty form | Click Log in with both boxes empty | "Please enter your username." and "Please enter your password." under the boxes; no request sent | |
| L-19 | Login: no number in password | Username of a real account, password `cakecake` | "Passwords contain at least one letter and one number." under Password; no request sent | |
| L-20 | Login: capitals and spaces are fine | Log in as `  TESTCAKE1 ` (capitals, spaces around) with the right password | Logged in, same as typing `testcake1` | |
| L-21 | Login: rule mistakes never lock | Type a 5-character password 6 times, then the right password | Each time the length message under Password; the right password then logs in (no "Too many wrong passwords") | |
| L-22 | Login: fix and retry | After L-17, correct both boxes and click Log in | Old messages disappear; you are logged in (or see "Username or password is incorrect." at the top if the password is wrong) | |
| L-23 | Sign-up form unchanged | On **Create an account** enter username `a`, password `short` | Messages come back from the server as before ("Username must be 3–30 characters." etc.), not the login wording | |

## Special occasions (`/specials.html`)

Dates below assume today is 8 December 2026; on other days, use the dates the page shows.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| SP-01 | Header link | On `/`, `/order.html`, a confirmation page, `/track.html` and `/login.html` open the ☰ menu and click "Special occasions" | `/specials.html` opens; there the "Special occasions" link in the menu is marked as the current page | |
| SP-02 | Sections in date order | Open `/specials.html` | Christmas, New Year's Eve, Valentine's Day, Mother's Day, Father's Day, Thanksgiving, each with emoji heading, full date (e.g. "Friday, 25 December 2026") and blurb | |
| SP-03 | Orderable occasion | Look at Christmas | Green "Order now for 18 December – 25 December"; cards tagged "New launch" with 🎄 as the photo, "From ₹1,100", and an "Order this cake" button | |
| SP-04 | Coming soon | Look at Mother's Day | Grey "Coming soon · orders open Monday, 8 February 2027"; cards tagged "Coming soon" with a grey, non-clickable "Coming soon" button | |
| SP-05 | Order from a special | Click "Order this cake" on Christmas Plum Cake | Order form opens with it selected under "🎄 Christmas specials", the date set to 25 December, date picker limited to 18–25 December, hint "(Christmas cakes: 18 December – 25 December)" | |
| SP-06 | Switch back to a regular cake | On the form from SP-05 choose Classic Chocolate | Date picker allows today + 2 to today + 90 again; hint "(at least 2 days from today)"; date stays as it was | |
| SP-07 | Place a special order | Complete SP-05 and place the order | Confirmation shows Christmas Plum Cake and the right total; it appears in `/admin` | |
| SP-08 | Date outside the window | Using browser dev tools, remove the date picker's `min` and pick 17 December, place the order | "Christmas cakes are for 18 December to 25 December." under the date; nothing saved | |
| SP-09 | Menu banner | Open `/` | Banner "🎄 Christmas specials are here – new cakes for the season." whose button goes to the Christmas section of `/specials.html`; specials are not in the main menu grid | |
| SP-10 | Hidden special | In `/admin/cakes` hide both Christmas specials, then reload `/` and `/specials.html` | Christmas section gone; banner now points to New Year's Eve; `/order.html?cake=<id of the hidden cake>` does not preselect it | |
| SP-11 | Admin badge | Open `/admin/cakes` | Specials show a badge like "🎄 Christmas special" next to their name; editing one keeps it on `/specials.html` | |
| SP-12 | Close to the day | Set the computer date to 21 December and open `/specials.html` (or test on that day) | Christmas says "Order now for 23 December – 25 December" (not the 18th, which is too soon) | |
| SP-13 | After the day | Set the date to 24 December | Christmas moves to the end as next year's "Coming soon"; banner points to New Year's Eve | |
| SP-14 | No specials | Hide every special | `/specials.html` shows "No special cakes right now. Check back soon!"; no banner on `/` | |
| SP-15 | Phone layout | Open `/specials.html` on a narrow window | Cards stack in one column; tags and buttons don't overflow | |
| SP-16 | Old database upgrade | Copy a `cakes.db` made before this feature into a temp folder, start with `DB_FILE` pointing at it | Server starts; old cakes and orders are kept; the 9 specials appear once; restarting does not add them again | |
| SP-17 | Orders not open yet (SPC-OPEN-01) | Set the computer date to 10 November 2026. On `/order.html` use dev tools to add a Red Velvet Heart option (its id from `/api/menu` `specials`), choose it, set the date to 8 February 2027 and place the order. Repeat with the date set to 16 November | 10 Nov: "Valentine's Day orders open on 16 November." under the date and nothing saved; `/specials.html` shows Valentine's as "Coming soon · orders open Monday, 16 November 2026". 16 Nov: order placed; the page shows "Order now" | |

## Owner's orders page (`/admin`)

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| A-01 | Login required | Open `/admin` in a private window | Browser asks for a username and password | |
| A-02 | Wrong password | Enter any username and a wrong password | Access refused ("Login required.") | |
| A-03 | Right password | Any username + password from `.env` | Orders table shows | |
| A-04 | Order list | Place 2 orders with different dates | Both show, soonest date first, with contact details | |
| A-05 | Change status | Change an order to Confirmed | Saves; still Confirmed after refresh | |
| A-06 | Filters | Mark one order Completed; switch filter Open / All / New only | Completed order hidden under "Open", shown under "All" | |
| A-07 | Special characters | Place an order with notes `<b>hi</b>` | Notes show the text `<b>hi</b>` literally, not bold | |
| A-08 | Capital letters in URL | Open `/ADMIN` in a private window | Still asks for the login | |

## Owner's cakes page (`/admin/cakes`)

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| K-01 | Page opens | Click "Cakes" at the top of `/admin` | List of all cakes, including hidden ones, with order counts | |
| K-02 | Add a cake | Fill name, flavour, description, price `1,050`, keep "Show on the menu" ticked → Add cake | "Added …" message; cake appears in the list and on the menu at ₹1,050 | |
| K-03 | Bad price | Enter `abc` as the price | Error: "Please enter a price in rupees, like 850 or 850.50." | |
| K-04 | Price with paise | Enter `999.50` | Saved; menu shows ₹999.50 | |
| K-05 | Duplicate name | Add a cake called `red velvet` | Error: "Another cake already has this name." | |
| K-06 | Empty fields | Click Add cake with empty form | Errors under name, flavour, description, price | |
| K-07 | Edit a cake | Click Edit, change the price → Save changes | "Saved …"; new price on the list and menu | |
| K-08 | Old orders keep price | Order a cake, then change its price | Old order's total in `/admin` is unchanged; new orders use the new price | |
| K-09 | Cancel edit | Click Edit, then Cancel | Form clears and goes back to "Add a cake" | |
| K-10 | Hide a cake | Click "Hide from menu" | Shows "Hidden"; cake disappears from `/` | |
| K-11 | Show again | Click "Show on menu" on a hidden cake | Cake comes back on `/` and can be ordered | |
| K-12 | Hidden cake's old orders | Hide a cake that has orders | Its orders still show in `/admin` and on their confirmation pages | |
| K-13 | Login required | Open `/admin/cakes` in a private window | Browser asks for the login | |
| K-14 | Add a recipe | Fill a new cake and type a recipe on several lines → Add cake | "Added …"; on `/` the cake has "Short recipe" with the same lines | |
| K-15 | Edit a recipe | Click Edit on Red Velvet | "Short recipe" box shows its recipe, one step per line, and the counter (e.g. 484/800); change a step → Save changes → the menu shows the new text | |
| K-16 | Recipe limit | Paste more than 800 characters into "Short recipe" | Box stops at 800 and the counter shows 800/800 | |
| K-17 | Remove a recipe | Edit a cake, clear "Short recipe" → Save changes | Saved; the cake on `/` has no "Short recipe" link | |
| K-18 | Hide/show keeps the recipe and photo | Click "Hide from menu" then "Show on menu" on Classic Chocolate, then open `/` | The cake is back with its photo **and** its recipe (BUG-14) | |

## Owner's customers page (`/admin/customers`)

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| U-01 | Login required | Open `/admin/customers` in a private window | Browser asks for the login; Cancel shows "Login required." | |
| U-02 | Nav links | On `/admin`, `/admin/cakes` and `/admin/customers` click Orders, Cakes, Customers in turn | Each opens the right page; the current page's link is bold and not underlined | |
| U-03 | No customers yet | Fresh database, open Customers | "No customers have made an account yet." and no table | |
| U-04 | New customer shows | Create an account on `/login.html`, refresh Customers | Top row: their name, username (lowercase), today's date as Joined, Orders 0, Last order — ; line says "1 customer" | |
| U-05 | Orders counted | Logged in, place 2 orders; log out and place 1 guest order | Orders 2, Last order today; the guest order is not counted | |
| U-06 | Newest first | Create a second account | It appears above the first; line says "2 customers" | |
| U-07 | Special characters | Create an account with the name `<b>Asha</b>` | Name shows the text `<b>Asha</b>` literally, not bold | |
| U-08 | Late-evening sign-up | Create an account after 11 pm (shop's time) | Joined shows today's date, not yesterday's | |
| U-09 | Nothing private shown | Look at the page and at `/api/admin/customers` in the browser | No passwords, hashes, email or phone anywhere | |
| U-10 | Narrow screen | Open Customers on a phone or a narrow window | Table scrolls sideways inside its box; page does not overflow | |

## Header menu (☰ on every customer page)

Pages: `/`, `/specials.html`, `/track.html`, `/order.html`, a confirmation page, `/login.html`, `/about.html`, `/contact.html`. The menu has five links: Our cakes, Special occasions, Track my order, About us, Contact us. Automated checks: `test/nav.test.js`.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| H-01 | Open and close with the mouse | Click ☰, then click it again | Opens a panel with Our cakes, Special occasions, Track my order, About us, Contact us; the bars turn into an X; the second click closes it and the X turns back into ☰ | |
| H-02 | Links work | Open the menu and click each link in turn (on every page) | Goes to `/`, `/specials.html`, `/track.html`, `/about.html`, `/contact.html`; the menu is closed on the new page | |
| H-03 | Current page | Open the menu on `/`, `/specials.html`, `/track.html`, `/about.html` and `/contact.html` | The page you are on has a pink bar on the left of its link; on the order, confirmation and login pages no link is marked | |
| H-04 | Click outside | Open the menu, click anywhere on the page outside it (also on plain text) | The menu closes as soon as the mouse button goes down; nothing else happens | |
| H-05 | Keyboard: open | Reload, press Tab until ☰ has a focus ring, press Enter (then repeat with Space) | Menu opens; the focus ring is on "Our cakes" | |
| H-06 | Keyboard: move and choose | With the menu open, Tab / Shift+Tab through the links, press Enter on "Track my order" | Focus goes Our cakes → Special occasions → Track my order → About us → Contact us with a visible highlight; Enter opens `/track.html` | |
| H-07 | Keyboard: Escape | Open the menu with the keyboard, Tab to "Special occasions", press Escape | Menu closes; the focus ring is back on ☰ | |
| H-08 | Keyboard: Tab out | Open the menu, Tab past "Contact us" (the last link) | Menu closes; focus moves to the first thing on the page (not lost, not inside the hidden menu) | |
| H-09 | Keyboard: closed menu is skipped | With the menu closed, Tab from ☰ | Focus goes to the page content, never to an invisible menu link | |
| H-10 | Screen reader: button | With NVDA (Windows) or VoiceOver (Mac/iPhone) move to ☰ | Reads "Open menu, button, collapsed" (wording varies); after opening, "Close menu, button, expanded" | |
| H-11 | Screen reader: landmark and links | Open the landmarks list (NVDA: Insert+F7 → Landmarks; VoiceOver: rotor) | A "Main" navigation landmark; inside it a list of 5 links; on `/` "Our cakes" is read as "current page" | |
| H-12 | Screen reader: closed menu hidden | With the menu closed, read the whole page with the down arrow | The five menu links are not read until the menu is opened | |
| H-13 | Logged in | Log in, then open the menu on `/` at desktop width and at 375 px | Desktop: "Hi, <name>", Log out and ☰ on one line; phone: greeting hidden, Log out and ☰ still fit; the menu opens over the page, full width under the header on the phone | |
| H-14 | Phones | At 375 px and 320 px wide, open the menu on every page | No sideways scrolling; the panel fits inside the screen with a small margin; links are easy to tap | |
| H-15 | Real phone tap outside | On a real iPhone (Safari) and an Android phone, open the menu and tap plain page text outside it; then open it again and tap a menu link | The tap outside closes the menu. Tapping a link opens that page. nav.js now closes on `pointerdown`, which iPhone Safari sends for taps on plain text; this still needs checking on a real iPhone | |
| H-16 | Sticky header | Scroll down a long page (`/` or `/specials.html`) | The header stays at the top; the menu can be opened from there and is drawn above the cake cards | |
| H-17 | Jump to a section (NAV-BUG-01) | On `/specials.html`, type `#valentines` at the end of the address and press Enter | The "Valentine's Day" heading shows just below the header, not hidden under it | |
| H-18 | Reduced motion | Turn on reduced motion (Windows: Settings → Accessibility → Visual effects → Animation effects off), open and close the menu | It opens and closes instantly, no slide or fade | |
| H-19 | Zoom 200% | Zoom the browser to 200% on `/order.html` | The header still fits; the menu opens and all links can be reached | |
| H-20 | Old link gone | Open `/order.html` | No "← Back to menu" link in the header; "Our cakes" in the menu goes back to the menu | |
| H-21 | New links, desktop | On every one of the 8 pages, open ☰ at full desktop width | Five links in this order: Our cakes, Special occasions, Track my order, About us, Contact us; the panel is tall enough for all five, nothing cut off | |
| H-22 | New links open their pages | From `/order.html`, open ☰ → About us; then open ☰ → Contact us | `/about.html` then `/contact.html` load; the menu is closed on each new page; the header looks the same as on the other pages | |
| H-23 | Current page on the new pages | Open ☰ on `/about.html` and on `/contact.html` | Only "About us" (or only "Contact us") has the pink current-page bar; a screen reader reads it as "current page" | |
| H-24 | Phone, 375 px and 320 px | On `/about.html` and `/contact.html`, open ☰ | The panel spans the screen under the header; all five links fit and are easy to tap; no sideways scrolling; Log in and ☰ fit on one line | |
| H-25 | Keyboard on the new pages | On `/contact.html`: Tab to ☰, Enter, Tab four times to "Contact us", Escape; then open again, Tab past "Contact us" | Focus visible on each link in order; Escape closes and returns focus to ☰; tabbing past the last link closes the menu and focus goes to the page | |
| H-26 | Real phone tap | On a real iPhone and Android phone, on `/about.html` open ☰, tap the story text outside it; open again, tap "Contact us" | The tap outside closes the menu; tapping Contact us opens it | |
| H-27 | Logged in on the new pages | Log in, open `/about.html` and `/contact.html` | "Hi, <name>" + Log out show in the header (greeting hidden under 480 px); Log in from these pages comes back to the same page afterwards | |

## About us and Contact us (`/about.html`, `/contact.html`)

Details come from `SHOP_INFO` in `src/config.js`, which ships with empty contact details. For AC-03 to AC-07, put **made-up** sample details in a local copy, never commit them, and revert afterwards. Automated checks: `test/about-contact.test.js`.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| AC-01 | About page | Open `/about.html` | Heading "About us", the tagline under it, the story as separate paragraphs (first letter large), buttons "See our cakes" (→ `/`) and "Get in touch" (→ `/contact.html`) | |
| AC-02 | Contact page, no details yet | Open `/contact.html` with the shipped config | "We're adding our contact details soon."; the Track my order link works | |
| AC-03 | Contact page, all details | Fill in all six sample details, restart, open `/contact.html` | Six cards in order: Phone, WhatsApp, Instagram, Email, Visit us, Opening hours, each with its icon | |
| AC-04 | Links | Click each detail | Phone opens the dialler/call app; Email opens a new email to that address with no subject or other fields; WhatsApp and Instagram open in a **new tab**; address and hours are not links | |
| AC-05 | Bad details are hidden | Set phone `call me after 5pm`, Instagram `bad handle!`, email `a@b.c?subject=x`, restart | None of those three cards appears | |
| AC-06 | Phone layout | At 375 px and 320 px, view `/contact.html` with a long email and address | Text wraps inside the card, no sideways scrolling; icons line up | |
| AC-07 | Screen reader | With NVDA/VoiceOver read the contact list | Icons are not read out; each card reads label then value, e.g. "Phone, +91 …, link" | |
| AC-08 | Server down | Stop the server after opening the page, then refresh `/about.html` from cache or with the API blocked (DevTools → Network → block `/api/shop`) | "Sorry, this page could not be loaded. Please refresh." on both pages | |

## Site footer (every customer page)

The same five-column footer is on all 13 customer pages; `public/js/footer.js` fills in the contact rows, social links, review summary and year from `/api/shop`. For F-07 and F-08 use **made-up** sample details in a local copy of `src/config.js`, never commit them, and revert afterwards. Automated checks: `test/footer.test.js`.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| F-01 | Desktop | At 1024 px or wider, open each of the 13 pages (`/`, `/specials.html`, `/track.html`, `/order.html`, `/confirmation.html?ref=<a real ref>`, `/login.html`, `/about.html`, `/contact.html`, `/reviews.html`, `/faq.html`, `/privacy.html`, `/terms.html`, `/refunds.html`) | Dark footer at the bottom with five columns side by side: Hours, Location & Contact · Quick Navigation · Newsletter & Socials · Trust & Ingredient Badges · Legal & Copyright | |
| F-02 | Tablet | At 768 px wide, view `/` | Columns wrap onto two rows (3 + 2); nothing overlaps or is cut off | |
| F-03 | Phone | At 375 px and 320 px, view `/` and `/order.html` | Two columns: Quick Navigation and Newsletter & Socials side by side; the contact, badges and legal columns full width; the two badges sit side by side and wrap if needed; no sideways scrolling | |
| F-04 | Short page | On a tall window, open `/track.html` and `/login.html` | The footer touches the bottom of the window; no empty band below it | |
| F-05 | Lead-time note | Open `/` and `/specials.html` | "Orders need at least 2 days' notice." is still shown centred in small grey text just above the dark footer, not inside it | |
| F-06 | No contact details yet | With the shipped config, look at the footer | Contact column: only "Order a cake" and "Contact us"; socials column: "Follow us: coming soon." | |
| F-07 | All details | Fill in all six sample details, restart, open `/order.html` | Contact column: Opening hours, Visit us, Phone, Email (in that order, label then value); socials: Instagram, then WhatsApp. Phone opens the dialler and Email a new email in the same tab; Instagram and WhatsApp open in a **new tab** | |
| F-08 | Long details | Sample email of 60+ characters and a long address; view at 320 px | They wrap inside the footer; no sideways scrolling | |
| F-09 | Contact API down | DevTools → Network → block `/api/shop`, reload `/` | Headings, links, badges and copyright still show; the contact rows and socials are simply missing; no error in the Console | |
| F-10 | Links | Click each Quick Navigation link and "Order a cake" / "Contact us" | Each opens the same page as the header menu link with that name; no new tab | |
| F-11 | Keyboard | Tab from the end of the page content through the footer | Focus visible on every footer link (outline and underline), in reading order: column 1, then Quick Navigation, then any social links | |
| F-12 | Screen reader | NVDA (Insert+F7) or VoiceOver rotor → landmarks | A footer ("content info") landmark; a navigation landmark named "Quick Navigation" besides the header's "Main"; headings list shows the five footer headings as level 2 | |
| F-13 | Year | Look at the copyright line; then turn JavaScript off and reload | "© <this year> Cake Shop. All rights reserved."; without JavaScript it shows 2026 and the rest of the footer is unchanged | |
| F-14 | Order page layout | At 1024 px and 375 px, open `/order.html?cake=1` | The form and price summary look as before; the footer comes after the form, never over it | |
| F-15 | Admin pages unchanged | Open `/admin`, `/admin/cakes`, `/admin/customers`, `/admin/reviews` | No footer; tables keep their full width (up to 1200 px) and are not squeezed. (`styles.css` now makes `body` a flex column on every page, so check this.) | |
| F-16 | Zoom 200% | Zoom to 200% on `/` | The footer stays readable; columns stack, nothing overlaps | |

## Reviews, FAQs and policy pages (`/reviews.html`, `/admin/reviews`, `/faq.html`, `/privacy.html`, `/terms.html`, `/refunds.html`)

Use a **local** server with a throwaway database outside `data/` (set `DB_FILE` in `.env` to e.g. a file in your temp folder, delete it afterwards), never the live site or the real `data/cakes.db`. Make two orders and set them to Completed on `/admin`. Automated checks: `test/reviews.test.js`, `test/info-pages.test.js`, the TRK-REV cases in `test/track.test.js` and the FTR-REV cases in `test/footer.test.js`.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| R-01 | Track → review | Open a completed order on `/track.html`, click "Leave a review" | `/reviews.html` opens at "Write a review" with the reference already filled in | |
| R-02 | Button only when completed | Look up a New, Confirmed, Ready and Cancelled order on `/track.html` | No "Leave a review" button for any of them | |
| R-03 | Send a review | Fill name, pick 4 stars, write 20+ characters, Send review | Green "Thank you! Your review will appear once we've read it."; the form empties; the review is **not** on the page yet | |
| R-04 | Field errors | Send the empty form; then fill only the reference | Each empty field shows its own red message at once; nothing else is lost | |
| R-05 | Not completed / unknown / twice | Send with a Ready order's reference; with a made-up reference; then twice for the same completed order | "You can review this order once it has been picked up or delivered."; "We couldn't find an order…"; "This order has already been reviewed. Thank you!" | |
| R-06 | Whole link | Paste the full confirmation link (in capitals) into the reference box | Accepted like the bare reference | |
| R-07 | Length limits | Type a long name and a long review | The name box stops at 60 characters and the review box at 600 | |
| R-08 | Approve | On `/admin/reviews` (owner login) set the review to "Approved (shown)" | Row loses its coloured edge; `/reviews.html` shows "★ 4.0 out of 5 from 1 review", the stars, the comment and "name · cake · Month Year" | |
| R-09 | Hide | Set it to "Hidden" | Gone from `/reviews.html`; summary back to "No reviews yet…" | |
| R-10 | Average and plural | Approve a 5-star and a 4-star review | "★ 4.5 out of 5 from 2 reviews"; footer on every page: "★ 4.5 from 2 reviews" linking to `/reviews.html` | |
| R-11 | Admin offline | On `/admin/reviews`, DevTools → Network → Offline, change a status | Alert "Could not change the status…"; the select is usable again and shows the saved status | |
| R-12 | Admin nav | Open each admin page | Orders · Cakes · Customers · Reviews in the top bar; the current page is bold | |
| R-13 | No private details | Approve a review and look at `/reviews.html` and its `/api/reviews` response | No order reference, customer's real name, email, phone or address anywhere | |
| R-14 | FAQs | Open `/faq.html`, open each question | 11 questions; numbers filled in: 2 days, 90 days, sizes with +₹300/+₹600, ₹100 delivery, 40 characters. Block `/api/menu` and reload: numbers show "…" | |
| R-15 | Policy pages | Open `/privacy.html`, `/terms.html`, `/refunds.html` | "Last updated 8 December 2026", a Contact us link, readable headings; facts match the shop (2 days' notice, 90 days, ₹100 delivery, one login cookie for 30 days, pay on pickup/delivery) | |
| R-16 | Phone layout | At 375 px and 320 px open `/reviews.html` and `/faq.html` | Star choices wrap; long comments wrap; no sideways scrolling | |
| R-17 | Keyboard | Tab through the review form; use arrow keys in the stars | Every field and star choice reachable; focus visible; Enter in a text box sends the form | |

## Site background (pattern and glows on every page)

The cream background has a faint tiled drawing of bakery items in cocoa brown (`public/images/pattern.svg`, 280 px tile: cupcake, croissant, rolling pin, wheat, whisk, cake on a stand, sprinkles) with a honey glow top-right and a soft rose glow bottom-left; the header is see-through white with a blur. Use a local server (`npm start`) with a throwaway database, never the live site's data. Automated checks: `test/background.test.js`.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| BG-01 | Desktop look | At 1280 px open `/`, `/specials.html`, `/order.html`, `/about.html`, `/faq.html` | Pattern is faint and warm brown (cupcakes, croissants, rolling pins with both handles, wheat, whisks, cakes on stands, sprinkles); no visible seams between tiles and no item cut off at a tile edge; cards and panels are plain white; text easy to read | |
| BG-02 | Header while scrolling | Scroll down a long page (`/`, `/faq.html`) and open the ☰ menu | Header stays on top, nearly white, the pattern only softly blurred behind it; menu panel is solid white and opens under the ☰ in the same place as before | |
| BG-03 | Phone | At 375 px and 320 px open the same pages; open the ☰ menu | Pattern same size (not stretched); no sideways scrolling; the menu panel spans the screen under the header as before | |
| BG-04 | Grey text | Look at the grey text on the background: the line under each heading, "Orders need at least 2 days' notice.", step labels on `/track.html` | Clearly readable everywhere, including over a pattern line or in the honey (top-right) corner; links stay clearly readable there too | |
| BG-05 | Dark-mode browser | Turn on the OS dark mode (and in Chrome, also `chrome://flags` → Auto Dark Mode for Web Contents) and reload `/` | Site stays light (cream with dark text), or is darkened by the browser as a whole; never light text on the light pattern | |
| BG-06 | Slow connection | DevTools → Network → "Slow 3G", disable cache, reload `/` | Cream colour shows at once; the pattern appears a moment later; nothing jumps; text readable before the pattern loads | |
| BG-07 | Pattern missing | DevTools → Network → block `/images/pattern.svg`, reload | Plain cream background with the two glows; no broken-image icon; no console error other than the blocked request | |
| BG-08 | Admin pages | Log in on `/admin`, `/admin/cakes`, `/admin/customers`, `/admin/reviews` at 1280 px and 375 px | Same background; tables stay on white; header readable; cancelled orders (faded rows) still readable; nav links work | |
| BG-09 | Short page | Open `/track.html` (nothing looked up) and `/admin/customers` with no customers on a tall screen | Background fills the whole window down to the footer; no white band at the bottom | |
| BG-10 | Pattern file alone | Open `/images/pattern.svg` directly | Shows the faint drawings on a transparent background; nothing runs, no requests to other sites | |
| BG-11 | Print | Print preview of `/confirmation.html?ref=…` | Readable; background graphics off by default (browser setting) | |
| BG-12 | Bakery look | At 1280 px and 1920 px look at `/` and `/faq.html` from normal viewing distance | Reads as a warm bakery background (brown drawings, honey glow), not busy; drawings don't compete with the cake photos or headings; the rose glow bottom-left is barely visible | |
| BG-13 | Small phone corner | At 320 px open `/track.html` (short page) | The two glows may meet in the middle but stay faint; grey text and links readable everywhere | |

## Cake photo sizes (menu and special occasions)

Photos sit in a fixed-shape box: 4:3 on wider screens, 16:10 at 480 px and below; cards are at least 200 px wide (four across on a wide screen). The starter photos are mixed shapes (Red Velvet and Salted Caramel are tall, Carrot & Walnut and Lemon Drizzle wide, the others square). Automated checks: `test/cake-photos.test.js`.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| PH-01 | Desktop: four across, even | At 1280 px open `/` | Four cards per row; every photo the same size (about 227×170 px in DevTools); Red Velvet and Salted Caramel no taller than the rest; the "Order this cake" buttons of a row line up | |
| PH-02 | Photos cropped, not squashed | At 1280 px look closely at Red Velvet, Salted Caramel and Lemon Drizzle | Each photo fills its box and is cropped at the edges; nothing stretched or squashed; no grey or blank strip in the box | |
| PH-03 | Medium widths | Resize the window slowly from 1280 px to 500 px | Four, then three (below ~886 px), then two cards per row; photos shrink together and stay the same shape; no sideways scrolling | |
| PH-04 | Phone | At 375 px and 320 px open `/` | One card per row; photos wider than tall (16:10, about 341×213 at 375 px), clearly shorter than before; no sideways scrolling | |
| PH-05 | Between 450 and 480 px | At 460 px open `/` | Two cards per row, photos 16:10 and the same size; text and buttons fit inside the cards | |
| PH-06 | Specials | At 1280 px and 375 px open `/specials.html` | Special cakes use the same card and photo size as the menu; the occasion emoji placeholder sits centred in the same-shaped box and isn't cut off (smaller on the phone) | |
| PH-07 | Placeholder on the menu | In `/admin/cakes` add a cake, then open `/` at 1280 px and 375 px | The 🎂 box is the same size as the photos next to it, emoji centred and fully visible | |
| PH-08 | Slow photos | DevTools → Network → "Slow 3G", disable cache, reload `/` | Cards keep their size while photos load (no jumping as each photo arrives) | |

## Special cake pictures (Christmas Plum Cake, Chocolate Yule Log)

The two Christmas specials show the owner's photos (`/images/christmas-plum-cake.jpeg`, cropped to 4:3 from the original portrait photo, and `/images/chocolate-yule-log.jpeg`, square); the other seven have photos from Wikimedia Commons (next section). These replaced the earlier SVG drawings, which are deleted; on startup a special still pointing at a drawing gets its photo: first by its name, then (for a renamed special) by the drawing's path via `RETIRED_PICTURE_REPLACEMENTS` in `src/db.js`. Automated checks: `test/special-pictures.test.js` and the SPIC-PG cases in `test/specials.test.js`.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| SPIC-01 | Photos on the specials page | At 1280 px open `/specials.html` | Under 🎄 Christmas, Plum Cake and Yule Log show their photos, filling the box like the menu photos (no blank bands, nothing squashed); the other occasions show their photos in the same-sized box (SPH-01) | |
| SPIC-02 | Phone | At 375 px and 320 px open `/specials.html` | Photos shown at 16:10; the plum cake still recognisable after the extra top/bottom crop; the square yule log cropped evenly at top and bottom with the log itself not cut off; no sideways scrolling | |
| SPIC-03 | Look and feel | Compare the two photos with the starter photos on `/` | Similar sharpness and colour; the plum cake (335 px wide, the smallest photo) not visibly blurry on a high-resolution screen; text in the card readable | |
| SPIC-04 | Plum cake crop | Open `/images/christmas-plum-cake.jpeg` next to the original `christmas plum cake.jpeg` in the project root | The whole cake is inside the crop (top and bottom not cut off); nothing squashed | |
| SPIC-05 | Screen reader / alt text | Inspect the `<img>` of each special (or use Narrator) | `alt` is the cake name ("Christmas Plum Cake", "Chocolate Yule Log") | |
| SPIC-06 | Photo missing | DevTools → Network → block `/images/chocolate-yule-log.jpeg`, reload `/specials.html` | Card keeps its size; browser shows the alt text or a small broken-image mark; the rest of the page works | |
| SPIC-07 | Menu unchanged | Open `/` | Still only the six regular cakes; neither Christmas photo appears on the menu | |
| SPIC-08 | Database from the drawing days switches | Copy a `data/cakes.db` made while the drawings were live (specials' `image_url` ending `.svg`) to a temp folder, set `DB_FILE` to it, `npm start`, open `/specials.html` | Both Christmas specials show the photos (no broken image), also one the owner had renamed while it showed a drawing; orders and other cakes unchanged; a second restart changes nothing | |
| SPIC-09 | Owner's cakes page | Log in on `/admin/cakes`, edit and save Christmas Plum Cake (e.g. change the price), then open `/specials.html` | The photo is still shown after the save | |
| SPIC-10 | Old drawing links | Open `/images/christmas-plum-cake.svg` and `/images/chocolate-yule-log.svg` | "Not found." (404); nothing on the site links to them | |
| SPIC-11 | After deploy | On the live site after the deploy, hard-reload `/specials.html` | The photos appear (not the old drawings, not broken images) | |

## Special-occasion photos (the other seven specials)

Midnight Sparkle Cake, Red Velvet Heart, Strawberry Love Cake, Rose & Pistachio Cake, Coffee Walnut Cake, Pumpkin Spice Cake and Pecan Caramel Cake show real photos of similar cakes from Wikimedia Commons (CC0 or public domain; sources, authors and licences in `docs/image-credits.md`), saved as `/images/<name>.jpeg`, 1024×768 (4:3), camera data removed. They replaced SVG drawings that were used for a day and never deployed; a special still pointing at one of those `.svg` paths gets its photo on startup (`RETIRED_PICTURE_REPLACEMENTS` in `src/db.js`). Automated checks: `test/special-photos.test.js` (SPH-*), the SPH-PG cases in `test/specials.test.js`, and `test/db-lock.test.js` for two servers opening the database together.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| SPH-01 | Every card has a photo | At 1280 px open `/specials.html` | All nine special cards show a photo; no occasion emoji in any photo box; each photo looks like the cake named on its card | |
| SPH-02 | Same size as the other photos | On the same page compare the seven photos with the two Christmas photos and with the menu photos on `/` | Same box size and shape; the photo fills the box (no blank bands at the edges); nothing squashed or stretched | |
| SPH-03 | Phone | At 375 px and 320 px open `/specials.html` | Photos shown at 16:10, cropped a little at top and bottom only; the cake itself still fully visible (check the Red Velvet Heart top and the Pumpkin Spice slice, which sit close to the edges); no sideways scrolling | |
| SPH-04 | Sharp and quick | Zoom to 200 % (or use a phone); then DevTools → Network → "Slow 3G", disable cache, reload | Photos not visibly blurry; each is under 250 KB; cards keep their size while photos load | |
| SPH-05 | Opened on their own | Open each `/images/<name>.jpeg` directly | The photo shows, the right way up (not rotated) | |
| SPH-06 | Screen reader | Use Narrator (or inspect the `<img>`) on each special card | Each picture is read as the cake name, e.g. "Rose & Pistachio Cake" | |
| SPH-07 | Photo matches the description | Read each card's description next to its photo | The owner is happy that each photo is a fair picture of what they will bake (e.g. Red Velvet Heart's photo is a round cake, Midnight Sparkle's has no gold shimmer); otherwise swap in another photo or the shop's own | |
| SPH-08 | Credits | Open `docs/image-credits.md` and follow each Wikimedia Commons link | Each link opens the same photo, with the licence shown there being CC0 or public domain | |
| SPH-09 | Database from the drawing days | Copy a database made while the drawings were used (specials' `image_url` ending `.svg`) to a temp folder, set `DB_FILE` to it, `npm start`, open `/specials.html` | All nine specials show photos (no broken image), also one the owner had renamed; a special the owner gave its own picture keeps it; a second restart changes nothing | |
| SPH-10 | Old drawing links | Open `/images/red-velvet-heart.svg` (and any other `/images/<name>.svg` except `pattern.svg`) | "Not found." (404); nothing on the site links to them | |
| SPH-11 | After deploy | On the live site after the deploy, hard-reload `/specials.html` | All nine photos appear; none broken | |
| SPH-12 | No unlisted ingredients | Open `/specials.html` and compare each photo with its cake's description | No photo shows nuts, seeds or other ingredients/allergens the description doesn't mention (the Pumpkin Spice photo was replaced on 9 Dec 2026 for showing pecans and seeds) | |
| DBL-01 | Two servers on one database | With `DB_FILE` set to a temp copy, start two servers on different ports (`PORT=3005`, `PORT=3006`) at the same moment | Both start; no "database is locked" error; `/admin/cakes` shows each cake once | |

## Shop logo (every page, incl. admin)

Each header shows the round cake badge `/images/logo-mark.png` (96×96 crop of the owner's `cake logo.jpeg`, shown at 40px, 34px under 480px) and "Cake Shop" in Playfair Display italic from Google Fonts (only the letters of "Cake Shop" are downloaded; Georgia is the fallback). The badge is also the browser tab icon. Automated checks: `test/logo.test.js` (LOGO-*).

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| LOGO-M-01 | Crisp on desktop | At 1280 px open `/`, `/specials.html` and `/admin` (log in); zoom to 200 % | Badge is a clean circle, not blurry or jagged; sits level with "Cake Shop"; "Shop" is rose, "Cake" dark | |
| LOGO-M-02 | Crisp on a phone | At 375 px and 320 px (or a real phone) open `/` and `/order.html`, logged out and logged in | Badge slightly smaller, still sharp; logo, Log in / Log out and ☰ fit on one line; no sideways scrolling | |
| LOGO-M-03 | Font loads | DevTools → Network, disable cache, reload `/` | One small request to `fonts.googleapis.com/css2…` and one font file from `fonts.gstatic.com`; "Cake Shop" shows in the italic serif (Playfair Display); no console errors | |
| LOGO-M-04 | Fallback when Google Fonts is blocked | DevTools → Network → block `fonts.googleapis.com` and `fonts.gstatic.com` (or go offline after loading the page once with cache disabled), reload | Page loads without delay; "Cake Shop" shows in Georgia italic and still looks tidy; header height and layout unchanged | |
| LOGO-M-05 | Tab icon | Open any page; look at the browser tab and a bookmark | The cake badge shows as the tab icon (not the default globe) | |
| LOGO-M-06 | Screen reader | Use Narrator on the header logo | Read once as a link "Cake Shop" (the badge is not announced separately) | |

## Cupcakes and "Design your own cake" (`/`, `/order.html`, `/admin/cakes`)

Cupcakes are sold in boxes of 6 (price shown) or 12 (+₹400) and have no message. "Design your own cake" (from ₹700, 6") lets the customer choose recipe (regular, eggless +₹50, vegan +₹150), sponge, flour, filling and topping; a vegan cake can only have fillings and toppings marked 🌱. Automated checks: `test/design.test.js` and `test/design-pages.test.js` (DES-*, DORD-*, DAPI-*, DADM-*, DDB-*, DUI-*, DIDX-*, DCNF-*, DADMP-*); cupcake photos: `test/cupcake-photos.test.js` (CPH-*).

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| DES-M-01 | Menu sections | Open `/` at 1280 px | "🎨 Design your own cake" banner with "From ₹700" and "Customise your cake"; the six cakes; a "Cupcakes" heading with four cupcake cards (the owner's photo, "Order cupcakes"); only "Vegan Chocolate Cupcakes" has "🌱 Vegan" | Pass with 🧁 placeholders (caller, 9 Dec 2026); photos see DES-M-13 |
| DES-M-02 | Designer shows and hides | Click "Customise your cake"; then pick "Classic Chocolate" in the Cake list; then pick the design item again | The designer appears with five groups (Recipe, Sponge, Flour, Filling, Topping), first choice of each ticked; it disappears for Classic Chocolate and comes back | |
| DES-M-03 | Vegan rule | In the designer tick "Rainbow sprinkles" and "Cream cheese", then tick "Vegan (no eggs or dairy)" | Non-🌱 fillings and toppings turn grey and can't be clicked; Cream cheese becomes Strawberry compote, sprinkles become No topping; ticking Regular again enables all | Pass (caller, 9 Dec 2026) |
| DES-M-04 | Live total matches the order | Vegan, Chocolate, Ragi, Strawberry compote, Fresh fruit, 8", pickup; place the order | Summary lists each choice; total ₹1,400 before and on the confirmation page; "Your design" row shows the five choices | Pass (caller, 9 Dec 2026) |
| DES-M-05 | Cupcake boxes | Click "Order cupcakes" on Vegan Chocolate Cupcakes | The size row says "Box": "Box of 6" / "Box of 12 (+₹400)"; no "Message on the cake" field; total ₹550, then ₹950 for 12 | Pass (caller, 9 Dec 2026) |
| DES-M-06 | Message dropped | On a cake type a message, switch to a cupcake, place the order | Confirmation shows Message "—" | |
| DES-M-07 | Track and admin | Open the design order on `/track.html` and on `/admin` | Track shows "Your design"; admin shows "Design: …" under the cake and the box size label for cupcake orders | |
| DES-M-08 | Owner adds cupcakes | On `/admin/cakes` add "Mango Cupcakes", Type "Cupcakes", tick Vegan | Listed with "🧁 Cupcakes" and "🌱 Vegan" badges; shows under Cupcakes on `/` with the badge | |
| DES-M-09 | Type locked where it can't change | Edit "Design your own cake", then a Christmas special | The Type list is greyed out for both; saving keeps the design item custom and the special a cake | |
| DES-M-10 | Phone width | At 375 px and 320 px open `/` and `/order.html?cake=20` | Banner, cupcake cards and the designer's radio groups fit without sideways scrolling | Pass at phone width (caller, 9 Dec 2026) |
| DES-M-11 | Keyboard and screen reader | Tab through the designer; use arrow keys in each group; Narrator on a disabled choice | Each group is one tab stop, arrows move within it, disabled vegan-conflict choices are skipped and announced as unavailable | |
| DES-M-12 | Old database upgrade | Copy a database from before this change to a temp folder, set `DB_FILE` to it and start the server | Starts cleanly; old orders unchanged; cupcakes and "Design your own cake" appear once; restarting adds nothing | |
| DES-M-13 | Cupcake photos framed well | Open `/` at 1280 px, then at 375 px and 320 px (phone); look at the four cupcake cards | Each card shows its own photo (Vanilla Sprinkle, Chocolate Fudge, Red Velvet, Vegan Chocolate; no 🧁), filling the 4:3 box (16:10 on phones) with the cupcakes centred and not cut off awkwardly, not blurry or stretched, same height as the cake photos in the row above | |

## Live cake preview, allergens and WhatsApp (`/order.html`, `/`, `/specials.html`, `/admin/cakes`, every customer page)

The designer draws the cake live; cake cards and the designer show allergens; a WhatsApp "Chat to order" button appears once `SHOP_INFO.contact.whatsapp` has a number (it ships empty). Automated checks: `test/cake-preview.test.js` (PRV-*, PRV-UI-*, PRV-ALG-*), `test/allergens.test.js` (ALG-*), `test/whatsapp.test.js` (WA-*). For PAW-M-10…14 set a made-up number such as `'+91 00000 22222'` in a local copy of the config, on a test server with its own `DB_FILE` (never the live site), and put it back afterwards.

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| PAW-M-01 | Preview looks like a cake | Open `/order.html?cake=20` at 1280 px | Above the choices: a three-layer cake on a plate, pale vanilla sponge, cream filling between layers and on top with drips; no topping; no label under it | |
| PAW-M-02 | Preview follows each choice | Change Sponge to Chocolate, Red velvet, Lemon, Coffee; Filling through all six; Flour to Whole wheat, Ragi, Oat, Almond, Regular; Topping through all five | Sponge and filling colours change at once; speckles appear for the four special flours (none for Regular); fruit, chocolate shavings, sprinkles or almonds sit on top; "No topping" leaves it plain; nothing flickers or jumps between redraws | |
| PAW-M-03 | Size and message | Pick 6", 8", 10"; type "Happy Birthday" then a 40-character message, then one ending in 🎂🎉 | The cake gets wider with the size and still fits the box; the message appears on a little sign; long messages show 21 characters + "…"; emoji are never shown as a broken □ or � | |
| PAW-M-04 | Vegan / eggless label | Tick Vegan, then Eggless, then Regular | "🌱 Vegan" (green) or "Eggless" (brown) under the plate; nothing for Regular | |
| PAW-M-05 | Preview on phones and with a screen reader | At 375 px and 320 px; then Narrator on the picture | Preview scales down, no sideways scrolling; Narrator reads "Preview of your cake: Recipe: …, Sponge: …" and announces changes politely | |
| PAW-M-06 | Allergens on cards | Open `/` and `/specials.html` | Each cake, cupcake and special card has a "Contains: 🌾 Gluten (wheat) · 🥛 Milk · 🥚 Egg" line under the description (Carrot & Walnut, Christmas Plum Cake etc. also "🥜 Nuts"; Vegan Chocolate Cupcakes only gluten); the kitchen note is under "Orders need at least … notice." | |
| PAW-M-07 | Allergens in the designer | In the designer pick Vegan + Ragi + Strawberry compote + Fresh fruit; then Eggless + Almond flour + Toasted almonds | First: "No gluten (wheat), milk, egg or nuts in the recipe." plus the kitchen note; second: "Contains: 🥛 Milk · 🥜 Nuts"; it updates as soon as a choice changes | |
| PAW-M-08 | Owner sets allergens | On `/admin/cakes` click "Add a cake" | "Not checked yet" is ticked and no allergen is; ticking Milk unticks "Not checked yet"; ticking "Not checked yet" clears the allergens; save a cake with nothing ticked → its card says "No gluten (wheat), milk, egg or nuts in the recipe."; with "Not checked yet" → "Allergens: please ask us before ordering."; the table shows "Allergens: none of these" / "not checked yet" | |
| PAW-M-09 | Allergens kept on edit and hide | Edit Red Velvet (boxes show Gluten, Milk, Egg), change only the description, save; then Hide and Show it; restart the test server | Allergens still Gluten, Milk, Egg after each step | |
| PAW-M-10 | No WhatsApp button by default | With the shipped config, open `/`, `/order.html`, `/confirmation.html?ref=…`, `/track.html` | No floating button and no "Send these choices on WhatsApp" anywhere | |
| PAW-M-11 | Floating button | With a test number set, open `/` at 1280 px, then 375 px; print preview | Green "💬 Chat to order" pill bottom-right that never covers the footer's last line; icon only on phones; hidden in print; it opens WhatsApp (web or app) in a new tab with "Hi Cake Shop! I'd like to order a cake." | |
| PAW-M-12 | Order choices on WhatsApp | Test number set; on `/order.html?cake=20` choose a design, 8", a message with quotes and &, a date, Delivery; fill name, email, phone, address, notes; click "Send these choices on WhatsApp" | WhatsApp opens with the cake, size, each design choice, the message, the date, "Delivery" and "Total shown on the website: ₹…" (same as the page); no name, email, phone, address or notes | |
| PAW-M-13 | Order reference on WhatsApp | Test number set; place a test order; on its confirmation page click the button; then on `/track.html` look it up, then type a wrong reference and click the button again | Confirmation: "…question about my order <ref> (<cake>)."; track: "…my order <ref>."; after the failed lookup: the plain greeting | |
| PAW-M-14 | Keyboard | Tab to the floating button and the summary link | Visible focus ring; Enter opens WhatsApp in a new tab | |

## General

| ID | What to test | Steps | Expected result | Result |
|---|---|---|---|---|
| G-01 | Data survives restart | Place an order, stop the server, `npm start` again | Order is still in `/admin` | |
| G-02 | Browsers | Repeat O-01 in Chrome and Edge | Works the same | |
| G-03 | Automated tests | Run `npm test` | All tests pass (2843 at the time of writing: 2841 pass, 2 todo for open bugs ACC-BUG-03 and DBL-BUG-03) | |
