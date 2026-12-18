// Helper endpoints for the Party Planner, all free tier.
//   GET ?q=text[&lat=..&lon=..]  -> { places: [...] }   venue search (Geoapify; venues first, then addresses)
//   GET ?map=lat,lng            -> PNG map with a pin  (Geoapify static map, cached for a week)
//   GET ?expand=https://pin.it/… -> { url }            Pinterest short link expanded to the full board link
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ error: "Use GET" }, 405);
  const url = new URL(req.url);
  const map = url.searchParams.get("map");
  if (map) return mapImage(map);
  const expand = url.searchParams.get("expand");
  if (expand) return expandPin(expand);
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
