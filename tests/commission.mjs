/* The owner's commission agreements and records, and kinds of charge on invoices. Run it after tests/lenco.mjs, so there are online payments:
   node tests/commission.mjs http://localhost:3230 */
import { chromium } from "playwright-core";
const [base] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 300)); };
const login = async (who) => { const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok("no page error", false, e.message)); p.on("dialog", (d) => d.accept()); await p.goto(base + "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const text = (p) => p.locator("main").innerText();

// The owner sees the agreement for every school, carried over from the 1%, and the payments Lenco made in its sandbox, owing nothing.
const own = await login("owner@demo.local"); const go = (x) => own.goto(base + x, { waitUntil: "networkidle" });
await go("/platform/commission"); let t = await text(own);
ok("the menu leads to Commission", await own.locator("nav a[href='/platform/commission']").count() === 1);
ok("the agreement for every school is 1%", /Every other school/.test(t) && /1%/.test(t), t.slice(0, 400));
ok("online payments have records, with Lenco and its fee", /Lenco/.test(t) && /paid by the payer/.test(t), t.slice(0, 600));
ok("sandbox payments owe nothing", /Test, not owed/.test(t));

// A school of its own: 2% plus K1 a payment, at least K3, on school fees and exams only.
const gv = await own.locator("#new select[name=school] option").evaluateAll((o) => o.find((x) => /Greenhill/.test(x.textContent))?.value); await own.selectOption("#new select[name=school]", gv); await own.selectOption("#new select[name=model]", "both");
await own.fill("#new [name=percent]", "2"); await own.fill("#new [name=fixed]", "1"); await own.fill("#new [name=minimum]", "3"); await own.fill("#new [name=currency]", "ZMW");
for (const k of ["registration", "transport", "uniform", "event", "service", "other"]) await own.uncheck(`#new input[name=types][value=${k}]`);
await own.fill("#new [name=note]", "Agreed on the phone"); await own.getByRole("button", { name: "Save agreement" }).click(); await own.locator("#new .note").first().waitFor();
const said = await own.locator("#new .note").first().innerText(); ok("a school's own agreement is saved", /Saved\. From .*2% plus ZMW 1 a payment, at least ZMW 3/.test(said), said);
await go("/platform/commission"); t = await text(own); ok("it is listed for that school", /Greenhill[\s\S]*2% plus ZMW 1 a payment/.test(t) && /School fees, Examination fees/.test(t), t.slice(0, 800));
// A wrong one is refused and says why.
await own.selectOption("#new select[name=model]", "percent"); ok("the browser stops a percentage above 100", await own.locator("#new [name=percent]").getAttribute("max") === "100"); await own.locator("#new [name=percent]").evaluate((e) => e.removeAttribute("max")); await own.fill("#new [name=percent]", "120"); await own.getByRole("button", { name: "Save agreement" }).click(); await own.locator("#new .note.bad").waitFor();
ok("and the server refuses one too", /at most 100/.test(await own.locator("#new .note.bad").innerText()));
// Past payments: running it twice adds nothing twice.
await go("/platform/commission"); await own.getByRole("button", { name: "Work out commission on past payments" }).click(); await own.locator(".note.good").first().waitFor(); const once = await own.locator(".note.good").first().innerText();
await go("/platform/commission"); await own.getByRole("button", { name: "Work out commission on past payments" }).click(); await own.locator(".note.good").first().waitFor(); const twice = await own.locator(".note.good").first().innerText();
ok("past payments are worked out once", /past payments|already has its record/.test(once) && /already has its record/.test(twice), `${once} | ${twice}`);
// The school's page says which agreement it follows, and the payments page names the commission instead of a fixed 1%.
const schools = await (await own.goto(base + "/platform/schools", { waitUntil: "networkidle" }), own.locator("main a[href^='/platform/schools/']").evaluateAll((a) => a.map((x) => [x.textContent, x.getAttribute("href")])));
const green = schools.find(([n]) => /Greenhill/.test(n))?.[1]; await go(green); t = await text(own); ok("the school's page shows its agreement", /Commission[\s\S]*2% plus ZMW 1 a payment/.test(t), t.slice(0, 900));
await go("/platform/payments"); t = await own.locator("#fee-share").innerText(); ok("the payments page shows the commission, not a fixed 1%", /Your commission/.test(t) && !/Your 1%/.test(t), t.slice(0, 400));

// The school: fee types and invoice lines have a kind of charge.
const adm = await login("admin@demo.local"); await adm.goto(base + "/app/fee-types/new", { waitUntil: "networkidle" });
ok("a fee type has a kind of charge", await adm.locator("select[name=category] option[value=exam]").count() === 1);
await adm.fill("[name=name]", "Mock exams"); await adm.selectOption("select[name=category]", "exam"); await adm.locator("main form button.primary").click(); await adm.waitForLoadState("networkidle");
await adm.goto(base + "/app/fee-types", { waitUntil: "networkidle" }); ok("and it is listed with it", /Mock exams[\s\S]*Examination fees/.test(await text(adm)));
await adm.goto(base + "/app/invoices/new", { waitUntil: "networkidle" }); const one = adm.locator("form:has([name=l0])");
const st = await adm.locator("#student"); await st.fill("a"); await adm.locator("[role=option]").first().click();
await one.locator("[name=title]").fill("Trip and exams"); await one.locator("[name=l0]").fill("School trip"); await one.locator("[name=c0]").selectOption("event"); await one.locator("[name=a0]").fill("150");
await one.locator("[name=l1]").fill("Mock exam"); await one.locator("[name=c1]").selectOption("exam"); await one.locator("[name=a1]").fill("50");
await one.getByRole("button", { name: "Create invoice" }).click(); await adm.waitForURL(/\/app\/invoices\/[0-9a-f-]{36}$/); t = await text(adm);
ok("an invoice line shows its kind of charge", /School trip · School events/.test(t) && /Mock exam · Examination fees/.test(t), t.slice(0, 700));

await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
