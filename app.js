/* Party Planner — vanilla JS app on Supabase.
   Access model: each event has a secret share key. The link /?k=KEY is the
   invitation; the key rides along on every request as x-event-key and the
   database's row-level security only returns that event's rows. */
(() => {
"use strict";

const CFG = window.PARTY_CONFIG || {};
const $ = (s, r = document) => r.querySelector(s);
const app = $("#app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = c => "$" + ((c || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: (c % 100) ? 2 : 0, maximumFractionDigits: 2 });
// Amounts must be under $1,000,000; the database checks the same limit.
const MAX_CENTS = 100000000;
const toCents = v => { const t = String(v ?? "").replace(/[$,\s]/g, ""); if (!/^\d*\.?\d+$/.test(t)) return null; const n = Math.round(parseFloat(t) * 100); return isFinite(n) && n <= MAX_CENTS ? n : null; };
const MS = 864e5;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} }
};

/* ---------- Access key ---------- */
const normKey = k => { k = (k || "").trim(); return k.length <= 8 ? k.toUpperCase() : k; };
const params = new URLSearchParams(location.search);
// /?g=CODE is a guest's RSVP link. It never touches this device's saved party, and the guest code can't open the plan.
const guestCode = (params.get("g") || "").trim().toUpperCase().slice(0, 12);
// /?new is the step-by-step new party flow. Like the guest page, it doesn't open this device's saved party.
const newFlow = !guestCode && params.has("new");
let eventKey = guestCode || newFlow ? "" : normKey(params.get("k") || store.get("pp-key"));
if (!guestCode && !newFlow && params.get("k")) store.set("pp-key", eventKey);
if (!guestCode && eventKey && !params.get("k")) history.replaceState(null, "", "?k=" + encodeURIComponent(eventKey) + location.hash);

/* Parties opened on this device, so people can switch between them */
function parties() { try { return JSON.parse(store.get("pp-parties") || "[]"); } catch { return []; } }
function rememberParty(e) {
  const list = parties().filter(p => p.code !== e.code);
  list.unshift({ code: e.code, name: e.name, kind: e.kind, date: e.event_date });
  store.set("pp-parties", JSON.stringify(list.slice(0, 20)));
}
const go = code => { location.href = "/?k=" + encodeURIComponent(code); };

let db = null;
if (window.supabase) {
  db = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    global: { headers: eventKey ? { "x-event-key": eventKey } : {} },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}

/* ---------- State ---------- */
const S = { event: null, helpers: [], items: [], guests: [], menu: [], acts: [], exp: [], insp: [], designs: [], photos: [], log: [], loves: [] };
const ui = { list: "do", who: "all", gseg: "all", gq: "", pins: "all", pick: new Set(), claimFor: "" };
let me = null;

const TABLES = { helpers: "helpers", items: "items", guests: "guests", menu: "menu_items", acts: "activities", exp: "expenses", insp: "inspiration", designs: "designs", loves: "pin_loves", photos: "photos" };

async function loadAll() {
  const q = (t, order = "sort") => db.from(t).select("*").order(order, { ascending: true });
  const [ev, h, it, g, m, a, x, i, l, pl, dz, ph] = await Promise.all([
    db.from("events").select("*").limit(1).maybeSingle(),
    q("helpers"), q("items"), q("guests"), q("menu_items"), q("activities"),
    q("expenses", "created_at"), q("inspiration"),
    db.from("activity").select("*").order("created_at", { ascending: false }).limit(20),
    db.from("pin_loves").select("*"), q("designs"),
    db.from("photos").select("id,caption,added_by,created_at").order("created_at", { ascending: true })  // pictures are fetched apart, see loadThumbs()
  ]);
  const err = [ev, h, it, g, m, a, x, i, l, dz, ph].find(r => r.error);
  if (err) throw err.error;
  if (!ev.data) throw new Error("not-found");
  S.event = ev.data; S.helpers = h.data; S.items = it.data; S.guests = g.data;
  S.menu = m.data; S.acts = a.data; S.exp = x.data; S.insp = i.data; S.log = l.data; S.loves = pl.error ? [] : pl.data; S.designs = dz.data; S.photos = ph.data;
  me = store.get("pp-me:" + S.event.id);
  const carried = store.get("pp-me-next");
  if (!me && carried) { me = carried; store.set("pp-me:" + S.event.id, me); }
  store.set("pp-me-next", null);
  rememberParty(S.event);
  document.title = S.event.name;
  await Promise.all([loadPhoto(), loadThumbs()]);
  applyLook(S.event.look);
}

/* ---------- Dates ---------- */
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function evDate() { const d = S.event?.event_date; if (!d) return null; const [y, m, dd] = d.split("-").map(Number); return new Date(y, m - 1, dd); }
function today() { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
function dueOf(w) {
  const D = evDate(); if (!D || !w) return null; const s = w.toLowerCase();
  if (s.includes("night before")) return new Date(D - MS);
  if (s.includes("morning of") || s.includes("day of")) return D;
  const rel = s.match(/\b(\d+|a|one|two|three|four|five|six|eight)?\s*(day|week|month)s?\s+before\b/);
  if (rel) {
    const n = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 }[rel[1]] ?? (Number(rel[1]) || 1);
    return rel[2] === "month" ? new Date(D.getFullYear(), D.getMonth() - n, D.getDate()) : new Date(D - n * (rel[2] === "week" ? 7 : 1) * MS);
  }
  const ms = [...s.matchAll(/(early|mid|late)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/g)]; if (!ms.length) return null;
  const m = ms[ms.length - 1], mo = MON[m[2]]; let y = D.getFullYear(); if (mo > D.getMonth()) y--;
  const last = new Date(y, mo + 1, 0).getDate(), day = m[1] === "early" ? 7 : m[1] === "mid" ? 15 : last;
  const r = new Date(y, mo, day); return r > D ? D : r;
}
const short = d => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
// An item is due on its exact date if it has one, otherwise on its loose timing ("Mid Feb", "Night before").
const localDate = d => { const [y, m, dd] = d.split("-").map(Number); return new Date(y, m - 1, dd); };
function itemDue(i) { return i.due_date ? localDate(i.due_date) : dueOf(i.timing); }
function whenText(i) {
  if (!i.timing && !i.due_date) return "";
  const d = itemDue(i);
  const label = i.due_date ? d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) + (i.due_time ? ` at ${fmtTime(i.due_time)}` : "") : esc(i.timing);
  if (!d) return label;
  const n = Math.round((d - today()) / MS);
  const rel = n < 0 ? "past due" : n === 0 ? "today" : n === 1 ? "tomorrow" : n <= 14 ? `in ${n} days` : "";
  // "Early Jan" and its date say the same thing, so show just the date; "2 weeks before, Mar 7" keeps both
  const text = i.due_date ? label : /^(Early|Mid|Late) /.test(i.timing) ? short(d) : `${label}, ${short(d)}`;
  return `${text}${rel ? ` <span class="soon">${rel}</span>` : ""}`;
}
function fmtTime(t) { if (!t) return ""; const [h, m] = t.split(":").map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "\u00a0"); }

