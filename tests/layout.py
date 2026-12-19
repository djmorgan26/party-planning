"""Layout properties for the Party Planner, checked in real Chrome.

Hypothesis picks a screen width, a page, which panel is open and how long the
names in the data are. For every combination, the page must:
  - never scroll sideways or push anything past the right edge
  - keep titles from running under buttons in the same row
  - keep panel titles from overlapping Cancel / Done
  - give tap targets at least 32px on phone-sized screens
  - leave room so the bottom tab bar never hides the last row
"""
import json, os, sys, threading, http.server, functools
from hypothesis import given, settings, strategies as st, HealthCheck, Phase
from playwright.sync_api import sync_playwright

APP = os.path.join(os.path.dirname(__file__), "..")
FAKE = open(os.path.join(os.path.dirname(__file__), "fake-supabase.js")).read().replace("module.exports = { makeFake };", "window.makeFake = makeFake;")

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=APP)
handler.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_address[1]}"

PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=="

def seed(long):
    L = (lambda s: s + " " + "really long wording that keeps going" * 2) if long else (lambda s: s)
    items = [{"list": l, "category": c, "title": L(t), "timing": tm} for l, c, t, tm in [("do", "Planning", "Send invitations", "4 weeks before"), ("buy", "Decorations", "Balloons", "Week before"),
             ("buy", None, "Cake", "2 weeks before"), ("bring", "Supplies", "Serving dishes", None), ("do", "Day of", "Set up", "Morning of")]]
    return {
        "templates": [{"id": f"t{i}", "slug": f"tpl-{i}", "kind": k, "name": L(n), "blurb": L("Games, gifts and sweet treats."), "sample_name": "Ava's shower", "dress_code": "Cocktail", "sort": i,
                       "look": {"preset": p, "accent": a, "bg": b, "font": "rounded"}, "items": items, "activities": [{"title": "Advice cards", "description": "x", "timing": "During party", "needs_helper": False, "tags": []}], "menu": []}
                      for i, (k, n, p, a, b) in enumerate([("Baby shower", "Baby shower", "blush", "#E0607E", "#F7F1F2"), ("Birthday", "Birthday party", "garden", "#5F86C2", "#F4F5EE"), ("Dinner party", "Dinner party", "peach", "#E98A63", "#FBF3EF")])],
        "events": [{"id": "e1", "code": "GROWN7", "guest_code": "GST4KW", "theme": L("Farmers market") if long else None, "dress_code": "Garden party" if long else None, "share_key": "k" * 24, "name": L("Locally Grown"), "kind": "Baby shower", "honoree": "Ashleigh",
                    "event_date": "2027-03-21", "start_time": "14:00:00" if long else None, "end_time": "17:30:00" if long else None, "venue": L("Henri's Bakery & Deli") if long else None,
                    "venue_address": "400 Active Oval, Atlanta, Georgia" if long else None, "venue_lat": None, "venue_lng": None, "budget_cents": 50000 if long else None}],
        "helpers": [{"id": f"h{i}", "event_id": "e1", "name": n, "is_owner": i == 0, "sort": i} for i, n in enumerate(["Ashleigh", "Jen", L("Mary Brittany Schmitz"), "Group"])],
        "items": [{"id": f"i{i}", "event_id": "e1", "list": l, "category": c, "title": L(t), "assignee": a, "timing": tm, "done": d, "store": L("Trader Joe's") if long else None,
                   "link": "https://www.amazon.com/dp/B0LONGLINK" if i in (0, 3) else None, "cost_cents": 123456 if long else None, "sort": i}
                  for i, (l, c, t, a, tm, d) in enumerate([("buy", "Food & drink", "Napkins", None, "Mid Feb", False), ("do", "Planning", "DIY invites", "Ashleigh", "Early Jan", False),
                                                           ("do", "Planning", "Plan games", "Ashleigh", "Early March", True), ("bring", "Supplies", "Wine chiller", None, None, False),
                                                           ("bring", "Supplies", "Linens and table settings", "Jen", None, False)])],
        "guests": [{"id": f"g{i}", "event_id": "e1", "first_name": f, "last_name": L(l) if l else None, "likely": lk, "rsvp": r, "notes": L("Plus one") if long else None, "guest_note": L("Can't wait! Bringing my husband") if long and i == 0 else None, "sort": i}
                   for i, (f, l, lk, r) in enumerate([("Anna", "Loyd", "Yes", "Yes"), ("Mary Brittany", "Schmitz", "Maybe", None), ("Rachel", "Rikard", "No", "No")])],
        "menu_items": [{"id": "m0", "event_id": "e1", "section": "Henri's catering", "name": L("Tea sandwich tray, large"), "qty": 1, "servings": "100 small sandwiches", "price_cents": 10500, "notes": L("PB&J, pimento cheese, chicken salad, turkey"), "sort": 0}],
        "activities": [{"id": "a0", "event_id": "e1", "title": L("Seeds of Wisdom"), "description": "Guests take a Polaroid and sign the guest book.", "timing": "During shower", "helper": None, "needs_helper": True, "sort": 0}],
        "expenses": [{"id": "x0", "event_id": "e1", "item": L("Balloons"), "person": "Jen", "cost_cents": 4599, "created_at": "2026-12-18T10:00:00Z"}] if long else [],
        "inspiration": [{"id": "p0", "event_id": "e1", "url": "https://www.pinterest.com/ash/baby-shower/", "caption": L("Vision Board"), "sort": 0}], "pin_loves": [{"id": "lv0", "event_id": "e1", "pin_id": "pin1", "who": "Jen"}],
        "designs": [{"id": f"d{i}", "event_id": "e1", "title": L(t), "url": f"https://www.canva.com/design/DAG{i}abcdef/tok{i}/view?embed", "sort": i, "created_at": "2026-12-18T10:00:00Z"}
                    for i, t in enumerate(["Invitation", "Welcome sign", "Menu card"])],
        "photos": [{"id": f"ph{i}", "event_id": "e1", "caption": L(c) if c else None, "added_by": L("Ashleigh"), "thumb": PHOTO, "full": PHOTO, "created_at": f"2026-12-1{i}T10:00:00Z"}
                   for i, c in enumerate(["Balloon arch", None, "Flower cart"])], "activity": [{"id": "l0", "event_id": "e1", "actor": L("Jen"), "text": L("claimed Wine chiller"), "created_at": "2026-12-18T10:00:00Z"}],
    }

