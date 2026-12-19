// Helper endpoints for the Party Planner, all free tier.
//   GET ?q=text[&lat=..&lon=..]  -> { places: [...] }   venue search (Geoapify; venues first, then addresses)
//   GET ?map=lat,lng            -> PNG map with a pin  (Geoapify static map, cached for a week)
//   GET ?expand=https://pin.it/… -> { url }            Pinterest short link expanded to the full board link
//   GET ?board=https://www.pinterest.com/user/board/ -> { board, pins }  public board pins for the in-app feed
//   GET ?canva=https://canva.link/… -> { url }     Canva short link expanded to the design link
//   GET ?ics=Title&start=..&end=..[&loc=..&note=..&link=..&uid=..] -> .ics calendar file (Apple Calendar, Outlook, any app)
// The Geoapify key lives in the GEOAPIFY_KEY secret, so it never reaches the browser.
const UA = "PartyPlanner/1.0 (https://ashleighs-parties.vercel.app)";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-event-key",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, "Content-Type": "application/json", "Cache-Control": status === 200 ? "public, max-age=3600" : "no-store" },
});
type Place = { name: string | null; housenumber: string | null; street: string | null; city: string | null; county: string | null; state: string | null; lat: number; lng: number };

function toPlace(x: any): Place {
  return {
    name: x.name || null, housenumber: x.housenumber || null, street: x.street || null,
    city: x.city || x.town || x.village || x.suburb || null, county: x.county || null, state: x.state || null,
    lat: Number(x.lat), lng: Number(x.lon),
  };
}

