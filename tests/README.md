# Property-based tests

Two suites throw random input at the app and check rules that must always hold.

**User sessions** (`run.js`, Node): random sequences of real actions (tick, claim, add/edit/delete items, RSVPs, expenses, venue, party details, filters, failed saves) against a fake in-memory database. Rules: no script errors, typed text never becomes HTML, no NaN/undefined on screen, Home counts match the data, every saved change shows in Recent activity, failed saves show an error, claiming several items gives every one to the chosen person.

It also runs random **guest sessions** on the RSVP page (search names, pick, answer with or without a note, change, calendar, failed saves). Rules: the guest page never reads a table directly, never shows a full last name or the planning tabs, never saves a party key, and every RSVP sent is saved, logged and thanked.

    npm install
    node run.js 400        # number of random sessions, optional seed as 2nd arg

**Layout** (`layout.py`, Python + Playwright): random screen widths (320 to 1440px), pages, open panels and long names, in real Chrome. Rules: no sideways scrolling or content past the right edge, titles never overlap buttons, panel titles never overlap Cancel/Done, phone tap targets at least 32px, the tab bar never hides the last row.

    pip install hypothesis playwright && playwright install chromium
    python3 layout.py 200  # number of random cases; set CHROME_PATH to use an installed Chrome