/* ---------- Icons ---------- */
const I = {
  home: '<path d="M3.5 11.2 12 4l8.5 7.2V20a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z"/>',
  list: '<circle cx="5" cy="6.5" r="1.4"/><circle cx="5" cy="12" r="1.4"/><circle cx="5" cy="17.5" r="1.4"/><path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20"/>',
  guests: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c.7-3.6 3.3-5.6 6.5-5.6s5.8 2 6.5 5.6"/><path d="M16 5.2a3.3 3.3 0 0 1 0 6.4M18 14.8c1.9.8 3.1 2.6 3.5 5.2"/>',
  more: '<circle cx="5.5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18.5" cy="12" r="1.6"/>',
  menu: '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2.2 1.2-3.5 4-3.5 7.5H17"/>',
  flower: '<circle cx="12" cy="9" r="2.2"/><path d="M12 6.8c0-2.5 2.6-3.6 3.6-1.6.9 1.9-1.4 3.8-3.6 3.8M14.2 9c2.5 0 3.6 2.6 1.6 3.6-1.9.9-3.8-1.4-3.8-3.6M12 11.2c0 2.5-2.6 3.6-3.6 1.6-.9-1.9 1.4-3.8 3.6-3.8M9.8 9C7.3 9 6.2 6.4 8.2 5.4c1.9-.9 3.8 1.4 3.8 3.6M12 13v8M12 18c-2-2.4-4.4-2.6-5.5-2 1 2.2 3 2.8 5.5 2zM12 17c2-2.4 4.4-2.6 5.5-2-1 2.2-3 2.8-5.5 2z"/>',
  photo: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M16 14.5h2"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
  map: '<path d="M9 4.5 3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5z"/><path d="M9 4.5v13M15 6.5v13"/>',
  calAdd: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4M12 12.5v5M9.5 15h5"/>',
  share: '<path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.3 4.2-6.5 8-6.5s7 2.2 8 6.5"/>',
  chev: '<path d="m9 5 7 7-7 7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
  balloon: '<ellipse cx="12" cy="9" rx="5.5" ry="6.5"/><path d="m12 15.5-1.2 1.6h2.4zM12 17.1c0 1.8-1.6 2.3-.8 3.9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  out: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  brush: '<path d="M14.5 4.5 19.5 9.5 11 18l-5-5z"/><path d="M6 13c-2 0-3 1.5-3 3.2 0 1.6-.6 2.6-1 3.3 2.8.4 6.5-.3 7-3.5"/><path d="m16.5 2.5 5 5"/>'
};
const svg = (p, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const chev = `<span class="chev">${svg(I.chev, 2.4).replace("<svg", '<svg width="14" height="14"')}</span>`;

/* ---------- Shell ---------- */
const TABS = [["home", "Home", I.home], ["checklist", "Checklist", I.list], ["guests", "Guests", I.guests], ["menu", "Menu", I.menu, 1], ["activities", "Activities", I.flower, 1], ["ideas", "Ideas", I.photo, 1], ["budget", "Budget", I.wallet, 1], ["more", "More", I.more]];
const SUB = { menu: "more", activities: "more", ideas: "more", budget: "more", claim: "checklist" };
function route() { const h = location.hash.slice(1); return VIEWS[h] ? h : "home"; }

function page(title, body, { left = "", right = "" } = {}) {
  return `<div class="page"><div class="navbar"><span>${left}</span><span class="small">${esc(title)}</span><span>${right}</span></div>
  <h1 class="large">${esc(title)}</h1>${body}</div>`;
}
const back = `<a class="navbtn" href="#more">${svg('<path d="m15 5-7 7 7 7"/>', 2.6).replace("<svg", '<svg width="20" height="20"')}More</a>`;
const addBtn = act => `<button class="navbtn add" data-act="${act}" aria-label="Add">+</button>`;
const group = (h, inner, foot = "") => `<section class="group">${h ? `<h2>${h}</h2>` : ""}<ul class="cells">${inner}</ul>${foot ? `<p class="foot">${foot}</p>` : ""}</section>`;
const emptyCell = (b, t) => `<li class="empty"><b>${b}</b>${t}</li>`;

function render() {
  if (guestCode) return guestRender();
  if (newFlow) return onboardRender();
  const r = route(), tab = SUB[r] || r;
  $("#tabbar").hidden = false;
  // On a computer the sidebar names the party you're in; tapping it switches parties (hidden on phones)
  $("#tabbar").innerHTML = `<button type="button" class="sidehead" data-act="parties" aria-label="Switch party, now ${esc(S.event.name)}"><b>Party Planner</b><span><em>${esc(S.event.name)}</em>${svg('<path d="m7 10 5 5 5-5"/>', 2.2)}</span></button>` + TABS.map(t => `<a href="#${t[0]}" class="${t[3] ? "wide" : ""}${t[0] === SUB[r] ? " sub-current" : ""}"${t[0] === r ? ' aria-current="page"' : ""}>${svg(t[2], 1.8)}${t[1]}</a>`).join("");
  swapKeepingDesigns(VIEWS[r]());
  watchDesigns();
  onScroll();
  if (r === "ideas") healPinLinks();
}
function onScroll() { const n = $(".navbar"); if (n) n.classList.toggle("scrolled", scrollY > 36); }
addEventListener("scroll", onScroll, { passive: true });

/* ---------- Item cells ---------- */
const helperName = n => n || "";
// Only https links are ever shown as buttons; anything else stays text in the item sheet.
const safeLink = u => /^https:\/\/[^\s"'<>]+$/i.test(u || "") ? u : "";
const siteOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
function linkBtn(i) {
  const u = safeLink(i.link); if (!u) return "";
  const site = siteOf(u);
  return `<a class="linkbtn" href="${esc(u)}" target="_blank" rel="noopener" aria-label="Open the link for ${esc(i.title)}${site ? ` on ${esc(site)}` : ""}" title="${esc(site || "Open link")}">${svg(I.out, 2).replace("<svg", '<svg width="17" height="17"')}<span class="lbl" aria-hidden="true">View item</span></a>`;
}
// People paste "amazon.com/…" or http links; save them as https so they open as buttons.
function tidyLink(v) {
  let u = clean(v); if (!u) return null;
  u = u.replace(/^http:\/\//i, "https://");
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = "https://" + u.replace(/^\/+/, "");
  return u;
}
function itemCell(i, opts = {}) {
  const sub = [];
  sub.push(i.assignee ? `<span class="who">${esc(i.assignee)}</span>` : `<span class="open">Unclaimed</span>`);
  if (i.timing || i.due_date) sub.push(`<span>${whenText(i)}</span>`);
  if (opts.store !== false && i.store) sub.push(`<span>${esc(i.store)}</span>`);
  if (i.cost_cents != null) sub.push(`<span>${money(i.cost_cents)}</span>`);
  return `<li class="cell${i.done ? " done" : ""}">
    <button class="checkhit" data-act="tick" data-id="${i.id}" aria-label="${i.done ? "Mark not done" : "Mark done"}: ${esc(i.title)}"><span class="check" aria-pressed="${i.done}">${svg(I.check, 3).replace("<svg", '<svg width="14" height="14"')}</span></button>
    <button class="main" data-act="item" data-id="${i.id}" style="text-align:left"><span class="t">${esc(i.title)}</span><span class="s">${sub.join("")}</span></button>
    ${linkBtn(i)}${!i.assignee && !i.done && me ? `<button class="claim" data-act="claim" data-id="${i.id}">Claim</button>` : ""}
  </li>`;
}

/* ---------- Views ---------- */
const shirt = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 3.5 4 6l-1.5 4.5 3 1.3L6.5 10v10.5h11V10l1 1.8 3-1.3L20 6l-4.5-2.5c-.5 1.6-1.9 2.6-3.5 2.6s-3-1-3.5-2.6z"/></svg>';
const palette = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.1-1.6-1.1-2.7 0-.9.7-1.6 1.7-1.6h2.1A4.5 4.5 0 0 0 21 10.5C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/></svg>';
function home() {
  const D = evDate(), its = S.items, done = its.filter(i => i.done).length;
  const days = D ? Math.round((D - today()) / MS) : null;
  const yes = S.guests.filter(x => x.rsvp === "Yes").length;
  const spent = S.exp.reduce((s, e) => s + e.cost_cents, 0) + S.menu.reduce((s, m) => s + (m.price_cents || 0), 0);
  const up = its.filter(i => !i.done && itemDue(i)).sort((a, b) => itemDue(a) - itemDue(b)).slice(0, 5);
  const mine = me ? its.filter(i => i.assignee === me && !i.done) : [];
  const open = its.filter(i => !i.assignee && !i.done && i.list === "bring");
  const helpActs = S.acts.filter(a => a.needs_helper && !a.helper);
  const e = S.event;
  const count = days == null || days < 0 ? "" : days === 0 ? "Today's the day" : `${days} ${days === 1 ? "day" : "days"} to go`;
  // each row: tapping the text edits it, the round button beside it acts on it
  const fact = (icon, act, title, sub, btn) => `<div class="invfact"><button class="main" data-act="${act}"><span class="invic">${svg(icon, 1.9)}</span><span class="invft"><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</span></button>${btn || ""}</div>`;
  const when = D
    ? fact(I.cal, "details", esc(D.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })), e.start_time ? `${fmtTime(e.start_time)}${e.end_time ? `\u2013${fmtTime(e.end_time)}` : ""}` : `<span class="ph">Add a start time</span>`,
      `<button class="calbtn" data-act="addcal" aria-label="Add to calendar" title="Add to calendar">${svg(I.calAdd, 1.9)}</button>`)
    : fact(I.cal, "details", `<span class="ph">Add the date</span>`, "So everyone knows when to come.");
  const where = e.venue
    ? fact(I.map, "venue", esc(e.venue), esc(e.venue_address || ""), `<button class="calbtn" data-act="maps" aria-label="Open in maps" title="Open in maps">${svg(I.map, 1.9)}</button>`)
    : fact(I.map, "venue", `<span class="ph">Add the venue</span>`, "A restaurant, a park or a home address.");
  const chip = (label, val, ph) => val ? `<button class="invchip" data-act="look"><span>${label}</span> ${esc(val)}</button>` : `<button class="invchip add" data-act="look">${ph}</button>`;
  const look = !e.theme && !e.dress_code ? chip("", "", "+ Add a theme or dress code") : chip("Theme", e.theme, "+ Add a theme") + chip("Dress code", e.dress_code, "+ Add a dress code");
  const hero = `<section class="invite deco live">${band()}
    ${count ? `<div class="invcount">${count}</div>` : ""}
    <div class="invkind">${esc(e.kind)}${e.honoree ? ` for ${esc(e.honoree)}` : ""}</div>
    <h2 class="invname">${esc(e.name)}</h2>
    <div class="invrule" aria-hidden="true"><i></i>${svg(I.balloon, 1.6)}<i></i></div>
    <div class="invfacts">${when}${where}</div>
    <div class="invchips">${look}</div>
  </section>`;
  const stats = `<div class="stats">
    <a class="stat" href="#guests"><b>${yes}</b><span>coming</span></a>
    <a class="stat" href="#checklist"><b>${done}/${its.length}</b><span>done</span></a>
    <a class="stat" href="#budget"><b>${money(spent)}</b><span>spent</span></a>
  </div>`;
  return page(me ? `Hi, ${me}` : "Party Planner", banner(photo.src) + hero + stats + `<div class="cols"><div>` +
    group("Up next", up.length ? up.map(i => itemCell(i, { store: false })).join("") : emptyCell(D ? "Nothing dated is left" : "No date yet", D ? "Everything with a deadline is done." : "Add the party date to see what's due when.")) +
    `</div><div>` + (me ? group("Your list", mine.length ? mine.slice(0, 6).map(i => itemCell(i, { store: false })).join("") : emptyCell("Nothing on your list", "Claim something below or on the checklist."), mine.length > 6 ? `<a href="#checklist" data-act="mine">See all ${mine.length}</a>` : "") : "") +
    group("Still needs someone", (open.map(i => itemCell(i, { store: false })).join("") + helpActs.map(a => `<li class="cell"><div class="main"><span class="t">Help with ${esc(a.title)}</span><span class="s"><span>${esc(a.timing || "")}</span></span></div>${me ? `<button class="claim" data-act="help" data-id="${a.id}">I'll help</button>` : ""}</li>`).join("")) || emptyCell("Everything's covered", "Every item to bring has an owner."), openCount() ? `<a class="footlink" href="#claim">See all ${openCount()} that need someone</a>` : "") +
    group("Recent activity", S.log.length ? S.log.slice(0, 6).map(a => `<li class="cell"><span class="main"><span class="t" style="font-size:15px">${a.actor ? `<b style="font-weight:600">${esc(a.actor)}</b> ` : ""}${esc(a.text)}</span></span><span class="v" style="font-size:14px">${ago(a.created_at)}</span></li>`).join("") : emptyCell("Nothing yet", "Changes people make show up here.")) + `</div></div>`
  );
}
/* ---------- Add to calendar: Google opens its own page; Apple and every other app get an .ics file from our "places" function ---------- */
const CAL_HOURS = 2; // length used when no end time is set
function calEvent(e, guest) {
  const p2 = n => String(n).padStart(2, "0");
  const [y, m, d] = e.event_date.split("-").map(Number);
  const day = dt => `${dt.getFullYear()}${p2(dt.getMonth() + 1)}${p2(dt.getDate())}`;
  const stamp = dt => `${day(dt)}T${p2(dt.getHours())}${p2(dt.getMinutes())}00`;
  const iso = dt => e.start_time ? dt.toISOString().replace(/\.\d+/, "") : `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}`;
  let start, end;
  if (e.start_time) {
    const [sh, sm] = e.start_time.split(":").map(Number);
    start = new Date(y, m - 1, d, sh, sm);
    if (e.end_time) { const [eh, em] = e.end_time.split(":").map(Number); end = new Date(y, m - 1, d, eh, em); if (end <= start) end.setDate(end.getDate() + 1); }
    else end = new Date(start.getTime() + CAL_HOURS * 36e5);
  } else { start = new Date(y, m - 1, d); end = new Date(y, m - 1, d + 1); }
  const fmt = e.start_time ? stamp : day;
  const where = [e.venue, e.venue_address].filter(Boolean).join(", ");
  // guests get their RSVP page; only planners get the planner link, which can edit the party
  const link = location.origin + (guest ? "/?g=" + encodeURIComponent(guestCode) : "/?k=" + encodeURIComponent(e.code));
  const note = [e.honoree ? `${e.kind} for ${e.honoree}` : e.kind, e.theme && `Theme: ${e.theme}`, e.dress_code && `Dress code: ${e.dress_code}`, `${guest ? "RSVP" : "Party page"}: ${link}`].filter(Boolean).join("\n");
  return { title: e.name, start: fmt(start), end: fmt(end), isoStart: iso(start), isoEnd: iso(end), allDay: !e.start_time, where, note, link };
}
function calLinks(e, guest) {
  const c = calEvent(e, guest);
  const g = new URLSearchParams({ action: "TEMPLATE", text: c.title, dates: `${c.start}/${c.end}`, details: c.note });
  if (c.where) g.set("location", c.where);
  const f = new URL(CFG.supabaseUrl + "/functions/v1/places");
  Object.entries({ ics: c.title, start: c.start, end: c.end, loc: c.where, note: c.note, link: c.link, uid: guest ? "g-" + guestCode : e.id }).forEach(([k, v]) => v && f.searchParams.set(k, v));
  const o = new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: c.title, startdt: c.isoStart, enddt: c.isoEnd, body: c.note, allday: String(c.allDay) });
  if (c.where) o.set("location", c.where);
  return { google: "https://calendar.google.com/calendar/render?" + g, file: f.toString(), outlook: "https://outlook.live.com/calendar/0/deeplink/compose?" + o };
}
function calSheet(e = S.event, guest = false) {
  const l = calLinks(e, guest);
  const opt = (href, name, hint, newTab) => `<li><a class="cell calopt" href="${esc(href)}" data-act="calgo"${newTab ? ' target="_blank" rel="noopener"' : ""}><span class="main"><span class="t">${name}</span><span class="s"><span>${hint}</span></span></span>${chev}</a></li>`;
  const apple = opt(l.file, "Apple Calendar", "iPhone, iPad or Mac"), google = opt(l.google, "Google Calendar", "Opens Google Calendar to save it", true);
  const android = /Android/i.test(navigator.userAgent);
  openSheet("Add to calendar",
    `<p class="lede" style="margin:4px 4px 14px">Save ${esc(e.name)} to your calendar with the time, place and a link back here.</p>` +
    group("", (android ? google + apple : apple + google) + opt(l.outlook, "Outlook", "Opens Outlook on the web", true) + opt(l.file, "Another calendar app", "Downloads a calendar file it can open"),
      guest ? "" : e.start_time && !e.end_time ? `There's no end time yet, so it's saved as ${CAL_HOURS} hours. <button type="button" class="add-inline" data-act="details">Add an end time</button>` : e.start_time ? "" : `There's no start time yet, so it's saved as an all-day event. <button type="button" class="add-inline" data-act="details">Add a start time</button>`));
}

/* ---------- Venue: search comes from our Supabase "places" function (Geoapify free tier) ---------- */
const hasSpot = () => S.event && S.event.venue_lat != null && S.event.venue_lng != null;
function mapLinks(e) {
  const q = encodeURIComponent([e.venue, e.venue_address].filter(Boolean).join(", "));
  return {
    apple: e.venue_lat != null ? `https://maps.apple.com/?q=${encodeURIComponent(e.venue || "Venue")}&ll=${e.venue_lat},${e.venue_lng}` : `https://maps.apple.com/?q=${q}`,
    google: `https://www.google.com/maps/search/?api=1&query=${q}`,
    waze: e.venue_lat != null ? `https://waze.com/ul?ll=${e.venue_lat},${e.venue_lng}&navigate=yes` : `https://waze.com/ul?q=${q}&navigate=yes`
  };
}
function mapsSheet(e = S.event) {
  const l = mapLinks(e);
  const opt = (href, name, hint) => `<li><a class="cell calopt" href="${esc(href)}" data-act="calgo" target="_blank" rel="noopener"><span class="main"><span class="t">${name}</span><span class="s"><span>${hint}</span></span></span>${chev}</a></li>`;
  const apple = opt(l.apple, "Apple Maps", "iPhone, iPad or Mac"), google = opt(l.google, "Google Maps", "Any phone or computer");
  openSheet("Open in maps",
    `<p class="lede" style="margin:4px 4px 14px">Get directions to ${esc([e.venue, e.venue_address].filter(Boolean).join(", "))}.</p>` +
    group("", (/Android/i.test(navigator.userAgent) ? google + apple : apple + google) + opt(l.waze, "Waze", "Turn-by-turn driving")));
}
let venueResults = [], venueTimer = null, nearMe = null;
function placeLabel(a) {
  const street = [a.housenumber, a.street].filter(Boolean).join(" ");
  const name = a.name || street || a.city || "Unnamed place";
  const addr = [a.name ? street : "", a.city || a.county, a.state].filter(Boolean).join(", ");
  return { name, addr, lat: a.lat, lng: a.lng };
}
// Searches go through our Supabase function, which holds the free map-search key.
async function searchPlaces(q) {
  const u = new URL(CFG.supabaseUrl + "/functions/v1/places");
  u.searchParams.set("q", q);
  const bias = nearMe || (hasSpot() ? { lat: S.event.venue_lat, lng: S.event.venue_lng } : null);
  if (bias) { u.searchParams.set("lat", bias.lat); u.searchParams.set("lon", bias.lng); }
  const r = await fetch(u); if (!r.ok) throw new Error("search failed");
  return (await r.json()).places.map(placeLabel);
}
function venueSheet() {
  const e = S.event;
  openSheet("Venue",
    `<label class="search" style="margin:4px 0 10px">${svg(I.search).replace("<svg", '<svg width="18" height="18"')}<input id="vq" type="search" placeholder="Search a place or address" value="${esc(e.venue || "")}" maxlength="${LIMITS.venue}" autocomplete="off" aria-label="Search places"></label>
     <div class="chips" style="margin-bottom:12px"><button type="button" data-act="nearme" aria-pressed="${!!nearMe}">Near me</button></div>
     <section class="group"><ul class="cells" id="vlist"><li class="empty">Type a venue name, like a restaurant or a park, or an address.</li></ul><p class="foot">Place search by Geoapify, map data © OpenStreetMap. For a private home, type the address.</p></section>
     ${e.venue ? `<button type="button" class="btn danger" data-act="venueclear">Remove venue</button>` : ""}`, {});
  const q = $("#vq"); if (q.value) runVenueSearch(q.value);
}
function runVenueSearch(q) {
  clearTimeout(venueTimer);
  const list = $("#vlist"); if (!list) return;
  q = q.trim();
  if (q.length < 3) { list.innerHTML = '<li class="empty">Type a venue name, like a restaurant or a park, or an address.</li>'; return; }
  venueTimer = setTimeout(async () => {
    list.innerHTML = '<li class="empty">Searching…</li>';
    let res = [];
    try { res = await searchPlaces(q); } catch { list.innerHTML = `<li class="empty"><b>Search isn't responding</b>You can still save it as typed.</li>` + typedRow(q); return; }
    if ($("#vq")?.value.trim() !== q) return;
    venueResults = res;
    list.innerHTML = res.map((p, i) => `<li><button type="button" class="cell tap" data-act="pickvenue" data-v="${i}"><span class="main"><span class="t">${esc(p.name)}</span><span class="s"><span>${esc(p.addr)}</span></span></span></button></li>`).join("") + typedRow(q);
  }, 350);
}
const typedRow = q => `<li><button type="button" class="cell tap" data-act="venuetyped" data-v="${esc(q)}"><span class="main"><span class="t">Use “${esc(q)}”</span><span class="s"><span>Save as typed, without a map</span></span></span></button></li>`;
async function saveVenue(v) {
  closeSheet();
  const before = S.event.venue;
  if (await updateEvent({ venue: clip(v.name, LIMITS.venue), venue_address: clip(v.addr, LIMITS.venue_address) || null, venue_lat: v.lat ?? null, venue_lng: v.lng ?? null })) {
    toast(v.name ? "Venue saved" : "Venue removed");
    log(v.name ? `set the venue to ${v.name}` : `removed the venue${before ? ` (${before})` : ""}`);
  }
}
function ago(ts) {
  const s = (Date.now() - new Date(ts)) / 1000;
  if (s < 60) return "now"; if (s < 3600) return Math.floor(s / 60) + "m"; if (s < 86400) return Math.floor(s / 3600) + "h";
  return short(new Date(ts));
}
async function log(text) {
  const row = { event_id: S.event.id, actor: me, text: text.slice(0, 200) };
  const { data } = await db.from("activity").insert(row).select().single();
  if (data) { S.log.unshift(data); if (route() === "home") render(); }
}

function checklist() {
  const LISTS = [["buy", "To buy"], ["do", "To do"], ["bring", "To bring"]];
  let its = S.items.filter(i => i.list === ui.list);
  if (ui.who === "mine") its = its.filter(i => i.assignee === me);
  if (ui.who === "open") its = its.filter(i => !i.assignee && !i.done);
  const cats = []; its.forEach(i => { const k = i.category || "Other"; let c = cats.find(x => x.k === k); if (!c) cats.push(c = { k, l: [] }); c.l.push(i); });
  cats.forEach(c => c.l.sort((a, b) => !!a.done - !!b.done));  // finished items sink to the bottom of their section
  const all = S.items.filter(i => i.list === ui.list), d = all.filter(i => i.done).length;
  const left = c => { const n = c.l.filter(i => !i.done).length; return `<span class="hn">${n ? `${n} left` : "All done"}</span>`; };
  return page("Checklist", `
    <div class="seg" role="group" aria-label="List">${LISTS.map(l => `<button data-act="list" data-v="${l[0]}" aria-pressed="${ui.list === l[0]}">${l[1]}</button>`).join("")}</div>
    <div class="chips" role="group" aria-label="Filter">${[["all", "Everything"], ["mine", "Mine"], ["open", "Unclaimed"]].filter(c => c[0] !== "mine" || me).map(c => `<button data-act="who" data-v="${c[0]}" aria-pressed="${ui.who === c[0]}">${c[1]}</button>`).join("")}</div>
    <p class="lede">${d} of ${all.length} done</p>${needBar()}
    ${cats.length ? cats.map(c => group(`<span>${esc(c.k)}</span>${left(c)}`, c.l.map(i => itemCell(i)).join(""))).join("") : group("", emptyCell(ui.who === "mine" ? "Nothing here is yours yet" : ui.who === "open" ? "Everything has an owner" : "This list is empty", "Tap + to add an item."))}
  `, { right: addBtn("additem") });
}

/* ---------- Needs someone: claim several items at once ---------- */
const openItems = () => S.items.filter(i => !i.assignee && !i.done);
const openCount = () => openItems().length;
function needBar() {
  const n = openCount(); if (!n) return "";
  return `<a class="needbar" href="#claim"><span class="main"><b>${n} ${n === 1 ? "thing needs" : "things need"} someone</b><span>Pick several and claim them at once</span></span>${chev}</a>`;
}
const andList = names => names.length <= 3 ? names.join(names.length === 3 ? ", " : " and ").replace(/, ([^,]*)$/, " and $1") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
function claim() {
  const open = openItems(), ids = new Set(open.map(i => i.id));
  ui.pick = new Set([...ui.pick].filter(id => ids.has(id)));
  const n = ui.pick.size;
  const backLink = `<a class="navbtn" href="#checklist">${svg('<path d="m15 5-7 7 7 7"/>', 2.6).replace("<svg", '<svg width="20" height="20"')}Checklist</a>`;
  const right = n ? `<button class="navbtn" data-act="pickclear">Clear</button>` : "";
  const rows = list => open.filter(i => i.list === list[0]).map(i => {
    const on = ui.pick.has(i.id), sub = [];
    if (i.category) sub.push(`<span>${esc(i.category)}</span>`);
    if (i.timing || i.due_date) sub.push(`<span>${whenText(i)}</span>`);
    if (i.store) sub.push(`<span>${esc(i.store)}</span>`);
    return `<li class="pickli"><button class="cell tap pickrow" data-act="pick" data-id="${i.id}" aria-pressed="${on}"><span class="check" aria-hidden="true" data-on="${on}">${svg(I.check, 3).replace("<svg", '<svg width="14" height="14"')}</span><span class="main"><span class="t">${esc(i.title)}</span>${sub.length ? `<span class="s">${sub.join("")}</span>` : ""}</span></button>${linkBtn(i)}</li>`;
  }).join("");
  const groups = LIST_NAMES.map(l => { const r = rows(l); return r ? group(l[1], r) : ""; }).join("");
  const who = ui.claimFor || me || "";
  const bar = n ? `<div class="claimbar" role="region" aria-label="Claim selected items"><label class="sr" for="claimfor">Who's taking them</label>
    <select id="claimfor">${who ? "" : `<option value="">Who's taking them?</option>`}${S.helpers.map(h => `<option value="${esc(h.name)}"${h.name === who ? " selected" : ""}>${esc(h.name === me ? `${h.name} (you)` : h.name)}</option>`).join("")}</select>
    <button class="btn" data-act="claimgo" id="claimgo">${claimLabel(n, who)}</button></div>` : "";
  return page("Needs someone", (open.length
    ? `<p class="lede">${open.length} ${open.length === 1 ? "thing" : "things"} on the checklist ${open.length === 1 ? "has" : "have"} no owner yet. Tap the ones you'll take, then claim them together.</p>${groups}<div class="barspace"></div>`
    : group("", emptyCell("Everything has an owner", "Nothing on the checklist is waiting for someone."))) + bar, { left: backLink, right });
}
const claimLabel = (n, who) => `${!who || who === me ? "Claim" : `Give to ${who}:`} ${n} ${n === 1 ? "item" : "items"}`;
async function claimPicked() {
  const who = ($("#claimfor") || {}).value || "";
  if (!who) { if (!me) whoSheet(true); else toast("Choose who's taking them."); return; }
  const picked = S.items.filter(i => ui.pick.has(i.id) && !i.assignee && !i.done);
  if (!picked.length) return;
  picked.forEach(i => { i.assignee = who; });
  ui.pick = new Set(); render();
  const got = [], taken = []; let failed = 0;
  for (const i of picked) {
    const { data, error } = await db.rpc("claim_item", { item_id: i.id, who });
    if (error) { i.assignee = null; failed++; continue; }
    if (data) { got.push(i.title); continue; }
    const { data: fresh } = await db.from("items").select("*").eq("id", i.id).single();
    if (fresh) Object.assign(i, fresh); else i.assignee = null;
    taken.push(i.title);
  }
  render();
  if (got.length) log(who === me ? `claimed ${andList(got)}` : `gave ${andList(got)} to ${who}`);
  if (failed) toast(got.length ? `Saved ${got.length}. Couldn't save ${failed}. Check your connection and try again.` : FAIL);
  else if (taken.length) toast(`${got.length ? `Got ${got.length}. ` : ""}${andList(taken)} ${taken.length === 1 ? "was" : "were"} already taken.`);
  else toast(who === me ? `You've got ${got.length} ${got.length === 1 ? "item" : "items"}` : `${who} has ${got.length} more ${got.length === 1 ? "item" : "items"}`);
}

function guestCells() {
  const q = ui.gq.trim().toLowerCase();
  let g = S.guests.filter(x => (x.first_name + " " + (x.last_name || "")).toLowerCase().includes(q));
  if (ui.gseg === "wait") g = g.filter(x => !x.rsvp);
  if (ui.gseg === "yes") g = g.filter(x => x.rsvp === "Yes");
  if (ui.gseg === "no") g = g.filter(x => x.rsvp === "No");
  return g.map(x => {
    const p = x.rsvp === "Yes" ? ["yes", "Coming"] : x.rsvp === "No" ? ["no", "Can't come"] : ["wait", "No reply"];
    return `<li><button class="cell tap" data-act="guest" data-id="${x.id}"><span class="main"><span class="t">${esc(x.first_name)} ${esc(x.last_name || "")}</span><span class="s">${x.likely && !x.rsvp ? `<span>${LIKELY[x.likely] || ""}</span>` : ""}${x.notes ? `<span>${esc(x.notes)}</span>` : ""}${x.guest_note ? `<span class="gnote">“${esc(x.guest_note)}”</span>` : ""}</span></span><span class="pill ${p[0]}">${p[1]}</span></button></li>`;
  }).join("") || emptyCell("No guests match", q ? "Try a different name." : "Nobody in this group yet.");
}
// The host's guess for someone who hasn't answered yet; once they reply, their answer is what counts.
const LIKELY = { Yes: "Probably coming", Maybe: "Maybe", No: "Probably not" };
function guests() {
  const g = S.guests, yes = g.filter(x => x.rsvp === "Yes").length, no = g.filter(x => x.rsvp === "No").length;
  const expect = yes + g.filter(x => !x.rsvp && x.likely === "Yes").length;  // everyone coming, plus those who haven't answered but probably will come
  return page("Guests", `
    <p class="lede">${g.length} invited, ${yes} coming, ${no} can't.${expect > yes ? ` Expect about ${expect}.` : ""}</p>
    ${group("", `<li><button class="cell tap indent" data-act="guestlink"><span class="icon" style="background:#7AA7E0">${svg(I.share)}</span><span class="main"><span class="t">Guest RSVP link</span><span class="s"><span>Guests find their name and answer themselves</span></span></span>${chev}</button></li>`)}
    <div class="seg" role="group" aria-label="Show">${[["all", "All"], ["wait", "No reply"], ["yes", "Coming"], ["no", "Can't"]].map(s => `<button data-act="gseg" data-v="${s[0]}" aria-pressed="${ui.gseg === s[0]}">${s[1]}</button>`).join("")}</div>
    <label class="search">${svg(I.search).replace("<svg", '<svg width="18" height="18"')}<input id="gq" type="search" placeholder="Search" value="${esc(ui.gq)}" autocomplete="off" aria-label="Search guests"></label>
    <section class="group"><ul class="cells" id="glist">${guestCells()}</ul></section>
  `, { right: addBtn("addguest") });
}

