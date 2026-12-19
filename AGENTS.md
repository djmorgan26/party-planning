# AGENTS.md

Guidance for coding agents working on Party Planner. Read `README.md` first for what the app is and how access works.

## Ground rules

- **Production is `main`.** Every push to `main` deploys to https://ashleighs-parties.vercel.app within about 30 seconds, and real people use it. Don't push work that hasn't passed the tests below.
- **The database is live.** The Supabase project `xnyrsyxxkzdyllamqjbx` holds the real baby shower (code `GROWN7`). Never edit or delete its rows to test something. Create a throwaway party from the party menu, and delete it afterwards only if the owner says to.
- **No build step, no framework.** Keep it plain HTML, CSS and JavaScript loaded straight from `index.html`. Don't add bundlers, npm runtime dependencies or TypeScript to the front end. The only external script is supabase-js from a CDN.
- **No secrets in the repo.** `config.js` holds only the Supabase URL and the publishable key, which is safe in the browser because every table is locked by row-level security. Server keys (like `GEOAPIFY_KEY`) live as Edge Function secrets.
- **Real data only.** Never ship mock or sample data in the UI. Empty states should invite the next action instead ("No activities yet. Tap + to add a game or station.").

## File map

| File | What's in it |
|---|---|
| `index.html` | Shell: app root, the bottom sheet, the pin viewer, script tags. |
| `config.js` | Public Supabase URL and publishable key. |
| `app.js` | The whole app, in sections marked `/* ---------- Name ---------- */`: access key, state, dates, icons, shell, item cells, views, venue, activities, sheets, data writes, sheet builders, events (click/change handlers), keeping in sync, Pinterest, start. |
| `app.css` | All styles. Design tokens are in `:root`. |
| `supabase/schema.sql` | Snapshot of tables, constraints, functions and RLS policies. Reference only; refresh it after any migration. |
| `supabase/functions/places/index.ts` | Edge Function: `?q=` venue search, `?expand=` pin.it links, `?board=` public Pinterest board pins, `?canva=` canva.link short links, `?ics=` add-to-calendar files. Deployed with `verify_jwt` off. |
| `tests/run.js`, `tests/fake-supabase.js` | Random user sessions (fast-check + jsdom) against an in-memory fake of the Supabase client. The fake mirrors the database's check constraints in `CHECKS`; add new ones there. |
| `tests/layout.py` | Random screen sizes and pages in real Chrome (Hypothesis + Playwright). |

## How the code works

