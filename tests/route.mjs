/* The best way for the driver: the school on the map, traffic, ways to choose from, stops ticked off, and the bus itself. Needs fresh demo data, and the app
   started with MAPBOX_TOKEN=test MAPBOX_TEST_URL=http://127.0.0.1:54511 next to: node tests/routing-stub.mjs 54511 ways
   node tests/route.mjs http://localhost:3340 [folder for pictures; with it, the real street map is drawn] */
import { chromium } from "playwright-core"; import { flat, streets } from "./street-stub.mjs";
const [base, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const START = { latitude: -15.3600, longitude: 28.3128, accuracy: 10 }; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const person = async (login, geo, size = { width: 1360, height: 900 }) => {
  const c = await b.newContext({ viewport: size, ...(geo && { geolocation: geo, permissions: ["geolocation"] }) }); if (!pics) await c.route(/tile\.openstreetmap\.org|openfreemap\.org|arcgisonline\.com|arcgis\.com/, (r) => r.abort()); await flat(c);
  await c.addInitScript(() => { window.__said = []; Object.defineProperty(window, "speechSynthesis", { value: { speak: (u) => window.__said.push(u.text), cancel() {}, getVoices: () => [] } }); }); // what the voice says
  const p = await c.newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p;
};
const settle = (p) => p.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {}); const go = async (p, x) => { await p.goto(base + x, { waitUntil: "load" }); await settle(p); };
const shot = async (p, name) => { if (!pics) return; await p.locator(".bm[data-drawn], .b3[data-drawn]").first().waitFor({ timeout: 15000 }).catch(() => {}); await sleep(1500); await p.screenshot({ path: `${pics}/${name}.png`, fullPage: true }); };
const admin = await person("admin@demo.local"), driver = await person("driver@demo.local", START, { width: 412, height: 900 }), parent = await person("parent@demo.local");

// ---- The school goes on the map
await go(admin, "/app/bus/spots"); const place = admin.locator("#school-place"); ok("the school isn't on the map yet", /Not on the map yet/.test(await place.innerText())); await place.locator("summary").click(); await place.locator(".bm[data-ready]").waitFor();
await place.locator(".bm").click({ position: { x: 300, y: 250 } }); await place.getByRole("button", { name: "Save where the school is" }).click(); await place.locator(".note").first().waitFor(); ok("the school saves where it is", /The place of the school is saved/.test(await place.innerText()), await place.innerText());

const parentSees = async () => { await go(parent, "/app/bus"); return parent.locator("[data-trip]").count(); };
// ---- The driver starts: the stops, the ways, the traffic
await go(driver, "/app/bus/drive"); await driver.check("input[name=kind][value=dropoff]"); ok("the afternoon trip starts at the school", /starts at the school/.test(await driver.innerText("#trip-start-state")));
await driver.check("input[name=kind][value=pickup]"); await driver.locator("#trip-start").getByRole("button", { name: "Use where I am now" }).click(); await driver.locator("#trip-start-state", { hasText: "A new place" }).waitFor();
await driver.locator("#bus-preview [data-preview]").nth(1).waitFor(); const pre = await driver.innerText("#bus-preview"); ok("the driver is told the app learns from the trips", (await driver.getAttribute("#bus-learned", "data-trips")) === "0" && /learns from every trip/.test(pre)); ok("before the start: the roads to the first stop, and why", /Best roads to the first stop/.test(pre) && /Take Kamloops Road\./.test(pre) && /The whole trip takes about \d+ minutes \([\d.]+ km\)\. 1\. .+ · 2\. /.test(pre), pre);
ok("on the map too, the other one with its time", await driver.locator("#trip-start path.bm-other").count() === 1 && /^([+-]\d+ min|same time)$/.test((await driver.locator("#trip-start .bm-way-tip").innerText()).trim())); await shot(driver, "before"); ok("nothing started yet", await parentSees() === 0);
const asked = []; let ways = []; driver.on("response", async (r) => { if (!r.url().includes("/app/bus/way") || !r.url().includes("choices=1")) return; asked.push(r.url()); try { ways = (await r.json()).ways ?? []; } catch { /* page moved on */ } });
await driver.getByRole("button", { name: "Start the trip" }).click(); await driver.locator("#bus-ways [data-way]").nth(1).waitFor();
const cards = await driver.locator("#bus-ways [data-way]").allInnerTexts(); ok("two ways to the next stop, the fastest first", cards.length === 2 && /Fastest now/.test(cards[0]) && /Another way/.test(cards[1]), cards.join(" | "));
ok("each with minutes, distance, road and traffic", cards.every((x) => /\d+ min · [\d.]+ k?m/.test(x) && /via \w+/.test(x) && /traffic/i.test(x)), cards.join(" | ")); ok("and how much later than usual", /\+4 min more than usual/.test(cards.join(" ")), cards.join(" | "));
const m = driver.locator("#bus-drive"); await m.locator(".bm-bus svg").waitFor(); ok("a drawn bus on the map, the school at the end", await m.locator("[data-mark=school]").count() === 1 && await m.locator(".bm-bus").count() === 1);
ok("traffic on the way, and the other way in grey", await m.locator("path.bm-jam3").count() > 0 && await m.locator("path.bm-other").count() === 1, [await m.locator("path.bm-jam3").count(), await m.locator("path.bm-other").count()]);
await shot(driver, "driver"); ok("the grey way shows its time difference", /min|same time/.test(await m.locator(".bm-way-tip").first().innerText())); await driver.locator("[data-way='1']").click(); ok("the driver takes the other way", (await driver.locator("[data-way='1']").getAttribute("aria-pressed")) === "true" && await m.locator("path.bm-other").count() === 1);
const g = await driver.locator("#bus-gmaps").getAttribute("href"); ok("or is guided by Google Maps to the stop", /destination=-15\.\d+,28\.\d+&travelmode=driving/.test(g), g);
const over = await driver.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok("the page fits a phone", over <= 0, over);