function more() {
  const row = (href, icon, color, t, v = "") => `<li><a class="cell tap indent" href="${href}" style="color:inherit;text-decoration:none"><span class="icon" style="background:${color}">${svg(icon)}</span><span class="main"><span class="t">${t}</span></span>${v ? `<span class="v">${v}</span>` : ""}${chev}</a></li>`;
  const btn = (act, icon, color, t, v = "") => `<li><button class="cell tap indent" data-act="${act}"><span class="icon" style="background:${color}">${svg(icon)}</span><span class="main"><span class="t">${t}</span></span>${v ? `<span class="v">${esc(v)}</span>` : ""}${chev}</button></li>`;
  return page("More",
    group("", row("#menu", I.menu, "#E88AA0", "Menu", S.menu.length) + row("#activities", I.flower, "#B99BD8", "Activities", S.acts.length) + row("#ideas", I.photo, "#F0A86E", "Ideas and Pinterest", S.insp.length || "") + row("#budget", I.wallet, "#8FB08A", "Budget")) +
    group("", btn("details", I.cal, "var(--rose)", "Event details") + btn("style", I.brush, "#C9A0DC", "Colors", lookName(cleanLook(S.event.look))) + btn("share", I.share, "#7AA7E0", "Share with helpers", S.event.code) + btn("guestlink", I.guests, "#8FB08A", "Guest RSVP link", S.event.guest_code || "") + btn("whoami", I.person, "#A09398", "You're using this as", me || "Not set")) +
    group("Parties", btn("parties", I.balloon, "#F2A5B5", "Your parties", String(parties().length)) + btn("newparty", I.plus, "#C9A0DC", "New party"), "Each party has its own link and code. Parties you open on this device are saved in Your parties.")
  );
}

function menu() {
  const secs = []; S.menu.forEach(m => { let s = secs.find(x => x.k === m.section); if (!s) secs.push(s = { k: m.section, l: [] }); s.l.push(m); });
  return page("Menu", secs.length ? secs.map(s => {
    const tot = s.l.reduce((a, m) => a + (m.price_cents || 0), 0);
    return group(esc(s.k), s.l.map(m => `<li><button class="cell tap" data-act="menuitem" data-id="${m.id}"><span class="main"><span class="t">${esc(m.name)}</span>${m.servings || m.notes ? `<span class="s">${m.servings ? `<span>Serves ${esc(m.servings)}</span>` : ""}${m.notes ? `<span>${esc(m.notes)}</span>` : ""}</span>` : ""}</span><span class="v">${m.price_cents != null ? money(m.price_cents) : m.qty != null ? "× " + Number(m.qty) : ""}</span></button></li>`).join(""), tot ? `${money(tot)} total` : "");
  }).join("") : group("", emptyCell("No menu yet", "Tap + to add food and drinks.")), { left: back, right: addBtn("addmenu") });
}

/* ---------- Activities ---------- */
const partyNoun = () => /shower/i.test(S.event?.kind || "") ? "shower" : "party";
const PHASES = () => { const n = partyNoun(); return [
  { k: "night", label: "Night before", re: /night before/i, c: "#8E7CC3" },
  { k: "morning", label: "Morning of", re: /morning of/i, c: "#E3A63C" },
  { k: "begin", label: `Beginning of ${n}`, re: /beginning|start|arriv/i, c: "#EE8E62" },
  { k: "during", label: `During ${n}`, re: /during|middle/i, c: "#E0607E" },
  { k: "end", label: `End of ${n}`, re: /\bend\b|closing|wrap/i, c: "#A65A94" }]; };
const phaseOf = timing => PHASES().find(p => p.re.test(timing || "")) || null;
const ACT_ART = [
  [/raffle|ticket|diaper|stock/i, '<path d="M8 17h32v5a3 3 0 0 0 0 6v5H8v-5a3 3 0 0 0 0-6z" transform="rotate(-8 24 25)"/><path d="M20 15l2 20" transform="rotate(-8 24 25)" stroke-dasharray="2 3"/>'],
  [/prize|gift|present/i, '<rect x="9" y="22" width="30" height="20" rx="2"/><rect x="6" y="15" width="36" height="8" rx="2"/><path d="M24 15v27M24 15c-4-7-12-7-11-1 1 4 7 2 11 1zm0 0c4-7 12-7 11-1-1 4-7 2-11 1z"/>'],
  [/photo|polaroid|camera|wisdom|guest book|video/i, '<rect x="7" y="15" width="34" height="25" rx="4"/><circle cx="24" cy="28" r="7"/><path d="M17 15l3-5h8l3 5M34 20h2"/>'],
  [/grow|seed|plant|flower|garden/i, '<path d="M13 30h22l-3 13H16z"/><path d="M11 30h26"/><path d="M24 30V18m0 0c-1-6-7-9-12-8 0 6 6 9 12 8zm0 4c1-5 6-8 11-7 0 5-5 8-11 7z"/>'],
  [/game|bingo|guess|quiz|trivia/i, '<rect x="9" y="9" width="30" height="30" rx="5"/><circle cx="17" cy="17" r="2"/><circle cx="31" cy="31" r="2"/><circle cx="24" cy="24" r="2"/><circle cx="31" cy="17" r="2"/><circle cx="17" cy="31" r="2"/>'],
  [/food|cake|cookie|treat|drink|bar/i, '<path d="M10 40h28V26H10z"/><path d="M10 31c4 3 7-3 10 0s7 3 10 0 6-3 8 0M24 26v-8m0-4v-2"/>']];
const actArt = (a, c) => { const hit = ACT_ART.find(([re]) => re.test(`${a.title} ${(a.tags || []).join(" ")} ${a.description || ""}`));
  return `<svg class="actart" viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${hit ? hit[1] : '<path d="M24 8l3.5 9.5L37 21l-9.5 3.5L24 34l-3.5-9.5L11 21l9.5-3.5z"/><path d="M37 32l1.2 3 3 1.2-3 1.2L37 40l-1.2-2.6-3-1.2 3-1.2z"/>'}</svg>`; };
const person = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.8c1.6.9 2.6 2.6 3 5.2"/></svg>';

function actCard(a) {
  const p = phaseOf(a.timing), c = p ? p.c : "#B08AA0";
  const foot = a.helper ? `<div class="actfoot">${person}<span>${esc(a.helper)} is helping</span></div>`
    : a.needs_helper ? `<div class="actfoot need">${person}<span>Needs a helper</span><button class="claim" data-act="help" data-id="${a.id}">I'll help</button></div>`
    : `<div class="actfoot">${person}<span>No helper needed</span></div>`;
  return `<article class="actcard" style="--c:${c}">
    <button class="acttop" data-act="act" data-id="${a.id}" aria-label="Edit ${esc(a.title)}">
      <span class="actband">${a.timing ? `<span class="phase">${esc(a.timing)}</span>` : `<span class="phase">No time set</span>`}${actArt(a, c)}</span>
      <span class="actbody"><span class="acttitle">${esc(a.title)}</span>${a.description ? `<span class="actdesc">${esc(a.description)}</span>` : ""}
      ${(a.tags || []).length ? `<span class="tags">${a.tags.map(t => `<span>${esc(t)}</span>`).join("")}</span>` : ""}</span>
    </button>${foot}</article>`;
}

function orderOfDay() {
  const phases = PHASES().map(p => ({ ...p, items: [], acts: [] }));
  const extra = [];
  S.items.forEach(i => { const p = phaseOf(i.timing); if (p && (p.k === "night" || p.k === "morning")) phases.find(x => x.k === p.k).items.push(i); });
  S.acts.forEach(a => { const p = phaseOf(a.timing); if (p) phases.find(x => x.k === p.k).acts.push(a); else extra.push(a); });
  if (extra.length) phases.splice(4, 0, { k: "other", label: "Anytime", c: "#B08AA0", items: [], acts: extra });
  const shown = phases.filter(p => p.items.length || p.acts.length);
  if (!shown.length) return "";
  return `<aside class="oday"><h2>Order of the day</h2><ol>${shown.map(p => `<li style="--c:${p.c}"><span class="phase">${esc(p.label)}</span>
    ${p.items.length ? `<ul class="otasks">${p.items.map(i => `<li><button class="otick" data-act="tick" data-id="${i.id}" aria-pressed="${!!i.done}"><span class="obox">${i.done ? svg(I.check, 3).replace("<svg", '<svg width="11" height="11"') : ""}</span><span>${esc(i.title)}</span></button></li>`).join("")}</ul>` : ""}
    ${p.acts.map(a => `<button class="oact" data-act="act" data-id="${a.id}">${esc(a.title)}</button>`).join("")}</li>`).join("")}</ol></aside>`;
}

function activities() {
  const order = { night: 0, morning: 1, begin: 2, during: 3, end: 5 };
  const acts = [...S.acts].sort((x, y) => (order[phaseOf(x.timing)?.k] ?? 4) - (order[phaseOf(y.timing)?.k] ?? 4));
  return page("Activities", `<div class="actlayout">${orderOfDay()}<div class="actgrid">${acts.length ? acts.map(actCard).join("") : group("", emptyCell("No activities yet", "Tap + to add a game or station."))}</div></div>`, { left: back, right: addBtn("addact") });
}

