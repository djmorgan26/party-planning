// In-memory stand-in for the Supabase client, with the calls the app uses.
// failNext = true makes the next write return an error, to test rollback.
function makeFake(seed) {
  const db = JSON.parse(JSON.stringify(seed));
  for (const t of ["events", "helpers", "items", "guests", "menu_items", "activities", "expenses", "inspiration", "designs", "activity", "pin_loves", "look_photos", "photos", "templates"]) db[t] = db[t] || [];
  let n = 1;
  const id = () => "id" + (n++);
  const ctl = { failNext: false, writes: 0, navigatedTo: null, tableCalls: 0, refused: [] };
  // Mirrors the live database's check constraints, so the tests catch rows it would refuse.
  // Text lengths count characters the way Postgres char_length does (an emoji is one).
  const len = v => [...String(v)].length;
  const max = (r, cols) => Object.entries(cols).every(([c, m]) => r[c] == null || len(r[c]) <= m);
  const req = (r, c) => typeof r[c] === "string" && r[c].length >= 1;
  const cents = v => v == null || (Number.isInteger(v) && v >= 0 && v <= 100000000);
  const CHECKS = {
    events: r => req(r, "name") && max(r, { name: 120, kind: 60, honoree: 120, venue: 200, venue_address: 300, notes: 2000, theme: 120, dress_code: 120 }) && cents(r.budget_cents) &&
      (r.venue_lat == null || (r.venue_lat >= -90 && r.venue_lat <= 90)) && (r.venue_lng == null || (r.venue_lng >= -180 && r.venue_lng <= 180)) &&
      (r.look == null || (typeof r.look === "object" && !Array.isArray(r.look) && JSON.stringify(r.look).length <= 600 &&
        ["accent", "bg"].every(k => r.look[k] == null || /^#[0-9A-Fa-f]{6}$/.test(r.look[k])))),
    items: r => req(r, "title") && ["buy", "do", "bring"].includes(r.list) && max(r, { title: 120, category: 60, assignee: 60, timing: 60, store: 120, link: 2000 }) && cents(r.cost_cents),
    guests: r => req(r, "first_name") && max(r, { first_name: 60, last_name: 60, notes: 1000, guest_note: 300 }) &&
      (r.likely == null || ["Yes", "Maybe", "No"].includes(r.likely)) && (r.rsvp == null || ["Yes", "No"].includes(r.rsvp)),
    helpers: r => req(r, "name") && max(r, { name: 60 }),
    menu_items: r => req(r, "name") && req(r, "section") && max(r, { section: 60, name: 120, servings: 60, notes: 1000 }) && cents(r.price_cents) && (r.qty == null || (r.qty >= 0 && r.qty <= 100000)),
    activities: r => req(r, "title") && max(r, { title: 120, description: 2000, timing: 60, helper: 60 }) && (r.tags == null || (r.tags.length <= 6 && len(r.tags.join(",")) <= 300)),
    expenses: r => req(r, "item") && max(r, { item: 120, person: 60 }) && cents(r.cost_cents) && r.cost_cents != null,
    inspiration: r => typeof r.url === "string" && r.url.startsWith("https://") && max(r, { url: 2000, caption: 120 }),
    designs: r => typeof r.title === "string" && r.title.length >= 1 && len(r.title) <= 80 &&
      typeof r.url === "string" && r.url.length <= 500 && /^https:\/\/www\.canva\.com\/design\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/view\?embed$/.test(r.url),
    activity: r => typeof r.text === "string" && r.text.length >= 1 && r.text.length <= 200 && max(r, { actor: 120 }),
    pin_loves: r => typeof r.who === "string" && len(r.who) >= 1 && len(r.who) <= 60 && String(r.pin_id).length <= 40,
    look_photos: r => typeof r.event_id === "string" && typeof r.photo === "string" && r.photo.length <= 300000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.photo),
    photos: r => typeof r.event_id === "string" && (r.caption == null || len(r.caption) <= 200) && (r.added_by == null || len(r.added_by) <= 60) &&
      typeof r.thumb === "string" && r.thumb.length <= 64000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.thumb) &&
      typeof r.full === "string" && r.full.length <= 460000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.full)
  };
  // Column defaults the live database fills in on insert
  const DEFAULTS = { items: { done: false }, photos: { caption: null, added_by: null } };
  const refusedRes = { data: null, error: { message: "violates check constraint" } };
  const refuse = (t, row) => { ctl.refused.push(`${t}: ${JSON.stringify(row).slice(0, 160)}`); return refusedRes; };
  const fail = () => { if (ctl.failNext) { ctl.failNext = false; return { data: null, error: { message: "injected failure" } }; } return null; };
  function from(t) {
    ctl.tableCalls++;
    if (!db[t]) db[t] = [];
    const q = { t, filters: [], ord: null, lim: null, op: "select", payload: null, wantRow: false };
    const run = () => {
      if (q.op === "select") {
        let rows = db[t].filter(r => q.filters.every(([c, v, op]) => op === "in" ? v.includes(r[c]) : r[c] === v));
        if (q.ord) rows = [...rows].sort((a, b) => (a[q.ord.c] > b[q.ord.c] ? 1 : a[q.ord.c] < b[q.ord.c] ? -1 : 0) * (q.ord.asc ? 1 : -1));
        if (q.lim) rows = rows.slice(0, q.lim);
        return { data: JSON.parse(JSON.stringify(rows)), error: null };
      }
      const f = fail(); if (f) return f;
      ctl.writes++;
      if (q.op === "upsert") {  // look_photos is keyed by event_id
        if (CHECKS[t] && !CHECKS[t](q.payload)) { ctl.writes--; return refuse(t, q.payload); }
        const old = db[t].find(r => r.event_id === q.payload.event_id);
        if (old) Object.assign(old, q.payload); else db[t].push({ ...q.payload });
        return { data: null, error: null };
      }
      if (q.op === "insert") {
        const row = { id: id(), created_at: new Date(Date.now() + n).toISOString(), ...(DEFAULTS[t] || {}), ...q.payload };
        if (CHECKS[t] && !CHECKS[t](row)) { ctl.writes--; return refuse(t, row); }
        db[t].push(row);
        return { data: JSON.parse(JSON.stringify(row)), error: null };
      }
      const hit = db[t].filter(r => q.filters.every(([c, v, op]) => op === "in" ? v.includes(r[c]) : r[c] === v));
      // (a row another device broke on purpose in the tests isn't the update's fault, so only new problems count)
      if (q.op === "update" && CHECKS[t] && hit.some(r => CHECKS[t](r) && !CHECKS[t]({ ...r, ...q.payload }))) { ctl.writes--; return refuse(t, q.payload); }
      if (q.op === "update") hit.forEach(r => Object.assign(r, q.payload));
      if (q.op === "delete") db[t] = db[t].filter(r => !hit.includes(r));
      return { data: null, error: null };
    };
    Object.assign(q, {
      select() { if (q.op !== "select") q.wantRow = true; return q; },
      order(c, o) { q.ord = { c, asc: !o || o.ascending !== false }; return q; },
      limit(k) { q.lim = k; return q; },
      eq(c, v) { q.filters.push([c, v]); return q; },
      in(c, vs) { q.filters.push([c, vs, "in"]); return q; },
      insert(p) { q.op = "insert"; q.payload = p; return q; },
      upsert(p) { q.op = "upsert"; q.payload = p; return q; },
      update(p) { q.op = "update"; q.payload = p; return q; },
      delete() { q.op = "delete"; return q; },
      maybeSingle() { const r = run(); return Promise.resolve({ data: r.data ? (Array.isArray(r.data) ? r.data[0] || null : r.data) : null, error: r.error }); },
      single() { const r = run(); return Promise.resolve({ data: Array.isArray(r.data) ? r.data[0] : r.data, error: r.error }); },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); }
    });
    return q;
  }
  function rpc(name, args) {
    const f = fail(); if (f) return Promise.resolve(f);
    if (name === "claim_item") {
      const it = db.items.find(i => i.id === args.item_id);
      if (!it || it.assignee) return Promise.resolve({ data: false, error: null });
      if (!CHECKS.items({ ...it, assignee: args.who })) return Promise.resolve(refuse("items", { assignee: args.who }));
      it.assignee = args.who; ctl.writes++;
      return Promise.resolve({ data: true, error: null });
    }
    // Guest RSVP functions, mirroring the SQL in supabase/schema.sql
    const guestEvent = code => db.events.find(e => e.guest_code && String(code || "").trim().length >= 6 && e.guest_code === String(code).trim().toUpperCase());
    if (name === "guest_party") {
      const e = guestEvent(args.p_code); if (!e) return Promise.resolve({ data: null, error: null });
      const pick = ["name", "kind", "honoree", "event_date", "start_time", "end_time", "venue", "venue_address", "venue_lat", "venue_lng", "theme", "dress_code"];
      const ph = db.look_photos.find(r => r.event_id === e.id);
      return Promise.resolve({ data: { ...Object.fromEntries(pick.map(k => [k, e[k] ?? null])), look: e.look ?? null, photo: ph ? ph.photo : null }, error: null });
    }
    if (name === "guest_lookup") {
      const e = guestEvent(args.p_code), q = String(args.p_name || "").trim().replace(/\s+/g, " ").toLowerCase(), w = q.split(" ")[0];
      if (!e || q.length < 2 || q.length > 80) return Promise.resolve({ data: [], error: null });
      const rows = db.guests.filter(g => g.event_id === e.id).filter(g => {
        const f = g.first_name.trim().toLowerCase(), full = (g.first_name + " " + (g.last_name || "")).trim().toLowerCase();
        return f === q || f === w || full === q || (w.length >= 3 && f.startsWith(w));
      }).slice(0, 8).map(g => ({ id: g.id, name: g.first_name + (g.last_name && g.last_name.trim() ? " " + g.last_name.trim()[0] + "." : ""), rsvp: g.rsvp }));
      return Promise.resolve({ data: rows, error: null });
    }
    if (name === "guest_rsvp") {
      const e = guestEvent(args.p_code);
      const g = e && db.guests.find(x => x.id === args.p_guest_id && x.event_id === e.id);
      if (!g || !["Yes", "No"].includes(args.p_rsvp)) return Promise.resolve({ data: null, error: { message: "refused" } });
      const note = args.p_note && args.p_note.trim() ? [...args.p_note.trim()].slice(0, 300).join("") : null;
      const msg = (g.rsvp == null ? "RSVP'd: " : g.rsvp === args.p_rsvp ? "confirmed their RSVP: " : "changed their RSVP to ") + (args.p_rsvp === "Yes" ? "coming" : "can't come") + (note ? ", with a note" : "");
      g.rsvp = args.p_rsvp; if (note) g.guest_note = note; ctl.writes++;
      db.activity.push({ id: id(), event_id: e.id, actor: (g.first_name + " " + (g.last_name || "")).trim(), text: msg, created_at: new Date(Date.now() + n).toISOString() });
      return Promise.resolve({ data: args.p_rsvp, error: null });
    }
    if (name === "create_event") {  // mirrors create_event in supabase/schema.sql
      if (!String(args.p_name || "").trim()) return Promise.resolve({ data: null, error: { message: "name required" } });
      const t = (v, max) => { v = String(v ?? "").trim(); return v ? v.slice(0, max) : null; };
      const ev = { id: id(), code: "N" + String(n).padStart(5, "0"), guest_code: "G" + String(n).padStart(5, "0"), share_key: "s".repeat(20) + n, name: t(args.p_name, 120),
        kind: t(args.p_kind, 60) || "Party", honoree: t(args.p_honoree, 120), event_date: args.p_date || null, start_time: null, end_time: null, venue: null, venue_address: null,
        venue_lat: null, venue_lng: null, budget_cents: null, theme: null, dress_code: null, look: null };
      db.events.push(ev); ctl.writes++;
      const copyRows = (tbl, src, cols) => db[tbl].filter(r => r.event_id === src).forEach(r => db[tbl].push({ id: id(), event_id: ev.id, ...Object.fromEntries(cols.map(c => [c, r[c] ?? null])) }));
      const src = args.p_copy_from ? db.events.find(e => e.share_key === args.p_copy_from || e.code === String(args.p_copy_from).toUpperCase()) : null;
      if (src) {
        if (src.look) { const { photo, ...rest } = src.look; ev.look = rest; }
        copyRows("helpers", src.id, ["name", "is_owner", "sort"]); copyRows("items", src.id, ["list", "category", "title", "timing", "store", "link", "sort"]);
        copyRows("activities", src.id, ["title", "description", "timing", "needs_helper", "sort", "tags"]); copyRows("menu_items", src.id, ["section", "name", "qty", "servings", "notes", "sort"]);
        copyRows("designs", src.id, ["title", "url", "sort"]);
        const who = t(args.p_creator, 60);
        if (who && !db.helpers.some(h => h.event_id === ev.id && h.name.toLowerCase() === who.toLowerCase())) db.helpers.push({ id: id(), event_id: ev.id, name: who, is_owner: false, sort: 99 });
      } else {
        const tpl = args.p_template ? db.templates.find(x => x.slug === args.p_template) : null;
        if (tpl) {
          ev.look = tpl.look; ev.dress_code = tpl.dress_code; if (!t(args.p_kind, 60)) ev.kind = tpl.kind;
          tpl.items.forEach((x, o) => { if (args.p_items == null || args.p_items.includes(o)) db.items.push({ id: id(), event_id: ev.id, list: x.list, category: x.category || null, title: x.title, assignee: null, timing: x.timing || null, done: false, store: null, link: null, cost_cents: null, sort: o }); });
          tpl.activities.forEach((x, o) => db.activities.push({ id: id(), event_id: ev.id, title: x.title, description: x.description, timing: x.timing, helper: null, needs_helper: !!x.needs_helper, sort: o, tags: x.tags || [] }));
          tpl.menu.forEach((x, o) => db.menu_items.push({ id: id(), event_id: ev.id, section: x.section, name: x.name, qty: null, servings: x.servings || null, price_cents: null, notes: x.notes || null, sort: o }));
        }
        if (t(args.p_creator, 60)) db.helpers.push({ id: id(), event_id: ev.id, name: t(args.p_creator, 60), is_owner: true, sort: 0 });
      }
      return Promise.resolve({ data: [{ share_key: ev.share_key, code: ev.code, id: ev.id }], error: null });
    }
    return Promise.resolve({ data: null, error: { message: "unknown rpc" } });
  }
  return { client: { from, rpc }, db, ctl };
}
module.exports = { makeFake };