function rank(q: string, list: Place[]): Place[] {
  const t = q.toLowerCase();
  const score = (p: Place) => {
    const n = (p.name || "").toLowerCase();
    return n === t ? 3 : n.startsWith(t) ? 2 : n.includes(t) ? 1 : 0;
  };
  return list.map((p, i) => ({ p, i, s: score(p) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.p);
}

async function geoapify(q: string, lat: string | null, lon: string | null): Promise<Place[]> {
  const key = Deno.env.get("GEOAPIFY_KEY");
  if (!key) throw new Error("no GEOAPIFY_KEY");
  const call = async (type: string | null) => {
    const u = new URL("https://api.geoapify.com/v1/geocode/autocomplete");
    u.searchParams.set("text", q);
    u.searchParams.set("limit", "6");
    u.searchParams.set("format", "json");
    u.searchParams.set("apiKey", key);
    if (type) u.searchParams.set("type", type);
    if (lat && lon) u.searchParams.set("bias", `proximity:${lon},${lat}`);
    else u.searchParams.set("bias", "countrycode:us");
    const r = await fetch(u);
    if (!r.ok) throw new Error("geoapify " + r.status);
    return ((await r.json()).results || []).map(toPlace);
  };
  const [venues, any] = await Promise.all([call("amenity").catch(() => []), call(null)]);
  const seen = new Set<string>();
  const merged = [...venues, ...any].filter((p) => {
    const k = `${p.name}|${p.lat.toFixed(4)}|${p.lng.toFixed(4)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return rank(q, merged).slice(0, 8);
}

async function photon(q: string, lat: string | null, lon: string | null): Promise<Place[]> {
  const u = new URL("https://photon.komoot.io/api/");
  u.searchParams.set("q", q);
  u.searchParams.set("limit", "6");
  if (lat && lon) { u.searchParams.set("lat", lat); u.searchParams.set("lon", lon); }
  const r = await fetch(u, { headers: { "User-Agent": UA, "Accept": "application/json" } });
  if (!r.ok) throw new Error("photon " + r.status);
  return ((await r.json()).features || []).map((f: any) => toPlace({ ...f.properties, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }));
}

async function mapImage(spec: string): Promise<Response> {
  const key = Deno.env.get("GEOAPIFY_KEY");
  const [lat, lng] = spec.split(",").map(Number);
  if (!key || !isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return new Response("no map", { status: 404, headers: cors });
  }
  const u = new URL("https://maps.geoapify.com/v1/staticmap");
  u.searchParams.set("style", "positron");
  u.searchParams.set("width", "640");
  u.searchParams.set("height", "260");
  u.searchParams.set("scaleFactor", "2");
  u.searchParams.set("zoom", "15");
  u.searchParams.set("center", `lonlat:${lng},${lat}`);
  u.searchParams.set("marker", `lonlat:${lng},${lat};type:awesome;color:#e0607e;size:large`);
  u.searchParams.set("apiKey", key);
  const r = await fetch(u);
  if (!r.ok) return new Response("map failed", { status: 502, headers: cors });
  return new Response(r.body, {
    headers: { ...cors, "Content-Type": r.headers.get("Content-Type") || "image/png", "Cache-Control": "public, max-age=604800, immutable" },
  });
}

// Follow pin.it redirects (only to Pinterest hosts) and return a clean board URL.
async function expandPin(raw: string): Promise<Response> {
  let url: URL;
  try { url = new URL(raw); } catch { return json({ error: "bad link" }, 400); }
  const pinterest = (h: string) => h === "pin.it" || /(^|\.)pinterest\.[a-z.]+$/.test(h);
  if (!pinterest(url.hostname)) return json({ error: "not a Pinterest link" }, 400);
  for (let hop = 0; hop < 6; hop++) {
    if (url.hostname !== "pin.it" && !/url_shortener/.test(url.pathname)) break;
    const r = await fetch(url, { redirect: "manual", headers: { "User-Agent": UA } });
    const loc = r.headers.get("location");
    if (!loc) {
      // some short links answer with a page instead of a redirect; look for the canonical board link
      const html = await r.text();
      const m = html.match(/https:\/\/(?:www\.)?pinterest\.[a-z.]+\/[^"'?#\s]+\/[^"'?#\s]+\//);
      if (m) url = new URL(m[0]);
      break;
    }
    const next = new URL(loc, url);
    if (!pinterest(next.hostname)) break;
    url = next;
  }
  if (url.hostname === "pin.it") return json({ error: "could not expand" }, 502);
  url.search = ""; url.hash = "";
  url.hostname = url.hostname.replace(/^[a-z]{2}\./, "www.");
  return json({ url: url.toString() });
}

// Follow canva.link redirects (only to Canva hosts) and return the design link.
async function expandCanva(raw: string): Promise<Response> {
  let url: URL;
  try { url = new URL(raw); } catch { return json({ error: "bad link" }, 400); }
  const canva = (h: string) => h === "canva.link" || h === "canva.com" || h.endsWith(".canva.com");
  if (!canva(url.hostname)) return json({ error: "not a Canva link" }, 400);
  const design = (u: URL) => u.pathname.match(/^\/design\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/(view|watch|edit)\/?$/);
  for (let hop = 0; hop < 6 && !design(url); hop++) {
    const r = await fetch(url, { redirect: "manual", headers: { "User-Agent": UA } });
    const loc = r.headers.get("location");
    if (!loc) {
      const html = await r.text();
      const m = html.match(/https:\/\/www\.canva\.com\/design\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/(?:view|watch)/);
      if (m) url = new URL(m[0]);
      break;
    }
    const next = new URL(loc, url);
    if (!canva(next.hostname)) break;
    url = next;
  }
  const m = design(url);
  if (!m) return json({ error: "not a Canva design link" }, 422);
  // the app turns view and watch links into embeds, and explains why an edit link can't be used
  return json({ url: `https://www.canva.com/design/${m[1]}/${m[2]}/${m[3]}` });
}

// Public board pins, from the same feed Pinterest's own board widget uses. Cached for 30 minutes.
async function boardPins(raw: string): Promise<Response> {
  let u: URL;
  try { u = new URL(raw); } catch { return json({ error: "bad link" }, 400); }
  if (!/(^|\.)pinterest\.[a-z.]+$/.test(u.hostname)) return json({ error: "not a Pinterest board" }, 400);
  const [user, board] = u.pathname.split("/").filter(Boolean);
  if (!user || !board) return json({ error: "not a board link" }, 400);
  const r = await fetch(`https://widgets.pinterest.com/v3/pidgets/boards/${encodeURIComponent(user)}/${encodeURIComponent(board)}/pins/`, { headers: { "User-Agent": UA, "Accept": "application/json" } });
  if (!r.ok) return json({ error: "Pinterest didn't answer", status: r.status }, 502);
  const d = (await r.json()).data || {};
  const pins = (d.pins || []).map((p: any) => {
    const img = p.images?.["564x"] || p.images?.["237x"] || {};
    return {
      id: String(p.id),
      image: img.url ? img.url.replace("/564x/", "/736x/") : null,
      thumb: img.url || null,
      w: img.width || 564, h: img.height || 564,
      color: p.dominant_color || null,
      text: (p.description || "").trim() || null,
      source: p.link || null,
      url: `https://www.pinterest.com/pin/${p.id}/`,
    };
  }).filter((p: any) => p.image);
  const b = d.board || {}, owner = d.user || b.owner || {};
  return new Response(JSON.stringify({
    board: { name: b.name || board, count: b.pin_count ?? pins.length, owner: owner.full_name || null, avatar: owner.image_small_url || null, url: `https://www.pinterest.com/${user}/${board}/` },
    pins,
  }), { headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "public, max-age=1800" } });
}

// One-event calendar file. Times are "floating" (no time zone), so the party
// shows at the same clock time it was planned for. start/end are YYYYMMDD
// (all day) or YYYYMMDDTHHMMSS.
function calendarFile(p: URLSearchParams): Response {
  const start = p.get("start") || "", end = p.get("end") || "";
  const dt = /^\d{8}(T\d{6})?$/;
  if (!dt.test(start) || !dt.test(end) || start.length !== end.length) return new Response("bad dates", { status: 400, headers: cors });
  const text = (k: string, n: number) => (p.get(k) || "").trim().slice(0, n);
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const enc = new TextEncoder();
  const fold = (line: string) => { // lines over 75 bytes continue on the next line after a space
    const out: string[] = []; let cur = "", n = 0;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (n + b > 74) { out.push(cur); cur = " "; n = 1; }
      cur += ch; n += b;
    }
    return [...out, cur].join("\r\n");
  };
  const title = text("ics", 200) || "Party", loc = text("loc", 400), note = text("note", 1500), link = text("link", 400);
  const uid = /^[\w-]{1,64}$/.test(p.get("uid") || "") ? p.get("uid") : crypto.randomUUID();
  const kind = start.length === 8 ? ";VALUE=DATE" : "";
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Party Planner//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${uid}@party-planner`, `DTSTAMP:${stamp}`, `DTSTART${kind}:${start}`, `DTEND${kind}:${end}`,
    `SUMMARY:${esc(title)}`,
    ...(loc ? [`LOCATION:${esc(loc)}`] : []),
    ...(note ? [`DESCRIPTION:${esc(note)}`] : []),
    ...(/^https?:\/\//.test(link) ? [`URL:${link}`] : []),
    "END:VEVENT", "END:VCALENDAR",
  ];
  const file = (title.replace(/[^\w ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "party") + ".ics";
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: { ...cors, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ error: "Use GET" }, 405);
  const url = new URL(req.url);
  const map = url.searchParams.get("map");
  if (map) return mapImage(map);
  const expand = url.searchParams.get("expand");
  if (expand) return expandPin(expand);
  const board = url.searchParams.get("board");
  if (board) return boardPins(board);
  const canva = url.searchParams.get("canva");
  if (canva) return expandCanva(canva);
  if (url.searchParams.has("ics")) return calendarFile(url.searchParams);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 120);
  const lat = url.searchParams.get("lat"), lon = url.searchParams.get("lon");
  if (q.length < 3) return json({ places: [] });
  const tried: string[] = [];
  for (const [name, fn] of [["geoapify", geoapify], ["photon", photon]] as const) {
    try { return json({ source: name, places: await fn(q, lat, lon) }); }
    catch (e) { tried.push(String((e as Error).message)); }
  }
  return json({ error: "Place search is unavailable right now", tried }, 502);
});
