/* Boarding and bus fares, and where the bus is. Needs fresh demo data, and the app started with
   ZAMBOX_API_KEY=testkey SMS_TEST_URL=http://127.0.0.1:54500 next to tests/sms-stub.mjs: node tests/bus.mjs http://localhost:3230 http://127.0.0.1:54500 */
import { chromium } from "playwright-core"; import { flat } from "./street-stub.mjs";
const [base, stub] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 300)); };
const FAR = { latitude: -15.3600, longitude: 28.3228, accuracy: 12 }, NEAR = { latitude: -15.3830, longitude: 28.3228, accuracy: 12 }; // 3 km and 500 m north of the demo pick-up point at the market
const person = async (login, geo) => {
  const c = await b.newContext({ viewport: { width: 1360, height: 900 }, ...(geo && { geolocation: geo, permissions: ["geolocation"] }) }); await c.route(/tile\.openstreetmap\.org|openfreemap\.org|arcgisonline\.com|arcgis\.com/, (r) => r.abort()); await flat(c); // no map pictures needed
  const p = await c.newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p;
};
// The map's worker request can stay open in the browser after a second visit, so wait for the page and then only briefly for quiet.
const settle = (p) => p.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
const go = async (p, x) => { await p.goto(base + x, { waitUntil: "load" }); await settle(p); }; const sent = async () => (await fetch(stub + "/__sent")).json(); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const good = async (p, form) => { await p.locator(`${form} .note.good, ${form} .note.bad`).first().waitFor(); return (await p.locator(`${form} .note.good, ${form} .note.bad`).first().innerText()).trim(); };

// ---- Boarding and bus fares
const acc = await person("accountant@demo.local"); await go(acc, "/app/invoices/new");
ok("Create invoices offers boarding and bus fares", await acc.locator("#extras").count() === 1); let left = await acc.innerText("#extras-left"); ok("with what is still to bill this term", /3 to bill for boarding, 3 to bill for bus fares/.test(left), left);
const many = acc.locator("section", { hasText: "Bill a whole class" }); ok("billing a class adds them by default", await many.locator("input[name=extras]").isChecked());
await many.locator("select[name=class]").selectOption({ index: 1 }); await many.locator("input[name=title]").fill("Activity fees"); await many.locator("button.primary").click(); let msg = await good(acc, "section:has-text('Bill a whole class')"); ok("the class is billed", /invoices created/.test(msg), msg);
await go(acc, "/app/invoices/new"); left = await acc.innerText("#extras-left"); ok("the rider in that class is billed already", /3 to bill for boarding, 2 to bill for bus fares/.test(left), left);
await acc.locator("#extras button.primary").click(); msg = await good(acc, "#extras"); ok("the rest are billed on their own", /^5 invoices created: 3 for boarding, 2 for bus fares\.$/.test(msg), msg);
await go(acc, "/app/invoices/new"); ok("nobody is left", /already billed/.test(await acc.innerText("#extras-left"))); await acc.locator("#extras button.primary").click(); msg = await good(acc, "#extras"); ok("billing again makes nothing", /already billed for it/.test(msg), msg);
await go(acc, "/app/invoices?q=Boarding"); const links = await acc.locator("main a[href^='/app/invoices/']").filter({ hasText: /^INV-/ }).evaluateAll((l) => l.map((x) => x.getAttribute("href"))); let inv = "";
for (const h of links) { await go(acc, h); inv = await acc.innerText("main"); if (/Boarding: /.test(inv)) break; } ok("five invoices for boarding and bus fares", links.length === 5, links.length);
ok("an invoice names the hostel and room, at the room's cost", /Boarding: Lakeview House, Room \d/.test(inv) && /90/.test(inv) && /Boarding \(hostel\)/.test(inv), inv.slice(0, 600));


// ---- SMS to spend, and texts when the bus is near
const admin = await person("admin@demo.local"); await go(admin, "/app/sms"); await admin.selectOption("#sms-pack", "sms-200"); await admin.fill("#sms-ref", "AIRTEL.77120"); await admin.locator("#buy button.primary").click(); await admin.locator("#buy .note").first().waitFor();
const owner = await person("owner@demo.local"); await go(owner, "/platform/payments"); await owner.locator("section", { hasText: "SMS bundle: 200" }).getByRole("button", { name: "Confirm payment" }).click(); await owner.getByText("No design payments are waiting.").waitFor();
await go(admin, "/app/hostel-allocations"); ok("hostel places link to billing", await admin.getByRole("link", { name: "Bill fees" }).count() === 1);
await go(admin, "/app/sms"); ok("texts about the bus go by themselves until the school says no; \"has left\" only when asked", (await admin.isChecked("input[name=bus]")) && !(await admin.isChecked("input[name=busStart]"))); await admin.check("input[name=bus]"); await admin.locator("form:has(input[name=bus]) button").click(); await admin.locator("form:has(input[name=bus]) .note.good").waitFor(); ok("the school can text parents when the bus is near", true);

// ---- The parent before the trip
const parent = await person("parent@demo.local"); await go(parent, "/app/bus"); ok("no bus on the road yet", await parent.locator("#bus-none").count() === 1);
const kid = (await parent.locator("#bus-spots [data-spot] b").first().innerText()).trim(); ok("the parent's child has a pick-up point", !!kid && await parent.locator("[data-picker]").count() === 1);
const teacher = await person("teacher@demo.local"); await go(teacher, "/app/bus"); ok("teachers don't watch the buses", /denied/.test(teacher.url())); await go(teacher, "/app/bus/live"); ok("nor fetch them", /denied/.test(teacher.url()));