CHECK = r"""
() => {
  const W = innerWidth, bad = [];
  const r = el => el.getBoundingClientRect();
  const vis = el => { const b = r(el), s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const name = el => (el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : el.tagName) + " '" + (el.textContent || "").trim().slice(0, 30) + "'";
  if (document.documentElement.scrollWidth > W + 1) bad.push(`page scrolls sideways (${document.documentElement.scrollWidth}px wide on a ${W}px screen)`);
  for (const el of document.querySelectorAll("#app *, #sheet *, #tabbar *, #viewer:not([hidden]) *, #dview:not([hidden]) *")) {
    if (!vis(el) || el.closest(".chips")) continue;
    const b = r(el);
    if (b.right > W + 1 && el.children.length === 0) { bad.push(`${name(el)} runs past the right edge`); break; }
  }
  const overlap = (a, b) => { const x = r(a), y = r(b); return x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1; };
  for (const cell of document.querySelectorAll(".cell")) {
    const t = cell.querySelector(".t"); if (!t || !vis(t)) continue;
    for (const btn of cell.querySelectorAll(".claim, .linkbtn, .pill, .v")) if (vis(btn) && overlap(t, btn)) bad.push(`${name(t)} overlaps ${name(btn)}`);
  }
  const dv = document.querySelector("#dview:not([hidden])");
  if (dv) { const t = dv.querySelector(".dvtitle"); for (const b of dv.querySelectorAll(".vbtn, .dvopen")) if (overlap(t, b)) bad.push(`design title ${name(t)} overlaps ${name(b)}`);
    const f = dv.querySelector(".dvframe"); if (!f || r(f).height < 200) bad.push("full-screen design has no room for the design"); }
  for (const c of document.querySelectorAll(".dcard")) { const f = c.querySelector(".dframe"); if (f && c.offsetParent && r(f).height < 150) bad.push("design card is too short to see the design"); }
  const h = document.querySelector("#sheet:not([hidden]) header h2");
  if (h) for (const btn of document.querySelectorAll("#sheet header .navbtn")) if (overlap(h, btn)) bad.push(`panel title ${name(h)} overlaps ${name(btn)}`);
  if (W < 700) for (const el of document.querySelectorAll("#app [data-act], #sheet [data-act], #tabbar a, #viewer:not([hidden]) [data-act], #dview:not([hidden]) [data-act], #dview:not([hidden]) a")) {
    if (!vis(el) || el.closest(".flow")) continue;
    const b = r(el); if (b.height < 32) bad.push(`tap target too small: ${name(el)} is ${Math.round(b.height)}px tall`);
  }
  const tab = document.querySelector("#tabbar"); const page = document.querySelector(".page");
  if (W < 1000 && tab && page && !document.querySelector("#sheet:not([hidden])")) {
    const pad = parseFloat(getComputedStyle(page).paddingBottom), th = r(tab).height;
    if (pad < th) bad.push(`bottom tab bar (${Math.round(th)}px) can hide the last row (page leaves ${Math.round(pad)}px)`);
  }
  const bar = document.querySelector(".claimbar");
  if (bar && page) { const sp = document.querySelector(".barspace"); if (!sp || r(sp).height < r(bar).height) bar && bad.push("claim bar can hide the last item (not enough space under the list)"); }
  if (bar && tab && W < 1000 && overlap(bar, tab)) bad.push("claim bar overlaps the tab bar");
  return [...new Set(bad)].slice(0, 6);
}
"""