const isBoard = u => /^https:\/\/([a-z]+\.)?pinterest\.[a-z.]+\/[^/?#]+\/[^/?#]+\/?/.test(u) && !/\/pin\//.test(u);
const pinHelp = (compact) => `<section class="pinhelp${compact ? " compact" : ""}">
  ${compact ? "" : `<div class="pinhead"><span class="pinlogo" aria-hidden="true">P</span><div><h2>Add a Pinterest board</h2><p>Put your inspiration boards here so every helper can see the look you're going for.</p></div></div>
  <ol class="pinsteps">
    <li><b>Open your board in Pinterest.</b> Tap Open Pinterest below, then go to the board you want.</li>
    <li><b>Copy its link.</b> Tap the share arrow on the board, then <b>Copy link</b>.</li>
    <li><b>Come back and paste it.</b> Tap Paste board link. That's it.</li>
  </ol>`}
  <div class="pinbtns"><a class="btn plain" href="https://www.pinterest.com/" target="_blank" rel="noopener">Open Pinterest</a><button type="button" class="btn" data-act="pastepin">${compact ? "Add another board" : "Paste board link"}</button></div>
</section>`;
// Pins for each linked board, fetched through our "places" function (Pinterest's public board feed)
const boards = {}; // url -> { status: "loading"|"ok"|"error", board, pins }
async function loadBoard(url, retry = true) {
  if (boards[url] && boards[url].status !== "error") return;
  boards[url] = { status: "loading" };
  try {
    const r = await fetch(CFG.supabaseUrl + "/functions/v1/places?board=" + encodeURIComponent(url));
    if (!r.ok) throw new Error("board " + r.status);
    const d = await r.json();
    boards[url] = { status: "ok", board: d.board, pins: d.pins || [] };
  } catch {
    if (retry) { delete boards[url]; await new Promise(res => setTimeout(res, 1200)); return loadBoard(url, false); }
    boards[url] = { status: "error" };
  }
  if (route() === "ideas") render();
}
function feedPins() {
  const list = [];
  for (const x of S.insp) {
    const b = boards[x.url];
    if (b && b.status === "ok") b.pins.forEach(p => list.push({ ...p, boardId: x.id, boardName: x.caption || b.board.name }));
  }
  if (ui.pins === "loved") return list.filter(p => S.loves.some(l => l.pin_id === p.id));
  if (ui.pins !== "all") return list.filter(p => p.boardId === ui.pins);
  return list;
}
const lovesOf = id => S.loves.filter(l => l.pin_id === id);
const heart = filled => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.8 3.6 4.5 7 4.5c2 0 3.5 1.1 5 3 1.5-1.9 3-3 5-3 3.4 0 5.6 3.3 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" fill="${filled ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>`;
// Ideas shows one kind at a time: Designs, Photos or Pinterest. The others stay on the page, hidden,
// so Canva frames keep their place when you switch back.
const IDEA_TABS = [["designs", "Designs"], ["photos", "Photos"], ["pins", "Pinterest"]];
function ideasTab() {
  if (ui.ideas) return ui.ideas;
  return S.designs.length ? "designs" : S.photos.length ? "photos" : S.insp.length ? "pins" : "designs";  // start on the first kind that has something
}
const ideasTabs = () => `<div class="seg" role="group" aria-label="Show">${IDEA_TABS.map(([v, l]) => `<button data-act="ideastab" data-v="${v}" aria-pressed="${ideasTab() === v}">${l}</button>`).join("")}</div>`;
// Mark a section of Ideas with its tab, hidden unless it's the one showing
const tabbed = (tab, html) => html.replace(/^\s*<(section|div)\b/, m => `${m} data-tab="${tab}"${ideasTab() === tab ? "" : " hidden"}`);
function ideas() {
  if (!S.insp.length) return page("Ideas", ideasTabs() + tabbed("pins", pinHelp(false)) + designsSection() + photosSection(), { left: back, right: addBtn("addidea") });
  S.insp.forEach(x => { if (isBoard(x.url)) loadBoard(x.url); });
  const pins = feedPins();
  const loading = S.insp.some(x => isBoard(x.url) && (!boards[x.url] || boards[x.url].status === "loading"));
  const failed = S.insp.filter(x => !isBoard(x.url) || (boards[x.url] && boards[x.url].status === "error"));
  const lovedCount = new Set(S.loves.map(l => l.pin_id)).size;
  const chips = [["all", "All pins"], ["loved", `Loved${lovedCount ? " " + lovedCount : ""}`]].concat(S.insp.length > 1 ? S.insp.map(x => [x.id, x.caption || "Board"]) : []);
  const heads = S.insp.filter(x => boards[x.url] && boards[x.url].status === "ok").map(x => {
    const b = boards[x.url].board;
    return `<div class="boardhead">${b.avatar ? `<img src="${esc(b.avatar)}" alt="" width="36" height="36">` : ""}<div class="main"><b>${esc(x.caption || b.name)}</b><span>${esc(b.owner || "")}${b.owner ? ", " : ""}${b.count} pins</span></div><a class="navbtn" href="${esc(b.url)}" target="_blank" rel="noopener">Pinterest</a><button class="navbtn" data-act="insp" data-id="${x.id}" aria-label="Edit ${esc(x.caption || b.name)}">Edit</button></div>`;
  }).join("");
  return page("Ideas", ideasTabs() + designsSection() + photosSection() + tabbed("pins", `<div>
    ${heads}
    <div class="chips" role="group" aria-label="Show">${chips.map(c => `<button data-act="pinfilter" data-v="${esc(c[0])}" aria-pressed="${ui.pins === c[0]}">${esc(c[1])}</button>`).join("")}</div>
    ${pins.length ? `<div class="masonry">${pins.map((p, i) => {
      const lv = lovesOf(p.id), mine = me && lv.some(l => l.who === me);
      return `<div class="pin"><button class="pinimg" data-act="pin" data-v="${i}" aria-label="Open pin ${i + 1}${p.text ? ": " + esc(p.text.slice(0, 60)) : ""}" style="background:${esc(p.color || "var(--petal)")};aspect-ratio:${p.w}/${p.h}"><img src="${esc(p.thumb)}" alt="" loading="lazy" width="${p.w}" height="${p.h}"></button>
        <button class="pinlove${mine ? " on" : ""}" data-act="love" data-v="${esc(p.id)}" aria-pressed="${!!mine}" aria-label="${mine ? "Unlove" : "Love"} this pin">${heart(mine)}${lv.length ? `<span>${lv.length}</span>` : ""}</button></div>`;
    }).join("")}</div>`
      : loading ? `<div class="masonry">${Array.from({ length: 8 }, (_, i) => `<div class="pin skel" style="aspect-ratio:3/${3 + (i % 3)}"></div>`).join("")}</div>`
      : group("", emptyCell(ui.pins === "loved" ? "No loved pins yet" : "No pins to show", ui.pins === "loved" ? "Tap the heart on a pin to save it here for everyone." : "Check the board link, or try again in a moment."))}
    ${failed.map(x => group("", `<li><button class="cell tap" data-act="insp" data-id="${x.id}"><span class="main"><span class="t">${esc(x.caption || "Link")}</span><span class="s"><span>${isBoard(x.url) ? "Couldn't load this board's pins right now" : "This link isn't a Pinterest board, so it can't show here"}</span></span></span>${chev}</button></li>`)).join("")}
    ${pinHelp(true)}</div>`), { left: back, right: addBtn("addidea") });
}

/* Full-screen viewer with swipe, for Pinterest pins and for the party's own photos */
let viewer = null;
function viewerEl(kind, label) {
  if (!viewer) {
    viewer = document.createElement("div"); viewer.id = "viewer"; viewer.setAttribute("role", "dialog"); viewer.setAttribute("aria-modal", "true");
    document.body.appendChild(viewer);
    let x0 = null;
    viewer.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
    viewer.addEventListener("touchend", e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) viewerStep(dx < 0 ? 1 : -1); });
  }
  viewer.dataset.kind = kind; viewer.setAttribute("aria-label", label);
  return viewer;
}
const viewerStep = d => (viewer.dataset.kind === "photo" ? openPhoto : openPin)(Number(viewer.dataset.i) + d);
function openPin(i) {
  const pins = feedPins(); if (!pins.length) return;
  i = (i + pins.length) % pins.length;
  const p = pins[i], lv = lovesOf(p.id), mine = me && lv.some(l => l.who === me);
  viewerEl("pin", "Pin");
  viewer.dataset.i = i;
  viewer.innerHTML = `<div class="vtop"><button class="vbtn" data-act="closepin" aria-label="Close">${svg('<path d="M6 6l12 12M18 6 6 18"/>', 2.4)}</button><span>${i + 1} of ${pins.length}</span><a class="vbtn" href="${esc(p.url)}" target="_blank" rel="noopener" aria-label="Open on Pinterest">${svg(I.share, 2)}</a></div>
    <div class="vimg"><button class="vnav prev" data-act="pinnav" data-v="-1" aria-label="Previous pin">${svg('<path d="m15 5-7 7 7 7"/>', 2.6)}</button><img src="${esc(p.image)}" alt="${esc(p.text || "Pin from " + p.boardName)}" style="background:${esc(p.color || "#222")}"><button class="vnav next" data-act="pinnav" data-v="1" aria-label="Next pin">${svg(I.chev, 2.6)}</button></div>
    <div class="vbar"><button class="vlove${mine ? " on" : ""}" data-act="love" data-v="${esc(p.id)}" aria-pressed="${!!mine}">${heart(mine)} ${mine ? "Loved" : "Love"}</button>
      <div class="vmeta">${lv.length ? `<b>Loved by ${esc(lv.map(l => l.who).join(", "))}</b>` : `<b>${esc(p.boardName)}</b>`}${p.text ? `<span>${esc(p.text)}</span>` : ""}</div></div>`;
  viewer.hidden = false; document.body.style.overflow = "hidden";
  const next = pins[(i + 1) % pins.length]; if (next) { const im = new Image(); im.src = next.image; }
}
function closePin() { if (viewer) { viewer.hidden = true; document.body.style.overflow = ""; } }
async function toggleLove(pinId) {
  if (!me) { whoSheet(true); return; }
  const mine = S.loves.find(l => l.pin_id === pinId && l.who === me);
  if (mine) {
    S.loves = S.loves.filter(l => l !== mine); refreshLoves();
    const { error } = await db.from("pin_loves").delete().eq("id", mine.id);
    if (error) { S.loves.push(mine); refreshLoves(); toast(FAIL); }
  } else {
    const temp = { id: "tmp" + Date.now(), pin_id: pinId, who: me }; S.loves.push(temp); refreshLoves();
    const { data, error } = await db.from("pin_loves").insert({ event_id: S.event.id, pin_id: pinId, who: me }).select().single();
    S.loves = S.loves.filter(l => l !== temp);
    if (error) { refreshLoves(); toast(FAIL); return; }
    S.loves.push(data); refreshLoves(); log("loved a Pinterest idea");
  }
}
function refreshLoves() { if (route() === "ideas") render(); if (viewer && !viewer.hidden && viewer.dataset.kind === "pin") openPin(Number(viewer.dataset.i)); }

/* ---------- Photos: pictures people add straight to Ideas ---------- */
// Saved as small JPEGs in the photos table, like the header photo, so they follow the party's access rules.
// The list loads without pictures. Each thumbnail is fetched once, and the full size only when someone opens it.
const thumbs = {}, fulls = {};  // photo id -> data URL
async function loadThumbs() {
  const need = S.photos.filter(p => !(p.id in thumbs)).map(p => p.id);
  if (!need.length) return;
  const { data, error } = await db.from("photos").select("id,thumb").in("id", need);
  if (!error) data.forEach(r => { thumbs[r.id] = PHOTO.test(r.thumb || "") ? r.thumb : ""; });
}
const PHOTO_MAX = 20;  // photos added in one go
function shrinkPhoto(file) {
  return withImage(file, img => ({
    full: jpegUnder(img, [[1600, .8], [1280, .74], [1000, .68], [800, .6]], 450000),
    thumb: jpegUnder(img, [[480, .72], [360, .64], [240, .58]], 60000)
  }));
}
async function addPhotos(files) {
  ui.ideas = "photos";  // show the photos as they arrive
  files = [...(files || [])].filter(f => /^image\//.test(f.type || ""));
  if (!files.length) { toast("Choose a photo"); return; }
  if (files.length > PHOTO_MAX) { toast(`Add up to ${PHOTO_MAX} photos at a time`); files = files.slice(0, PHOTO_MAX); }
  toast(files.length > 1 ? `Adding ${files.length} photos…` : "Adding your photo…");
  let added = 0, unreadable = 0, failed = 0;
  for (const f of files) {
    let got = null;
    try { got = await shrinkPhoto(f); } catch {}
    if (!got || !got.full || !got.thumb) { unreadable++; continue; }
    const { data, error } = await db.from("photos").insert({ event_id: S.event.id, added_by: me ? me.slice(0, 60) : null, thumb: got.thumb, full: got.full }).select("id,caption,added_by,created_at").single();
    if (error || !data) { failed++; continue; }
    thumbs[data.id] = got.thumb; fulls[data.id] = got.full; S.photos.push(data); added++;
    if (route() === "ideas") render();
  }
  if (added) log(added === 1 ? "added a photo" : `added ${added} photos`);
  if (failed) toast(FAIL);
  else if (unreadable) toast(unreadable === files.length ? "Couldn't read that photo. Try another one." : `Added ${added}. ${unreadable} couldn't be read.`);
  else toast(added === 1 ? "Photo added" : `${added} photos added`);
}
const photoPick = (cls, label) => `<label class="${cls}">${label}<input type="file" class="photopick" accept="image/*" multiple hidden></label>`;
function photosSection() { return tabbed("photos", photosHtml()); }
function photosHtml() {
  if (!S.photos.length) return `<section class="pinhelp" id="photos">
    <div class="pinhead"><span class="pinlogo plogo" aria-hidden="true">${svg(I.photo, 2)}</span><div><h2>Add your own photos</h2><p>Screenshots, ideas you've saved or pictures of the real thing. Everyone helping with the party can see them.</p></div></div>
    ${photoPick("btn", "Add photos")}</section>`;
  return `<section class="photos" id="photos"><div class="masonry">${S.photos.map((p, i) =>
    `<div class="pin"><button class="pinimg" data-act="photo" data-v="${i}" aria-label="Open photo ${i + 1}${p.caption ? ": " + esc(p.caption.slice(0, 60)) : ""}">${thumbs[p.id] ? `<img src="${thumbs[p.id]}" alt="" loading="lazy">` : `<span class="pskel"></span>`}</button>${p.caption ? `<span class="pcap">${esc(p.caption)}</span>` : ""}</div>`).join("")}</div>
    ${photoPick("btn plain padd", "Add photos")}</section>`;
}
async function openPhoto(i) {
  const list = S.photos; if (!list.length) return;
  i = (i + list.length) % list.length;
  const p = list[i];
  viewerEl("photo", "Photo");
  viewer.dataset.i = i;
  const src = fulls[p.id] || thumbs[p.id] || "";
  viewer.innerHTML = `<div class="vtop"><button class="vbtn" data-act="closepin" aria-label="Close">${svg('<path d="M6 6l12 12M18 6 6 18"/>', 2.4)}</button><span>${i + 1} of ${list.length}</span><button class="vbtn vtext" data-act="photoedit" data-id="${p.id}">Edit</button></div>
    <div class="vimg">${list.length > 1 ? `<button class="vnav prev" data-act="pinnav" data-v="-1" aria-label="Previous photo">${svg('<path d="m15 5-7 7 7 7"/>', 2.6)}</button>` : ""}${src ? `<img src="${src}" alt="${esc(p.caption || "Photo")}">` : ""}${list.length > 1 ? `<button class="vnav next" data-act="pinnav" data-v="1" aria-label="Next photo">${svg(I.chev, 2.6)}</button>` : ""}</div>
    <div class="vbar"><div class="vmeta"><b>${esc(p.caption || "Photo")}</b>${p.added_by ? `<span>Added by ${esc(p.added_by)}</span>` : ""}</div></div>`;
  viewer.hidden = false; document.body.style.overflow = "hidden";
  if (!fulls[p.id]) {
    const { data } = await db.from("photos").select("id,full").eq("id", p.id).maybeSingle();
    if (data && PHOTO.test(data.full || "")) {
      fulls[p.id] = data.full;
      const img = viewer.querySelector(".vimg img");
      if (!viewer.hidden && viewer.dataset.kind === "photo" && Number(viewer.dataset.i) === i && img) img.src = data.full;
    }
  }
}
function photoSheet(p) {
  if (!p) return;
  closePin();
  openSheet("Photo",
    `<section class="group"><div class="cells"><div class="cell photorow">${thumbs[p.id] ? `<img src="${thumbs[p.id]}" alt="">` : ""}<span class="main"><span class="t">${p.added_by ? `Added by ${esc(p.added_by)}` : "Photo"}</span></span></div>${fld("Caption", "caption", p.caption, 'maxlength="200" placeholder="Optional" autocomplete="off"')}</div></section>`, {
      onDone: async fd => {
        const caption = String(fd.get("caption") || "").trim().slice(0, 200) || null;
        if (caption === (p.caption || null)) return true;
        const ok = await update("photos", p.id, { caption });
        if (ok) log(caption ? `captioned a photo “${caption}”` : "removed a photo's caption");
        return ok;
      },
      del: { label: "Remove photo", run: () => removePhoto(p.id) }
    });
}
async function removePhoto(id) {
  const idx = S.photos.findIndex(r => r.id === id); if (idx < 0) return false;
  const [row] = S.photos.splice(idx, 1); render();
  const { error } = await db.from("photos").delete().eq("id", id);
  if (error) { S.photos.splice(idx, 0, row); render(); toast("Couldn't delete. Try again."); return false; }
  delete thumbs[id]; delete fulls[id];
  log(row.caption ? `removed the photo ${row.caption}` : "removed a photo");
  return true;
}

/* ---------- Canva designs: public embeds shown view-only ---------- */
// Stored as https://www.canva.com/design/<ID>/<token>/view?embed (the database refuses anything else).
const CANVA_EMBED = /^https:\/\/www\.canva\.com\/design\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/view\?embed$/;
const canvaView = u => u.replace(/\?embed$/, "");
const CANVA_NOT = "That isn't a Canva design link. In Canva, tap Share → See all → Embed and copy the Smart embed link.";
async function canvaEmbed(raw) {
  const s = String(raw || "").trim();
  if (!s) return { error: "Paste the Smart embed link from Canva." };
  let found = (s.match(/(?:https?:\/\/)?(?:www\.)?canva\.com\/design\/[^\s"'<>]+/i) || [])[0];
  if (!found) {
    const short = (s.match(/(?:https?:\/\/)?canva\.link\/[A-Za-z0-9_-]+/i) || [])[0];
    if (!short) return { error: CANVA_NOT };
    try {
      const r = await fetch(CFG.supabaseUrl + "/functions/v1/places?canva=" + encodeURIComponent(short.replace(/^(https?:\/\/)?/i, "https://")));
      const d = await r.json();
      if (!r.ok || !d.url) throw new Error("expand");
      found = d.url;
    } catch { return { error: "Couldn't open that short link. In Canva, copy the Smart embed link instead." }; }
  }
  const m = found.match(/canva\.com\/design\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/(view|watch|edit)\b/i);
  if (!m) return { error: CANVA_NOT };
  if (m[3].toLowerCase() === "edit") return { error: "That's the editing link, which only works for you. In Canva, tap Share → See all → Embed and copy the Smart embed link." };
  const url = `https://www.canva.com/design/${m[1]}/${m[2]}/view?embed`;
  return url.length <= 500 ? { url } : { error: CANVA_NOT };
}
const expandIcon = svg('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>', 2.2).replace("<svg", '<svg width="16" height="16"');
const designSig = () => S.designs.map(d => d.id + " " + d.url + " " + d.title).join("|");
function designsSection() { return tabbed("designs", designsHtml()); }
function designsHtml() {
  const btns = `<div class="pinbtns dbtns"><button type="button" class="btn plain" data-act="designhelp">How it works</button><button type="button" class="btn" data-act="adddesign">Add a Canva design</button></div>`;
  if (!S.designs.length) return `<section class="pinhelp" id="designs" data-sig="">
    <div class="pinhead"><span class="pinlogo dlogo" aria-hidden="true">C</span><div><h2>Show your Canva designs</h2><p>Invitations, signs and menus you make in Canva can show here, so every helper sees the latest version. They're view only: nobody can change them from here.</p></div></div>${btns}</section>`;
  return `<section class="designs" id="designs" data-sig="${esc(designSig())}"><div class="dgrid">${S.designs.map(d => `<article class="dcard">
    <div class="dframe"><iframe src="${esc(CANVA_EMBED.test(d.url) ? d.url : "about:blank")}" title="${esc(d.title)}" loading="lazy" allowfullscreen allow="fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe>
      <div class="dfail" hidden><b>This design isn't showing</b><span>It may not be public in Canva yet, or its embed link was deleted.</span><button type="button" class="btn plain" data-act="designhelp">See how to fix it</button></div></div>
    <div class="dfoot"><button type="button" class="dname" data-act="opendesign" data-id="${d.id}" aria-label="Open ${esc(d.title)} full screen"><span>${esc(d.title)}</span>${expandIcon}</button><button type="button" class="navbtn" data-act="design" data-id="${d.id}" aria-label="Edit ${esc(d.title)}">Edit</button></div></article>`).join("")}</div>${btns}</section>`;
}
// Rebuilding the page would reload every Canva frame (and lose the page being viewed), so keep the
// designs section in place when it hasn't changed and swap everything around it.
function swapKeepingDesigns(html) {
  const old = app.querySelector(".page > #designs.designs");
  if (old) {
    const tpl = document.createElement("div"); tpl.innerHTML = html;
    const neu = tpl.querySelector(".page > #designs.designs"), oldPage = old.parentNode, newPage = neu && neu.parentNode;
    if (neu && neu.dataset.sig === old.dataset.sig && tpl.children.length === 1) {
      old.hidden = neu.hidden;  // the Designs tab may have been switched
      [...oldPage.childNodes].forEach(n => { if (n !== old) n.remove(); });
      let before = true;
      [...newPage.childNodes].forEach(n => { if (n === neu) before = false; else if (before) oldPage.insertBefore(n, old); else oldPage.appendChild(n); });
      return;
    }
  }
  app.innerHTML = html;
}
// A cross-origin frame can't tell us it failed, so if one hasn't loaded 20 seconds after it
// scrolls into view, show a calm note that points to the help steps.
const frameLoaded = new WeakSet();
let frameWatch = null;
function watchDesigns() {
  if (!window.IntersectionObserver) return;
  frameWatch = frameWatch || new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting || e.target.dataset.timer) return;
    e.target.dataset.timer = "1"; frameWatch.unobserve(e.target);
    const f = e.target;
    setTimeout(() => { if (!frameLoaded.has(f) && f.isConnected) { const n = f.parentNode.querySelector(".dfail"); if (n) n.hidden = false; } }, 20000);
  }));
  app.querySelectorAll(".dframe iframe:not([data-timer])").forEach(f => frameWatch.observe(f));
}
document.addEventListener("load", e => {
  const f = e.target; if (!f || f.tagName !== "IFRAME") return;
  frameLoaded.add(f);
  const n = f.parentNode && f.parentNode.querySelector(".dfail"); if (n) n.hidden = true;
}, true);

