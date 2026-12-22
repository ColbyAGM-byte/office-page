# AGM Office page (Phase 1)

Static desktop page for the AGM Glass office: Look up, Today (live crew status, arrival estimate), the Office panel,
ready-to-use messages (Copy only), Open event, and Ticket check (tickets not booked yet). Read only: it changes nothing in the calendars or the crew app.

- Served by GitHub Pages from this repo. The Google side is an Apps Script web app kept in the private
  `agm-scripts` repo (`office-page/`), which checks every call's key.
- **No keys, IDs or customer data live here.** The private link carries the key and the script's deployment ID
  (`?k=...&a=...`); the page saves them in the browser, removes them from the address bar at once, and sets
  `referrer: no-referrer`, so opening a calendar, Drive or photo link never passes them on.
- The page also keeps, per person, the last few days they opened on Today (so they show at once) in that
  browser only. They show only after the person's key passes, so a PIN still guards them; Forget clears them.
- `logic.js` - times, live status, arrival estimate, job colors, messages (no screen work). `app.js` - the screens.
  `help.html` - the how-to page for the office (Help link, top right).
- Tests: `node tests/logic.test.js` (made-up jobs only).
