# Party Planner

A phone-first party planning app (checklist, guests, menu, activities, ideas, budget) for small groups of helpers.

- Static site: index.html, app.css, app.js. No build step.
- Data: Supabase project "party-planner". Settings in config.js.
- Access: each event has a secret share key. Open /?k=KEY. Row-level security only returns that event's rows.
- Hosting: Vercel. Pushing to main deploys.
