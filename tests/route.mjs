/* The best way for the driver: the school on the map, traffic, ways to choose from, stops ticked off, and the bus itself. Needs fresh demo data, and the app
   started with MAPBOX_TOKEN=test MAPBOX_TEST_URL=http://127.0.0.1:54511 next to: node tests/routing-stub.mjs 54511 ways
   node tests/route.mjs http://localhost:3340 [folder for pictures; with it, the real street map is drawn] */
import { chromium } from "playwright-core";
const [base, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const START = { latitude: -15.3600, longitude: 28.3128, accuracy: 10 }; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const person = async (login, geo, size = { width: 1360, height: 900 }) => {
  const c = await b.newContext({ viewport: size, ...(geo && { geolocation: geo, permissions: ["geolocation"] }) }); if (!pics) await c.route(/tile\.openstreetmap\.org|openfreemap\.org|arcgisonline\.com|arcgis\.com/, (r) => r.abort());
  const p = await c.newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p;
};
const settle = (p) => p.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {}); const go = async (p, x) => { await p.goto(base + x, { waitUntil: "load" }); await settle(p); };
const shot = async (p, name) => { if (!pics) return; await p.locator(".bm[data-drawn]").first().waitFor({ timeout: 15000 }).catch(() => {}); await sleep(1500); await p.screenshot({ path: `${pics}/${name}.png`, fullPage: true }); };
const admin = await person("admin@demo.local"), driver = await person("driver@demo.local", START, { width: 412, height: 900 }), parent = await person("parent@demo.local");

// ---- The school goes on the map
await go(admin, "/app/bus/spots"); const place = admin.locator("#school-place"); ok("the school isn't on the map yet", /Not on the map yet/.test(await place.innerText())); await place.locator("summary").click(); await place.locator(".bm[data-ready]").waitFor();
await place.locator(".bm").click({ position: { x: 300, y: 250 } }); await place.getByRole("button", { name: "Save where the school is" }).click(); await place.locator(".note").first().waitFor(); ok("the school saves where it is", /The place of the school is saved/.test(await place.innerText()), await place.innerText());

// ---- The driver starts: the stops, the ways, the traffic
await go(driver, "/app/bus/drive"); await driver.check("input[name=kind][value=dropoff]"); ok("the afternoon trip starts at the school", /starts at the school/.test(await driver.innerText("#trip-start-state")));
await driver.check("input[name=kind][value=pickup]"); await driver.locator("#trip-start").getByRole("button", { name: "Use where I am now" }).click(); await driver.locator("#trip-start-state", { hasText: "A new place" }).waitFor();
await driver.getByRole("button", { name: "Start the trip" }).click(); await driver.locator("#bus-ways [data-way]").nth(1).waitFor();
const cards = await driver.locator("#bus-ways [data-way]").allInnerTexts(); ok("two ways to the next stop, the fastest first", cards.length === 2 && /Fastest now/.test(cards[0]) && /Another way/.test(cards[1]), cards.join(" | "));
ok("each with minutes, distance, road and traffic", cards.every((x) => /\d+ min · [\d.]+ k?m/.test(x) && /via \w+/.test(x) && /traffic/i.test(x)), cards.join(" | ")); ok("and how much later than usual", /\+4 min more than usual/.test(cards.join(" ")), cards.join(" | "));
const m = driver.locator("#bus-drive"); await m.locator(".bm-bus svg").waitFor(); ok("a drawn bus on the map, the school at the end", await m.locator("[data-mark=school]").count() === 1 && await m.locator(".bm-bus").count() === 1);
ok("traffic on the way, and the other way in grey", await m.locator("path.bm-jam3").count() > 0 && await m.locator("path.bm-other").count() === 1, [await m.locator("path.bm-jam3").count(), await m.locator("path.bm-other").count()]);
await shot(driver, "driver"); await driver.locator("[data-way='1']").click(); ok("the driver takes the other way", (await driver.locator("[data-way='1']").getAttribute("aria-pressed")) === "true" && await m.locator("path.bm-other").count() === 1);
const g = await driver.locator("#bus-gmaps").getAttribute("href"); ok("or is guided by Google Maps to the stop", /destination=-15\.\d+,28\.\d+&travelmode=driving/.test(g), g);
const over = await driver.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok("the page fits a phone", over <= 0, over);

// ---- The bus drives: it turns and glides, and is the same bus
await m.locator(".bm-bus").evaluate((x) => { x.dataset.same = "1"; }); await driver.context().setGeolocation({ ...START, longitude: START.longitude + 0.002 }); await sleep(1500);
const turn = await m.locator(".bm-turn").evaluate((x) => x.style.transform); const deg = ((Number(turn.match(/-?\d+/)?.[0]) % 360) + 360) % 360; ok("driving east, the bus faces east", deg === 90, turn); ok("the same bus moved", await m.locator(".bm-bus[data-same]").count() === 1);
await go(parent, "/app/bus"); ok("the parent sees the way, the traffic and the bus", await parent.locator("#bus-watch path.bm-jam3").count() > 0 && await parent.locator("#bus-watch .bm-bus svg").count() === 1 && /Standing still/.test(await parent.innerText("#bus-watch"))); await shot(parent, "parent");

// ---- Stops ticked off
const first = await driver.locator("#bus-next h2").getAttribute("data-next"); await driver.getByRole("button", { name: "Done, next stop" }).click(); await driver.locator(`#bus-next h2:not([data-next="${first}"])`).waitFor();
ok("done: the next stop comes up", await driver.locator(`[data-rider="${first}"].done`).count() === 1); await driver.locator("#bus-ways [data-way]").nth(1).waitFor(); ok("with its own ways", await driver.locator("#bus-ways [data-way]").count() === 2);
await driver.locator(`[data-rider="${first}"]`).getByRole("button", { name: "Not done yet" }).click(); await driver.locator(`[data-rider="${first}"]:not(.done)`).waitFor(); ok("and can be put back", true);
await driver.getByRole("button", { name: "Find the best order again" }).click(); await driver.locator("#bus-drive .note.good", { hasText: "fastest order" }).waitFor(); ok("the order is found again from here", true);
for (let i = 0; i < 2; i++) { const id = await driver.locator("#bus-next h2").getAttribute("data-next"); await driver.getByRole("button", { name: "Done, next stop" }).click(); await driver.locator(`#bus-next h2:not([data-next="${id}"])`).waitFor(); }
ok("after the last child, the school", (await driver.locator("#bus-next h2").getAttribute("data-next")) === "school"); await go(parent, "/app/bus"); ok("the parent hears the bus has been there", /The bus has been at this stop/.test(await parent.innerText("#bus-spots")), await parent.innerText("#bus-spots"));
await driver.getByRole("button", { name: "End the trip" }).click(); await driver.locator("#trip-route").waitFor();
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