// ---- The voice: the stop, the reason, each turn, and a new way when the bus leaves the way
const said = () => driver.evaluate(() => window.__said); const heard = async (re, ms = 12000) => { for (let i = 0; i < ms / 300; i++) { if ((await said()).some((x) => re.test(x))) return true; await sleep(300); } return false; };
ok("the voice begins by itself: the next stop with the name of its place, the road and why", await heard(/^Next stop: \w+ \w+, Market\. Take Kamloops Road\. (It is \d+ minutes? faster than Great East Road\.|It takes about the same time)/), JSON.stringify(await said()));
ok("choosing the other way, it says that", await heard(/^Take Great East Road\./), JSON.stringify(await said())); ok("the arrow shows the turn and how far", /\d+(\.\d)? k?m\s*Turn right onto Church Road/.test(await driver.innerText("#bus-guide")), await driver.innerText("#bus-guide"));
const at = async (i, off = 0) => { const [la, lo] = ways[1].line[i]; await driver.context().setGeolocation({ latitude: la + off, longitude: lo + off, accuracy: 8 }); await sleep(900); };
await at(2); await at(5); await at(8); ok("400 metres before the turn it says so", await heard(/^In 400 meters, Turn right onto Church Road\.$/), JSON.stringify(await said())); await at(9); await at(10); ok("and at the turn", await heard(/^Turn right onto Church Road\.$/), JSON.stringify(await said()));
const all = await said(); ok("each sentence once", all.filter((x) => /^In 400 meters, Turn right/.test(x)).length === 1, JSON.stringify(all)); await shot(driver, "voice");
const was = asked.length; for (let i = 0; i < 4; i++) await at(11, 0.004 + i * 0.0003); ok("off the way: a new one from where the bus is", await heard(/^New way\. Take /) && asked.length > was && /lat=-15\.\d+&lng=28\.\d+/.test(asked.at(-1)), JSON.stringify([asked.slice(was), (await said()).slice(-3)]));
const n0 = (await said()).length; await driver.locator("#bus-voice").click(); await driver.locator("[data-way='1']").click(); await sleep(300); ok("the voice can be stopped", (await said()).length === n0); await driver.locator("#bus-voice").click(); ok("and started again", (await said()).length === n0 + 1);
await driver.context().setGeolocation(START); await sleep(1500);

// ---- The bus drives: it turns and glides, and is the same bus
await m.locator(".bm-bus").evaluate((x) => { x.dataset.same = "1"; }); await driver.context().setGeolocation({ ...START, longitude: START.longitude + 0.002 }); await sleep(3500); // it turns while it drives, for 2.5 seconds at most
const turn = await m.locator(".bm-turn").evaluate((x) => x.style.transform); const deg = ((Number(turn.match(/-?[\d.]+/)?.[0]) % 360) + 360) % 360; ok("driving east, the bus faces east", Math.abs(deg - 90) <= 3, turn); ok("the same bus moved", await m.locator(".bm-bus[data-same]").count() === 1);
await go(parent, "/app/bus"); ok("the parent sees the way, the traffic and the bus", await parent.locator("#bus-watch path.bm-jam3").count() > 0 && await parent.locator("#bus-watch .bm-bus svg").count() === 1 && /Standing still/.test(await parent.innerText("#bus-watch"))); await shot(parent, "parent");

