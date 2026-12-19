# Party Planner

A party-planning app for a small group of helpers. Built first for Ashleigh's "Locally Grown" baby shower (Sunday, March 21, 2027), it works for any number of parties from the same site.

**Live:** https://ashleighs-parties.vercel.app
**Baby shower:** https://ashleighs-parties.vercel.app/?k=GROWN7

## What it does

- **Home:** countdown ring, date and time with an add-to-calendar button (Apple, Google, Outlook or any app via an .ics file), venue with a map and a maps button (Apple Maps, Google Maps or Waze), theme and dress code, what's due next, your list, what still needs someone, and recent activity.
- **Checklist:** To buy, To do and To bring lists, grouped by section. Items have an owner, a due time ("Night before", a calendar date and time, or "Early March"), a store, a link and a cost. Anyone can claim an item.
- **Needs someone:** every unclaimed item on one page. Tick several and claim them at once, or give them to another helper.
- **Guests:** RSVPs and notes, plus a guest RSVP link (`/?g=<guest code>`). Guests find their name, say yes or no, and can leave a note. They see the date, venue, theme and dress code, never the guest list or the plan. Each reply shows in Recent activity.
- **Menu:** food and drinks by section.
- **Activities:** an order-of-the-day timeline next to activity cards (timing, description, tags, helper, "I'll help").
- **Ideas:** Canva designs (invitations, signs, menus) shown view-only from their public embed links, your own photos (pick several at once from a phone or computer, with optional captions), and Pinterest boards shown as an in-app feed you can scroll and heart.
- **Budget:** expenses against an optional budget.
- **Parties:** create a new party (optionally copying lists, activities and menu from another one), switch between parties, and share a link or a 6-letter code.

Every change is written to the party's Recent activity with the name of the person who made it.

## How access works

There are no accounts. Each party has a secret 24-character share key and a short 6-letter code. Opening `/?k=<key or code>` stores it in the browser and sends it on every request as the `x-event-key` header. Row-level security in Supabase only returns, and only lets you change, rows for the party whose key or code you sent. Anyone with the link can view and edit that party, and nothing else.

Each party also has a separate 6-letter guest code. It opens only the RSVP page and can't read any table. Guests use three database functions instead: `guest_party` (public party details), `guest_lookup` (find your name: needs a whole first name, its first 3+ letters, or a full name, and returns only first name and last initial) and `guest_rsvp` (save the answer, note and activity line). Guest codes and party codes never repeat each other, and RSVPs close after the party date.

## Stack

| Part | What it is |
|---|---|
| Front end | Static `index.html`, `app.css`, `app.js`, `config.js`. Plain JavaScript, no framework, no build step. |
| Database | Supabase project `party-planner` (ref `xnyrsyxxkzdyllamqjbx`, us-east-1). Schema snapshot in `supabase/schema.sql`. |
| Server helpers | Supabase Edge Function `places` (`supabase/functions/places/index.ts`): venue search, static map images, Pinterest and Canva short-link expansion, public board pins, and .ics calendar files. Uses Geoapify's free tier; the key is the `GEOAPIFY_KEY` function secret. |
| Hosting | Vercel project `party-planner`. Every push to `main` deploys to production in about 30 seconds. `.vercelignore` keeps tests, docs and `supabase/` off the site. |

## Run it locally

No install is needed for the app itself:

```sh
python3 -m http.server 8000
# open http://localhost:8000/?k=GROWN7
```

This talks to the real database, so changes you make are real. Use a test party (create one from the party menu) rather than the baby shower.

## Tests

Property-based tests throw random input at the app and check rules that must always hold. See `tests/README.md`.

```sh
cd tests && npm install
node run.js 300                 # random user sessions against a fake in-memory database
python3 layout.py 150           # random screen sizes and pages in real Chrome (needs playwright + hypothesis)
```

Run both before pushing a UI change.

## Changing the database

1. Apply a migration (Supabase dashboard, CLI or MCP).
2. Keep row-level security on any new table, using `private.can_access_event(event_id)` like the others.
3. If `create_event` should copy the new data into a copied party, update that function too.
4. Refresh `supabase/schema.sql`.

## Docs for coding agents

`AGENTS.md` has the conventions, file map and checks to run. `CLAUDE.md` points to it.