/* Full-screen design view */
let dview = null;
function openDesign(id) {
  const d = find("designs", id); if (!d || !CANVA_EMBED.test(d.url)) return;
  if (!dview) {
    dview = document.createElement("div"); dview.id = "dview"; dview.setAttribute("role", "dialog"); dview.setAttribute("aria-modal", "true");
    document.body.appendChild(dview);
  }
  dview.setAttribute("aria-label", d.title);
  dview.innerHTML = `<div class="vtop"><button class="vbtn" data-act="closedesign" aria-label="Close">${svg('<path d="M6 6l12 12M18 6 6 18"/>', 2.4)}</button><span class="dvtitle">${esc(d.title)}</span><a class="dvopen" href="${esc(canvaView(d.url))}" target="_blank" rel="noopener">Open in Canva</a></div>
    <div class="dvframe"><iframe src="${esc(d.url)}" title="${esc(d.title)}" allowfullscreen allow="fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  dview.hidden = false; document.body.style.overflow = "hidden";
}
function closeDesign() { if (dview && !dview.hidden) { dview.hidden = true; dview.innerHTML = ""; document.body.style.overflow = ""; } }

function budget() {
  const menuCost = S.menu.reduce((s, m) => s + (m.price_cents || 0), 0);
  const spent = S.exp.reduce((s, e) => s + e.cost_cents, 0) + menuCost;
  const b = S.event.budget_cents, by = {};
  S.exp.forEach(e => { const k = e.person || "Not set"; by[k] = (by[k] || 0) + e.cost_cents; });
  return page("Budget", `
    <section class="hero" style="grid-template-columns:1fr">
      <div><div class="kind">Spent so far</div><h2 style="font-size:34px">${money(spent)}</h2>
      ${b ? `<p>${spent <= b ? `${money(b - spent)} left of ${money(b)}` : `${money(spent - b)} over the ${money(b)} budget`}</p><div class="meter" style="height:8px"><i style="width:${Math.min(spent / b, 1) * 100}%;background:${spent <= b ? "var(--sage)" : "var(--rose)"}"></i></div>` : `<button class="add-inline" data-act="details">Set a budget</button>`}</div>
    </section>
    ${group("Expenses", (menuCost ? `<li><a class="cell tap" href="#menu" style="color:inherit;text-decoration:none"><span class="main"><span class="t">Catering on the menu</span><span class="s"><span>From menu prices</span></span></span><span class="v">${money(menuCost)}</span>${chev}</a></li>` : "") +
      S.exp.map(e => `<li><button class="cell tap" data-act="exp" data-id="${e.id}"><span class="main"><span class="t">${esc(e.item)}</span><span class="s"><span>${esc(e.person || "")}</span></span></span><span class="v">${money(e.cost_cents)}</span></button></li>`).join("") || emptyCell("No expenses yet", "Tap + when you buy something for the party."))}
    ${S.exp.length ? group("Who's paid", Object.entries(by).map(([k, v]) => `<li class="cell"><span class="main"><span class="t">${esc(k)}</span></span><span class="v">${money(v)}</span></li>`).join(""), "Logged expenses only, not menu prices.") : ""}
  `, { left: back, right: addBtn("addexp") });
}

const VIEWS = { home, checklist, guests, more, menu, activities, ideas, budget, claim };

/* ---------- Colors and style: each party's own look for the app ---------- */
// Saved per party in events.look as { preset, accent, accent2, bg, font, pattern, photo }. "photo" is only a stamp of when
// the header photo changed; the photo itself is a small JPEG in look_photos, fetched again only when the stamp changes.
// accent2 is the second color (confetti, dots, the card behind a scalloped band); pattern decorates the invitation cards.
const LOOKS = [
  { k: "blush", n: "Blush and bows", a: "#E0607E", a2: "#F6E7B8", bg: "#F7F1F2", f: "rounded", p: "confetti" },
  { k: "garden", n: "Garden party", a: "#5F86C2", a2: "#A9BC8C", bg: "#F4F5EE", f: "serif", p: "stripe" },
  { k: "lavender", n: "Lavender fields", a: "#9478C8", a2: "#B7C6A0", bg: "#F5F2F8", f: "serif", p: "dots" },
  { k: "lemonade", n: "Lemonade stand", a: "#E0AE2E", a2: "#F2A7A0", bg: "#FBF7EA", f: "rounded", p: "gingham" },
  { k: "peach", n: "Peach orchard", a: "#E8875F", a2: "#B3C496", bg: "#FBF4EF", f: "rounded", p: "dots" },
  { k: "berry", n: "Berry picnic", a: "#C9587D", a2: "#F4C9D5", bg: "#FAF2F4", f: "rounded", p: "gingham" },
  { k: "seaside", n: "Seaside", a: "#3F86AE", a2: "#EAD9B5", bg: "#F0F5F7", f: "clean", p: "stripe" },
  { k: "little-blue", n: "Little blue", a: "#5B95D6", a2: "#F3E2A2", bg: "#F0F5FB", f: "rounded", p: "confetti" },
  { k: "champagne", n: "Champagne toast", a: "#B8946A", a2: "#E9DCC8", bg: "#F8F4EE", f: "serif", p: "confetti" },
  { k: "winter", n: "Winter white", a: "#7A90B4", a2: "#D5DEEA", bg: "#F4F6F9", f: "serif", p: "dots" }
];
const PATTERNS = [["confetti", "Confetti"], ["stripe", "Stripes"], ["gingham", "Gingham"], ["dots", "Dots"], ["plain", "Plain"]];
const presetLook = p => ({ preset: p.k, accent: p.a, accent2: p.a2, bg: p.bg, font: p.f, pattern: p.p });
const FONTS = [["rounded", "Rounded"], ["serif", "Elegant"], ["clean", "Simple"]];
const FONT_CSS = { rounded: 'ui-rounded,"SF Pro Rounded",Nunito,system-ui,sans-serif', serif: '"Iowan Old Style","Palatino Linotype",Palatino,Georgia,ui-serif,serif', clean: '-apple-system,BlinkMacSystemFont,"SF Pro Display",system-ui,"Segoe UI",Roboto,sans-serif' };
const HEX = /^#[0-9a-f]{6}$/i;
const PHOTO = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgbHex = c => "#" + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
const mixHex = (a, b, t) => { const x = hexRgb(a), y = hexRgb(b); return rgbHex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = h => { const [r, g, b] = hexRgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
// Darken a color just until it reads against every background given (text on white, white on buttons).
function darkenTo(h, against, ratio) { let c = h; for (let i = 0; i < 40 && against.some(x => contrast(c, x) < ratio); i++) c = mixHex(c, "#1D1A1C", .07); return c; }
const lookName = l => { const p = LOOKS.find(x => x.k === l.preset); return p ? p.n : "Your own colors"; };
// Anyone with the party link can write events.look, so every value is checked before it reaches the page.
function cleanLook(l) {
  l = l && typeof l === "object" ? l : {};
  const p = LOOKS.find(x => x.k === l.preset) || (HEX.test(l.accent) ? null : LOOKS[0]);
  const accent = HEX.test(l.accent) ? l.accent.toUpperCase() : p.a;
  return {
    preset: p ? p.k : null, accent,
    accent2: HEX.test(l.accent2) ? l.accent2.toUpperCase() : p ? p.a2 : mixHex(accent, "#FFFFFF", .6),
    bg: HEX.test(l.bg) ? l.bg.toUpperCase() : p ? p.bg : mixHex(accent, "#FFFFFF", .92),
    font: FONT_CSS[l.font] ? l.font : p ? p.f : "rounded",
    pattern: PATTERNS.some(x => x[0] === l.pattern) ? l.pattern : p ? p.p : "confetti",
    photo: typeof l.photo === "string" && l.photo ? l.photo.slice(0, 40) : null
  };
}
const isDefaultLook = l => { const d = presetLook(LOOKS[0]); return Object.keys(d).every(k => l[k] === d[k]); };
function lookTokens(l) {
  let bg = l.bg; for (let i = 0; i < 20 && lum(bg) < .8; i++) bg = mixHex(bg, "#FFFFFF", .2);  // the app stays light
  const a = l.accent, mute = darkenTo(mixHex("#8C8589", a, .12), ["#FFFFFF"], 3.5), [mr, mg, mb] = hexRgb(mute), [br, bgG, bb] = hexRgb(bg);
  return {
    "--rose": darkenTo(a, ["#FFFFFF"], 2.6), "--rose-ink": darkenTo(a, ["#FFFFFF", bg], 4.5), "--petal": mixHex(a, "#FFFFFF", .84),
    "--accent2": l.accent2, "--leaf": mixHex(l.accent2, "#FFFFFF", .62),
    "--bg": bg, "--sep": mixHex(mixHex(bg, "#000000", .06), a, .06), "--mute": mute, "--ink": mixHex("#1D1A1C", a, .05),
    "--bar": `rgba(${br},${bgG},${bb},.82)`, "--fill": `rgba(${mr},${mg},${mb},.12)`, "--round": FONT_CSS[l.font]
  };
}
const TOKEN_KEYS = Object.keys(lookTokens(cleanLook(null)));
function applyLook(raw) {
  const l = cleanLook(raw), root = document.documentElement.style;
  const t = raw && !isDefaultLook(l) ? lookTokens(l) : null;
  for (const k of TOKEN_KEYS) root.removeProperty(k);
  if (t) for (const [k, v] of Object.entries(t)) root.setProperty(k, v);
  document.documentElement.dataset.pat = l.pattern;
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = t ? t["--bg"] : LOOKS[0].bg;
}
// The header photo, shown on Home and on the guest page.
let photo = { at: null, src: null };
async function loadPhoto() {
  const at = cleanLook(S.event.look).photo;
  if (!at) { photo = { at: null, src: null }; return; }
  if (at === photo.at) return;
  const { data, error } = await db.from("look_photos").select("photo").maybeSingle();
  if (!error) photo = { at, src: data && PHOTO.test(data.photo || "") ? data.photo : null };
}
const banner = src => src && PHOTO.test(src) ? `<div class="banner"><img src="${src}" alt=""></div>` : "";

// Pull a handful of distinct, colorful colors out of an image drawn on a small canvas.
function photoColors(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data, bins = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 510, sat = mx ? (mx - mn) / mx : 0;
    if (l > .93 || l < .12) continue;
    const k = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5), e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0, score: 0 };
    e.n++; e.r += r; e.g += g; e.b += b; e.score += .25 + sat; bins.set(k, e);
  }
  const out = [];
  for (const e of [...bins.values()].sort((x, y) => y.score - x.score)) {
    const c = [e.r / e.n, e.g / e.n, e.b / e.n];
    if (out.every(o => Math.hypot(...o.map((v, i) => v - c[i])) > 60)) out.push(c);
    if (out.length === 6) break;
  }
  const hex = out.map(rgbHex), vivid = c => { const [r, g, b] = hexRgb(c), mx = Math.max(r, g, b); return mx ? (mx - Math.min(r, g, b)) / mx : 0; };
  return hex.sort((a, b) => (vivid(b) > .25) - (vivid(a) > .25));  // colorful ones first, keeping popularity order within each
}
// Open a picked image file, hand it to fn, then let the file go.
async function withImage(file, fn) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    return fn(img);
  } finally { URL.revokeObjectURL(url); }
}
const drawAt = (img, w) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.min(w, img.naturalWidth)); c.height = Math.max(1, Math.round(img.naturalHeight * c.width / img.naturalWidth)); const x = c.getContext("2d"); x.drawImage(img, 0, 0, c.width, c.height); return [c, x]; };
// The first [width, quality] step whose JPEG fits in max characters, or null.
function jpegUnder(img, steps, max) {
  for (const [w, q] of steps) { const src = drawAt(img, w)[0].toDataURL("image/jpeg", q); if (src.length <= max && PHOTO.test(src)) return src; }
  return null;
}
function readPhoto(file) {
  return withImage(file, img => {
    const [sc, sx] = drawAt(img, 64);
    return { src: jpegUnder(img, [[1000, .74], [800, .68], [600, .6], [420, .55]], 280000), colors: photoColors(sx, sc.width, sc.height) };
  });
}

let styleDraft = null;
function styleSheet() {
  const saved = cleanLook(S.event.look);
  styleDraft = { ...saved, photoSrc: photo.src, photoNew: false, colors: [] };
  openSheet("Colors and style",
    `<p class="lede" style="margin:4px 4px 14px">Change how this party's planner and RSVP page look for everyone. It doesn't change anything else.</p>` + styleFields() +
    `<div class="options"><button type="button" class="btn plain" data-act="stylereset">Go back to the original look</button></div>`,
    { onDone: styleSave });
  styleShow();
}
// A look's tokens as inline CSS, so a card can show a look other than the one the page is in.
const lookVars = l => Object.entries(lookTokens(l)).map(([k, v]) => `${k}:${v}`).join(";");
// The decoration on the invitation cards: a patterned band with a scalloped edge, or confetti. "live" bands follow
// the page's own look (the data-pat attribute on <html>); others carry their own pattern.
const band = pat => `<span class="band${pat ? "" : " live"}"${pat ? ` data-pat="${pat}"` : ""} aria-hidden="true"></span>`;
const styleFields = () =>
    `<section class="group"><h2>Pick a look</h2><div class="lookgrid">${LOOKS.map(p => `<button type="button" class="lookcard deco" data-pat="${p.p}" data-act="stylepick" data-v="${p.k}" aria-pressed="false" style="${lookVars(presetLook(p))}">${band(p.p)}<span class="lkname">${p.n}</span><span class="lkfoot"><span class="lkpill">RSVP</span><span class="lkdots"><i style="background:${p.a}"></i><i style="background:${p.a2}"></i></span></span></button>`).join("")}</div></section>` +
    `<section class="group"><h2>Make it your own</h2><div class="cells">
      <div class="field"><label for="f-accent">Main color</label><input type="color" id="f-accent" name="accent" class="colorpick"></div>
      <div class="field"><label for="f-accent2">Second color</label><input type="color" id="f-accent2" name="accent2" class="colorpick"></div>
      <div class="field"><label for="f-bg">Background</label><input type="color" id="f-bg" name="bg" class="colorpick"></div></div>
      <p class="foot">Light backgrounds work best. Very dark ones are lightened so everything stays easy to read.</p></section>` +
    `<section class="group"><h2>Pattern</h2><div class="patgrid" role="group" aria-label="Pattern">${PATTERNS.map(([k, n]) => `<button type="button" class="patpick" data-act="stylepat" data-v="${k}" aria-pressed="false"><span class="patsw deco" data-pat="${k}">${band(k)}</span><span>${n}</span></button>`).join("")}</div></section>` +
    `<section class="group"><h2>Headings</h2><div class="seg" role="group" aria-label="Heading style">${FONTS.map(([k, n]) => `<button type="button" data-act="stylefont" data-v="${k}" aria-pressed="false" style="font-family:${esc(FONT_CSS[k])}">${n}</button>`).join("")}</div></section>` +
    `<section class="group"><h2>From a photo</h2><div class="cells" id="stylephoto"></div><p class="foot">Pick a photo of the invitation, the decorations or anything in the party's colors, and the app takes its colors from it.</p></section>`;
async function styleSave() {
  const d = styleDraft, was = cleanLook(S.event.look);
  const next = { preset: d.preset, accent: d.accent, accent2: d.accent2, bg: d.bg, font: d.font, pattern: d.pattern, photo: was.photo }, said = [];
  if (d.photoNew && d.photoSrc) {
    const { error } = await db.from("look_photos").upsert({ event_id: S.event.id, photo: d.photoSrc });
    if (error) { toast(FAIL); return false; }
    next.photo = new Date().toISOString(); photo = { at: next.photo, src: d.photoSrc }; said.push(was.photo ? "changed the header photo" : "added a header photo");
  } else if (!d.photoSrc && was.photo) {
    const { error } = await db.from("look_photos").delete().eq("event_id", S.event.id);
    if (error) { toast(FAIL); return false; }
    next.photo = null; photo = { at: null, src: null }; said.push("removed the header photo");
  }
  const colorsChanged = ["accent", "accent2", "bg", "preset"].some(k => next[k] !== was[k]);
  if (colorsChanged) said.unshift(next.preset ? `changed the colors to ${lookName(next)}` : "changed the party colors");
  if (next.pattern !== was.pattern && !(colorsChanged && next.preset)) said.push(`set the pattern to ${PATTERNS.find(x => x[0] === next.pattern)[1].toLowerCase()}`);
  if (next.font !== was.font) said.push(`set the headings to ${FONTS.find(f => f[0] === next.font)[1]}`);
  if (!said.length && S.event.look) return true;
  const ok = await updateEvent({ look: next });
  if (ok) log(said.join(" and ") || `changed the colors to ${lookName(next)}`);
  return ok;
}
function styleShow() {
  const d = styleDraft; if (!d) return;
  document.querySelectorAll("[data-act=stylepick]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === d.preset)));
  document.querySelectorAll("[data-act=stylefont]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === d.font)));
  document.querySelectorAll("[data-act=stylepat]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === d.pattern)));
  for (const k of ["accent", "accent2", "bg"]) { const el = $("#f-" + k); if (el && el.value.toUpperCase() !== d[k]) el.value = d[k].toLowerCase(); }
  const box = $("#stylephoto");
  if (box) box.innerHTML = (d.photoSrc ? `<div class="cell photorow"><img src="${PHOTO.test(d.photoSrc) ? d.photoSrc : ""}" alt="Header photo"><span class="main"><span class="t">Shown at the top of Home and the RSVP page</span></span><button type="button" class="navbtn" data-act="stylephotodel">Remove</button></div>` : "") +
    (d.colors.length ? `<div class="cell"><span class="main"><span class="s" style="margin-bottom:6px">Colors in your photo. Tap one to use it.</span><span class="photocolors">${d.colors.map(c => `<button type="button" data-act="stylecolor" data-v="${c}" aria-pressed="${c === d.accent}" aria-label="Use ${c}" style="background:${c}"></button>`).join("")}</span></span></div>` : "") +
    `<label class="cell tap pickphoto"><span class="main"><span class="t" style="color:var(--rose-ink)">${d.photoSrc ? "Choose a different photo" : "Choose a photo"}</span></span>${chev}<input type="file" id="f-photo" accept="image/*" hidden></label>`;
  applyLook(d);
}
function styleSet(patch) { if (!styleDraft) return; Object.assign(styleDraft, patch); styleShow(); }
async function stylePhoto(file) {
  if (!file || !/^image\//.test(file.type || "")) { toast("Choose a photo"); return; }
  let got = null; try { got = await readPhoto(file); } catch {}
  if (!got || !got.src) { toast("Couldn't read that photo. Try another one."); return; }
  const [c, c2] = got.colors;
  styleSet({ photoSrc: got.src, photoNew: true, colors: got.colors, ...(c ? { accent: c, accent2: c2 || mixHex(c, "#FFFFFF", .6), bg: mixHex(c, "#FFFFFF", .91), preset: null } : {}) });
}

/* ---------- Sheets ---------- */
let sheetSubmit = null;
function openSheet(title, body, { onDone, doneLabel = "Done", del } = {}) {
  const sh = $("#sheet");
  sh.innerHTML = `<div class="grab"></div><form id="sheetForm" novalidate><header><button type="button" class="navbtn" data-act="close">Cancel</button><h2 id="sheetTitle">${esc(title)}</h2>${onDone ? `<button class="navbtn done" type="submit">${doneLabel}</button>` : "<span></span>"}</header>${body}${del ? `<button type="button" class="btn danger" data-act="sheetdel" style="margin-top:8px">${esc(del.label)}</button>` : ""}</form>`;
  sh.hidden = false; $("#scrim").hidden = false; document.body.style.overflow = "hidden";
  sheetSubmit = onDone || null; sheetDel = del?.run || null; sheetDelKey = del?.key || null;
  $("#sheetForm").onsubmit = async ev => { ev.preventDefault(); if (!sheetSubmit) return; clampForm(ev.target); const fd = new FormData(ev.target); const ok = await sheetSubmit(fd); if (ok !== false) closeSheet(); };
  const first = sh.querySelector("input:not([type=hidden]),select,textarea"); if (first && matchMedia("(hover:hover)").matches) first.focus();
}
let sheetDel = null, sheetDelKey = null;
function closeSheet() {
  $("#sheet").hidden = true; $("#scrim").hidden = true; document.body.style.overflow = ""; sheetSubmit = sheetDel = sheetDelKey = null;
  if (styleDraft) { styleDraft = null; if (S.event) applyLook(S.event.look); }  // Cancel undoes the preview
}
$("#scrim").addEventListener("click", closeSheet);

// Longest text each field may hold, by field name. The database has a check with the same limit on each column.
const LIMITS = { name: 120, kind: 60, honoree: 120, title: 120, category: 60, newcat: 60, assignee: 60, timing: 60, store: 120, link: 2000, url: 2000,
  first_name: 60, last_name: 60, notes: 1000, description: 2000, section: 60, servings: 60, helper: 60, person: 60, item: 120, caption: 120,
  tags: 300, newhelper: 60, othername: 60, me: 60, venue: 200, venue_address: 300 };
const lim = (name, attrs) => LIMITS[name] && !/maxlength=/.test(attrs) ? ` maxlength="${LIMITS[name]}"` : "";
const fld = (label, name, val, attrs = "") => `<div class="field"><label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" value="${esc(val ?? "")}" ${attrs}${lim(name, attrs)}></div>`;
const sel = (label, name, val, opts) => `<div class="field"><label for="f-${name}">${label}</label><select id="f-${name}" name="${name}">${opts.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(val ?? "") ? " selected" : ""}>${esc(t)}</option>`; }).join("")}</select></div>`;
const area = (label, name, val, ph = "") => `<div class="field stack"><label for="f-${name}">${label}</label><textarea id="f-${name}" name="${name}" placeholder="${esc(ph)}"${lim(name, "")}>${esc(val ?? "")}</textarea></div>`;
const box = inner => `<section class="group"><div class="cells">${inner}</div></section>`;
const helperOpts = () => [["", "Unclaimed"]].concat(S.helpers.map(h => [h.name, h.name]));
const clean = v => { v = (v ?? "").toString().trim(); return v === "" ? null : v; };
// Cut text to n characters (whole emoji, as the database counts them).
const clip = (v, n) => v == null ? v : [...String(v)].slice(0, n).join("");
// maxlength stops typing, but pasted or scripted values can still run long, so cut every field to its limit before saving.
const clampForm = f => f.querySelectorAll("input[maxlength], textarea[maxlength]").forEach(el => { const n = +el.getAttribute("maxlength"); if (n > 0 && [...el.value].length > n) el.value = clip(el.value, n); });

/* ---------- Data writes ---------- */
// toast(text) or toast(text, { label, run }) for a short-lived action like Undo
function toast(t, action) {
  const e = $("#toast"); e.textContent = t; toastAction = action || null;
  if (action) {
    const span = document.createElement("span"), b = document.createElement("button");
    span.textContent = t; b.type = "button"; b.dataset.act = "toastact"; b.textContent = action.label;
    e.replaceChildren(span, b);
  }
  e.classList.toggle("act", !!action); e.classList.add("on");
  clearTimeout(toast.h); toast.h = setTimeout(() => { e.classList.remove("on", "act"); toastAction = null; }, action ? 5000 : 2200);
}
let toastAction = null;
const FAIL = "Couldn't save. Check your connection and try again.";

async function update(key, id, patch) {
  const row = S[key].find(r => r.id === id); if (!row) return false;
  const before = Object.fromEntries(Object.keys(patch).map(k => [k, row[k]])); Object.assign(row, patch); render();
  const { error } = await db.from(TABLES[key]).update(patch).eq("id", id);
  if (error) { Object.assign(row, before); render(); toast(FAIL); return false; }  // put back exactly the fields this save changed
  return true;
}
async function insert(key, row) {
  const sort = S[key].reduce((m, r) => Math.max(m, r.sort ?? 0), 0) + 1;
  const payload = { ...row, event_id: S.event.id }; if (key !== "exp") payload.sort = sort;
  const { data, error } = await db.from(TABLES[key]).insert(payload).select().single();
  if (error) { toast(FAIL); return false; }
  if (key === "designs") ui.ideas = "designs"; if (key === "insp") ui.ideas = "pins";  // show what was just added
  S[key].push(data); render();
  if (key === "items") log(`added ${data.title}`);
  if (key === "exp") log(`logged ${money(data.cost_cents)} for ${data.item}`);
  if (key === "guests") log(`added ${data.first_name} to the guest list`);
  if (key === "acts") log(`added the activity ${data.title}`);
  if (key === "menu") log(`added ${data.name} to the menu`);
  if (key === "designs") log(`added the design ${data.title}`);
  return true;
}
async function remove(key, id) {
  const idx = S[key].findIndex(r => r.id === id); if (idx < 0) return;
  const [row] = S[key].splice(idx, 1); render();
  const { error } = await db.from(TABLES[key]).delete().eq("id", id);
  if (error) { S[key].splice(idx, 0, row); render(); toast("Couldn't delete. Try again."); return false; }
  const label = rowLabel(row);
  if (label) log(key === "guests" ? `removed ${label} from the guest list` : key === "designs" ? `removed the design ${label}` : `deleted ${label}`);
  return row;
}
const rowLabel = row => row.title || row.name || row.item || row.caption || [row.first_name, row.last_name].filter(Boolean).join(" ");
// Undo a delete: put the same row back, with its own id, where it was.
async function restore(key, row) {
  const { data, error } = await db.from(TABLES[key]).insert(row).select().single();
  if (error) { toast("Couldn't bring it back. Try again."); return; }
  S[key].push(data);
  if (S[key].every(r => r.sort != null)) S[key].sort((a, b) => a.sort - b.sort);
  render();
  const label = rowLabel(data);
  toast(label ? `Brought back ${label}` : "Brought it back");
  log(label ? `brought back ${label}` : "brought back a deleted row");
}
async function updateEvent(patch) {
  const before = { ...S.event }; Object.assign(S.event, patch); render();
  const { error } = await db.from("events").update(patch).eq("id", S.event.id);
  if (error) { S.event = before; render(); toast(FAIL); return false; }
  return true;
}

/* ---------- Sheet builders ---------- */
const LIST_NAMES = [["buy", "To buy"], ["do", "To do"], ["bring", "To bring"]];
function sectionOptions(list, current) {
  const mine = [...new Set(S.items.filter(x => x.list === list && x.category).map(x => x.category))];
  const others = [...new Set(S.items.filter(x => x.list !== list && x.category && !mine.includes(x.category)).map(x => x.category))];
  if (current && !mine.includes(current) && !others.includes(current)) mine.unshift(current);
  const opt = (v, t, sel) => `<option value="${esc(v)}"${sel ? " selected" : ""}>${esc(t)}</option>`;
  return opt("", "No section", !current) + mine.map(c => opt(c, c, c === current)).join("") +
    (others.length ? `<optgroup label="From other lists">${others.map(c => opt(c, c, c === current)).join("")}</optgroup>` : "") + opt("__new", "New section…", false);
}
function monthOptions() {
  const D = evDate(), t = today(), out = [];
  // months from now until the party (or the next 6 months if there is no upcoming party date)
  const end = D && D >= t ? new Date(D.getFullYear(), D.getMonth(), 1) : new Date(t.getFullYear(), t.getMonth() + 5, 1);
  for (let m = new Date(t.getFullYear(), t.getMonth(), 1); m <= end && out.length < 36; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
    const mon = m.toLocaleDateString("en-US", { month: "short" });
    ["Early", "Mid", "Late"].forEach(p => { const label = `${p} ${mon}`, d = dueOf(label); if (!d || d >= t) out.push(label); });
  }
  return out;
}
const WHEN_CHIPS = () => (evDate() ? ["Month before", "2 weeks before", "Week before", "Night before", "Morning of", "Day of"] : []);
function whenMode(i) {
  const t = i.timing || "";
  return i.due_date ? "__date" : t;
}
function whenField(i) {
  const chips = WHEN_CHIPS(), months = monthOptions(), t = i.timing || "", mode = whenMode(i);
  const opt = (v, label) => `<option value="${esc(v)}"${v === mode ? " selected" : ""}>${esc(label)}</option>`;
  const custom = t && !i.due_date && !chips.includes(t) && !months.includes(t);
  return `<div class="field"><label for="f-when">When</label><select id="f-when" name="timing">${opt("", "No date")}${custom ? opt(t, t) : ""}
      ${chips.length ? `<optgroup label="Around the party">${chips.map(c => opt(c, c)).join("")}</optgroup>` : ""}
      <optgroup label="Pick">${opt("__date", "On a date…")}</optgroup>
      ${months.length ? `<optgroup label="Sometime in">${months.map(m => opt(m, m)).join("")}</optgroup>` : ""}</select></div>
    <div class="field dt" id="whendate"${mode === "__date" ? "" : " hidden"}><label for="f-due_date">Date</label><input type="date" name="due_date" id="f-due_date" value="${esc(i.due_date || "")}"></div>
    <div class="field dt" id="whentime"${mode === "__date" ? "" : " hidden"}><label for="f-due_time">Time</label><input type="time" name="due_time" id="f-due_time" value="${esc(i.due_time ? i.due_time.slice(0, 5) : "")}"></div>`;
}
function whenHint(i) {
  const d = i.due_date ? localDate(i.due_date) : dueOf(i.timing);
  if (!i.due_date && !i.timing) return "";
  if (!d) return evDate() ? "" : "Set the party date to turn this into a real date.";
  return `Due ${d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}`;
}
function setWhen(mode) {
  const w = $("#f-when"); if (!w) return;
  if (mode != null) w.value = mode;
  const isDate = w.value === "__date";
  $("#whendate").hidden = !isDate; $("#whentime").hidden = !isDate;
  if (isDate) { if (!$("#f-due_date").value) $("#f-due_date").value = isoLocal(evDate() && evDate() > today() ? new Date(Math.max(today(), evDate() - 7 * MS)) : today()); }
  else { $("#f-due_date").value = ""; $("#f-due_time").value = ""; }
  updateWhenHint();
}
const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function updateWhenHint() {
  const w = $("#f-when"), h = $("#whenhint"); if (!w || !h) return;
  const isDate = w.value === "__date";
  h.textContent = whenHint({ timing: isDate ? "" : w.value, due_date: isDate ? $("#f-due_date").value || null : null });
}
function itemSheet(i) {
  const isNew = !i; i = i || { list: ui.list, category: "", title: "", assignee: ui.who === "mine" ? me : "", timing: "", due_date: null, due_time: null, store: "", link: "", cost_cents: null };
  openSheet(isNew ? "New item" : "Item",
    box(fld("Item", "title", i.title, 'required placeholder="What needs doing?"')) +
    box(sel("List", "list", i.list, LIST_NAMES) +
      `<div class="field"><label for="f-category">Section</label><select id="f-category" name="category">${sectionOptions(i.list, i.category)}</select></div>
       <div class="field" id="newcatrow" hidden><label for="f-newcat">New section</label><input id="f-newcat" name="newcat" placeholder="Like Decorations" autocomplete="off" maxlength="${LIMITS.newcat}"></div>` +
      sel("Who", "assignee", i.assignee || "", helperOpts())) +
    `<section class="group"><div class="cells">${whenField(i)}</div><p class="foot" id="whenhint">${esc(whenHint(i))}</p></section>` +
    `<section class="group" id="extras"${(i.store || i.link || i.cost_cents != null) ? "" : " hidden"}><div class="cells">${fld("Store", "store", i.store, 'placeholder="Optional"') + fld("Link", "link", i.link, 'inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste a link to the item"') + fld("Cost", "cost", i.cost_cents != null ? (i.cost_cents / 100).toFixed(2) : "", 'inputmode="decimal" placeholder="$0"')}</div></section>` +
    ((i.store || i.link || i.cost_cents != null) ? "" : `<button type="button" class="morelink" data-act="showextras">Add a store, link or cost</button>`) +
    (safeLink(i.link) ? `<div class="options"><a class="btn plain" href="${esc(i.link)}" target="_blank" rel="noopener">Open ${esc(siteOf(i.link) || "link")}</a></div>` : ""),
    {
      onDone: async fd => {
        const title = clean(fd.get("title")); if (!title) { toast("Give the item a name."); return false; }
        const link = tidyLink(fd.get("link"));
        if (link && !/^https:\/\/[^\s/"'<>]+\.[^\s"'<>]+$/i.test(link)) { toast("That doesn't look like a web link. Paste the whole address."); return false; }
        const cost = toCents(fd.get("cost")); if (clean(fd.get("cost")) && cost == null) { toast("Use a cost like 12.50, under $1M"); return false; }
        let category = fd.get("category");
        if (category === "__new") { category = clean(fd.get("newcat")); if (!category) { toast("Name the new section."); return false; } }
        const isDate = fd.get("timing") === "__date";
        const due_date = isDate ? clean(fd.get("due_date")) : null;
        if (isDate && !due_date) { toast("Pick a date, or choose No date."); return false; }
        const row = { title, list: fd.get("list"), category: clean(category), assignee: clean(fd.get("assignee")), timing: isDate ? null : clean(fd.get("timing")), due_date, due_time: due_date ? clean(fd.get("due_time")) : null, store: clean(fd.get("store")), link, cost_cents: cost };
        if (isNew) return insert("items", row);
        const ok = await update("items", i.id, row); if (ok) log(`edited ${row.title}`); return ok;
      },
      doneLabel: isNew ? "Add" : "Done",
      del: isNew ? null : { label: "Delete item", key: "items", run: () => remove("items", i.id) }
    });
}
function guestSheet(g) {
  const isNew = !g; g = g || { first_name: "", last_name: "", likely: "", rsvp: "", notes: "" };
  openSheet(isNew ? "New guest" : `${g.first_name} ${g.last_name || ""}`.trim(),
    (isNew ? "" : `<div class="options">${[["Yes", "Coming"], ["No", "Can't come"], ["", "No reply yet"]].map(o => `<button type="button" class="btn ${String(g.rsvp || "") === o[0] ? "" : "plain"}" data-act="setrsvp" data-id="${g.id}" data-v="${o[0]}">${o[1]}</button>`).join("")}</div>`) +
    box(fld("First name", "first_name", g.first_name, 'required autocomplete="off"') + fld("Last name", "last_name", g.last_name, 'autocomplete="off" placeholder="Optional"') + sel("Likely to come", "likely", g.likely || "", [["", "Not sure"]].concat(Object.entries(LIKELY))) + (isNew ? sel("RSVP", "rsvp", "", [["", "No reply yet"], ["Yes", "Coming"], ["No", "Can't come"]]) : "")) +
    box(area("Notes", "notes", g.notes, "Plus-one, dietary needs…")) +
    (g.guest_note ? `<section class="group"><h2>Note from ${esc(g.first_name)}</h2><div class="cells"><p class="gnotebox">${esc(g.guest_note)}</p></div><p class="foot">Sent with their RSVP from the guest link.</p></section>` : ""),
    {
      onDone: async fd => {
        const first = clean(fd.get("first_name")); if (!first) { toast("Add a first name."); return false; }
        const row = { first_name: first, last_name: clean(fd.get("last_name")), likely: clean(fd.get("likely")), notes: clean(fd.get("notes")) };
        if (isNew) row.rsvp = clean(fd.get("rsvp"));
        return isNew ? insert("guests", row) : update("guests", g.id, row);
      },
      doneLabel: isNew ? "Add" : "Done",
      del: isNew ? null : { label: "Remove guest", key: "guests", run: () => remove("guests", g.id) }
    });
}
function menuSheet(m) {
  const isNew = !m; m = m || { section: "", name: "", qty: "", servings: "", price_cents: null, notes: "" };
  const secs = [...new Set(S.menu.map(x => x.section))];
  openSheet(isNew ? "New menu item" : "Menu item",
    box(fld("Item", "name", m.name, "required") + fld("Section", "section", m.section, 'list="secs" placeholder="Drinks"') + `<datalist id="secs">${secs.map(c => `<option value="${esc(c)}">`).join("")}</datalist>`) +
    box(fld("Quantity", "qty", m.qty ?? "", 'inputmode="decimal"') + fld("Serves", "servings", m.servings, 'placeholder="Optional"') + fld("Price", "price", m.price_cents != null ? (m.price_cents / 100).toFixed(2) : "", 'inputmode="decimal" placeholder="Optional"')) +
    box(area("Notes", "notes", m.notes)),
    {
      onDone: async fd => {
        const name = clean(fd.get("name")); if (!name) { toast("Give it a name."); return false; }
        const q = parseFloat(fd.get("qty"));
        if (clean(fd.get("price")) && toCents(fd.get("price")) == null) { toast("Use a price like 74, under $1M"); return false; }
        const row = { name, section: clean(fd.get("section")) || "Food", qty: isFinite(q) && q >= 0 && q <= 100000 ? q : null, servings: clean(fd.get("servings")), price_cents: toCents(fd.get("price")), notes: clean(fd.get("notes")) };
        return isNew ? insert("menu", row) : update("menu", m.id, row);
      },
      doneLabel: isNew ? "Add" : "Done",
      del: isNew ? null : { label: "Delete", key: "menu", run: () => remove("menu", m.id) }
    });
}
function actSheet(a) {
  const isNew = !a; a = a || { title: "", description: "", timing: "", helper: "", needs_helper: false, tags: [] };
  const labels = PHASES().map(p => p.label), t = a.timing || "";
  const whenOpts = [["", "No time set"]].concat(t && !labels.includes(t) ? [[t, t]] : [], labels.map(l => [l, l]));
  openSheet(isNew ? "New activity" : "Activity",
    box(fld("Name", "title", a.title, 'required placeholder="Pass the Prize"') + sel("When", "timing", t, whenOpts)) +
    box(area("Description", "description", a.description, "What happens, and what to set up")) +
    `<section class="group"><div class="cells">${fld("Tags", "tags", (a.tags || []).join(", "), 'placeholder="Ice breaker, All guests" autocomplete="off"')}</div><p class="foot">Separate tags with commas.</p></section>` +
    box(sel("Helper", "helper", a.helper || "", [["", "Nobody yet"]].concat(S.helpers.map(h => [h.name, h.name]))) + sel("Needs help", "needs_helper", a.needs_helper ? "1" : "", [["", "No"], ["1", "Yes"]])),
    {
      onDone: async fd => {
        const title = clean(fd.get("title")); if (!title) { toast("Give it a name."); return false; }
        const tags = [...new Set(String(fd.get("tags") || "").split(",").map(x => x.trim()).filter(Boolean))].slice(0, 6);
        const row = { title, timing: clean(fd.get("timing")), helper: clean(fd.get("helper")), needs_helper: fd.get("needs_helper") === "1", description: clean(fd.get("description")), tags };
        if (isNew) return insert("acts", row);
        const ok = await update("acts", a.id, row); if (ok) log(`edited ${row.title}`); return ok;
      },
      doneLabel: isNew ? "Add" : "Done",
      del: isNew ? null : { label: "Delete activity", key: "acts", run: () => remove("acts", a.id) }
    });
}
function expSheet(e) {
  const isNew = !e; e = e || { item: "", person: me || "", cost_cents: null };
  openSheet(isNew ? "Log an expense" : "Expense",
    box(fld("What", "item", e.item, 'required placeholder="Balloons"') + fld("Cost", "cost", e.cost_cents != null ? (e.cost_cents / 100).toFixed(2) : "", 'required inputmode="decimal" placeholder="$0"') + sel("Paid by", "person", e.person || "", [["", "Not set"]].concat(S.helpers.filter(h => h.name !== "Group").map(h => [h.name, h.name])))),
    {
      onDone: async fd => {
        const item = clean(fd.get("item")), c = toCents(fd.get("cost"));
        if (!item || c == null) { toast(item && clean(fd.get("cost")) ? "Use a cost like 12.50, under $1M" : "Add what it was and how much."); return false; }
        const row = { item, cost_cents: c, person: clean(fd.get("person")) };
        return isNew ? insert("exp", row) : update("exp", e.id, row);
      },
      doneLabel: isNew ? "Add" : "Done",
      del: isNew ? null : { label: "Delete expense", key: "exp", run: () => remove("exp", e.id) }
    });
}
async function resolvePin(url) {
  // pin.it short links (from the Pinterest app) are expanded so the board's pins can show here
  if (!/^https:\/\/pin\.it\//.test(url)) return url;
  try {
    const r = await fetch(CFG.supabaseUrl + "/functions/v1/places?expand=" + encodeURIComponent(url));
    const d = await r.json();
    return d.url && /^https:\/\/([a-z]+\.)?pinterest\./.test(d.url) ? d.url : url;
  } catch { return url; }
}
function inspSheet(x, prefill = "") {
  const isNew = !x; x = x || { url: prefill, caption: "" };
  openSheet(isNew ? "Add a Pinterest board" : "Board",
    (isNew ? `<p class="lede" style="margin:4px 4px 14px">In Pinterest, open the board, tap the share arrow, then <b>Copy link</b>. Paste it here.</p>` : "") +
    box(fld("Link", "url", x.url, 'required type="url" inputmode="url" placeholder="Paste the board link"') + fld("Title", "caption", x.caption, 'placeholder="Balloon arch ideas"')) +
    (isNew ? `<div class="options"><a class="btn plain" href="https://www.pinterest.com/" target="_blank" rel="noopener">Open Pinterest</a></div>` : `<p style="margin:-14px 16px 22px"><a href="${esc(x.url)}" target="_blank" rel="noopener">Open in Pinterest</a></p>`),
    {
      doneLabel: isNew ? "Add" : "Done",
      onDone: async fd => {
        let url = clean(fd.get("url"));
        if (url && !/^https?:\/\//.test(url) && /pin\.it|pinterest\./.test(url)) url = "https://" + url;
        if (url) url = url.replace(/^http:\/\//, "https://");
        if (!url || !/^https:\/\//.test(url)) { toast("Paste the board link from Pinterest"); return false; }
        url = await resolvePin(url);
        const row = { url, caption: clean(fd.get("caption")) };
        if (isNew) { const ok = await insert("insp", row); if (ok) log(`added the board ${row.caption || "from Pinterest"}`); return ok; }
        return update("insp", x.id, row);
      },
      del: isNew ? null : { label: "Remove board", key: "insp", run: () => remove("insp", x.id) }
    });
}
function designSheet(d) {
  const isNew = !d, was = d ? { title: d.title, url: d.url } : { title: "", url: "" };
  openSheet(isNew ? "Add a Canva design" : "Design",
    (isNew ? `<p class="lede" style="margin:4px 4px 14px">In Canva, tap <b>Share → See all → Embed → Embed</b>, then copy the <b>Smart embed link</b> and paste it here.</p>` : "") +
    `<section class="group"><div class="cells">${fld("Name", "title", was.title, 'required maxlength="80" placeholder="Invitation" autocomplete="off"') + fld("Canva link", "url", was.url, 'required inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste the Smart embed link"')}</div><p class="foot">A Smart embed link, a public view link, a canva.link short link or the embed code all work.</p></section>` +
    `<div class="options"><button type="button" class="btn plain" data-act="designhelp">How to get the link</button>${isNew ? "" : `<a class="btn plain" href="${esc(canvaView(was.url))}" target="_blank" rel="noopener">Open in Canva</a>`}</div>`,
    {
      doneLabel: isNew ? "Add" : "Done",
      onDone: async fd => {
        const title = clean(String(fd.get("title") || "").slice(0, 80)); if (!title) { toast("Give the design a name."); return false; }
        const raw = String(fd.get("url") || "").trim();
        let url = was.url;
        if (isNew || raw !== was.url) { const r = await canvaEmbed(raw); if (r.error) { toast(r.error); return false; } url = r.url; }
        if (isNew) return insert("designs", { title, url });
        if (title === was.title && url === was.url) return true;
        const ok = await update("designs", d.id, { title, url });
        if (ok) {
          if (title !== was.title) log(`renamed the design ${was.title} to ${title}`);
          if (url !== was.url) log(`replaced the Canva link for ${title}`);
        }
        return ok;
      },
      del: isNew ? null : { label: "Remove design", key: "designs", run: () => remove("designs", d.id) }
    });
}
function designHelpSheet() {
  openSheet("Canva designs",
    `<section class="pinhelp"><ol class="pinsteps">
      <li><b>Make the design public.</b> In Canva, open it and tap Share → See all → Embed → Embed. Canva warns that this makes the design public. That's expected, and it won't show here otherwise.</li>
      <li><b>Copy the Smart embed link</b> and paste it in Add a Canva design.</li>
    </ol></section>
    <section class="group"><ul class="cells">
      <li class="cell"><span class="main"><span class="t">Anyone with the link can view it</span><span class="s"><span>So don't put private details, like a home address or phone number, in the design.</span></span></span></li>
      <li class="cell"><span class="main"><span class="t">Changes show up on their own</span><span class="s"><span>Edits you make in Canva appear here automatically, with no new link needed. Only paste a new link if you made a brand-new design, or if you deleted the embed link in Canva. Share → Embed → Delete embed link stops it showing anywhere, here included.</span></span></span></li>
      <li class="cell"><span class="main"><span class="t">Blank or “unavailable”?</span><span class="s"><span>The embed was turned off, or the design was never made public. Make the embed again in Canva, then tap Edit on the design here and replace the link.</span></span></span></li>
    </ul></section>
    <div class="pinbtns"><a class="btn plain" href="https://www.canva.com/" target="_blank" rel="noopener">Open Canva</a><button type="button" class="btn" data-act="adddesign">Add a Canva design</button></div>`, {});
}
function addIdeaSheet() {
  openSheet("Add to Ideas",
    `<section class="group"><ul class="cells">
      <li>${photoPick("cell tap", `<span class="main"><span class="t">Photos</span><span class="s"><span>From your phone or computer. Pick as many as you like</span></span></span>${chev}`)}</li>
      <li><button type="button" class="cell tap" data-act="adddesign"><span class="main"><span class="t">A Canva design</span><span class="s"><span>An invitation, sign or menu, shown view only</span></span></span>${chev}</button></li>
      <li><button type="button" class="cell tap" data-act="addinsp"><span class="main"><span class="t">A Pinterest board</span><span class="s"><span>Its pins show here as a feed</span></span></span>${chev}</button></li>
    </ul></section>`, {});
}
const DRESS = ["Casual", "Dressy casual", "Garden party", "Cocktail", "Sundress and florals", "Wear pink", "Wear neutrals"];
/* Field groups shared by the edit sheets and the new-party steps, so both always match. */
const KINDS = () => [...new Set((templates || []).map(t => t.kind).concat(["Baby shower", "Birthday", "Bridal shower", "Engagement party", "Bachelorette", "Holiday party", "Dinner party"]))];
const nameFields = (e, ph = "Ava's 1st birthday") => box(fld("Name", "name", e.name, `required maxlength="120" placeholder="${esc(ph)}"`) + fld("Type", "kind", e.kind, 'placeholder="Birthday" list="kinds" maxlength="60" autocomplete="off"') + `<datalist id="kinds">${KINDS().map(k => `<option value="${esc(k)}">`).join("")}</datalist>` + fld("For", "honoree", e.honoree, 'placeholder="Optional" maxlength="120"'));
const whenFields = (e, extra = "") => box(fld("Date", "event_date", e.event_date, 'type="date"') + fld("Start time", "start_time", e.start_time ? e.start_time.slice(0, 5) : "", 'type="time"') + fld("End time", "end_time", e.end_time ? e.end_time.slice(0, 5) : "", 'type="time"') + extra);
const themeFields = e =>
  `<section class="group"><div class="cells">${fld("Theme", "theme", e.theme, 'placeholder="Farmers market" maxlength="120" autocomplete="off"')}</div><p class="foot">The look, colors or idea for the party. Optional.</p></section>` +
  `<section class="group"><div class="cells">${fld("Dress code", "dress_code", e.dress_code, 'placeholder="Optional" maxlength="120" list="dresslist" autocomplete="off"')}<datalist id="dresslist">${DRESS.map(d => `<option value="${d}">`).join("")}</datalist></div></section>` +
  `<div class="chips wrap dresschips">${DRESS.map(d => `<button type="button" data-act="dresspick" data-v="${d}" aria-pressed="${e.dress_code === d}">${d}</button>`).join("")}</div>`;
function lookSheet() {
  const e = S.event;
  openSheet("Theme and dress code",
    themeFields(e) + `<button type="button" class="footlink" data-act="style">Change this app's colors to match</button>`,
    {
      onDone: async fd => {
        const theme = clean(String(fd.get("theme") || "").slice(0, 120)), dress_code = clean(String(fd.get("dress_code") || "").slice(0, 120));
        if (theme === (e.theme || null) && dress_code === (e.dress_code || null)) return true;
        const was = { theme: e.theme, dress: e.dress_code };
        const ok = await updateEvent({ theme, dress_code });
        if (ok) {
          if (theme !== (was.theme || null)) log(theme ? `set the theme to ${theme}` : "removed the theme");
          if (dress_code !== (was.dress || null)) log(dress_code ? `set the dress code to ${dress_code}` : "removed the dress code");
        }
        return ok;
      }
    });
}
function detailsSheet() {
  const e = S.event;
  openSheet("Event details",
    nameFields(e) +
    whenFields(e, `<button type="button" class="field" data-act="venue" style="width:100%"><label style="text-align:left">Venue</label><span style="flex:1;text-align:right;color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(e.venue || "Not set yet")}</span>${chev}</button>`) +
    box(`<button type="button" class="field" data-act="look" style="width:100%"><label style="text-align:left">Theme and dress</label><span style="flex:1;text-align:right;color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc([e.theme, e.dress_code].filter(Boolean).join(", ") || "Not set yet")}</span>${chev}</button>`) +
    box(fld("Budget", "budget", e.budget_cents != null ? (e.budget_cents / 100).toFixed(0) : "", 'inputmode="decimal" placeholder="Optional"')),
    {
      onDone: async fd => {
        const name = clean(fd.get("name")); if (!name) { toast("The party needs a name."); return false; }
        if (clean(fd.get("budget")) && toCents(fd.get("budget")) == null) { toast("Use a budget like 500, under $1M"); return false; }
        const ok = await updateEvent({ name, kind: clean(fd.get("kind")) || "Party", honoree: clean(fd.get("honoree")), event_date: clean(fd.get("event_date")), start_time: clean(fd.get("start_time")), end_time: clean(fd.get("end_time")), budget_cents: toCents(fd.get("budget")) });
        if (ok) log("updated the party details");
        return ok;
      }
    });
}
function shareSheet(isNew) {
  const link = location.origin + "/?k=" + encodeURIComponent(S.event.code);
  openSheet(isNew ? "Your party is ready" : "Share this party",
    `<div class="codebox"><span>Party code</span><b>${esc(S.event.code)}</b></div>` +
    `<p class="lede" style="margin:4px 4px 14px">${isNew ? "Send the link to the people helping you plan. Anyone with it can see and edit the party." : "Anyone with the link or code can see and edit this party. Send it to the people helping plan."}</p>` +
    box(`<div class="field stack"><label for="f-link">Link</label><input id="f-link" value="${esc(link)}" readonly></div>`) +
    `<div class="options"><button type="button" class="btn" data-act="copylink">Copy link</button>${navigator.share ? `<button type="button" class="btn plain" data-act="sharelink">Share…</button>` : ""}</div>` +
    `<section class="group"><h2>Helpers</h2><ul class="cells">${S.helpers.map(h => `<li class="cell"><span class="main"><span class="t">${esc(h.name)}</span>${h.is_owner ? '<span class="s">Owner</span>' : ""}</span>${h.is_owner ? "" : `<button type="button" class="navbtn" data-act="delhelper" data-id="${h.id}" aria-label="Remove ${esc(h.name)}">Remove</button>`}</li>`).join("")}</ul></section>` +
    box(fld("Add helper", "newhelper", "", 'placeholder="Name" autocomplete="off"')),
    { doneLabel: "Add", onDone: async fd => { const n = clean(fd.get("newhelper")); if (!n) return true; await insert("helpers", { name: n }); shareSheet(); return false; } });
}
const guestLink = () => location.origin + "/?g=" + encodeURIComponent(S.event.guest_code || "");
function guestLinkSheet() {
  if (!S.event.guest_code) { toast("Refresh the page to get the guest link."); return; }
  openSheet("Guest RSVP link",
    `<div class="codebox"><span>Guest code</span><b>${esc(S.event.guest_code)}</b></div>` +
    `<p class="lede" style="margin:4px 4px 14px">Send this to guests, or put it on the invitation. Guests find their name, then say if they're coming. They see the date, place and dress code, never the guest list or the plan.</p>` +
    box(`<div class="field stack"><label for="f-link">Link</label><input id="f-link" value="${esc(guestLink())}" readonly></div>`) +
    `<div class="options"><button type="button" class="btn" data-act="copylink">Copy link</button>${navigator.share ? `<button type="button" class="btn plain" data-act="sharelink" data-v="guest">Share…</button>` : ""}<a class="btn plain" href="${esc(guestLink())}" target="_blank" rel="noopener">See what guests see</a></div>` +
    `<section class="group"><ul class="cells">
      <li class="cell"><span class="main"><span class="t">Only people on the list can answer</span><span class="s"><span>Add someone on the Guests page first, and they can RSVP right away.</span></span></span></li>
      <li class="cell"><span class="main"><span class="t">Every reply shows in Recent activity</span><span class="s"><span>With the guest's name and any note they leave.</span></span></span></li>
    </ul></section>`, {});
}
function whoSheet(first) {
  openSheet("Who's planning?",
    `<p class="lede" style="margin:4px 4px 14px">Pick your name so you can claim items and see your own list. This only saves on this device.</p>` +
    `<div class="options">${S.helpers.filter(h => h.name !== "Group").map(h => `<button type="button" class="btn ${me === h.name ? "" : "plain"}" data-act="pickme" data-v="${esc(h.name)}">${esc(h.name)}</button>`).join("")}</div>` +
    box(fld("Someone else", "othername", "", 'placeholder="Your name" autocomplete="given-name"')),
    { doneLabel: "Save", onDone: async fd => { const n = clean(fd.get("othername")); if (!n) return !first || !!me; if (!S.helpers.some(h => h.name.toLowerCase() === n.toLowerCase())) await insert("helpers", { name: n }); setMe(n); return true; } });
}
const partyCells = list => list.map(p => `<li><button type="button" class="cell tap" data-act="goparty" data-v="${esc(p.code)}"><span class="main"><span class="t">${esc(p.name)}</span><span class="s"><span>${esc(p.kind || "Party")}</span>${p.date ? `<span>${new Date(p.date + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>` : ""}<span>${esc(p.code)}</span></span></span>${S.event && S.event.code === p.code ? '<span class="v">Open</span>' : chev}</button></li>`).join("");
function partiesSheet() {
  const list = parties();
  openSheet("Your parties",
    `<section class="group"><ul class="cells">${list.length ? partyCells(list) : emptyCell("No parties yet", "Parties you open on this device show up here.")}</ul></section>` +
    box(fld("Party code", "code", "", 'placeholder="GROWN7" autocapitalize="characters" autocomplete="off" maxlength="40"')) +
    `<div class="options"><button type="button" class="btn plain" data-act="newparty">New party</button></div>`,
    { doneLabel: "Open", onDone: async fd => { const c = normKey(fd.get("code")); if (!c) { toast("Type a party code."); return false; } go(c); return true; } });
}
function setMe(n) { me = n; store.set("pp-me:" + S.event.id, n); store.set("pp-me-last", n); render(); toast(`Hi, ${n}`); }

/* ---------- Events ---------- */
const find = (key, id) => S[key].find(r => r.id === id);
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const id = b.dataset.id, v = b.dataset.v;
  switch (b.dataset.act) {
    case "close": closeSheet(); break;
    case "sheetdel": {
      const run = sheetDel, key = sheetDelKey; closeSheet(); if (!run) break;
      const row = await run(); if (!row) break;
      // a deleted row can come back for a few seconds (photos can't: their pictures are gone with them)
      if (key && typeof row === "object") toast(`Deleted ${clip(rowLabel(row), 40) || "it"}`, { label: "Undo", run: () => restore(key, row) }); else toast("Deleted");
      break;
    }
    case "tick": { const i = find("items", id); if (i && await update("items", id, { done: !i.done })) log(i.done ? `checked off ${i.title}` : `unchecked ${i.title}`); break; }
    case "claim": {
      if (!me) { whoSheet(true); break; }
      const i = find("items", id); const prev = i.assignee; i.assignee = me; render();
      const { data, error } = await db.rpc("claim_item", { item_id: id, who: me });
      if (error) { i.assignee = prev; render(); toast(FAIL); break; }
      if (!data) { const { data: fresh } = await db.from("items").select("*").eq("id", id).single(); if (fresh) Object.assign(i, fresh); render(); toast(fresh?.assignee ? `${fresh.assignee} already claimed it` : "Couldn't claim that"); break; }
      log(`claimed ${i.title}`);
      toast(`You've got ${i.title.toLowerCase()}`, { label: "Undo", run: async () => { if (i.assignee === me && await update("items", id, { assignee: null })) { toast(`Unclaimed ${i.title.toLowerCase()}`); log(`unclaimed ${i.title}`); } } });
      break;
    }
    case "toastact": {
      const a = toastAction; toastAction = null; clearTimeout(toast.h); $("#toast").classList.remove("on", "act");
      if (a) await a.run();
      break;
    }
    case "help": { if (!me) { whoSheet(true); break; } const a = find("acts", id); if (await update("acts", id, { helper: me })) { toast(`Thanks! You're helping with ${a.title}`); log(`is helping with ${a.title}`); } break; }
    case "item": itemSheet(find("items", id)); break;
    case "look": lookSheet(); break;
    case "style": styleSheet(); break;
    case "stylepick": { const p = LOOKS.find(x => x.k === v); if (p) styleSet(presetLook(p)); break; }
    case "stylepat": if (PATTERNS.some(x => x[0] === v)) styleSet({ pattern: v }); break;
    case "stylefont": if (FONT_CSS[v]) styleSet({ font: v }); break;
    case "stylecolor": if (HEX.test(v || "")) styleSet({ accent: v, bg: mixHex(v, "#FFFFFF", .91), preset: null }); break;
    case "stylephotodel": styleSet({ photoSrc: null, photoNew: false, colors: [] }); break;
    case "stylereset": styleSet({ ...presetLook(LOOKS[0]), photoSrc: null, photoNew: false, colors: [] }); break;
    case "dresspick": { const f = $("#f-dress_code"); if (f) { f.value = f.value === v ? "" : v; document.querySelectorAll(".dresschips button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.v === f.value))); } break; }
    case "showextras": { $("#extras").hidden = false; b.remove(); $("#f-store")?.focus(); break; }
    case "additem": itemSheet(null); break;
    case "list": ui.list = v; render(); break;
    case "who": ui.who = v; render(); break;
    case "mine": ui.who = "mine"; break;
    case "gseg": ui.gseg = v; render(); break;
    case "guest": guestSheet(find("guests", id)); break;
    case "addguest": guestSheet(null); break;
    case "setrsvp": { closeSheet(); const g = find("guests", id); const who = `${g.first_name} ${g.last_name || ""}`.trim(); if (await update("guests", id, { rsvp: v || null })) log(v ? `marked ${who} as ${v === "Yes" ? "coming" : "can't come"}` : `cleared ${who}'s RSVP`); break; }
    case "menuitem": menuSheet(find("menu", id)); break;
    case "addmenu": menuSheet(null); break;
    case "act": actSheet(find("acts", id)); break;
    case "addact": actSheet(null); break;
    case "exp": expSheet(find("exp", id)); break;
    case "addexp": expSheet(null); break;
    case "insp": inspSheet(find("insp", id)); break;
    case "addinsp": inspSheet(null); break;
    case "addidea": addIdeaSheet(); break;
    case "ideastab": if (IDEA_TABS.some(x => x[0] === v)) { ui.ideas = v; render(); window.scrollTo(0, 0); } break;
    case "adddesign": designSheet(null); break;
    case "design": designSheet(find("designs", id)); break;
    case "designhelp": designHelpSheet(); break;
    case "opendesign": openDesign(id); break;
    case "closedesign": closeDesign(); break;
    case "pinfilter": ui.pins = v; render(); break;
    case "pin": openPin(Number(v)); break;
    case "photo": openPhoto(Number(v)); break;
    case "photoedit": photoSheet(find("photos", id)); break;
    case "pinnav": viewerStep(Number(v)); break;
    case "closepin": closePin(); break;
    case "love": toggleLove(v); break;
    case "pastepin": {
      let text = "";
      try { text = (await navigator.clipboard.readText()).trim(); } catch {}
      const m = text.match(/https?:\/\/[^\s]*(pin\.it|pinterest\.)[^\s]*/);
      inspSheet(null, m ? m[0] : "");
      if (!m) toast("Paste the link into the box");
      break;
    }
    case "details": detailsSheet(); break;
    case "addcal": calSheet(); break;
    case "maps": mapsSheet(G.party || S.event); break;
    case "calgo": setTimeout(closeSheet, 0); break;
    case "share": shareSheet(); break;
    case "whoami": whoSheet(false); break;
    case "pickme": closeSheet(); setMe(v); break;
    case "copylink": try { await navigator.clipboard.writeText($("#f-link").value); toast("Link copied"); } catch { $("#f-link").select(); toast("Select the link and copy it"); } break;
    case "sharelink": try { await navigator.share({ title: S.event.name, text: v === "guest" ? `RSVP for ${S.event.name}` : `Help plan ${S.event.name}`, url: $("#f-link").value }); } catch {} break;
    case "delhelper": await remove("helpers", id); shareSheet(); break;
    case "venue": venueSheet(); break;
    case "pickvenue": { const p = venueResults[+v]; if (p) saveVenue(p); break; }
    case "venuetyped": saveVenue({ name: v, addr: null, lat: null, lng: null }); break;
    case "venueclear": saveVenue({ name: null, addr: null, lat: null, lng: null }); break;
    case "nearme": {
      if (nearMe) { nearMe = null; b.setAttribute("aria-pressed", "false"); runVenueSearch($("#vq").value); break; }
      if (!navigator.geolocation) { toast("Location isn't available here"); break; }
      navigator.geolocation.getCurrentPosition(pos => { nearMe = { lat: pos.coords.latitude, lng: pos.coords.longitude }; b.setAttribute("aria-pressed", "true"); runVenueSearch($("#vq").value); }, () => toast("Location permission was declined"), { timeout: 8000, maximumAge: 600000 });
      break;
    }
    case "parties": partiesSheet(); break;
    case "newparty": location.href = "/?new"; break;
    case "obtpl": { const t = (templates || []).find(x => x.slug === v); if (t) obPick({ tpl: t }); break; }
    case "obscratch": obPick({}); break;
    case "obcopy": obPick({ copy: v }); break;
    case "obback": obBack(); break;
    case "obpick": { const n = Number(v); O.picks.has(n) ? O.picks.delete(n) : O.picks.add(n); obPickShow(); break; }
    case "obpickall": { const all = O.tpl ? O.tpl.items.length : 0; O.picks = O.picks.size === all ? new Set() : new Set(O.tpl.items.map((_, i) => i)); obPickShow(); break; }
    case "goparty": closeSheet(); if (!S.event || S.event.code !== v) go(v); break;
    case "copycode": try { await navigator.clipboard.writeText(S.event.code); toast("Code copied"); } catch { toast(S.event.code); } break;
    case "guestlink": guestLinkSheet(); break;
    case "pick": { ui.pick.has(id) ? ui.pick.delete(id) : ui.pick.add(id); render(); break; }
    case "pickclear": ui.pick = new Set(); render(); break;
    case "claimgo": claimPicked(); break;
    case "gpick": { const r = (G.results || []).find(x => x.id === id); if (r) { G.guest = { ...r }; G.answer = r.rsvp || ""; G.note = ""; G.step = "answer"; guestRender(); } break; }
    case "gans": { const f = $("#ganswer"); if (f) G.note = f.elements.gnote.value; G.answer = v; guestRender(); break; }
    case "gnotme": G.guest = null; G.step = "find"; G.answer = ""; store.set(guestStoreKey(), null); guestRender(); break;
    case "gchange": G.step = "answer"; G.answer = G.guest.rsvp || ""; guestRender(); break;
    case "gcal": calSheet(G.party, true); break;
  }
});
document.addEventListener("change", ev => {
  const t = ev.target;
  if (t.id === "f-list") { const c = $("#f-category"); if (c) { c.innerHTML = sectionOptions(t.value, c.value === "__new" ? "" : c.value); $("#newcatrow").hidden = true; } }
  if (t.id === "f-category") { $("#newcatrow").hidden = t.value !== "__new"; if (t.value === "__new") $("#f-newcat").focus(); }
  if (t.id === "f-when") setWhen();
  if (t.id === "f-due_date") updateWhenHint();
  if (t.id === "f-photo") { stylePhoto(t.files && t.files[0]); t.value = ""; }
  if (t.classList && t.classList.contains("photopick")) { const files = [...(t.files || [])]; t.value = ""; if (!$("#sheet").hidden) closeSheet(); addPhotos(files); }
  if (t.id === "claimfor") { ui.claimFor = t.value; const b = $("#claimgo"); if (b) b.textContent = claimLabel(ui.pick.size, t.value); }
});
document.addEventListener("input", ev => {
  if (ev.target.id === "gq") { ui.gq = ev.target.value; const l = $("#glist"); if (l) l.innerHTML = guestCells(); }
  if (ev.target.id === "vq") runVenueSearch(ev.target.value);
  if (["f-accent", "f-accent2", "f-bg"].includes(ev.target.id) && HEX.test(ev.target.value)) styleSet({ [ev.target.name]: ev.target.value.toUpperCase(), preset: null });
});
document.addEventListener("keydown", ev => {
  if (dview && !dview.hidden) { if (ev.key === "Escape") closeDesign(); return; }
  if (viewer && !viewer.hidden) { if (ev.key === "Escape") closePin(); if (ev.key === "ArrowRight") viewerStep(1); if (ev.key === "ArrowLeft") viewerStep(-1); return; }
  if (ev.key === "Escape" && !$("#sheet").hidden) closeSheet();
});
addEventListener("hashchange", () => { if (guestCode || newFlow) return; closePin(); closeDesign(); render(); scrollTo(0, 0); });

/* ---------- Keeping in sync ---------- */
async function refresh() {
  if (guestCode || !S.event) return;
  if (document.hidden || !$("#sheet").hidden || (viewer && !viewer.hidden) || (dview && !dview.hidden)) return;
  const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
  try { await loadAll(); render(); } catch {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
setInterval(refresh, 30000);

/* ---------- Pinterest ---------- */
let healing = false;
// Boards saved as pin.it short links (from the Pinterest app) get expanded once so their pins can show.
async function healPinLinks() {
  if (healing) return; healing = true;
  try {
    for (const x of S.insp.filter(i => /^https:\/\/pin\.it\//.test(i.url))) {
      const full = await resolvePin(x.url);
      if (full !== x.url) await update("insp", x.id, { url: full });
    }
  } finally { healing = false; }
}

/* ---------- Guest RSVP page (/?g=CODE) ---------- */
// Guests only ever call three database functions: guest_party, guest_lookup and guest_rsvp.
const G = { party: null, step: "find", q: "", results: null, guest: null, answer: "", note: "", busy: false };
const guestStoreKey = () => "pp-guest:" + guestCode;
function guestDate(e) { if (!e.event_date) return null; const [y, m, d] = e.event_date.split("-").map(Number); return new Date(y, m - 1, d); }
function guestClosed() { const D = guestDate(G.party); return !!D && D < today(); }
function guestWhen(e) {
  const D = guestDate(e); if (!D) return "";
  return D.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: D.getFullYear() !== today().getFullYear() ? "numeric" : undefined }) + (e.start_time ? ` at ${fmtTime(e.start_time)}${e.end_time ? `\u2013${fmtTime(e.end_time)}` : ""}` : "");
}
function guestRender() {
  const e = G.party; if (!e) return;
  $("#tabbar").hidden = true;
  const D = guestDate(e), days = D ? Math.round((D - today()) / MS) : null;
  const look = [[palette, "Theme", e.theme], [shirt, "Dress code", e.dress_code]].filter(x => x[2]);
  app.innerHTML = `<div class="page guestpage">${banner(e.photo)}
    <section class="hero ghero deco live">${band()}<div>
      <div class="kind">${esc(e.kind || "Party")}${e.honoree ? ` for ${esc(e.honoree)}` : ""}</div>
      <h1>${esc(e.name)}</h1>
      <div class="facts">${D ? `<span>${esc(guestWhen(e))}</span>${days > 0 ? `<span class="soon">${days === 1 ? "Tomorrow" : `In ${days} days`}</span>` : days === 0 ? `<span class="soon">Today</span>` : ""}` : `<span>Date to be announced</span>`}
        ${e.venue ? `<span class="dateline"><span class="gvenue"><b>${esc(e.venue)}</b>${e.venue_address ? `<span>${esc(e.venue_address)}</span>` : ""}</span><button class="calbtn" data-act="maps" aria-label="Open in maps" title="Open in maps">${svg(I.map, 1.9)}</button></span>` : ""}</div>
      ${D && days >= 0 ? `<button type="button" class="add-inline" data-act="gcal">Add to calendar</button>` : ""}
    </div></section>
    ${look.length ? `<section class="look">${look.map(([icon, label, val]) => `<div class="lookrow"><span class="lookicon">${icon}</span><span class="main"><span class="s">${label}</span><span class="t">${esc(val)}</span></span></div>`).join("")}</section>` : ""}
    <section class="rsvp" id="rsvp">${guestStep()}</section>
  </div>`;
  const f = $("#gfind"); if (f) f.onsubmit = ev => { ev.preventDefault(); guestFind(f.elements.gname.value); };
  const a = $("#ganswer"); if (a) a.onsubmit = ev => { ev.preventDefault(); G.note = a.elements.gnote.value; guestSend(); };
}
function guestStep() {
  if (guestClosed()) return `<h2>RSVPs are closed</h2><p>This party has already happened. Thanks for stopping by.</p>`;
  if (G.step === "done" && G.guest) {
    const yes = G.guest.rsvp === "Yes";
    return `<div class="gdone"><span class="gcheck">${svg(I.check, 3)}</span><h2>Thanks, ${esc(firstOf(G.guest.name))}!</h2>
      <p>${yes ? `You're on the list as coming.${G.party.event_date ? ` See you ${esc(guestDate(G.party).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }))}.` : ""}` : "We'll miss you. Thanks for letting us know."}</p></div>
      <div class="options">${yes && G.party.event_date ? `<button type="button" class="btn" data-act="gcal">Add to calendar</button>` : ""}<button type="button" class="btn plain" data-act="gchange">Change my RSVP</button></div>`;
  }
  if (G.step === "answer" && G.guest) {
    const was = G.guest.rsvp;
    return `<h2>Hi, ${esc(firstOf(G.guest.name))}! Can you come?</h2>
      ${was ? `<p>You said ${was === "Yes" ? "you're coming" : "you can't make it"}. You can change that here.</p>` : `<p>Let the host know either way.</p>`}
      <form id="ganswer" novalidate>
        <div class="options gchoices">${[["Yes", "Yes, I'll be there"], ["No", "Sorry, I can't make it"]].map(([v, t]) => `<button type="button" class="btn ${G.answer === v ? "" : "plain"}" data-act="gans" data-v="${v}" aria-pressed="${G.answer === v}">${t}</button>`).join("")}</div>
        ${box(area("Note for the host", "gnote", G.note, "Optional: a plus-one, food allergies, a kind word…").replace("<textarea", '<textarea maxlength="300"'))}
        <div class="options"><button type="submit" class="btn" ${G.busy ? "disabled" : ""}>${G.busy ? "Sending…" : "Send RSVP"}</button><button type="button" class="btn plain" data-act="gnotme">That's not me</button></div>
      </form>`;
  }
  const res = G.results;
  return `<h2>Will you be there?</h2><p>Find your name on the guest list to RSVP.</p>
    <form id="gfind" novalidate>${box(fld("Your name", "gname", G.q, 'placeholder="First name" autocomplete="name" maxlength="80" enterkeyhint="search"'))}
      <div class="options"><button type="submit" class="btn" ${G.busy ? "disabled" : ""}>${G.busy ? "Looking…" : "Find my name"}</button></div></form>
    ${res ? (res.length ? group("Is this you?", res.map(r => `<li><button type="button" class="cell tap" data-act="gpick" data-id="${esc(r.id)}"><span class="main"><span class="t">${esc(r.name)}</span></span>${r.rsvp ? `<span class="pill ${r.rsvp === "Yes" ? "yes" : "no"}">${r.rsvp === "Yes" ? "Coming" : "Can't come"}</span>` : ""}${chev}</button></li>`).join(""))
      : group("", emptyCell(`No one named “${esc(G.q)}” is on the list`, "Try your first name the way it's written on your invitation, or ask the person who invited you."))) : ""}`;
}
const firstOf = n => String(n || "").split(" ")[0];
async function guestFind(q) {
  // G.q also fills the search box; results are cleared so the "No one named" line never pairs a new query with old results.
  q = String(q || "").trim().slice(0, 80); G.q = q; G.results = null;
  if (q.length < 2) { guestRender(); toast("Type your first name."); return; }
  G.busy = true; guestRender();
  const { data, error } = await db.rpc("guest_lookup", { p_code: guestCode, p_name: q });
  G.busy = false;
  if (error) { guestRender(); toast("Couldn't search. Check your connection and try again."); return; }
  G.results = data || []; guestRender();
}
async function guestSend() {
  if (!G.answer) { toast("Choose yes or no first."); return; }
  const note = String(G.note || "").trim().slice(0, 300);
  G.busy = true; guestRender();
  const { error } = await db.rpc("guest_rsvp", { p_code: guestCode, p_guest_id: G.guest.id, p_rsvp: G.answer, p_note: note || null });
  G.busy = false;
  if (error) { guestRender(); toast(/closed/.test(error.message || "") ? "RSVPs are closed for this party." : "Couldn't send. Check your connection and try again."); return; }
  G.guest.rsvp = G.answer; G.step = "done"; G.note = "";
  store.set(guestStoreKey(), JSON.stringify(G.guest));
  guestRender(); scrollTo(0, 0);
}
async function guestStart() {
  const { data, error } = await db.rpc("guest_party", { p_code: guestCode });
  if (error) return welcome("Couldn't load the invitation. Check your connection and refresh the page.", false);
  if (!data) return welcome("This RSVP link isn't working. Check the link in your invitation, or ask the person who sent it.", false);
  G.party = data; document.title = `RSVP: ${data.name}`; applyLook(data.look);
  try { const saved = JSON.parse(store.get(guestStoreKey()) || "null"); if (saved && saved.id && saved.name) { G.guest = saved; G.step = saved.rsvp ? "done" : "answer"; G.answer = saved.rsvp || ""; } } catch {}
  guestRender();
}

/* ---------- New party: a few steps, built from the same field groups as the edit sheets ---------- */
// Templates live in the database (templates table), so they change without touching the code.
let templates = null;
async function loadTemplates() {
  if (templates) return templates;
  const { data, error } = await db.from("templates").select("*").order("sort", { ascending: true });
  templates = error || !Array.isArray(data) ? [] : data;
  return templates;
}
const O = { step: 0, tpl: null, copy: null, f: {}, picks: new Set(), busy: false };
const OB_FIELDS = ["name", "kind", "honoree", "event_date", "start_time", "end_time", "theme", "dress_code", "me"];
const obSteps = () => ["start", "basics", "theme", ...(O.copy ? [] : ["look"]), ...(O.tpl && O.tpl.items.length ? ["checklist"] : []), "you"];
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const tplCount = t => [t.items.length && plural(t.items.length, "to-do", "to-dos"), t.activities.length && plural(t.activities.length, "activity", "activities")].filter(Boolean).join(" · ");
const LIST_LABEL = { do: "To do", buy: "To buy", bring: "To bring" };
const OB = {
  start: () => {
    const cards = (templates || []).map(t => `<button type="button" class="tplcard deco" data-pat="${cleanLook(t.look).pattern}" data-act="obtpl" data-v="${esc(t.slug)}" aria-pressed="${O.tpl ? O.tpl.slug === t.slug : false}" style="${lookVars(cleanLook(t.look))}">${band(cleanLook(t.look).pattern)}<span class="tplname">${esc(t.name)}</span><span class="tplblurb">${esc(t.blurb || "")}</span><span class="tplmeta">${esc(tplCount(t))}</span></button>`).join("");
    const mine = parties();
    return { title: "What are you planning?", lede: "Pick a template to start with a checklist you can change, or start from scratch.", next: false,
      body: `<div class="tplgrid">${cards}<button type="button" class="tplcard blank" data-act="obscratch" aria-pressed="${!O.tpl && !O.copy && O.step > 0}"><span class="band blank" aria-hidden="true"></span><span class="tplname">Start from scratch</span><span class="tplblurb">An empty party. Add your own checklist as you go.</span></button></div>` +
        (mine.length ? group("Or copy one of your parties", mine.slice(0, 6).map(p => `<li><button type="button" class="cell tap" data-act="obcopy" data-v="${esc(p.code)}"><span class="main"><span class="t">${esc(p.name)}</span><span class="s"><span>${esc(p.kind || "Party")}</span></span></span>${chev}</button></li>`).join(""), "Copying brings over the checklist, activities, menu, helpers and colors, with nothing claimed or checked off.") : "") };
  },
  basics: () => ({ title: "The basics", lede: "You can change any of this later.", body: nameFields(O.f, O.tpl ? O.tpl.sample_name || O.tpl.name : undefined) + whenFields(O.f) }),
  theme: () => ({ title: "Theme and dress code", lede: "Optional. Guests see these on the RSVP page.", body: themeFields(O.f) }),
  look: () => ({ title: "Pick the colors", lede: "This is how the planner and the RSVP page look, for everyone. You can change it any time from More.", body: styleFields() }),
  checklist: () => {
    const t = O.tpl, rows = l => t.items.map((it, n) => [it, n]).filter(([it]) => it.list === l).map(([it, n]) => { const on = O.picks.has(n);
      return `<li><button type="button" class="cell tap pickrow" data-act="obpick" data-v="${n}" aria-pressed="${on}"><span class="check" aria-hidden="true" data-on="${on}">${svg(I.check, 3).replace("<svg", '<svg width="14" height="14"')}</span><span class="main"><span class="t">${esc(it.title)}</span>${it.timing || it.category ? `<span class="s">${[...new Set([it.timing, it.category].filter(Boolean))].map(x => `<span>${esc(x)}</span>`).join("")}</span>` : ""}</span></button></li>`; }).join("");
    const extra = [t.activities.length && plural(t.activities.length, "activity idea", "activity ideas"), t.menu.length && plural(t.menu.length, "menu item", "menu items")].filter(Boolean).join(" and ");
    return { title: "Starter checklist", lede: "Untick anything you don't need. Nothing is claimed or checked off yet.",
      body: `<div class="obpickbar"><span id="obcount"></span><button type="button" class="navbtn" data-act="obpickall" id="obpickall"></button></div>` +
        ["do", "buy", "bring"].map(l => rows(l) ? group(LIST_LABEL[l], rows(l)) : "").join("") +
        `<p class="foot obfoot">${extra ? `It also adds ${esc(extra)}. ` : ""}Timings like “2 weeks before” turn into real dates once the party has a date.</p>` };
  },
  you: () => ({ title: "What's your name?", lede: "So helpers know who's who. It's saved on this device.", nextLabel: "Create party", body: box(fld("Your name", "me", O.f.me, 'required maxlength="60" autocomplete="given-name" placeholder="Your name"')) })
};
function onboardRender() {
  const steps = obSteps(); O.step = Math.min(O.step, steps.length - 1);
  const k = steps[O.step], st = OB[k]();
  $("#tabbar").hidden = true;
  app.innerHTML = `<div class="page onboard"><div class="obtop"><button type="button" class="navbtn" data-act="obback">${O.step ? "Back" : "Cancel"}</button><span class="obdots" role="img" aria-label="Step ${O.step + 1} of ${steps.length}">${steps.map((_, n) => `<i${n <= O.step ? ' class="on"' : ""}></i>`).join("")}</span><span class="obspace"></span></div>
    <h1 class="large">${esc(st.title)}</h1><p class="lede">${esc(st.lede)}</p>
    <form id="obForm" novalidate>${st.body}${st.next === false ? "" : `<div class="options obnext"><button type="submit" class="btn"${O.busy ? " disabled" : ""}>${O.busy ? "Creating…" : esc(st.nextLabel || "Continue")}</button></div>`}</form></div>`;
  $("#obForm").onsubmit = ev => { ev.preventDefault(); obNext(); };
  if (k === "look") styleShow();
  if (k === "checklist") obPickShow();
}
function obSave() { const f = $("#obForm"); if (!f) return; clampForm(f); for (const n of OB_FIELDS) if (f.elements[n]) O.f[n] = f.elements[n].value; }
function obGo(step) { O.step = step; onboardRender(); scrollTo(0, 0); }
function obPick({ tpl = null, copy = null }) {
  const was = O.tpl;
  O.tpl = tpl; O.copy = copy;
  if (tpl) {
    O.f.kind = tpl.kind;
    if (!O.f.dress_code || (was && O.f.dress_code === was.dress_code)) O.f.dress_code = tpl.dress_code || "";
    if (!was || was.slug !== tpl.slug) O.picks = new Set(tpl.items.map((_, n) => n));
  } else if (was) { if (O.f.kind === was.kind) O.f.kind = ""; if (O.f.dress_code === was.dress_code) O.f.dress_code = ""; }
  styleDraft = { ...cleanLook(tpl ? tpl.look : null), photoSrc: styleDraft && styleDraft.photoSrc || null, photoNew: !!(styleDraft && styleDraft.photoSrc), colors: styleDraft ? styleDraft.colors : [] };
  applyLook(copy ? null : styleDraft);
  obGo(1);
}
function obBack() {
  obSave();
  if (O.step > 0) return obGo(O.step - 1);
  const k = store.get("pp-key"); location.href = k ? "/?k=" + encodeURIComponent(k) : "/";
}
function obNext() {
  obSave();
  const k = obSteps()[O.step];
  if (k === "basics" && !clean(O.f.name)) { toast("Give the party a name."); return; }
  if (k === "you") return obCreate();
  obGo(O.step + 1);
}
function obPickShow() {
  document.querySelectorAll("[data-act=obpick]").forEach(b => { const on = O.picks.has(Number(b.dataset.v)); b.setAttribute("aria-pressed", String(on)); b.querySelector(".check").dataset.on = String(on); });
  const all = O.tpl ? O.tpl.items.length : 0, c = $("#obcount"), b = $("#obpickall");
  if (c) c.textContent = `${O.picks.size} of ${all} picked`;
  if (b) b.textContent = O.picks.size === all ? "Untick all" : "Pick all";
}
async function obCreate() {
  const f = O.f, who = clean(String(f.me || "").slice(0, 60));
  if (!who) { toast("Add your name so helpers know who's who."); return; }
  if (O.busy) return;
  O.busy = true; onboardRender();
  const failed = () => { O.busy = false; onboardRender(); toast("Couldn't create the party. Try again."); };
  const { data, error } = await db.rpc("create_event", {
    p_name: clean(String(f.name || "").slice(0, 120)), p_kind: clean(String(f.kind || "").slice(0, 60)), p_honoree: clean(String(f.honoree || "").slice(0, 120)), p_date: clean(f.event_date),
    p_copy_from: O.copy, p_creator: who, p_template: O.tpl ? O.tpl.slug : null, p_items: O.tpl ? [...O.picks].sort((a, b) => a - b) : null
  });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row || !row.code || !row.id) return failed();
  // The rest is saved with the new party's own key, the same way any helper's edits are.
  const c = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { global: { headers: { "x-event-key": row.code } }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const patch = { theme: clean(String(f.theme || "").slice(0, 120)), dress_code: clean(String(f.dress_code || "").slice(0, 120)) };
  if (clean(f.start_time)) patch.start_time = f.start_time;
  if (clean(f.end_time)) patch.end_time = f.end_time;
  if (!O.copy && styleDraft) {
    const d = styleDraft; patch.look = { preset: d.preset, accent: d.accent, accent2: d.accent2, bg: d.bg, font: d.font, pattern: d.pattern, photo: null };
    if (d.photoSrc) { const { error: pe } = await c.from("look_photos").upsert({ event_id: row.id, photo: d.photoSrc }); if (!pe) patch.look.photo = new Date().toISOString(); }
  }
  const { error: ue } = await c.from("events").update(patch).eq("id", row.id);
  await c.from("activity").insert({ event_id: row.id, actor: who, text: O.tpl ? `created the party from the ${O.tpl.name} template` : O.copy ? "created the party from a copy" : "created the party" });
  store.set("pp-me-next", who); store.set("pp-me-last", who);
  if (!ue) store.set("pp-welcome", row.code);
  go(row.code);
}
async function onboardStart() {
  document.title = "New party";
  O.f.me = store.get("pp-me-last") || "";
  styleDraft = { ...cleanLook(null), photoSrc: null, photoNew: false, colors: [] };
  await loadTemplates();
  onboardRender();
}

/* ---------- Start ---------- */
function welcome(msg, withEntry = true) {
  $("#tabbar").hidden = true;
  const list = parties();
  app.innerHTML = `<div class="welcome"><svg class="flower" viewBox="0 0 24 24" fill="none" stroke="var(--rose)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${I.flower}</svg><h1>Party Planner</h1><p>${msg}</p>
  ${withEntry ? `<form id="codeForm" class="group"><div class="cells"><div class="field"><label for="f-entry">Party code</label><input id="f-entry" name="code" placeholder="GROWN7" autocapitalize="characters" autocomplete="off" maxlength="40"></div></div></form>
  <div class="options"><button type="submit" form="codeForm" class="btn">Open party</button><button type="button" class="btn plain" data-act="newparty">Start a new party</button></div>
  ${list.length ? `<section class="group"><h2>Your parties</h2><ul class="cells">${partyCells(list)}</ul></section>` : ""}` : ""}</div>`;
  const f = $("#codeForm"); if (f) f.onsubmit = ev => { ev.preventDefault(); const c = normKey(f.code.value); if (c) go(c); };
}
(async function start() {
  if (!window.supabase) return welcome("Couldn't load. Check your connection and refresh the page.", false);
  if (guestCode) return guestStart();
  if (newFlow) return onboardStart();
  if (!eventKey) return welcome("Type the party code you were sent, or start a new party.");
  try { await loadAll(); }
  catch (e) {
    if (e && e.message === "not-found") {
      // Someone typed a guest code where a party code goes: send them to the RSVP page.
      let asGuest = null; try { ({ data: asGuest } = await db.rpc("guest_party", { p_code: eventKey })); } catch {}
      if (asGuest && asGuest.name) { store.set("pp-key", null); location.replace("/?g=" + encodeURIComponent(eventKey)); return; }
      store.set("pp-key", null); history.replaceState(null, "", "/"); return welcome(`No party matches “${esc(eventKey)}”. Check the code and try again.`); }
    return welcome("Couldn't load the plan. Check your connection and refresh the page.", false);
  }
  render();
  if (!me) whoSheet(true);
  else if (store.get("pp-welcome") === S.event.code) { store.set("pp-welcome", null); shareSheet(true); }
})();
})();