// ---- The same in 3D: the next turn on a card and on the map, and the other way with its time
if (!pics) for (const p of [driver, parent]) await streets(p.context()); await m.locator("[data-view-button='3d']").click(); await m.locator(".b3[data-ready]").waitFor(); const taken = () => driver.locator("[data-way][aria-pressed=true]").getAttribute("data-way"); const w0 = await taken(); const near = ways[Number(w0)].line[8];
await driver.context().setGeolocation({ latitude: near[0], longitude: near[1], accuracy: 8 }); await m.locator("[data-mark=turn]").waitFor(); const c3 = (await m.locator(".b3-card[data-sign=turn]").innerText()).trim(); ok("in 3D: the next turn, what is left of the way and when the bus gets there", /^\d+(\.\d)? k?m\s+Turn right onto Church Road\.\s+\d+(\.\d)? k?m · \d+ min · \d\d:\d\d$/.test(c3), c3);
ok("the turn stands on the map too", /\d k?m\s*Church Road/.test(await m.locator("[data-mark=turn]").innerText()), await m.locator("[data-mark=turn]").innerText()); ok("the flat map's button is away", await m.locator("#bus-follow").count() === 0); await shot(driver, "driver-3d");
const cost = ((await m.locator("[data-mark=way]").textContent()) ?? "").trim(); ok("the other way has its time on it", /^([+-]\d+ min|same time)$/.test(cost), `${cost} ${await m.locator("[data-mark=way]").getAttribute("class")}`); /* textContent: the label hides for a moment when it would cover another one */ await m.locator("[data-mark=way]").dispatchEvent("click"); await driver.locator(`[data-way="${w0}"][aria-pressed=false]`).waitFor(); ok("and a tap on it takes it", (await taken()) !== w0);
await parent.locator("#bus-watch [data-view-button='3d']").click(); await parent.locator(".b3[data-ready]").waitFor(); ok("the parent sees it in 3D too, without the driver's turns", await parent.locator("[data-mark=bus]").count() === 1 && await parent.locator("[data-mark=turn]").count() === 0 && await parent.locator(".b3-card[data-sign=home]").count() === 1); await shot(parent, "parent-3d");
await m.locator("[data-view-button=map]").click(); await m.locator(".bm-bus").waitFor(); await driver.context().setGeolocation({ ...START, longitude: START.longitude + 0.002 }); await parent.locator("#bus-watch [data-view-button=map]").click(); await sleep(1500);

// ---- Stops ticked off
const first = await driver.locator("#bus-next h2").getAttribute("data-next"); await driver.getByRole("button", { name: "Done, next stop" }).click(); await driver.locator(`#bus-next h2:not([data-next="${first}"])`).waitFor();
ok("done: the next stop comes up", await driver.locator(`[data-rider="${first}"].done`).count() === 1); await driver.locator("#bus-ways [data-way]").nth(1).waitFor(); ok("with its own ways", await driver.locator("#bus-ways [data-way]").count() === 2);
await driver.locator(`[data-rider="${first}"]`).getByRole("button", { name: "Not done yet" }).click(); await driver.locator(`[data-rider="${first}"]:not(.done)`).waitFor(); ok("and can be put back", true);
await driver.getByRole("button", { name: "Find the best order again" }).click(); await driver.locator("#bus-drive .note.good", { hasText: "fastest order" }).waitFor(); ok("the order is found again from here", true);
for (let i = 0; i < 2; i++) { const id = await driver.locator("#bus-next h2").getAttribute("data-next"); await driver.getByRole("button", { name: "Done, next stop" }).click(); await driver.locator(`#bus-next h2:not([data-next="${id}"])`).waitFor(); }
ok("after the last child, the school", (await driver.locator("#bus-next h2").getAttribute("data-next")) === "school"); await go(parent, "/app/bus"); ok("the parent hears the bus has been there", /The bus has been at this stop/.test(await parent.innerText("#bus-spots")), await parent.innerText("#bus-spots"));
ok("the voice says: to the school", await heard(/^Every child is on the bus\. Now to the school\./)); await driver.getByRole("button", { name: "At the school, now home" }).click(); await driver.locator("#bus-next h2[data-next=home]").waitFor(); ok("then the driver is taken home", await heard(/^Every child is done\. Now drive home\./) && await driver.locator("#bus-ways [data-way]").count() === 2, JSON.stringify((await said()).slice(-2)));
await go(parent, "/app/bus"); ok("and parents don't see where the driver lives", await parent.locator("#bus-none").count() === 1 && await parent.locator("#bus-watch .bm-bus").count() === 0);
await driver.getByRole("button", { name: "End the trip" }).click(); await driver.locator("#trip-route").waitFor();
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
