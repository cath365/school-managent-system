/* GPS trackers, road times, the 3D map, and satellite pictures. Needs fresh demo data, and the app started with TRACKER_KEY=relay-test-key-0123456789
   and ROUTING_URL=http://127.0.0.1:54510 next to tests/routing-stub.mjs: node tests/gps.mjs http://localhost:3330 http://127.0.0.1:54510 */
import { chromium } from "playwright-core"; import { flat, streets } from "./street-stub.mjs";
const [base, routes] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0; const KEY = "relay-test-key-0123456789";
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const HOME = { lat: -15.3875, lng: 28.3228 }; const FAR = { lat: -15.3600, lng: 28.3228 }, NEAR = { lat: -15.3830, lng: 28.3228 }; // 3 km and 500 m north of the demo pick-up point
const person = async (login, size = { width: 1360, height: 900 }, solid = false) => {
  const c = await b.newContext({ viewport: size }); await c.route(/tile\.openstreetmap\.org|openfreemap\.org|arcgisonline\.com|arcgis\.com/, (r) => r.abort()); if (!solid) await flat(c); // the pictures aren't needed, only which ones are asked for
  const p = await c.newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p;
};
// The map's worker request can stay open in the browser after a second visit, so wait for the page and then only briefly for quiet.
const settle = (p) => p.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
const go = async (p, x) => { await p.goto(base + x, { waitUntil: "load" }); await settle(p); }; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const note = async (p, sel) => { await p.locator(`${sel} .note.good, ${sel} .note.bad`).first().waitFor(); return (await p.locator(`${sel} .note.good, ${sel} .note.bad`).first().innerText()).trim(); };
const send = (q, init) => fetch(`${base}/tracker?${new URLSearchParams(q)}`, init).then(async (r) => ({ status: r.status, text: await r.text() }));
const fix = (id, p, knots, more = {}) => send({ id, lat: p.lat, lon: p.lng, speed: knots, accuracy: 8, timestamp: Math.floor(Date.now() / 1000), ...more });

// ---- The school sets up the trackers
const admin = await person("admin@demo.local"); await go(admin, "/app/bus"); ok("Where is the bus links to GPS trackers", await admin.locator("main a[href='/app/bus/trackers']").count() === 1);
await go(admin, "/app/bus/trackers"); const card = admin.locator("section[id^=tracker-]", { hasText: "SCH 001" }); ok("the bus is listed, with its route", /North road/.test(await card.innerText()) && /No tracker yet/.test(await card.innerText()));
ok("the app address is shown", (await admin.innerText("#tracker-address")) === `${base}/tracker`, await admin.innerText("#tracker-address"));
ok("the relay is set up", /The tracker relay is set up/.test(await admin.innerText("#relay-state")));
await card.locator("input[name=tracker]").fill("35630 7042441013"); await card.getByRole("button", { name: "Save the IMEI" }).click(); let msg = await note(admin, "section[id^=tracker-]"); ok("a box's IMEI is saved", msg === "The tracker is saved.", msg);
await go(admin, "/app/bus/trackers"); ok("as a tracker box, spaces taken out", (await card.getAttribute("data-tracker")) === "356307042441013" && /Tracker box/.test(await card.innerText()), await card.innerText());
await card.locator("input[name=tracker]").fill("bad id!"); await card.getByRole("button", { name: "Save the IMEI" }).click(); msg = await note(admin, "section[id^=tracker-]"); ok("a strange id is refused", /letters and numbers/.test(msg), msg);

