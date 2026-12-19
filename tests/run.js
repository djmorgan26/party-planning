// Property-based UI tests for the Party Planner.
// Generates random sequences of real user actions (taps, forms, filters, failures)
// and checks rules that must hold after every step.
const fc = require("fast-check");
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs");
const path = require("path");
const { makeFake } = require("./fake-supabase");

const APP = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(APP, "index.html"), "utf8").replace(/<script[^>]*src=[^>]*><\/script>/g, "").replace(/<link[^>]*>/g, "");
const appJs = fs.readFileSync(path.join(APP, "app.js"), "utf8");

const EVENT = { id: "e1", code: "GROWN7", guest_code: "GST4KW", share_key: "k".repeat(24), name: "Locally Grown", kind: "Baby shower", honoree: "Ashleigh", event_date: "2027-03-21", start_time: null, end_time: null, venue: null, venue_address: null, venue_lat: null, venue_lng: null, budget_cents: null };
// Templates as the templates table holds them; one has HTML in its text to check escaping.
const TEMPLATES = [
  { id: "t0", slug: "baby-shower", kind: "Baby shower", name: "Baby shower", blurb: "Games & gifts", sample_name: "Ava's shower", dress_code: "Sundress and florals", sort: 0,
    look: { preset: "garden", accent: "#5F86C2", accent2: "#A9BC8C", bg: "#F4F5EE", font: "serif", pattern: "stripe" },
    items: [{ list: "do", category: "Planning", title: "Send invitations", timing: "4 weeks before" }, { list: "buy", category: "Decorations", title: "Balloons", timing: "Week before" },
      { list: "buy", category: null, title: "Cake", timing: "2 weeks before" }, { list: "bring", category: "Supplies", title: "Serving dishes", timing: null }, { list: "do", category: "Day of", title: "Set up", timing: "Morning of" }],
    activities: [{ title: "Advice cards", description: "Guests write advice.", timing: "Beginning of party", needs_helper: false, tags: ["Keepsake"] }],
    menu: [{ section: "Sweets", name: "Cupcakes", servings: "24", notes: null }] },
  { id: "t1", slug: "dinner", kind: "Dinner party", name: 'Dinner <i class="pbt-inject">x</i>', blurb: '"><img class="pbt-inject" src=x>', sample_name: "Friday dinner", dress_code: null, sort: 1,
    look: { preset: null, accent: "#2E8B8B", bg: "#EEF6F6", font: "serif" },
    items: [{ list: "do", category: null, title: '<i class="pbt-inject">x</i> Plan the menu', timing: "Week before" }], activities: [], menu: [] }
];
const seed = () => ({
  templates: TEMPLATES,
  events: [EVENT],
  helpers: ["Ashleigh", "Jen", "Lynn", "Group"].map((name, i) => ({ id: "h" + i, event_id: "e1", name, is_owner: i === 0, sort: i })),
  items: [
    ["buy", "Food & drink", "Napkins", null, "Mid Feb", false], ["buy", "Decorations", "Balloons", "Lynn", "Early March", false],
    ["do", "Planning", "Plan games", "Ashleigh", "Early March", true], ["do", "Planning", "DIY invites", "Ashleigh", "Early Jan", false],
    ["do", "Night before", "Package favors", "Group", "Night before", false], ["bring", "Supplies", "Wine chiller", null, null, false],
    ["bring", "Supplies", "Serving dishes", "Jen", null, false], ["bring", "Supplies", "Drink pitchers", null, null, false]
  ].map((r, i) => ({ id: "i" + i, event_id: "e1", list: r[0], category: r[1], title: r[2], assignee: r[3], timing: r[4], done: r[5], store: null, link: ({ 0: "https://www.amazon.com/dp/B0NAPKINS", 7: "https://www.target.com/p/pitcher" })[i] || null, cost_cents: null, sort: i })),
  guests: [["Anna", "Loyd", "Yes", "Yes"], ["Karen", null, "Maybe", null], ["Rachel", "Rikard", "No", "No"], ["Jo?", null, "Maybe", null], ["Logan", "Helms", "Yes", null]]
    .map((g, i) => ({ id: "g" + i, event_id: "e1", first_name: g[0], last_name: g[1], likely: g[2], rsvp: g[3], notes: null, sort: i })),
  menu_items: [{ id: "m0", event_id: "e1", section: "Henri's catering", name: "Pasta salad", qty: 2, servings: "20", price_cents: 7400, notes: null, sort: 0 }, { id: "m1", event_id: "e1", section: "Drinks", name: "Ice bags", qty: 3, servings: null, price_cents: null, notes: null, sort: 1 }],
  activities: [{ id: "a0", event_id: "e1", title: "Seeds of Wisdom", description: "Guest book", timing: "During shower", helper: null, needs_helper: true, sort: 0 }],
  expenses: [], inspiration: [{ id: "p0", event_id: "e1", url: "https://www.pinterest.com/ash/baby-shower/", caption: "Vision Board", sort: 0 }], activity: [], pin_loves: [],
  designs: [{ id: "d0", event_id: "e1", title: "Invitation", url: "https://www.canva.com/design/DAGinvite01/aBcD_eF-12/view?embed", sort: 0, created_at: "2026-12-01T10:00:00Z" }],
  photos: [{ id: "ph0", event_id: "e1", caption: "Balloon arch", added_by: "Ashleigh", thumb: "data:image/jpeg;base64,VEhVTUI=", full: "data:image/jpeg;base64,RlVMTA==", created_at: "2026-12-02T10:00:00Z" }]
});

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
async function settle(w) { for (let i = 0; i < 6; i++) await tick(0); }

