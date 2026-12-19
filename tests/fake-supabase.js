// In-memory stand-in for the Supabase client, with the calls the app uses.
// failNext = true makes the next write return an error, to test rollback.
function makeFake(seed) {
  const db = JSON.parse(JSON.stringify(seed));
  for (const t of ["events", "helpers", "items", "guests", "menu_items", "activities", "expenses", "inspiration", "designs", "activity", "pin_loves"]) db[t] = db[t] || [];
  let n = 1;
  const id = () => "id" + (n++);
  const ctl = { failNext: false, writes: 0, navigatedTo: null };
  // Mirrors the live database's check constraints, so the tests catch rows it would refuse.
  const CHECKS = {
    designs: r => typeof r.title === "string" && r.title.length >= 1 && [...r.title].length <= 80 &&
      typeof r.url === "string" && r.url.length <= 500 && /^https:\/\/www\.canva\.com\/design\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/view\?embed$/.test(r.url)
  };
  const refused = { data: null, error: { message: "violates check constraint" } };
  const fail = () => { if (ctl.failNext) { ctl.failNext = false; return { data: null, error: { message: "injected failure" } }; } return null; };
  function from(t) {
    if (!db[t]) db[t] = [];
    const q = { t, filters: [], ord: null, lim: null, op: "select", payload: null, wantRow: false };
    const run = () => {
      if (q.op === "select") {
        let rows = db[t].filter(r => q.filters.every(([c, v]) => r[c] === v));
        if (q.ord) rows = [...rows].sort((a, b) => (a[q.ord.c] > b[q.ord.c] ? 1 : a[q.ord.c] < b[q.ord.c] ? -1 : 0) * (q.ord.asc ? 1 : -1));
        if (q.lim) rows = rows.slice(0, q.lim);
        return { data: JSON.parse(JSON.stringify(rows)), error: null };
      }
      const f = fail(); if (f) return f;
      ctl.writes++;
      if (q.op === "insert") {
        const row = { id: id(), created_at: new Date(Date.now() + n).toISOString(), ...q.payload };
        if (CHECKS[t] && !CHECKS[t](row)) { ctl.writes--; return refused; }
        db[t].push(row);
        return { data: JSON.parse(JSON.stringify(row)), error: null };
      }
      const hit = db[t].filter(r => q.filters.every(([c, v]) => r[c] === v));
      if (q.op === "update" && CHECKS[t] && hit.some(r => !CHECKS[t]({ ...r, ...q.payload }))) { ctl.writes--; return refused; }
      if (q.op === "update") hit.forEach(r => Object.assign(r, q.payload));
      if (q.op === "delete") db[t] = db[t].filter(r => !hit.includes(r));
      return { data: null, error: null };
    };
    Object.assign(q, {
      select() { if (q.op !== "select") q.wantRow = true; return q; },
      order(c, o) { q.ord = { c, asc: !o || o.ascending !== false }; return q; },
      limit(k) { q.lim = k; return q; },
      eq(c, v) { q.filters.push([c, v]); return q; },
      insert(p) { q.op = "insert"; q.payload = p; return q; },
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
      it.assignee = args.who; ctl.writes++;
      return Promise.resolve({ data: true, error: null });
    }
    if (name === "create_event") return Promise.resolve({ data: [{ code: "NEW123", share_key: "x".repeat(24) }], error: null });
    return Promise.resolve({ data: null, error: { message: "unknown rpc" } });
  }
  return { client: { from, rpc }, db, ctl };
}
module.exports = { makeFake };