// ---- The driver starts the trip, 3 km away
const driver = await person("driver@demo.local", FAR); await go(driver, "/app/bus/drive");
ok("the driver's own bus is chosen", /North road · SCH 001 \(your bus\)/.test(await driver.locator("#trip-route option:checked").innerText()));
await driver.check("input[name=kind][value=pickup]"); await driver.getByRole("button", { name: "Start the trip" }).click(); await driver.locator("#bus-drive").waitFor(); await driver.locator("#drive-state[data-state=ok]").waitFor({ timeout: 30000 }); ok("the phone shares where the bus is", /Sharing where the bus is/.test(await driver.innerText("#drive-state")));
ok("the driver sees the children on the route", await driver.locator("[data-rider]").count() === 3);
await sleep(11000); await go(parent, "/app/bus"); let spot = await parent.innerText("#bus-spots"); ok("the parent sees the bus and how far it is", await parent.locator("[data-trip]").count() === 1 && /The bus is about \d+ minutes away \(3\.\d km\)/.test(spot), spot);
await parent.locator(".bm-bus").waitFor(); const pins = [await parent.locator(".bm-bus").count(), await parent.locator(".bm-spot").count()]; ok("on the map", pins[0] === 1 && pins[1] >= 1, pins);
const s0 = (await sent()).length;
// ---- 500 m from the pick-up point
await driver.context().setGeolocation(NEAR); await sleep(12000);
await parent.waitForTimeout(11000); spot = await parent.innerText("#bus-spots"); ok("the page follows the bus by itself", /\(\d{3} m\)/.test(spot), spot);
await go(parent, "/app/alerts"); await parent.getByText(/The bus is about/).first().waitFor().catch(() => {}); const al = await parent.innerText("main"); ok("the parent is told the bus is near", new RegExp(`The bus is about \\d+ minutes from ${kid}'s pick-up point\\.`).test(al), al.slice(0, 400));
let got = (await sent()).slice(s0); ok("and gets an SMS", got.length === 1 && new RegExp(`^Greenhill Academy: The bus is about \\d+ minutes from ${kid}'s pick-up point\\.$`).test(got[0].body ?? got[0].message), JSON.stringify(got));
await driver.context().setGeolocation({ ...NEAR, latitude: NEAR.latitude - 0.002 }); await sleep(12000); ok("only once a trip", (await sent()).length === s0 + 1);
ok("the driver sees a family was told", /Families told: 1/.test(await driver.innerText("#drive-state")), await driver.innerText("#drive-state"));
// The driver saves a pick-up point where the bus stands
const noSpot = driver.locator("[data-rider]", { hasText: "No pick-up point yet" }).first(); ok("one child has no pick-up point yet", await noSpot.count() === 1);
const rid = await noSpot.getAttribute("data-rider"); const row = driver.locator(`[data-rider="${rid}"]`); await row.getByRole("button", { name: "Save this spot as the pick-up point" }).click(); await row.locator(".note.good").waitFor(); await settle(driver); ok("the driver saves it where the bus is", await driver.locator("[data-rider]", { hasText: "No pick-up point yet" }).count() === 0);

// ---- The school watches, and can end a forgotten trip
await go(admin, "/app/bus"); ok("the school sees the bus", await admin.locator("[data-trip]").count() === 1 && await admin.locator("#bus-spots").count() === 0);
await go(admin, "/app/bus/spots"); ok("every child on the route has a pick-up point now", /3 \/ 3 children have a pick-up point/.test(await admin.innerText("main")));
const det = admin.locator("details[id^=spot-]").first(); await det.locator("summary").click(); await det.locator(".bm[data-ready]").waitFor(); await det.locator(".bm").click({ position: { x: 120, y: 90 } }); await det.getByRole("button", { name: "Save the pick-up point" }).click(); await det.locator(".note.good, .note.bad").first().waitFor(); msg = await det.locator(".note.good, .note.bad").first().innerText(); ok("the school moves a pick-up point on the map", /The pick-up point is saved/.test(msg), msg);
await go(admin, "/app/bus/drive"); ok("the school sees who is on the road", /On the road now/.test(await admin.innerText("main"))); await admin.locator("section", { hasText: "On the road now" }).getByRole("button", { name: "End the trip" }).click(); await settle(admin);
const ended = await driver.locator("#drive-state[data-state=ended]").waitFor({ timeout: 40000 }).then(() => true, () => false); ok("the driver's phone sees the trip ended within 30 seconds, even standing still", ended, await driver.innerText("#drive-state"));
await go(parent, "/app/bus"); ok("parents no longer see the bus", await parent.locator("#bus-none").count() === 1);

// ---- The parent moves the pick-up point
const pk = parent.locator("[data-picker]"); await pk.locator(".bm[data-ready]").waitFor(); await pk.locator(".bm").click({ position: { x: 200, y: 120 } }); await pk.getByRole("button", { name: "Save the pick-up point" }).click(); await pk.locator(".note.good, .note.bad").first().waitFor(); msg = await pk.locator(".note.good, .note.bad").first().innerText(); ok("the parent sets their child's pick-up point", /The pick-up point is saved/.test(msg), msg);
await go(acc, "/app/bus"); ok("the accountant doesn't watch the buses", /denied/.test(acc.url()));
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