- **State:** `S` holds the loaded party (`S.event`) and its rows: `helpers`, `items`, `guests`, `menu`, `acts`, `exp`, `insp`, `designs`, `log`, `loves`. `TABLES` maps those keys to table names. `loadAll()` fetches everything; `refresh()` reloads every 30 seconds and when the tab becomes visible, but never while a sheet or input is open.
- **Rendering:** `render()` rebuilds the current view from `S` as an HTML string. Views are functions in `VIEWS` (`home`, `checklist`, `guests`, `more`, `menu`, `activities`, `ideas`, `budget`, `claim`), routed by the URL hash. `SUB` maps a view to the tab it belongs to. Use `page(title, body, { left, right })`, `group(header, cells, footer)` and `emptyCell(title, hint)` for layout.
- **Escaping:** every piece of user text goes through `esc()` before it goes into HTML. No exceptions; the tests inject HTML and fail if it renders.
- **Actions:** one delegated click handler switches on `data-act` (with `data-id` / `data-v`). Add a `case` there instead of attaching listeners to elements. Form `change` events are handled in the same section.
- **Sheets:** `openSheet(title, body, { onDone, del })` opens the iOS-style bottom sheet. Build fields with `box()`, `fld()`, `sel()` and `area()`. `onDone(formData)` returns `true` to close or `false` to stay open (after a `toast()` explaining why).
- **Writes:** use `insert(key, row)`, `update(key, id, patch)`, `remove(key, id)` and `updateEvent(patch)`. They update `S` optimistically, roll back and toast on failure. `remove()` returns the deleted row, and a sheet's `del: { label, key, run }` with a `key` offers Undo, which puts the same row back with `restore(key, row)`.
- **Activity log:** every change a person makes must call `log("…")` with a short past-tense phrase ("added Napkins", "set the dress code to Cocktail"). The tests check that each saved change appears in Recent activity.
- **Canva designs:** saved only as `https://www.canva.com/design/<ID>/<token>/view?embed` (a check constraint enforces it) and shown in iframes. `render()` keeps the designs section in place when it hasn't changed, so frames don't reload and lose their page; keep that in mind if you change the Ideas layout. Ideas shows one kind at a time (`ui.ideas`: designs, photos or pins, switched by `ideasTabs()`); the other sections stay on the page with `hidden` (`tabbed()`), so frames keep their page when you switch back.
- **Photos:** pictures people add on Ideas live in the `photos` table as JPEG data URLs: a `thumb` (about 480px wide) and a `full` (up to 1600px), shrunk in the browser by `shrinkPhoto()`. `loadAll()` reads only the list (`id, caption, added_by, created_at`); `loadThumbs()` fetches each thumbnail once, and `openPhoto()` fetches the full size only when someone opens it, so the 30-second refresh stays cheap. The full-screen `#viewer` serves both pins and photos (`viewer.dataset.kind`). Any file input with class `photopick` adds photos. The random tests stand in for the browser's image decoding and canvas, since jsdom has neither.
- **Who's using it:** the person's name is kept per party in local storage as `pp-me:<event_id>`. The list of parties this browser knows is `pp-parties`. Read and write local storage only through the `store` wrapper, which survives private browsing.
- **Guest RSVP page:** `/?g=<guest_code>` runs `guestStart()` / `guestRender()` instead of the planner: no tab bar, no local `pp-key`, no table reads. It calls only the `guest_party`, `guest_lookup` and `guest_rsvp` RPCs (security definer), and remembers the chosen guest as `pp-guest:<code>`. The tests fail if the guest page touches a table or shows a full last name. Helpers find the link on Guests and More (`guestLinkSheet()`).
- **Colors and style:** each party's look is `events.look` (`{ preset, accent, accent2, bg, font, pattern, photo }`), picked from the preset cards in `LOOKS` or built by hand in `styleSheet()` from More or the theme sheet. `applyLook()` turns it into the `:root` tokens on `<html>` (`--accent2` and `--leaf` are the second color) and sets `data-pat` there. `band()` draws the pattern: a scalloped stripe, gingham or dot band, or confetti, on any `.deco` card (`.deco.live` follows the page; preview cards carry their own `data-pat`), so style new things with the tokens (or `color-mix` of them), never fixed pinks. `cleanLook()` checks every value first, because anyone with the link can write it. The header photo is a small JPEG in `look_photos`; `look.photo` is only a timestamp, so the photo is fetched again only when it changes. The guest page gets both from `guest_party`.
- **New party (`/?new`):** `onboardStart()` / `onboardRender()` run a few full-screen steps instead of the planner (no tab bar, no saved `pp-key`): start (template, scratch or copy), basics, theme and dress code, colors, starter checklist (templates only) and your name. Each step is built from the same field groups as the edit sheets (`nameFields`, `whenFields`, `themeFields`, `styleFields`), so change a field there and both stay in step. `obCreate()` calls `create_event`, then saves the rest with the new party's own key and logs "created the party". Every "New party" button goes to `/?new`.
- **Templates:** rows in the `templates` table (type, blurb, suggested colors and dress code, starter items, activities and menu as JSON). They belong to no party, so they're the one table without `event_id`: anyone can read them and only a migration changes them. Item timings are relative ("2 weeks before", "Month before"); `dueOf()` turns them into dates once the party has one. `create_event(…, p_template, p_items)` copies the picked items.
- **Needs someone (`#claim`):** unclaimed items with tick boxes; `claimPicked()` calls `claim_item` per item (so someone else's claim wins) and logs one line for the batch.
- **Access:** the client sends the share key or code as the `x-event-key` header. RLS uses `private.event_matches(share_key, code)` on `events` and `private.can_access_event(event_id)` everywhere else. New parties are made with the `create_event` RPC (security definer), and claims with `claim_item`.

## Database changes

1. Apply a migration with a descriptive snake_case name.
2. Every new table that belongs to a party (all but `templates`) gets `event_id uuid not null references events(id) on delete cascade`, RLS enabled, and an `"event members"` policy using `private.can_access_event(event_id)` for both `using` and `with check`.
3. Add length limits (`check (char_length(x) <= N)`) on free-text columns, and clamp the same length in the client.
4. If a copied party should carry the new data, update `create_event` to copy it.
5. Add the table to `TABLES`, `S`, `loadAll()` and `tests/fake-supabase.js`.
6. Regenerate `supabase/schema.sql` from the live database.

## Design rules

The look is iOS: light, soft blush pinks, rounded type, grouped white cells on a warm pink-grey background. The owner rejected bold dark green and anything that looks generic or "vibe coded".

- Use the tokens in `:root` (`--rose`, `--rose-ink`, `--petal`, `--sage`, `--ink`, `--mute`, `--sep`). It's light-only on purpose.
- It must look right on a phone (from 320px wide) and on a computer. Phones get the bottom tab bar; at 1000px and up the sidebar replaces it.
- Keep sheets calm. Show the basics first and tuck optional fields behind a link (see "Add a store, link or cost" in the item sheet). Prefer native controls (`<select>`, `type="date"`, `type="time"`) so phones show their own pickers.
- Tap targets are at least 32px tall on phones; the layout tests enforce it.
- Write copy in plain sentence case from the guest's point of view. Buttons say what they do.

## Checks before you push

```sh
node --check app.js
cd tests && npm install         # first time only
node run.js 300                 # must print "Distinct problems: 0"
CHROME_PATH=/path/to/chrome python3 layout.py 150   # must print "Distinct layout problems: 0"
```

When you add a feature, add actions for it to `run.js` (and a view or sheet to `layout.py` if it adds UI) so the random tests exercise it. Then look at it yourself: take a phone-width (390px) and a desktop (1280px) screenshot and fix anything crowded, clipped or misaligned.

After pushing, open the live site with `?k=<test party code>` and confirm the change is there (Vercel takes about 30 seconds).

## Owner preferences

- Requirements and tests are always named in plain language, never by ID alone.
- Don't hardcode values that change in real life (dates, prices, board pins); fetch them or store them in the database.
- Delete code and data that aren't used.
