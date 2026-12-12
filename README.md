# AGM Office page (Phase 1)

Static desktop page for the AGM Glass office: Look up, Today (live crew status, arrival estimate), the Office panel,
ready-to-use messages (Copy only) and Open event. Read only.

- Served by GitHub Pages from this repo. The Google side is an Apps Script web app kept in the private
  `agm-scripts` repo (`office-page/`), which checks every call's key.
- **No keys, IDs or customer data live here.** The private link carries the key and the script's deployment ID
  (`?k=...&a=...`); the page saves them in the browser, removes them from the address bar at once, and sets
  `referrer: no-referrer`, so opening a calendar, Drive or photo link never passes them on.
- `logic.js` - times, live status, arrival estimate, messages (no screen work). `app.js` - the screens.
- Tests: `node tests/logic.test.js` (made-up jobs only).