pw = sync_playwright().start()
browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None, args=["--no-sandbox"])
FOUND = {}

VIEWS = ["home", "checklist", "guests", "more", "menu", "activities", "ideas", "budget", "claim"]
SHEETS = {"pinviewer": "[data-act=pin]", "none": None, "item": "[data-act=item]", "guest": "[data-act=guest]", "details": "[data-act=details]", "share": "[data-act=share]",
          "newparty": "[data-act=newparty]", "venue": "[data-act=venue]", "who": "[data-act=whoami]", "expense": "[data-act=addexp]",
          "designs": None, "designview": "[data-act=opendesign]", "designfail": None, "adddesign": "[data-act=adddesign]", "editdesign": "[data-act=design]",
          "designhelp": "[data-act=designhelp]", "calendar": "[data-act=addcal]", "maps": "[data-act=maps]", "addidea": "[data-act=addidea]", "nodesigns": None,
          "guestlink": "[data-act=guestlink]", "style": "[data-act=style]", "styled": None, "newstart": None, "newbasics": None, "newtheme": None, "newlook": None, "newchecklist": None, "newname": None, "claimpick": None, "guestfind": None, "guestresults": None, "guestanswer": None, "guestdone": None, "guestcal": None,
          "photoviewer": "[data-act=photo]", "photoedit": "[data-act=photo]", "nophotos": None, "addphotos": "[data-act=addidea]", "ideasphotos": None, "ideaspins": None}
NEW_CASES = ("newstart", "newbasics", "newtheme", "newlook", "newchecklist", "newname")
GUEST_CASES = ("guestfind", "guestresults", "guestanswer", "guestdone", "guestcal")
PHOTO_CASES = ("photoviewer", "photoedit", "nophotos", "addphotos")
DESIGN_CASES = PHOTO_CASES + ("designs", "designview", "designfail", "adddesign", "editdesign", "designhelp", "addidea", "nodesigns")