async function boot(url = "https://ashleighs-parties.vercel.app/?k=GROWN7#home", storage = {}) {
  const fake = makeFake(seed());
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => {
    const m = String(e && e.message || e);
    if (/Not implemented: navigation|scrollTo/.test(m)) return;
    errors.push(m + (e.detail ? " " + (e.detail.stack || "").split("\n").slice(0, 3).join(" | ") : ""));
  });
  const dom = new JSDOM(html, { runScripts: "outside-only", url, virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  w.scrollTo = () => {};
  w.matchMedia = () => ({ matches: false });
  w.supabase = { createClient: () => fake.client };
  w.PARTY_CONFIG = { supabaseUrl: "https://example.supabase.co", supabaseKey: "pk" };
  const PINS = Array.from({ length: 12 }, (_, i) => ({ id: "pin" + i, image: "https://i.pinimg.com/736x/" + i + ".jpg", thumb: "https://i.pinimg.com/564x/" + i + ".jpg", w: 564, h: 564 + (i % 4) * 150, color: "#e8d", text: i % 3 ? "Pin <b>" + i + "</b>" : null, url: "https://www.pinterest.com/pin/" + i + "/" }));
  w.fetch = async u => {
    u = String(u);
    if (u.includes("canva=")) {  // the places function expands canva.link short links; "dead" ones can't be expanded
      const short = decodeURIComponent(u.split("canva=")[1]);
      if (/dead/.test(short)) return { ok: false, json: async () => ({ error: "not a Canva design link" }) };
      return { ok: true, json: async () => ({ url: `https://www.canva.com/design/DAGshort${short.slice(-4)}/sHoRt-tok/${/edit/.test(short) ? "edit" : "view"}` }) };
    }
    return { ok: true, json: async () => u.includes("board=") ? { board: { name: "Baby shower", count: 12, owner: "Ashleigh", url: "https://www.pinterest.com/ash/baby-shower/" }, pins: PINS } : { places: [] } };
  };
  // jsdom can't decode images or draw on a canvas, so stand in for both. A file named "broken" won't open.
  w.URL.createObjectURL = f => "blob:" + (f && f.name || "x"); w.URL.revokeObjectURL = () => {};
  w.Image = class { set src(u) { this._s = u; setTimeout(() => { if (/broken/.test(u)) this.onerror && this.onerror(new Error("decode")); else { this.naturalWidth = 3000; this.naturalHeight = 2000; this.onload && this.onload(); } }, 0); } get src() { return this._s; } };
  w.HTMLCanvasElement.prototype.getContext = function () { return { drawImage() {}, getImageData: (x, y, cw, ch) => ({ data: new Uint8ClampedArray(cw * ch * 4) }) }; };
  w.HTMLCanvasElement.prototype.toDataURL = function () { return "data:image/jpeg;base64," + "QUJD".repeat(Math.max(1, Math.round(this.width / 40))); };
  w.addEventListener("error", e => errors.push("window error: " + e.message));
  w.addEventListener("unhandledrejection", e => errors.push("unhandled rejection: " + (e.reason && e.reason.stack || e.reason)));
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  w.eval(appJs);
  await tick(20); await settle(w);
  return { w, d: w.document, fake, errors, dom };
}

// ---------- helpers that act through the UI like a person ----------
const $$ = (d, s) => [...d.querySelectorAll(s)];
async function go(t, view) { t.w.location.hash = view; t.w.dispatchEvent(new t.w.HashChangeEvent("hashchange")); await settle(t.w); }
async function click(t, el) { if (!el) return false; el.click(); await settle(t.w); return true; }
const sheetOpen = t => !t.d.getElementById("sheet").hidden;
async function fillAndSubmit(t, values) {
  for (const [name, v] of Object.entries(values)) { const el = t.d.querySelector(`#sheetForm [name="${name}"]`); if (el) el.value = v; }
  const f = t.d.getElementById("sheetForm"); if (!f) return;
  f.dispatchEvent(new t.w.Event("submit", { cancelable: true, bubbles: true }));
  await tick(5); await settle(t.w);
}
const pick = (arr, i) => arr.length ? arr[i % arr.length] : null;

// ---------- arbitrary text, including things that would break HTML ----------
const nasty = fc.constantFrom('<i class="pbt-inject">x</i>', '"><img class="pbt-inject" src=x>', "Mom's 'big' day & stuff", "  ", "😀🎉", "a".repeat(220), "🎈".repeat(2100), "Null", "undefined");  // the last long one passes every field's limit, so saves must cut it
const text = fc.oneof(fc.string({ minLength: 1, maxLength: 30 }), nasty);
const money = fc.oneof(fc.integer({ min: 0, max: 100000 }).map(c => (c / 100).toFixed(2)), fc.constantFrom("abc", "-5", "", "$12.50", "1,200", "2,000,000"));

// ---------- Canva links people might paste, and the embed link each should save (null = refused) ----------
const CANVA = [
  ["smart embed link", "https://www.canva.com/design/DAGabc123/Tok_en-9/view?utm_content=DAGabc123&utm_campaign=designshare&utm_medium=embeds&utm_source=link", "https://www.canva.com/design/DAGabc123/Tok_en-9/view?embed"],
  ["embed link", "https://www.canva.com/design/DAGemb456/xYz789/view?embed", "https://www.canva.com/design/DAGemb456/xYz789/view?embed"],
  ["public view link", "https://www.canva.com/design/DAGpub777/pUbLiC/view", "https://www.canva.com/design/DAGpub777/pUbLiC/view?embed"],
  ["link without https", "canva.com/design/DAGbare11/bare-tok/view?utm_source=share", "https://www.canva.com/design/DAGbare11/bare-tok/view?embed"],
  ["presentation watch link", "https://www.canva.com/design/DAGwatch1/w-tok/watch", "https://www.canva.com/design/DAGwatch1/w-tok/view?embed"],
  ["canva.link short link", "https://canva.link/ab12cd34", "https://www.canva.com/design/DAGshortcd34/sHoRt-tok/view?embed"],
  ["HTML embed code", `<div style="position: relative; width: 100%; height: 0; padding-top: 141.4286%;"><iframe loading="lazy" style="position: absolute; width: 100%; height: 100%; top: 0; left: 0; border: none;" src="https://www.canva.com/design/DAGhtml99/HtMl_tok/view?embed" allowfullscreen="allowfullscreen" allow="fullscreen"></iframe></div><a href="https://www.canva.com/design/DAGhtml99/HtMl_tok/view?utm_content=DAGhtml99&amp;utm_campaign=designshare" target="_blank" rel="noopener">Invite</a> by Ashleigh`, "https://www.canva.com/design/DAGhtml99/HtMl_tok/view?embed"],
  ["editing link", "https://www.canva.com/design/DAGedit00/EdItTok/edit", null],
  ["short link to an editing link", "https://canva.link/edit9999", null],
  ["short link that won't expand", "https://canva.link/dead0000", null],
  ["Canva home page", "https://www.canva.com/", null],
  ["Canva website", "https://ashleigh.my.canva.site/shower", null],
  ["another site", "https://example.com/design/DAGabc123/tok/view", null],
  ["script link", "javascript:alert(1)//canva.com/design", null],
  ["plain words", "my invite", null],
  ["empty", "", null]
];

// ---------- item links people might type, and what should be saved ("" = cleared, null = refused) ----------
const LINKS = [
  ["full link", "https://www.amazon.com/dp/B0ABC123?th=1", "https://www.amazon.com/dp/B0ABC123?th=1"],
  ["link without https", "amazon.com/dp/B0ABC123", "https://amazon.com/dp/B0ABC123"],
  ["http link", "http://target.com/p/vase", "https://target.com/p/vase"],
  ["short link with spaces around it", "  a.co/d/7xYz  ", "https://a.co/d/7xYz"],
  ["script link", "javascript:alert(1)", null],
  ["link that breaks out of HTML", 'https://x.com/"><img class="pbt-inject" src=x>', null],
  ["plain words", "the pink ones", null],
  ["blank", "", ""]
];
const SAFE_LINK = /^https:\/\/[^\s"'<>]+$/i;

// ---------- actions: [description, mutates?, fn] ----------
const actions = fc.oneof(
  fc.constantFrom("designs", "photos", "pins").map(v => ({ name: "Ideas shows " + v, check: "ideastab", tab: v, run: async t => { await go(t, "ideas"); return click(t, t.d.querySelector(`[data-act=ideastab][data-v=${v}]`)); } })),
  fc.tuple(fc.constantFrom(["checklist", "item", "items"], ["guests", "guest", "guests"], ["budget", "exp", "expenses"], ["menu", "menuitem", "menu_items"], ["activities", "act", "activities"]), fc.nat(), fc.boolean()).map(([[view, act, table], i, undo]) => ({ name: `delete a ${act} ${i}${undo ? " then undo" : ""}`, mut: true, check: "undo", undo, table, run: async t => {
    await go(t, view); if (!(await click(t, pick($$(t.d, `[data-act=${act}]`), i)))) return false;
    const before = t.fake.db[table].map(r => r.id).sort().join(); t.undoBefore = before;
    if (!(await click(t, t.d.querySelector("[data-act=sheetdel]")))) { await click(t, t.d.querySelector("[data-act=close]")); t.undoBefore = null; return false; }
    if (undo) await click(t, t.d.querySelector("#toast [data-act=toastact]"));
    return true;
  } })),
  fc.constantFrom("home", "checklist", "guests", "more", "menu", "activities", "ideas", "budget").map(v => ({ name: "view " + v, run: t => go(t, v) })),
  fc.nat().map(i => ({ name: "tick item " + i, mut: true, run: async t => { await go(t, "checklist"); return click(t, pick($$(t.d, "[data-act=tick]"), i)); } })),
  fc.nat().map(i => ({ name: "claim " + i, mut: true, run: async t => { await go(t, "home"); return click(t, pick($$(t.d, "[data-act=claim]"), i)); } })),
  fc.tuple(text, fc.constantFrom("buy", "do", "bring")).map(([s, l]) => ({ name: `add item ${JSON.stringify(s)} to ${l}`, mut: true, run: async t => { await go(t, "checklist"); await click(t, t.d.querySelector("[data-act=additem]")); await fillAndSubmit(t, { title: s, list: l }); return s.trim().length > 0; } })),
  fc.tuple(fc.nat(), text, money).map(([i, s, c]) => ({ name: `edit item ${i} -> ${JSON.stringify(s)} cost ${c}`, mut: true, run: async t => { await go(t, "checklist"); if (!(await click(t, pick($$(t.d, "[data-act=item]"), i)))) return false; await fillAndSubmit(t, { title: s, cost: c }); return s.trim().length > 0; } })),
  fc.nat().map(i => ({ name: "delete item " + i, mut: true, run: async t => { await go(t, "checklist"); if (!(await click(t, pick($$(t.d, "[data-act=item]"), i)))) return false; return click(t, t.d.querySelector("[data-act=sheetdel]")); } })),
  fc.tuple(fc.nat(), fc.constantFrom("Yes", "No", "")).map(([i, v]) => ({ name: `rsvp guest ${i} = ${v || "clear"}`, mut: true, run: async t => { await go(t, "guests"); if (!(await click(t, pick($$(t.d, "[data-act=guest]"), i)))) return false; return click(t, t.d.querySelector(`[data-act=setrsvp][data-v="${v}"]`)); } })),
  fc.tuple(text, text).map(([f, l]) => ({ name: `add guest ${JSON.stringify(f)} ${JSON.stringify(l)}`, mut: true, run: async t => { await go(t, "guests"); await click(t, t.d.querySelector("[data-act=addguest]")); await fillAndSubmit(t, { first_name: f, last_name: l }); return f.trim().length > 0; } })),
  fc.tuple(text, money).map(([s, c]) => ({ name: `log expense ${JSON.stringify(s)} ${c}`, mut: true, run: async t => { await go(t, "budget"); await click(t, t.d.querySelector("[data-act=addexp]")); await fillAndSubmit(t, { item: s, cost: c }); return s.trim().length > 0 && /^\$?[\d,]*\.?\d+$/.test(c.trim()) && !c.includes("-"); } })),
  text.map(s => ({ name: `venue typed ${JSON.stringify(s)}`, mut: true, run: async t => { await go(t, "home"); await click(t, t.d.querySelector("[data-act=venue]")); const q = t.d.getElementById("vq"); if (!q) return false; q.value = s; q.dispatchEvent(new t.w.Event("input", { bubbles: true })); await tick(400); await settle(t.w); await click(t, t.d.querySelector("[data-act=venuetyped]") || null); return s.trim().length >= 3; } })),
  fc.constant({ name: "remove venue", mut: true, run: async t => { await go(t, "home"); await click(t, t.d.querySelector("[data-act=venue]")); return click(t, t.d.querySelector("[data-act=venueclear]")); } }),
  fc.tuple(text, fc.constantFrom("2027-04-01", "", "2026-01-01")).map(([n, dte]) => ({ name: `edit details name=${JSON.stringify(n)} date=${dte}`, mut: true, run: async t => { await go(t, "more"); await click(t, t.d.querySelector("[data-act=details]")); await fillAndSubmit(t, { name: n, event_date: dte }); return n.trim().length > 0; } })),
  fc.nat().map(i => ({ name: "help activity", mut: true, run: async t => { await go(t, "activities"); return click(t, pick($$(t.d, "[data-act=help]"), i)); } })),
  fc.constantFrom("buy", "do", "bring").map(v => ({ name: "list " + v, run: async t => { await go(t, "checklist"); await click(t, t.d.querySelector(`[data-act=list][data-v=${v}]`)); } })),
  fc.constantFrom("all", "mine", "open").map(v => ({ name: "filter " + v, run: async t => { await go(t, "checklist"); await click(t, t.d.querySelector(`[data-act=who][data-v=${v}]`)); } })),
  fc.constantFrom("Ashleigh", "Jen").map(v => ({ name: "I am " + v, run: async t => { await go(t, "more"); await click(t, t.d.querySelector("[data-act=whoami]")); await click(t, t.d.querySelector(`[data-act=pickme][data-v="${v}"]`)); } })),
  text.map(s => ({ name: `search guests ${JSON.stringify(s)}`, run: async t => { await go(t, "guests"); const q = t.d.getElementById("gq"); q.value = s; q.dispatchEvent(new t.w.Event("input", { bubbles: true })); await settle(t.w); } })),
  fc.tuple(text, fc.constantFrom("none", "Week before", "Night before", "Morning of", "Day of", "date", "month"), fc.constantFrom("", "2027-02-14"), fc.constantFrom("", "15:30"), fc.oneof(fc.constant(null), text)).map(([s, when, dte, tm, newcat]) => ({ name: `add item ${JSON.stringify(s)} when=${when} ${dte} ${tm} section=${JSON.stringify(newcat)}`, mut: true, check: "when", when, run: async t => {
    await go(t, "checklist"); await click(t, t.d.querySelector("[data-act=additem]"));
    if (newcat !== null) { const c = t.d.getElementById("f-category"); c.value = "__new"; c.dispatchEvent(new t.w.Event("change", { bubbles: true })); await settle(t.w); }
    const w = t.d.getElementById("f-when");
    const val = when === "none" ? "" : when === "date" ? "__date" : when === "month" ? (w.querySelector('optgroup[label="Sometime in"] option')?.value ?? null) : when;
    if (val === null || ![...w.options].some(o => o.value === val)) { t.skipWhen = true; await click(t, t.d.querySelector("[data-act=close]")); return false; }
    w.value = val; w.dispatchEvent(new t.w.Event("change", { bubbles: true })); await settle(t.w);
    if (when === "date") { const d = t.d.getElementById("f-due_date"); if (dte) { d.value = dte; d.dispatchEvent(new t.w.Event("change", { bubbles: true })); } const tt = t.d.getElementById("f-due_time"); tt.value = tm; }
    const before = t.fake.db.items.length;
    await fillAndSubmit(t, { title: s, ...(newcat !== null ? { newcat } : {}) });
    t.lastItem = t.fake.db.items.length > before ? t.fake.db.items[t.fake.db.items.length - 1] : null;
  } })),
  fc.tuple(text, fc.constantFrom("", "Night before", "Beginning of party", "During party", "End of party"), text, fc.boolean()).map(([s, when, tags, need]) => ({ name: `add activity ${JSON.stringify(s)} when=${when} tags=${JSON.stringify(tags)} help=${need}`, mut: true, run: async t => {
    await go(t, "activities"); await click(t, t.d.querySelector("[data-act=addact]"));
    const w = t.d.getElementById("f-timing"); if (w && [...w.options].some(o => o.value === when)) w.value = when;
    t.d.getElementById("f-needs_helper").value = need ? "1" : "";
    await fillAndSubmit(t, { title: s, tags: tags + ", " + s });
  } })),
  fc.nat().map(i => ({ name: "open activity " + i, run: async t => { await go(t, "activities"); return click(t, pick($$(t.d, "[data-act=act]"), i)); } })),
  fc.nat().map(i => ({ name: "help with activity " + i, mut: true, run: async t => { await go(t, "activities"); return click(t, pick($$(t.d, "[data-act=help]"), i)); } })),
  fc.nat().map(i => ({ name: "tick in order of day " + i, mut: true, run: async t => { await go(t, "activities"); return click(t, pick($$(t.d, ".otick"), i)); } })),
  fc.tuple(fc.oneof(fc.constant(""), text), fc.oneof(fc.constant(""), text, fc.constantFrom("Cocktail", "Wear pink"))).map(([th, dc]) => ({ name: `set theme ${JSON.stringify(th)} dress ${JSON.stringify(dc)}`, mut: true, run: async t => {
    await go(t, "home"); await click(t, t.d.querySelector("[data-act=look]"));
    if (/^(Cocktail|Wear pink)$/.test(dc)) { await click(t, t.d.querySelector(`[data-act=dresspick][data-v="${dc}"]`)); await fillAndSubmit(t, { theme: th }); }
    else await fillAndSubmit(t, { theme: th, dress_code: dc });
  } })),
  fc.nat().map(i => ({ name: "love pin " + i, run: async t => { await go(t, "ideas"); await tick(10); await settle(t.w); return click(t, pick($$(t.d, "[data-act=love]"), i)); } })),
  fc.tuple(fc.nat(), fc.integer({ min: -3, max: 3 })).map(([i, n]) => ({ name: `open pin ${i}, swipe ${n}`, run: async t => { await go(t, "ideas"); await tick(10); await settle(t.w); await click(t, pick($$(t.d, "[data-act=pin]"), i)); for (let k = 0; k < Math.abs(n); k++) await click(t, t.d.querySelector(`[data-act=pinnav][data-v="${n < 0 ? -1 : 1}"]`)); } })),
  fc.constant({ name: "love inside viewer then close", run: async t => { const v = t.d.getElementById("viewer"); if (!v || v.hidden) return; await click(t, v.querySelector("[data-act=love]")); await click(t, v.querySelector("[data-act=closepin]")); } }),
  fc.constantFrom("all", "loved").map(v => ({ name: "pins filter " + v, run: async t => { await go(t, "ideas"); await click(t, t.d.querySelector(`[data-act=pinfilter][data-v=${v}]`)); } })),
  fc.tuple(fc.constantFrom(...CANVA), text).map(([[kind, link, want], name]) => ({ name: `add design ${JSON.stringify(name)} from ${kind}`, mut: true, check: "design", want: name.trim() ? want : null, run: async t => {
    await go(t, "ideas"); await click(t, t.d.querySelector("[data-act=addidea]")); await click(t, t.d.querySelector("#sheet [data-act=adddesign]"));
    t.beforeDesigns = t.fake.db.designs.length;
    await fillAndSubmit(t, { title: name, url: link }); await tick(5); await settle(t.w);
  } })),
  fc.tuple(fc.nat(), text).map(([i, name]) => ({ name: `rename design ${i} to ${JSON.stringify(name)}`, mut: true, run: async t => { await go(t, "ideas"); if (!(await click(t, pick($$(t.d, "[data-act=design]"), i)))) return false; await fillAndSubmit(t, { title: name }); } })),
  fc.tuple(fc.nat(), fc.constantFrom(...CANVA)).map(([i, [kind, link]]) => ({ name: `replace design ${i} link with ${kind}`, mut: true, run: async t => { await go(t, "ideas"); if (!(await click(t, pick($$(t.d, "[data-act=design]"), i)))) return false; await fillAndSubmit(t, { url: link }); await tick(5); await settle(t.w); } })),
  fc.nat().map(i => ({ name: "remove design " + i, mut: true, run: async t => { await go(t, "ideas"); if (!(await click(t, pick($$(t.d, "[data-act=design]"), i)))) return false; return click(t, t.d.querySelector("[data-act=sheetdel]")); } })),
  fc.nat().map(i => ({ name: "open design full screen " + i, run: async t => { await go(t, "ideas"); await click(t, pick($$(t.d, "[data-act=opendesign]"), i)); } })),
  fc.constant({ name: "close full-screen design", run: async t => { await click(t, t.d.querySelector("#dview:not([hidden]) [data-act=closedesign]")); } }),
  fc.constant({ name: "open design help", run: async t => { await go(t, "ideas"); await click(t, t.d.querySelector("[data-act=designhelp]")); } }),
  fc.tuple(fc.integer({ min: 1, max: 4 }), fc.nat({ max: 3 }), fc.boolean()).map(([good, bad, viaSheet]) => ({ name: `add ${good} photos and ${bad} broken ones${viaSheet ? " from the add sheet" : ""}`, mut: true, check: "photos", good, run: async t => {
    await go(t, "ideas");
    if (viaSheet) await click(t, t.d.querySelector("[data-act=addidea]"));
    const input = t.d.querySelector(viaSheet ? "#sheet input.photopick" : "#app input.photopick"); if (!input) return false;
    const files = [...Array.from({ length: good }, (_, i) => new t.w.File(["x"], `p${i}.jpg`, { type: "image/jpeg" })), ...Array.from({ length: bad }, (_, i) => new t.w.File(["x"], `broken${i}.jpg`, { type: "image/jpeg" }))];
    Object.defineProperty(input, "files", { value: files, configurable: true });
    t.beforePhotos = t.fake.db.photos.length;
    input.dispatchEvent(new t.w.Event("change", { bubbles: true }));
    for (let k = 0; k < 10; k++) { await tick(2); await settle(t.w); }
  } })),
  fc.tuple(fc.nat(), fc.nat({ max: 3 })).map(([i, steps]) => ({ name: `open photo ${i} and step ${steps}`, run: async t => {
    await go(t, "ideas"); if (!(await click(t, pick($$(t.d, "[data-act=photo]"), i)))) return false;
    await tick(5); await settle(t.w);
    for (let k = 0; k < steps; k++) await click(t, t.d.querySelector("#viewer:not([hidden]) .vnav.next"));
  } })),
  fc.tuple(fc.nat(), fc.oneof(fc.constant(""), text)).map(([i, cap]) => ({ name: `caption photo ${i} ${JSON.stringify(cap)}`, mut: true, run: async t => {
    await go(t, "ideas"); if (!(await click(t, pick($$(t.d, "[data-act=photo]"), i)))) return false;
    await click(t, t.d.querySelector("#viewer [data-act=photoedit]")); await fillAndSubmit(t, { caption: cap });
  } })),
  fc.nat().map(i => ({ name: "remove photo " + i, mut: true, run: async t => {
    await go(t, "ideas"); if (!(await click(t, pick($$(t.d, "[data-act=photo]"), i)))) return false;
    await click(t, t.d.querySelector("#viewer [data-act=photoedit]")); return click(t, t.d.querySelector("[data-act=sheetdel]"));
  } })),
  fc.constant({ name: "another device adds a photo", run: async t => {
    t.fake.db.photos.push({ id: "ext" + t.fake.db.photos.length, event_id: "e1", caption: '<i class="pbt-inject">x</i>', added_by: "Lynn", thumb: "data:image/jpeg;base64,RVhU", full: "data:image/jpeg;base64,RVhURg==", created_at: new Date().toISOString() });
    await click(t, t.d.querySelector("[data-act=close]")); await click(t, t.d.querySelector("#viewer:not([hidden]) [data-act=closepin]")); await click(t, t.d.querySelector("#dview:not([hidden]) [data-act=closedesign]")); t.d.activeElement && t.d.activeElement.blur && t.d.activeElement.blur();
    t.d.dispatchEvent(new t.w.Event("visibilitychange")); await tick(5); await settle(t.w);
  } }),
  fc.tuple(fc.constantFrom("", "14:00", "18:30", "23:00"), fc.constantFrom("", "17:00", "01:00", "14:00")).map(([st, en]) => ({ name: `set times start=${st || "none"} end=${en || "none"}`, mut: true, run: async t => { await go(t, "more"); await click(t, t.d.querySelector("[data-act=details]")); await fillAndSubmit(t, { start_time: st, end_time: en }); } })),
  fc.constantFrom("google", "file", "outlook").map(kind => ({ name: "add to calendar with " + kind, check: "cal", kind, run: async t => { await go(t, "home"); await click(t, t.d.querySelector("[data-act=addcal]")); } })),
  fc.constant({ name: "open in maps", check: "maps", run: async t => { await go(t, "home"); await click(t, t.d.querySelector("[data-act=maps]")); } }),
  fc.tuple(fc.array(fc.nat(), { minLength: 1, maxLength: 5 }), fc.constantFrom("", "Ashleigh", "Jen", "Lynn")).map(([picks, who]) => ({ name: `claim several ${JSON.stringify(picks)} for ${who || "(default)"}`, mut: true, check: "claim", run: async t => {
    await go(t, "claim");
    for (const i of picks) await click(t, pick($$(t.d, "[data-act=pick]"), i));
    const chosen = $$(t.d, "[data-act=pick][aria-pressed=true]").map(b => b.dataset.id);
    const sel = t.d.getElementById("claimfor");
    if (sel && who && [...sel.options].some(o => o.value === who)) { sel.value = who; sel.dispatchEvent(new t.w.Event("change", { bubbles: true })); }
    t.claim = { ids: chosen, who: sel ? sel.value : "" };
    await click(t, t.d.querySelector("[data-act=claimgo]")); await tick(5); await settle(t.w);
  } })),
  fc.constant({ name: "open the needs-someone page from the checklist", run: async t => { await go(t, "checklist"); const a = t.d.querySelector("a.needbar"); if (a) await go(t, "claim"); } }),
  fc.constant({ name: "clear claim picks", run: async t => { await go(t, "claim"); await click(t, t.d.querySelector("[data-act=pickclear]")); } }),
  fc.constantFrom("guests", "more").map(v => ({ name: "open guest RSVP link from " + v, run: async t => { await go(t, v); await click(t, t.d.querySelector("[data-act=guestlink]")); } })),
  fc.tuple(fc.nat(), fc.constantFrom(...LINKS)).map(([i, [kind, typed, want]]) => ({ name: `set item ${i} link to ${kind}`, mut: true, check: "link", want, run: async t => {
    await go(t, "checklist"); const b = pick($$(t.d, "[data-act=item]"), i); if (!b) return false;
    t.linkItem = { id: b.dataset.id, before: t.fake.db.items.find(x => x.id === b.dataset.id)?.link ?? null };
    await click(t, b); await fillAndSubmit(t, { link: typed });
  } })),
  fc.nat().map(i => ({ name: "claim then undo " + i, mut: true, check: "undo", run: async t => {
    await go(t, "home"); const b = pick($$(t.d, "[data-act=claim]"), i); if (!b) return false;
    t.undo = b.dataset.id; await click(t, b); await tick(5); await settle(t.w);
    await click(t, t.d.querySelector("#toast [data-act=toastact]")); await tick(5); await settle(t.w);
  } })),
  fc.tuple(fc.option(fc.constantFrom("blush", "garden", "lavender", "lemonade", "peach", "berry", "seaside", "little-blue", "champagne", "winter"), { nil: null }), fc.option(fc.constantFrom("rounded", "serif", "clean"), { nil: null }),
    fc.option(fc.constantFrom("#000000", "#FFFFFF", "#F2E94E", "#1B4D3E", "#ff00aa", "#7a7a7a"), { nil: null }), fc.option(fc.constantFrom("#000000", "#FFFFFF", "#101820", "#fdf0f5"), { nil: null }), fc.boolean(), fc.boolean(),
    fc.option(fc.constantFrom("#000000", "#A9BC8C", "#ffffff"), { nil: null }), fc.option(fc.constantFrom("confetti", "stripe", "gingham", "dots", "plain"), { nil: null }))
    .map(([preset, font, accent, bg, reset, done, accent2, pattern]) => ({ name: `style preset=${preset} font=${font} accent=${accent} second=${accent2} bg=${bg} pattern=${pattern} reset=${reset} ${done ? "Done" : "Cancel"}`, mut: true, check: "style", done, run: async t => {
      await go(t, "more"); await click(t, t.d.querySelector("[data-act=style]"));
      if (!sheetOpen(t)) return;
      if (preset) await click(t, t.d.querySelector(`[data-act=stylepick][data-v=${preset}]`));
      if (font) await click(t, t.d.querySelector(`[data-act=stylefont][data-v=${font}]`));
      if (pattern) await click(t, t.d.querySelector(`[data-act=stylepat][data-v=${pattern}]`));
      for (const [id, v] of [["f-accent", accent], ["f-accent2", accent2], ["f-bg", bg]]) if (v) { const el = t.d.getElementById(id); el.value = v; el.dispatchEvent(new t.w.Event("input", { bubbles: true })); await settle(t.w); }
      if (reset) await click(t, t.d.querySelector("[data-act=stylereset]"));
      if (done) await fillAndSubmit(t, {}); else await click(t, t.d.querySelector("[data-act=close]"));
    } })),
  fc.constant({ name: "open colors from the theme sheet", run: async t => { await go(t, "home"); await click(t, t.d.querySelector("[data-act=look]")); await click(t, t.d.querySelector("#sheet [data-act=style]")); } }),
  fc.constantFrom("photo", "nophoto", "bad").map(kind => ({ name: `another device sets the look (${kind})`, run: async t => {
    const e = t.fake.db.events[0];
    if (kind === "bad") e.look = { preset: "x</style><i class=pbt-inject>", accent: "red;--x:url(javascript:1)", accent2: "</style>", pattern: "x] *{display:none} [", bg: "#12", font: "<i class=pbt-inject>", photo: { a: 1 } };
    else { e.look = { preset: null, accent: "#2E8B8B", bg: "#EEF6F6", font: "serif", photo: kind === "photo" ? "2026-12-19T10:00:00Z" : null };
      t.fake.db.look_photos = kind === "photo" ? [{ event_id: "e1", photo: "data:image/jpeg;base64,QUJD" }] : []; }
    await click(t, t.d.querySelector("[data-act=close]")); await click(t, t.d.querySelector("#viewer:not([hidden]) [data-act=closepin]")); await click(t, t.d.querySelector("#dview:not([hidden]) [data-act=closedesign]")); t.d.activeElement && t.d.activeElement.blur && t.d.activeElement.blur();
    t.d.dispatchEvent(new t.w.Event("visibilitychange")); await tick(5); await settle(t.w);
  } })),
  fc.constant({ name: "remove the header photo", mut: true, run: async t => { await go(t, "more"); await click(t, t.d.querySelector("[data-act=style]")); if (!(await click(t, t.d.querySelector("[data-act=stylephotodel]")))) return click(t, t.d.querySelector("[data-act=close]")); await fillAndSubmit(t, {}); } }),
  fc.constant({ name: "next save fails", fail: true, run: async t => { t.fake.ctl.failNext = true; } }),
  fc.constant({ name: "cancel any sheet", run: async t => { await click(t, t.d.querySelector("[data-act=close]")); } })
);

// ---------- add to calendar: links must carry the party's own date, times and name ----------
function calProblems(t, kind) {
  const e = t.fake.db.events[0], btn = t.d.querySelector("[data-act=addcal]"), p = [];
  if (!e.event_date) { if (btn) p.push("calendar button shown with no party date"); return p; }
  if (!sheetOpen(t)) { p.push("calendar button didn't open the calendar sheet"); return p; }
  const links = $$(t.d, "#sheet a.calopt").map(a => new URL(a.href));
  const g = links.find(u => u.hostname === "calendar.google.com"), f = links.find(u => u.searchParams.has("ics")), o = links.find(u => u.hostname === "outlook.live.com");
  if (!g || !f || !o) { p.push("calendar sheet is missing Google, Apple or Outlook"); return p; }
  const day = e.event_date.replace(/-/g, ""), st = e.start_time ? e.start_time.slice(0, 5).replace(":", "") : null;
  const [gs, ge] = g.searchParams.get("dates").split("/");
  for (const [who, s, en] of [["Google", gs, ge], ["calendar file", f.searchParams.get("start"), f.searchParams.get("end")]]) {
    if (st ? s !== `${day}T${st}00` : s !== day) p.push(`${who} start ${s} doesn't match the party (${e.event_date} ${e.start_time})`);
    if (!(en > s)) p.push(`${who} ends (${en}) before it starts (${s})`);
    if (e.end_time && st && en.slice(-6, -2) !== e.end_time.slice(0, 5).replace(":", "")) p.push(`${who} end ${en} doesn't match end time ${e.end_time}`);
  }
  if (g.searchParams.get("text") !== e.name || f.searchParams.get("ics") !== e.name || o.searchParams.get("subject") !== e.name) p.push("calendar event name doesn't match the party name");
  if (o.searchParams.get("allday") !== String(!st)) p.push("Outlook all-day flag is wrong");
  const a = $$(t.d, "#sheet a.calopt").find(x => kind === "google" ? x.href.includes("google") : kind === "outlook" ? x.href.includes("outlook") : x.href.includes("ics="));
  if (kind !== "file" && a.target !== "_blank") p.push(`${kind} link doesn't open in a new tab`);
  a.click();
  return p;
}

// ---------- rules that must always hold ----------
function checkRules(t, step) {
  const problems = [];
  const app = t.d.getElementById("app");
  const txt = app.textContent;
  if (t.errors.length) problems.push("script error: " + t.errors.join(" ;; "));
  if (t.d.querySelector(".pbt-inject")) problems.push("typed text was turned into HTML (injection)");
  const typedUndefined = /undefined/.test(JSON.stringify(t.fake.db));
  if (/\bNaN\b|\[object Object\]/.test(txt) || (!typedUndefined && /\bundefined\b/.test(txt))) {
    const m = txt.match(/.{0,30}(NaN|undefined|\[object Object\]).{0,30}/);
    if (m) problems.push("broken value shown: " + m[0]);
  }
  if (!t.d.querySelector("h1")) problems.push("page has no title");
  const db = t.fake.db;
  // Home stats must match the database
  if ((t.w.location.hash || "#home") === "#home" && !sheetOpen(t)) {
    const stats = $$(t.d, ".stat b").map(b => b.textContent);
    if (stats.length === 3) {
      const done = db.items.filter(i => i.done).length, total = db.items.length;
      if (stats[1] !== `${done}/${total}`) problems.push(`home shows ${stats[1]} done, database has ${done}/${total}`);
      const yes = db.guests.filter(g => g.rsvp === "Yes").length;
      if (stats[0] !== String(yes)) problems.push(`home shows ${stats[0]} coming, database has ${yes}`);
    }
  }
  if ((t.w.location.hash) === "#ideas" && !sheetOpen(t)) {
    for (const b of $$(t.d, ".pinlove")) {
      const n = db.pin_loves.filter(l => l.pin_id === b.dataset.v).length;
      const shown = Number((b.querySelector("span") || {}).textContent || 0);
      if (n !== shown) { problems.push(`pin heart shows ${shown}, database has ${n}`); break; }
    }
  }
  // Canva designs: only embed links are stored or framed, and every design has a card
  const EMBED = /^https:\/\/www\.canva\.com\/design\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/view\?embed$/;
  const badRow = db.designs.find(d => !EMBED.test(d.url) || !d.title || [...d.title].length > 80);
  if (badRow) problems.push(`design saved with a bad link or name: ${badRow.url}`);
  for (const f of $$(t.d, "iframe")) if (!EMBED.test(f.getAttribute("src"))) problems.push(`frame points somewhere other than a Canva embed: ${f.getAttribute("src")}`);
  if (t.w.location.hash === "#ideas" && !sheetOpen(t)) {
    const cards = $$(t.d, ".dcard").length;
    if (cards !== db.designs.length) problems.push(`ideas shows ${cards} designs, database has ${db.designs.length}`);
    for (const d of db.designs) if (!$$(t.d, ".dname span").some(s => s.textContent === d.title)) { problems.push("a design's name is missing from its card"); break; }
    if (!t.d.querySelector("[data-act=designhelp]")) problems.push("design help can't be reached from the Ideas page");
  }
  const dv = t.d.getElementById("dview");
  if (dv && !dv.hidden && !(dv.querySelector("iframe") && dv.querySelector("a.dvopen"))) problems.push("full-screen design open without the design or Open in Canva");
  else if (dv && !dv.hidden && !/^https:\/\/www\.canva\.com\/design\/[^?]+\/view$/.test(dv.querySelector("a.dvopen").getAttribute("href"))) problems.push("Open in Canva doesn't go to the design's view page");
  const v = t.d.getElementById("viewer");
  if (v && !v.hidden && !v.querySelector("img")) problems.push(`${v.dataset.kind} viewer open with no image`);
  if (v && !v.hidden && v.dataset.kind === "photo") {
    const p = db.photos[Number(v.dataset.i)], src = v.querySelector(".vimg img") && v.querySelector(".vimg img").getAttribute("src");
    if (!p) problems.push("photo viewer shows a photo that isn't saved");
    else if (src !== p.full && src !== p.thumb) problems.push("photo viewer shows a different picture than the saved photo");
  }
  // Photos: one tile per saved photo, each showing that photo's own thumbnail and caption
  if (t.w.location.hash === "#ideas" && !sheetOpen(t)) {
    const tiles = $$(t.d, "[data-act=photo]");
    if (tiles.length !== db.photos.length) problems.push(`ideas shows ${tiles.length} photos, database has ${db.photos.length}`);
    tiles.forEach((b, k) => { const p = db.photos[k], img = b.querySelector("img"); if (p && img && img.getAttribute("src") !== p.thumb) problems.push("a photo tile shows another photo's picture"); });
    if (!t.d.querySelector("#app input.photopick")) problems.push("no way to add photos from the Ideas page");
  }
  const badPhoto = db.photos.find(p => p.caption != null && !p.caption.trim());
  if (badPhoto) problems.push("a blank caption was saved instead of none");
  // Item links: only https, always in a new tab, and every item with a link shows its button
  for (const a of $$(t.d, "a.linkbtn")) {
    if (!SAFE_LINK.test(a.getAttribute("href"))) problems.push(`link button points at ${a.getAttribute("href")}`);
    if (a.target !== "_blank" || !/noopener/.test(a.rel)) problems.push("a link button doesn't open safely in a new tab");
  }
  if (!sheetOpen(t)) for (const b of $$(t.d, "#app [data-act=item], #app [data-act=pick]")) {
    const it = db.items.find(i => i.id === b.dataset.id); if (!it) continue;
    const shown = !!b.closest("li").querySelector("a.linkbtn"), want = SAFE_LINK.test(it.link || "");
    if (shown !== want) { problems.push(want ? `${it.title} has a link but no link button` : `${it.title} shows a link button with no link`); break; }
  }
  if (t.w.location.hash === "#checklist" && !sheetOpen(t)) {
    for (const g of $$(t.d, "#app .group")) {
      const done = $$(g, ".cells > li.cell").map(li => li.classList.contains("done"));
      if (done.some((d, k) => d && done.slice(k + 1).some(x => !x))) { problems.push("a finished item sits above an unfinished one in its section"); break; }
    }
  }
  if (t.w.location.hash === "#claim" && !sheetOpen(t)) {
    const rows = $$(t.d, "[data-act=pick]").length, open = db.items.filter(i => !i.assignee && !i.done).length;
    if (rows !== open) problems.push(`needs-someone page lists ${rows} items, database has ${open} without an owner`);
    const n = $$(t.d, "[data-act=pick][aria-pressed=true]").length, b = t.d.querySelector("[data-act=claimgo]");
    if (n && (!b || !b.textContent.includes(String(n)))) problems.push(`${n} items picked but the claim button doesn't say ${n}`);
    if (!n && b) problems.push("claim button showing with nothing picked");
  }
  // Colors and style: only checked values reach the page, text stays readable, and the photo matches the database
  if (!sheetOpen(t)) {
    const st = t.d.documentElement.style, e = db.events[0], look = e.look || null;
    const rose = st.getPropertyValue("--rose"), ink = st.getPropertyValue("--rose-ink");
    for (const k of ["--rose", "--rose-ink", "--petal", "--accent2", "--leaf", "--bg", "--sep", "--mute", "--ink"]) { const v = st.getPropertyValue(k); if (v && !/^#[0-9A-F]{6}$/i.test(v)) { problems.push(`color token ${k} holds ${v}`); break; } }
    if (/[<>]|javascript|url\(/i.test(st.cssText)) problems.push("a saved look put unsafe text into the page styles");
    const pat = t.d.documentElement.dataset.pat;
    if (!["confetti", "stripe", "gingham", "dots", "plain"].includes(pat)) problems.push(`the page's pattern is ${JSON.stringify(pat)}`);
    else if (look && ["confetti", "stripe", "gingham", "dots", "plain"].includes(look.pattern) && pat !== look.pattern) problems.push(`the saved pattern ${look.pattern} isn't shown (page has ${pat})`);
    const fancy = look && /^#[0-9A-F]{6}$/i.test(look.accent || "") && !(look.preset === "blush" && look.accent.toUpperCase() === "#E0607E" && (look.bg || "").toUpperCase() === "#F7F1F2" && look.font === "rounded"
      && (look.accent2 || "#F6E7B8").toUpperCase() === "#F6E7B8" && (look.pattern || "confetti") === "confetti");
    if (fancy && !rose) problems.push("a saved look isn't applied");
    if (!look && rose) problems.push("colors applied with no saved look");
    if (ink && contrastRatio(ink, "#FFFFFF") < 4.5) problems.push(`accent text ${ink} is too faint on white`);
    if (rose && contrastRatio(rose, "#FFFFFF") < 2.5) problems.push(`white button text on ${rose} is too faint`);
    const bg = st.getPropertyValue("--bg"); if (bg && contrastRatio(bg, "#1D1A1C") < 12) problems.push(`background ${bg} is too dark for the light design`);
    if ((t.w.location.hash || "#home") === "#home") {
      const img = t.d.querySelector(".banner img"), row = db.look_photos.find(r => r.event_id === e.id);
      const want = look && typeof look.photo === "string" && look.photo && row ? row.photo : null;
      if (want && (!img || img.getAttribute("src") !== want)) problems.push("the header photo isn't shown on Home");
      if (!want && img) problems.push("a header photo is shown that isn't saved");
    }
  }
  return problems;
}
const lumOf = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const contrastRatio = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };

async function runSequence(seq) {
  const t = await boot();
  const log = [];
  try {
    for (const a of seq) {
      const before = { writes: t.fake.ctl.writes, activity: t.fake.db.activity.length, failArmed: t.fake.ctl.failNext };
      const expectedOk = await a.run(t);
      await tick(5); await settle(t.w);
      log.push(a.name);
      const wrote = t.fake.ctl.writes - before.writes;
      const p = checkRules(t, a);
      // the app must never send a row the live database would refuse
      t.fake.ctl.refused.splice(0).forEach(r => p.push(`sent a row the database would refuse (${r.replace(/\d+/g, "N").slice(0, 60)})`));
      // a successful change must leave a line in Recent activity
      if (a.mut && wrote > 0) {
        const logged = t.fake.db.activity.length - before.activity;
        const realWrites = wrote - logged;
        if (realWrites > 0 && logged === 0) p.push(`change saved but not in Recent activity (${a.name})`);
      }
      // a failed save must not leave the screen out of sync with the database
      if (before.failArmed && !t.fake.ctl.failNext && wrote === 0) {
        const toast = t.d.getElementById("toast").textContent;
        if (!/Couldn't/.test(toast)) p.push(`failed save showed no error message (toast: "${toast}")`);
      }
      if (a.check === "design" && !before.failArmed) {
        const added = t.fake.db.designs.length - t.beforeDesigns, row = t.fake.db.designs[t.fake.db.designs.length - 1];
        if (a.want && added !== 1) p.push(`a good Canva link was refused (${a.name})`);
        if (a.want && added === 1 && row.url !== a.want) p.push(`saved ${row.url} instead of ${a.want}`);
        if (!a.want && added !== 0) p.push(`a bad link or blank name was saved as a design (${a.name})`);
        if (!a.want && added === 0 && !sheetOpen(t)) p.push("refused design closed the sheet without saying why");
        if (!a.want && added === 0 && !t.d.getElementById("toast").textContent.trim()) p.push("refused design showed no message");
      }
      if (a.check === "photos" && !before.failArmed) {
        const added = t.fake.db.photos.length - t.beforePhotos;
        if (t.beforePhotos != null && added !== a.good) p.push(`picked ${a.good} good photos but ${added} were saved`);
        if (!t.d.getElementById("toast").textContent.trim()) p.push("adding photos showed no message");
      }
      t.beforePhotos = null;
      if (a.check === "ideastab" && t.w.location.hash === "#ideas") {
        const shown = $$(t.d, "#app [data-tab]").filter(n => !n.hidden).map(n => n.dataset.tab);
        if (shown.length !== 1 || shown[0] !== a.tab) p.push(`chose ${a.tab} on Ideas but it shows ${shown.join(", ") || "nothing"}`);
        const on = $$(t.d, "[data-act=ideastab][aria-pressed=true]").map(b => b.dataset.v);
        if (on.join() !== a.tab) p.push(`the Ideas switch highlights ${on.join(", ") || "nothing"} instead of ${a.tab}`);
      }
      if (a.check === "undo" && t.undoBefore != null && !before.failArmed) {
        const now = t.fake.db[a.table].map(r => r.id).sort().join();
        if (a.undo && now !== t.undoBefore) p.push(`Undo didn't bring back the deleted row (${a.table})`);
        if (!a.undo && now === t.undoBefore) p.push(`delete didn't remove the row (${a.table})`);
        t.undoBefore = null;
      }
      if (a.check === "maps") {
        const e = t.fake.db.events[0], opts = $$(t.d, "#sheet a.calopt");
        if (!e.venue && t.d.querySelector("#app [data-act=maps]")) p.push("maps button shown with no venue");
        if (e.venue && !sheetOpen(t)) p.push("maps button didn't open the maps sheet");
        if (e.venue && sheetOpen(t)) {
          const hosts = opts.map(o => new URL(o.href).hostname);
          for (const h of ["maps.apple.com", "www.google.com", "waze.com"]) if (!hosts.includes(h)) p.push(`maps sheet is missing ${h}`);
          if (opts.some(o => !decodeURIComponent(o.href.replace(/\+/g, " ")).includes(e.venue.trim()) && !(e.venue_lat != null && o.href.includes(String(e.venue_lat))))) p.push("a maps link doesn't point at the venue");
          if (opts.some(o => o.target !== "_blank")) p.push("a maps link doesn't open in a new tab");
        }
      }
      if (a.check === "cal") p.push(...calProblems(t, a.kind));
      if (a.check === "style" && sheetOpen(t) && !before.failArmed) p.push("the colors sheet stayed open after " + (a.done ? "Done" : "Cancel"));
      if (a.check === "claim" && t.claim && t.claim.ids.length && t.claim.who && !before.failArmed) {
        const wrong = t.claim.ids.map(id => t.fake.db.items.find(i => i.id === id)).filter(i => i && i.assignee !== t.claim.who);
        if (wrong.length) p.push(`claimed ${t.claim.ids.length} items for ${t.claim.who} but ${wrong.length} ended up with someone else`);
        if (!t.d.getElementById("toast").textContent.trim()) p.push("claiming several items showed no message");
      }
      t.claim = null;
      if (a.check === "link" && t.linkItem && !before.failArmed) {
        const it = t.fake.db.items.find(x => x.id === t.linkItem.id);
        if (it && a.want === null && it.link !== t.linkItem.before) p.push(`a bad link was saved: ${it.link}`);
        if (it && a.want === null && !t.d.getElementById("toast").textContent.trim()) p.push("a refused link showed no message");
        if (it && a.want === "" && it.link !== null) p.push(`clearing the link left ${it.link}`);
        if (it && a.want && it.link !== a.want) p.push(`typed a link but saved ${it.link} instead of ${a.want}`);
      }
      t.linkItem = null;
      if (a.check === "undo" && t.undo && !before.failArmed) {
        const it = t.fake.db.items.find(x => x.id === t.undo);
        if (it && it.assignee) p.push(`Undo after claiming left ${it.title} with ${it.assignee}`);
      }
      t.undo = null;
      if (t.skipWhen) { t.skipWhen = false; t.lastItem = null; }
      if (a.check === "when" && t.lastItem) {
        const it = t.lastItem;
        if (a.when === "date" && !it.due_date) p.push("picked a date but none was saved");
        if (a.when === "date" && it.timing) p.push("picked a date but a loose timing was also saved");
        if (["Week before", "Night before", "Morning of", "Day of"].includes(a.when) && it.timing !== a.when) p.push(`chose ${a.when} but saved ${it.timing}`);
        if (a.when === "none" && (it.timing || it.due_date)) p.push("chose No date but a date was saved");
        if (a.when === "month" && !/^(Early|Mid|Late) [A-Z][a-z]{2}$/.test(it.timing || "")) p.push(`chose Sometime in but saved ${it.timing}`);
        if (it.due_time && !it.due_date) p.push("time saved without a date");
        t.lastItem = null;
      }
      if (p.length) return { ok: false, problems: p, steps: log };
    }
  } finally { t.w.close(); }
  return { ok: true };
}

// ---------- guest RSVP page: random guest sessions ----------
const GUEST_NAMES = fc.oneof(fc.constantFrom("Anna", "anna loyd", "  LOGAN  ", "Ann", "Rach", "Karen", "Jo?", "Zed", "a", "Lo", "%", "Rachel Rikard"), text);
const guestActions = fc.oneof(
  GUEST_NAMES.map(q => ({ name: `guest searches ${JSON.stringify(q)}`, run: async t => { const f = t.d.querySelector("#gfind"); if (!f) return; t.lastQ = (t.lastQ || "") + " " + q; f.elements.gname.value = q; f.dispatchEvent(new t.w.Event("submit", { cancelable: true, bubbles: true })); await tick(5); await settle(t.w); } })),
  fc.nat().map(i => ({ name: "guest picks result " + i, run: async t => click(t, pick($$(t.d, "[data-act=gpick]"), i)) })),
  fc.tuple(fc.constantFrom("Yes", "No", ""), fc.oneof(fc.constant(""), text)).map(([v, note]) => ({ name: `guest answers ${v || "(nothing)"} note ${JSON.stringify(note)}`, check: "rsvp", v, note, run: async t => {
    if (!t.d.querySelector("#ganswer")) return;
    t.answering = t.guestFor();
    if (v) await click(t, t.d.querySelector(`[data-act=gans][data-v="${v}"]`));
    // A guest who already answered comes back with that answer chosen; sending it again confirms it.
    t.sendAs = t.d.querySelector("[data-act=gans][aria-pressed=true]")?.dataset.v || "";
    const f = t.d.querySelector("#ganswer"); f.elements.gnote.value = note;
    f.dispatchEvent(new t.w.Event("submit", { cancelable: true, bubbles: true })); await tick(5); await settle(t.w);
  } })),
  fc.constant({ name: "guest taps That's not me", run: async t => click(t, t.d.querySelector("[data-act=gnotme]")) }),
  fc.constant({ name: "guest taps Change my RSVP", run: async t => click(t, t.d.querySelector("[data-act=gchange]")) }),
  fc.constant({ name: "guest opens Add to calendar", check: "gcal", run: async t => click(t, t.d.querySelector("[data-act=gcal]")) }),
  fc.constant({ name: "guest opens maps", run: async t => click(t, t.d.querySelector("#app [data-act=maps]")) }),
  fc.constant({ name: "guest closes a panel", run: async t => click(t, t.d.querySelector("[data-act=close]")) }),
  fc.constant({ name: "guest's next save fails", fail: true, run: async t => { t.fake.ctl.failNext = true; } })
);
async function runGuestSequence(seq) {
  const t = await boot("https://ashleighs-parties.vercel.app/?g=gst4kw");
  t.guestFor = () => { const h = t.d.querySelector("#rsvp h2"); const m = h && h.textContent.match(/^Hi, (.+?)! /); return m ? m[1] : null; };
  const log = [];
  try {
    for (const a of seq) {
      const before = { act: t.fake.db.activity.length, guests: JSON.stringify(t.fake.db.guests), failArmed: t.fake.ctl.failNext };
      await a.run(t); await tick(5); await settle(t.w);
      log.push(a.name);
      const p = [];
      const txt = t.d.getElementById("app").textContent;
      if (t.errors.length) p.push("script error: " + t.errors.join(" ;; "));
      if (t.d.querySelector(".pbt-inject")) p.push("typed text was turned into HTML (injection)");
      if (/\bNaN\b|\bundefined\b|\[object Object\]/.test(txt) && !/undefined|NaN|object Object/.test(JSON.stringify(t.fake.db.guests) + (t.lastQ || ""))) p.push("broken value shown on the guest page");
      if (t.fake.ctl.tableCalls) p.push("the guest page read or wrote a table directly instead of the guest functions");
      const none = txt.match(/No one named “([^”]*)” is on the list/), box = t.d.querySelector("#gfind [name=gname]");
      if (none && box && none[1] !== box.value.trim()) p.push(`"No one named" names an old search, not what's in the box (${JSON.stringify(none[1])} vs ${JSON.stringify(box.value)})`);
      if (t.w.localStorage.getItem("pp-key")) p.push("opening a guest link saved a party key on the device");
      if (!t.d.querySelector("h1") || !txt.includes(EVENT.name)) p.push("guest page doesn't show the party name");
      if (!t.d.getElementById("tabbar").hidden) p.push("guests can see the planning tabs");
      for (const g of t.fake.db.guests) if (g.last_name && g.last_name.length > 2 && txt.includes(g.last_name)) { p.push("a guest's full last name is shown on the guest page"); break; }
      const sheetText = t.d.getElementById("sheet").innerHTML;
      if (sheetText.includes(EVENT.code) || sheetText.includes(EVENT.share_key) || /[?&]k=/.test(sheetText)) p.push("a guest panel leaks the planner link, which can edit the party");
      if (a.check === "gcal" && sheetOpen(t)) {
        const links = $$(t.d, "#sheet a.calopt").map(x => new URL(x.href));
        const g = links.find(u => u.hostname === "calendar.google.com");
        if (!g || !links.some(u => u.searchParams.has("ics"))) p.push("guest calendar panel is missing Google or Apple");
        else if (!g.searchParams.get("details").includes("?g=GST4KW")) p.push("guest calendar event doesn't link back to the RSVP page");
      }
      if (a.check === "rsvp" && t.answering) {
        const changed = JSON.stringify(t.fake.db.guests) !== before.guests, v = t.sendAs;
        if (a.v && v !== a.v) p.push(`guest tapped ${a.v} but ${v || "nothing"} is chosen`);
        if (v && !before.failArmed) {
          if (!t.fake.db.guests.some(x => x.rsvp === v && x.first_name === t.answering)) p.push(`guest answered ${v} but it wasn't saved`);
          if (t.fake.db.activity.length === before.act) p.push("guest RSVP saved but not in Recent activity");
          if (!t.d.querySelector(".gdone")) p.push("guest RSVP saved but no thank-you shown");
        }
        if (!v && changed) p.push("RSVP saved without choosing yes or no");
        if ((!v || before.failArmed) && !changed && !t.d.getElementById("toast").textContent.trim()) p.push("unsent RSVP showed no message");
        t.answering = null; t.sendAs = "";
      }
      if (p.length) return { ok: false, problems: p, steps: log };
    }
  } finally { t.w.close(); }
  return { ok: true };
}

// ---------- new party steps (/?new): random choices through the whole flow ----------
const newPlan = fc.record({
  start: fc.constantFrom("t0", "t1", "scratch", "copy"), name: fc.oneof(fc.constant(""), text), kind: fc.option(text, { nil: null }), date: fc.constantFrom("", "2027-05-01"),
  start_time: fc.constantFrom("", "15:00"), theme: fc.oneof(fc.constant(""), text), dress: fc.option(fc.constantFrom("Cocktail", "Wear pink"), { nil: null }),
  preset: fc.option(fc.constantFrom("lavender", "garden", "lemonade"), { nil: null }), font: fc.option(fc.constantFrom("serif", "clean"), { nil: null }),
  toggles: fc.array(fc.nat(), { maxLength: 6 }), pickAll: fc.boolean(), who: fc.oneof(fc.constant(""), text), backAt: fc.option(fc.nat({ max: 5 }), { nil: null }), fail: fc.boolean()
});
async function runNewFlow(plan) {
  const t = await boot("https://ashleighs-parties.vercel.app/?new", { "pp-parties": JSON.stringify([{ code: "GROWN7", name: "Locally Grown", kind: "Baby shower" }]) });
  const steps = [], p = [];
  const h1 = () => (t.d.querySelector("h1") || {}).textContent || "";
  const next = async () => { const f = t.d.getElementById("obForm"); f.dispatchEvent(new t.w.Event("submit", { cancelable: true, bubbles: true })); await tick(5); await settle(t.w); };
  const setField = (n, v) => { const el = t.d.querySelector(`#obForm [name="${n}"]`); if (el) el.value = v; };
  const check = () => {
    if (t.errors.length) p.push("script error: " + t.errors.join(" ;; "));
    if (t.d.querySelector(".pbt-inject")) p.push("template text was turned into HTML (injection)");
    if (!t.d.getElementById("tabbar").hidden) p.push("the planning tabs show during the new party steps");
    if (/\bundefined\b|\bNaN\b|\[object Object\]/.test(t.d.getElementById("app").textContent) && !/undefined|NaN/.test(JSON.stringify(plan))) p.push("broken value shown in the new party steps");
  };
  try {
    check();
    if ((t.d.querySelectorAll("[data-act=obtpl]").length) !== TEMPLATES.length) p.push("not every template is offered");
    const before = t.fake.db.events.length;
    if (plan.start === "scratch") await click(t, t.d.querySelector("[data-act=obscratch]"));
    else if (plan.start === "copy") await click(t, t.d.querySelector("[data-act=obcopy]"));
    else await click(t, t.d.querySelector(`[data-act=obtpl][data-v="${TEMPLATES.find(x => x.id === plan.start).slug}"]`));
    steps.push("start " + plan.start); check();
    const tpl = TEMPLATES.find(x => x.id === plan.start);
    // basics
    if (h1() !== "The basics") p.push(`after picking a start, the step is "${h1()}"`);
    if (tpl && t.d.querySelector('#obForm [name="kind"]')?.value !== tpl.kind) p.push("the template's party type isn't filled in");
    setField("name", plan.name); if (plan.kind !== null) setField("kind", plan.kind); setField("event_date", plan.date); setField("start_time", plan.start_time);
    await next(); steps.push(`basics name=${JSON.stringify(plan.name)}`); check();
    if (!plan.name.trim()) {
      if (h1() !== "The basics") p.push("continued without a party name");
      if (!t.d.getElementById("toast").textContent.trim()) p.push("a missing name showed no message");
      plan.name = "Fallback party"; setField("name", plan.name); await next(); check();
    }
    // names are cut to 120 characters, like the database does
    if (plan.backAt === 0) { await click(t, t.d.querySelector("[data-act=obback]")); steps.push("back"); if (h1() !== "The basics") p.push("Back didn't return to the basics"); else if (t.d.querySelector('#obForm [name="name"]').value !== [...plan.name].slice(0, 120).join("")) p.push("going back lost the party name"); await next(); }
    // theme and dress code
    if (h1() !== "Theme and dress code") p.push(`expected the theme step, got "${h1()}"`);
    if (tpl && tpl.dress_code && t.d.querySelector('#obForm [name="dress_code"]')?.value !== tpl.dress_code) p.push("the template's dress code isn't suggested");
    setField("theme", plan.theme);
    if (plan.dress) await click(t, t.d.querySelector(`[data-act=dresspick][data-v="${plan.dress}"]`));
    const dressTyped = t.d.querySelector('#obForm [name="dress_code"]')?.value ?? "";
    await next(); steps.push("theme"); check();
    // colors (not when copying a party)
    if (plan.start !== "copy") {
      if (h1() !== "Pick the colors") p.push(`expected the colors step, got "${h1()}"`);
      if (tpl && t.d.querySelector("[data-act=stylepick][aria-pressed=true]")?.dataset.v !== (tpl.look.preset || undefined)) p.push("the template's colors aren't preselected");
      if (plan.preset) await click(t, t.d.querySelector(`[data-act=stylepick][data-v=${plan.preset}]`));
      if (plan.font) await click(t, t.d.querySelector(`[data-act=stylefont][data-v=${plan.font}]`));
      await next(); steps.push("colors"); check();
    }
    // starter checklist (templates only)
    let picked = null;
    if (tpl) {
      if (h1() !== "Starter checklist") p.push(`expected the checklist step, got "${h1()}"`);
      const rows = () => [...t.d.querySelectorAll("[data-act=obpick]")];
      if (rows().length !== tpl.items.length) p.push(`checklist step shows ${rows().length} items, template has ${tpl.items.length}`);
      if (rows().some(r => r.getAttribute("aria-pressed") !== "true")) p.push("starter items aren't all picked to begin with");
      if (plan.pickAll) await click(t, t.d.querySelector("[data-act=obpickall]"));
      for (const i of plan.toggles) await click(t, pick(rows(), i));
      picked = rows().filter(r => r.getAttribute("aria-pressed") === "true").map(r => Number(r.dataset.v));
      const shown = (t.d.getElementById("obcount") || {}).textContent || "";
      if (!shown.startsWith(`${picked.length} of ${tpl.items.length}`)) p.push(`checklist count says "${shown}" with ${picked.length} picked`);
      await next(); steps.push("checklist"); check();
    }
    // your name, then create
    if (h1() !== "What's your name?") p.push(`expected the name step, got "${h1()}"`);
    setField("me", plan.who);
    if (plan.fail) t.fake.ctl.failNext = true;
    await next(); steps.push(`create as ${JSON.stringify(plan.who)}${plan.fail ? " (fails)" : ""}`); await tick(10); await settle(t.w); check();
    const made = t.fake.db.events.slice(before);
    if (!plan.who.trim()) {
      if (made.length) p.push("a party was created without the planner's name");
      if (!t.d.getElementById("toast").textContent.trim()) p.push("a missing planner name showed no message");
    } else if (plan.fail) {
      if (made.length) p.push("a failed create still made a party");
      if (!/Couldn't/.test(t.d.getElementById("toast").textContent)) p.push("a failed create showed no error");
      if (h1() !== "What's your name?") p.push("a failed create left the name step");
    } else {
      if (made.length !== 1) { p.push(`creating made ${made.length} parties`); return { ok: false, problems: p, steps }; }
      const e = made[0], items = t.fake.db.items.filter(i => i.event_id === e.id);
      if (e.name !== plan.name.trim().slice(0, 120)) p.push(`party saved as "${e.name}", typed "${plan.name}"`);
      if (tpl) {
        const want = picked.map(i => tpl.items[i].title).sort(), got = items.map(i => i.title).sort();
        if (JSON.stringify(want) !== JSON.stringify(got)) p.push(`picked ${want.length} starter items but the party has ${got.length}`);
        if (items.some(i => i.assignee || i.done)) p.push("starter items came in claimed or checked off");
        if (t.fake.db.activities.filter(a => a.event_id === e.id).length !== tpl.activities.length) p.push("the template's activities weren't added");
      }
      if (plan.start === "copy" && items.length !== t.fake.db.items.filter(i => i.event_id === "e1").length) p.push("copying a party didn't bring its checklist");
      if (plan.start === "scratch" && items.length) p.push("a party from scratch has checklist items");
      if ((e.theme || "") !== plan.theme.trim().slice(0, 120)) p.push(`theme saved as ${JSON.stringify(e.theme)}, typed ${JSON.stringify(plan.theme)}`);
      if ((e.dress_code || "") !== dressTyped.trim().slice(0, 120)) p.push(`dress code saved as ${JSON.stringify(e.dress_code)}, chose ${JSON.stringify(dressTyped)}`);
      if (plan.start_time && !(e.start_time || "").startsWith(plan.start_time)) p.push("the start time wasn't saved");
      if (plan.start !== "copy") {
        const wantPreset = plan.preset || (tpl ? tpl.look.preset : "blush");
        if (!e.look || e.look.preset !== wantPreset) p.push(`colors saved as ${JSON.stringify(e.look)}, chose ${wantPreset}`);
        const wantFont = plan.font || (plan.preset ? { lavender: "serif", garden: "serif", lemonade: "rounded" }[plan.preset] : tpl ? tpl.look.font : "rounded");
        if (e.look && e.look.font !== wantFont) p.push(`headings saved as ${e.look.font}, chose ${wantFont}`);
      }
      if (!t.fake.db.helpers.some(h => h.event_id === e.id && h.name === plan.who.trim().slice(0, 60))) p.push("the planner isn't a helper on the new party");
      if (!t.fake.db.activity.some(a => a.event_id === e.id && /created the party/.test(a.text))) p.push("creating the party isn't in Recent activity");
      if (t.fake.db.events[0].name !== EVENT.name || t.fake.db.events[0].look) p.push("creating a party changed another party");
      if (t.w.localStorage.getItem("pp-me-next") !== plan.who.trim().slice(0, 60)) p.push("the planner's name isn't carried to the new party");
    }
  } finally { t.w.close(); }
  return p.length ? { ok: false, problems: p, steps } : { ok: true };
}

(async () => {
  const runs = Number(process.argv[2] || 150);
  const found = new Map();
  await fc.assert(fc.asyncProperty(fc.array(actions, { minLength: 1, maxLength: 18 }), async seq => {
    const r = await runSequence(seq);
    if (!r.ok) {
      for (const p of r.problems) {
        const key = p.replace(/".*?"|\d+/g, "…").slice(0, 120);
        if (!found.has(key)) found.set(key, { example: p, steps: r.steps.slice(-6) });
      }
    }
    return true; // keep exploring; we collect every distinct problem instead of stopping at the first
  }), { numRuns: runs, seed: Number(process.argv[3] || Date.now() % 100000) });
  const guestRuns = Math.max(20, Math.round(runs / 3));
  await fc.assert(fc.asyncProperty(fc.array(guestActions, { minLength: 1, maxLength: 14 }), async seq => {
    const r = await runGuestSequence(seq);
    if (!r.ok) for (const p of r.problems) { const key = p.replace(/".*?"|\d+/g, "…").slice(0, 120); if (!found.has(key)) found.set(key, { example: p, steps: r.steps.slice(-6) }); }
    return true;
  }), { numRuns: guestRuns, seed: Number(process.argv[3] || Date.now() % 100000) });
  const newRuns = Math.max(30, Math.round(runs / 3));
  await fc.assert(fc.asyncProperty(newPlan, async plan => {
    const r = await runNewFlow({ ...plan });
    if (!r.ok) for (const q of r.problems) { const key = q.replace(/".*?"|\d+/g, "…").slice(0, 120); if (!found.has(key)) found.set(key, { example: q, steps: r.steps.slice(-6) }); }
    return true;
  }), { numRuns: newRuns, seed: Number(process.argv[3] || Date.now() % 100000) });
  console.log(`\n${runs} random sessions, ${guestRuns} guest sessions and ${newRuns} new parties. Distinct problems: ${found.size}`);
  for (const [k, v] of found) console.log(`\n• ${v.example}\n  last steps: ${v.steps.join(" → ")}`);
})();