// ---- What the tracker address answers
let r = await send({ id: "bus-nobodyhasthiscodeatall", lat: FAR.lat, lon: FAR.lng }); ok("a tracker no bus has: 404", r.status === 404, JSON.stringify(r));
r = await fix("356307042441013", FAR, 0); ok("a box's IMEI without the relay key: 403", r.status === 403, JSON.stringify(r));
r = await fix("356307042441013", FAR, 0, { key: "wrong" }); ok("a wrong relay key: 401", r.status === 401, JSON.stringify(r));
r = await send({ id: "356307042441013", lat: "x" }, { headers: { "x-tracker-key": KEY } }); ok("no position: 400", r.status === 400, JSON.stringify(r));
r = await fetch(`${base}/tracker?key=${KEY}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ position: { latitude: FAR.lat, longitude: FAR.lng, speed: 0, accuracy: 6, fixTime: new Date().toISOString() }, device: { uniqueId: "356307042441013" } }) }).then(async (x) => ({ status: x.status, text: await x.text() }));
ok("the relay's JSON forwarding is taken", r.status === 200 && r.text === "OK", JSON.stringify(r));
await go(admin, "/app/bus/trackers"); ok("the page shows the box's last position", /Last position: .*Accurate to about 6 m/.test(await card.innerText()), await card.innerText());

// ---- The Traccar Client app instead: a code no one can guess
await card.getByRole("button", { name: "Make a code for the Traccar Client app" }).click(); msg = await note(admin, "section[id^=tracker-]"); ok("a code is made for the app", /A new code is made/.test(msg), msg);
await go(admin, "/app/bus/trackers"); const code = await card.getAttribute("data-tracker"); ok("it is long and random", /^bus-[a-z0-9]{20}$/.test(code ?? ""), code); ok("the box's old position is gone", /Nothing has come from this tracker yet/.test(await card.innerText()));
r = await fix("356307042441013", FAR, 0, { key: KEY }); ok("the old IMEI is no bus's now", r.status === 404, JSON.stringify(r));
r = await fix(code, FAR, 0); ok("the app sends without any key", r.status === 200, JSON.stringify(r));

// ---- On the road. A trip starts by itself on a school day in school hours; otherwise the driver starts it and puts the phone away.
const parent = await person("parent@demo.local"); const clock = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", weekday: "short", timeZone: "UTC" }).formatToParts(new Date());
const hour = Number(clock.find((x) => x.type === "hour").value), weekday = !["Sat", "Sun"].includes(clock.find((x) => x.type === "weekday").value); const school = weekday && hour >= 5 && hour < 19;
await sleep(1500); r = await fix(code, { lat: FAR.lat - 0.002, lng: FAR.lng }, 15); ok("the bus drives off", r.status === 200, JSON.stringify(r));
await go(parent, "/app/bus");
if (school) { ok("on a school day the tracker starts the trip by itself", await parent.locator("[data-trip] [data-source=tracker]").count() === 1, await parent.innerText("main")); }
else {
  ok("out of school hours the tracker starts nothing", await parent.locator("#bus-none").count() === 1, await parent.innerText("main"));
  const driver = await person("driver@demo.local"); await go(driver, "/app/bus/drive"); await driver.getByRole("button", { name: "Start the trip" }).click(); await driver.locator("#bus-drive").waitFor(); await driver.context().close(); // the phone goes in the pocket
  await sleep(1500); r = await fix(code, { lat: FAR.lat - 0.004, lng: FAR.lng }, 15); await go(parent, "/app/bus"); ok("the driver's trip is on the map from the tracker, with the phone away", await parent.locator("[data-trip]").count() === 1 && await parent.locator(".bm-bus").count() === 1, await parent.innerText("main"));
}
await sleep(1500); let spot = await parent.innerText("#bus-spots"); if (!/by road/.test(spot)) { await sleep(2000); await go(parent, "/app/bus"); spot = await parent.innerText("#bus-spots"); }
ok("the parent sees minutes and kilometres by road", /The bus is about \d+ minutes away \([34]\.\d km by road\)/.test(spot), spot);
const asked = await (await fetch(routes + "/__asked")).json(); ok("worked out by the routing service", asked.length >= 1 && /^\/table\/v1\/driving\/28\.322800,-15\.36\d+;/.test(asked[0]), JSON.stringify(asked));
// 500 m from the pick-up point: the family is told, once.
await sleep(1500); r = await fix(code, NEAR, 15); ok("the bus comes near", r.status === 200); await sleep(1000);
await go(parent, "/app/alerts"); await parent.getByText(/The bus is about \d+ minutes from|is about \d+ minutes from home/).first().waitFor({ timeout: 15000 }).catch(() => {}); const al = await parent.innerText("main"); ok("the parent is told the bus is near", /The bus is about \d+ minutes from \w+'s pick-up point\.|The bus with \w+ is about \d+ minutes from home\./.test(al), al.slice(0, 400));
await go(parent, "/app/bus"); spot = await parent.innerText("#bus-spots"); ok("and sees it close", /\(\d{3} m( by road)?\)/.test(spot), spot);

// ---- The map in 3D, or flat: kept for next time. The street map's squares are empty here
const view = parent.locator("#bus-watch .bm"); await parent.locator("#bus-watch .bm[data-ready]").waitFor(); ok("the flat map is a street map, with 3D beside it", (await view.getAttribute("data-view")) === "map" && await parent.locator("#bus-watch [data-view-button='3d']").count() === 1 && await parent.locator("#bus-watch [data-view-button=satellite]").count() === 0);
const p3 = await person("parent@demo.local", { width: 412, height: 900 }, true), street = await streets(p3.context()), w3 = p3.locator("#bus-watch"), solid = w3.locator(".b3"), followed = async () => !!(await solid.getAttribute("data-follow")), tap = (name) => w3.getByRole("button", { name }).click();
await go(p3, "/app/bus"); await w3.locator(".b3[data-ready]").waitFor(); ok("at first the map is in 3D, behind the bus", (await solid.getAttribute("data-view")) === "3d" && await followed()); const c3 = (await w3.locator(".b3-card").innerText()).trim();
ok("with the bus, the child's pick-up point, and when the bus comes", await w3.locator("[data-mark=bus]").count() === 1 && await w3.locator("[data-mark=spot]").count() >= 1 && /^\d+ min\s+\w+: pick-up point\s+\d{3} m( by road)?$/.test(c3), c3);
await tap("Show the whole way"); await w3.getByRole("button", { name: "Follow the bus" }).waitFor(); ok("the whole way on a tap", !(await followed())); await tap("Follow the bus"); await w3.getByRole("button", { name: "Show the whole way" }).waitFor(); ok("and back behind the bus", await followed());
const fills = () => p3.evaluate(() => { const r = document.querySelector(".b3-wrap").getBoundingClientRect(); return r.width >= innerWidth && r.height >= innerHeight; }); ok("the 3D map fits a phone", await p3.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0 && !(await fills()));
await tap("Big map"); await sleep(600); ok("the big map fills the screen", await fills()); await tap("Small map"); await sleep(600); ok("and is small again", !(await fills()));
await w3.locator("[data-view-button=map]").click(); await w3.locator(".bm[data-ready]").waitFor(); await go(p3, "/app/bus"); await w3.locator(".bm[data-ready]").waitFor(); ok("a parent who likes the flat map better gets it next time", await solid.count() === 0 && await w3.locator(".bm-bus").count() === 1);
await w3.locator("[data-view-button='3d']").click(); await w3.locator(".b3[data-ready]").waitFor(); street.on = false; await go(p3, "/app/bus"); await w3.locator(".bm[data-ready]").waitFor();
ok("when the street map doesn't answer, the flat map comes by itself, for this time only", await w3.locator(".bm-bus").count() === 1 && (await p3.evaluate(() => localStorage.getItem("bus-map-3d"))) === "3d");
// Where a place is chosen: satellite pictures too, to find the house
const pk = p3.locator("[data-picker]").first(), pv = pk.locator(".bm"); await pk.locator(".bm[data-ready]").waitFor(); await pk.locator("[data-view-button=satellite]").click(); await sleep(800); ok("satellite pictures on a tap where a place is chosen", (await pv.getAttribute("data-view")) === "satellite" && await pk.locator(".bm img[src*='World_Imagery']").count() > 0);
await go(p3, "/app/bus"); await pk.locator(".bm[data-ready]").waitFor(); ok("and still satellite next time", (await pv.getAttribute("data-view")) === "satellite");
await pk.locator("[data-view-button=map]").click(); await sleep(800); ok("back to the street map", (await pv.getAttribute("data-view")) === "map" && (await pk.locator(".bm img[src*='openstreetmap']").count() > 0 || await pk.locator(".leaflet-gl-layer").count() > 0)); await p3.context().close();
ok("the street map falls back to OpenStreetMap when OpenFreeMap doesn't answer", (await view.getAttribute("data-base")) === "osm", await view.getAttribute("data-base"));

// ---- The school sees it too, and ends the trip
await go(admin, "/app/bus"); ok("the school sees the bus", await admin.locator("[data-trip]").count() === 1);
await go(admin, "/app/bus/trackers"); ok("and the tracker's last position", /Last position: .*km\/h/.test(await card.innerText()), await card.innerText());
await go(admin, "/app/bus/drive"); await admin.locator("section", { hasText: "On the road now" }).getByRole("button", { name: "End the trip" }).click(); await settle(admin);
await go(parent, "/app/bus"); ok("ended, it is off the map", await parent.locator("#bus-none").count() === 1);
r = await fix(code, { lat: NEAR.lat + 0.003, lng: NEAR.lng }, 15); await go(parent, "/app/bus"); ok("and moving on straight after doesn't start another trip", await parent.locator("#bus-none").count() === 1);

// ---- The driver chooses where the trip starts: everyone is told the bus has left, and sees the way it will go
const drv = await person("driver@demo.local"); await go(drv, "/app/bus/drive"); const st = drv.locator("#trip-start"); await st.locator(".bm[data-ready]").waitFor();
ok("no place to start yet", /No place yet/.test(await drv.innerText("#trip-start-state")), await drv.innerText("#trip-start-state"));
ok("the map opens on the route's pick-up points", await st.locator("[data-mark=spot]").count() === 2, await st.locator("[data-mark]").count());
await st.locator(".bm").click({ position: { x: 160, y: 120 } }); ok("the driver taps where the trip starts", /A new place to start/.test(await drv.innerText("#trip-start-state")) && !!(await st.locator("input[name=lat]").inputValue()));
await drv.getByRole("button", { name: "Start the trip" }).click(); await drv.locator("#bus-drive").waitFor();
const order = await drv.locator("[data-n]").evaluateAll((l) => l.map((x) => x.getAttribute("data-n"))); ok("the driver sees the pick-up points in order", order.join(",") === "1,2", order);
ok("and the way on the map", await drv.locator("#bus-drive path.bm-plan").count() === 1 && await drv.locator("#bus-drive [data-mark=start]").count() === 1); await drv.context().close(); await sleep(2000);
await go(parent, "/app/alerts"); await parent.getByText(/The bus has left/).first().waitFor({ timeout: 15000 }).catch(() => {}); let told = await parent.innerText("main"); ok("the family is told the bus has left, and about when it reaches their child", /The bus has left (for the morning pick-up\. It should reach \w+'s pick-up point|school with \w+\. It should be home) in about \d+ minutes\./.test(told), told.slice(0, 500));
const mins = Number(told.match(/has left[^\n]*?in about (\d+) minutes/)?.[1]); ok("from a start near the route, in minutes that make sense", mins > 0 && mins < 60, mins);
await go(parent, "/app/bus"); const slow = Date.now(); await parent.locator("#bus-watch path.bm-plan").first().waitFor({ state: "attached", timeout: 30000 }).catch(() => {}); console.log(`(the map took ${Date.now() - slow} ms more)`); ok("the parent sees the way the bus will go", await parent.locator("#bus-watch path.bm-plan").count() === 1 && /Stop \d of 2 on the way/.test(await parent.innerText("#bus-spots")), await parent.innerText("#bus-spots"));
ok("but not the other children's pick-up points", await parent.locator("#bus-watch [data-mark=stop]").count() === 0); ok("with a key to the lines", /Where the bus went/.test(await parent.innerText("#bus-watch")) && /The way it will go/.test(await parent.innerText("#bus-watch")));
await go(admin, "/app/bus"); ok("the school sees the stops in order, and the start", await admin.locator("#bus-watch [data-mark=stop]").count() === 2 && await admin.locator("#bus-watch [data-mark=start]").count() === 1);
await go(admin, "/app/alerts"); await admin.getByText(/The bus has left on/).first().waitFor({ timeout: 15000 }).catch(() => {}); told = await admin.innerText("main"); ok("and is told the bus has left", /The bus has left on North road: (morning pick-up|afternoon drop-off)\./.test(told), told.slice(0, 400));
await go(admin, "/app/bus/drive"); await admin.locator("section", { hasText: "On the road now" }).getByRole("button", { name: "End the trip" }).click(); await settle(admin);
const drv2 = await person("driver@demo.local"); await go(drv2, "/app/bus/drive"); ok("next time the route starts where it did", /Where this route started last time/.test(await drv2.innerText("#trip-start-state"))); await drv2.context().close();

// ---- Who may set trackers
for (const who of ["receptionist@demo.local", "proprietor@demo.local", "driver@demo.local"]) { const p = await person(who); await go(p, "/app/bus/trackers"); ok(`${who.split("@")[0]} can't set trackers`, /denied/.test(p.url()), p.url()); await p.context().close(); }
const phone = await person("admin@demo.local", { width: 390, height: 800 }); await go(phone, "/app/bus/trackers"); const over = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok("the trackers page fits a phone", over <= 0, over);
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