@settings(max_examples=int(sys.argv[1]) if len(sys.argv) > 1 else 120, deadline=None, suppress_health_check=list(HealthCheck), phases=[Phase.generate])
@given(width=st.integers(320, 1440), view=st.sampled_from(VIEWS), sheet=st.sampled_from(list(SHEETS)), long=st.booleans(), named=st.booleans())
def test_layout(width, view, sheet, long, named):
    ctx = browser.new_context(viewport={"width": width, "height": 860}, device_scale_factor=1, is_mobile=width < 700, has_touch=width < 700)
    page = ctx.new_page()
    pins = [{"id": f"pin{i}", "image": f"{BASE}/icon-180.png", "thumb": f"{BASE}/icon-180.png", "w": 564, "h": 564 + (i % 4) * 150, "color": "#e8d", "text": ("Long pin description " * (6 if long else 1)) if i % 2 else None, "url": f"https://www.pinterest.com/pin/{i}/"} for i in range(10)]
    board = json.dumps({"board": {"name": "Baby shower", "count": 10, "owner": "Ashleigh Morgan", "avatar": None, "url": "https://www.pinterest.com/ash/baby-shower/"}, "pins": pins})
    def router(route):
        u = route.request.url
        if "functions/v1/places?board=" in u: return route.fulfill(status=200, content_type="application/json", body=board, headers={"Access-Control-Allow-Origin": "*"})
        return route.continue_() if u.startswith(BASE) else route.abort()
    page.route("**/*", router)
    data = seed(long)
    if sheet == "nodesigns": data["designs"] = []
    if sheet == "nophotos": data["photos"] = []
    if sheet in ("styled", "guestdone"):  # a party with its own colors, serif headings and a header photo
        data["events"][0]["look"] = {"preset": None, "accent": "#2E8B8B", "bg": "#EEF6F6", "font": "serif", "photo": "2026-12-19T10:00:00Z"}
        data["look_photos"] = [{"event_id": "e1", "photo": PHOTO}]
    page.add_init_script(FAKE + f"""
      const __f = makeFake({json.dumps(data)});
      window.supabase = {{ createClient: () => __f.client }};
      {'localStorage.setItem("pp-me:e1", "Jen");' if named else ''}
    """)
    page.add_init_script("window.addEventListener('DOMContentLoaded',()=>{window.PARTY_CONFIG={supabaseUrl:'https://example.supabase.co',supabaseKey:'pk'}})")
    if sheet in NEW_CASES:  # the new party steps live at /?new
        page.add_init_script(f"localStorage.setItem('pp-parties', JSON.stringify([{{code:'GROWN7',name:{json.dumps(data['events'][0]['name'])},kind:'Baby shower'}}]))")
        page.goto(f"{BASE}/index.html?new")
        page.wait_for_selector("h1", timeout=5000)
        page.wait_for_timeout(100)
        target = NEW_CASES.index(sheet)
        if target >= 1: page.evaluate("document.querySelector('[data-act=obtpl]').click()"); page.wait_for_timeout(60)
        if target >= 2: page.evaluate(f"document.querySelector('#obForm [name=name]').value = {json.dumps(data['events'][0]['name'])}")
        for _ in range(target - 1):
            page.evaluate("document.getElementById('obForm').requestSubmit()"); page.wait_for_timeout(60)
        problems = page.evaluate(CHECK)
        for p in problems:
            key = "".join(ch for ch in p if not ch.isdigit())[:90]
            FOUND.setdefault(key, (p, dict(width=width, view="new party", sheet=sheet, long=long)))
        ctx.close()
        return
    if sheet in GUEST_CASES:  # the guest RSVP page is its own page, reached with ?g=
        page.goto(f"{BASE}/index.html?g=GST4KW")
        page.wait_for_selector("h1", timeout=5000)
        if sheet != "guestfind":
            page.evaluate("(() => { const f = document.querySelector('#gfind'); f.elements.gname.value = 'Mary Brittany'; f.requestSubmit(); })()")
            page.wait_for_timeout(120)
        if sheet in ("guestanswer", "guestdone", "guestcal"):
            page.evaluate("document.querySelector('[data-act=gpick]')?.click()"); page.wait_for_timeout(80)
            page.evaluate("document.querySelector('[data-act=gans][data-v=Yes]')?.click()"); page.wait_for_timeout(80)
            if long: page.evaluate("document.querySelector('#ganswer textarea').value = 'Bringing a plus-one '.repeat(10)")
        if sheet in ("guestdone", "guestcal"):
            page.evaluate("document.querySelector('#ganswer').requestSubmit()"); page.wait_for_timeout(120)
        if sheet == "guestcal":
            page.evaluate("document.querySelector('[data-act=gcal]')?.click()"); page.wait_for_timeout(120)
        problems = page.evaluate(CHECK)
        for p in problems:
            key = "".join(ch for ch in p if not ch.isdigit())[:90]
            FOUND.setdefault(key, (p, dict(width=width, view="guest page", sheet=sheet, long=long)))
        ctx.close()
        return
    page.goto(f"{BASE}/index.html?k=GROWN7#{view}")
    page.wait_for_selector("h1", timeout=5000)
    page.wait_for_timeout(150)
    if not named:  # first visit shows the name picker; close it unless we are testing it
        if sheet != "who": page.evaluate("document.querySelector('[data-act=close]')?.click()")
    sel = SHEETS[sheet]
    if sel:
        target = sel
        if sheet in ("item", "guest", "expense"):
            page.evaluate(f"location.hash = '{ {'item': 'checklist', 'guest': 'guests', 'expense': 'budget'}[sheet] }'")
            page.wait_for_timeout(80)
        if sheet == "guestlink":
            page.evaluate("location.hash='guests'"); page.wait_for_timeout(80)
        if sheet in ("details", "share", "newparty", "who", "style"):
            page.evaluate("location.hash='more'"); page.wait_for_timeout(80)
        if sheet == "pinviewer":
            page.evaluate("location.hash='ideas'"); page.wait_for_timeout(250)
        if sheet in DESIGN_CASES:
            page.evaluate("location.hash='ideas'"); page.wait_for_timeout(250)
        if sheet in ("venue", "calendar", "maps"):
            page.evaluate("location.hash='home'"); page.wait_for_timeout(80)
        page.evaluate(f"document.querySelector('{target}')?.click()")
        page.wait_for_timeout(120)
    if sheet == "photoedit":
        page.evaluate("document.querySelector('#viewer [data-act=photoedit]')?.click()"); page.wait_for_timeout(120)
    if sheet == "nophotos":  # the "Add your own photos" card lives on the Photos tab
        page.evaluate("location.hash='ideas'"); page.wait_for_timeout(250)
        page.evaluate("document.querySelector('[data-act=ideastab][data-v=photos]')?.click()"); page.wait_for_timeout(250)
    if sheet in ("ideasphotos", "ideaspins"):  # the Photos and Pinterest tabs on Ideas
        page.evaluate("location.hash='ideas'"); page.wait_for_timeout(250)
        page.evaluate(f"document.querySelector('[data-act=ideastab][data-v={ {'ideasphotos': 'photos', 'ideaspins': 'pins'}[sheet] }]')?.click()"); page.wait_for_timeout(250)
    if sheet == "claimpick":
        page.evaluate("location.hash='claim'"); page.wait_for_timeout(80)
        page.evaluate("document.querySelectorAll('[data-act=pick]').forEach((b, i) => i < 2 && b.click())"); page.wait_for_timeout(80)
    if sheet in ("designs", "designfail", "nodesigns"):
        page.evaluate("location.hash='ideas'"); page.wait_for_timeout(250)
        if sheet == "designfail": page.evaluate("document.querySelectorAll('.dfail').forEach(n => n.hidden = false)")
    problems = page.evaluate(CHECK)
    for p in problems:
        key = "".join(ch for ch in p if not ch.isdigit())[:90]
        FOUND.setdefault(key, (p, dict(width=width, view=view, sheet=sheet, long=long)))
    ctx.close()

try:
    test_layout()
finally:
    print(f"\nDistinct layout problems: {len(FOUND)}")
    for k, (p, ex) in FOUND.items():
        print(f"• {p}\n  e.g. {ex}")
    browser.close(); pw.stop(); srv.shutdown()
