/* Certificate and report card designs, and changing plan. Needs fresh demo data: node tests/papers.mjs http://localhost:3230 [folder for pictures] */
import { chromium } from "playwright-core";
const [base, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const person = async (login, width = 1280) => { const p = await (await b.newContext({ viewport: { width, height: 900 } })).newPage(); p.setDefaultTimeout(90000); p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const go = (p, x) => p.goto(base + x, { waitUntil: "networkidle" }); const at = (p) => new URL(p.url()).pathname;
const shot = async (p, name, full = false) => { if (pics) await p.screenshot({ path: `${pics}/${name}.png`, fullPage: full }); };

const admin = await person("admin@demo.local");
await go(admin, "/app/certificates"); const thumbs = await admin.locator(".papers .sheet").count(); ok("the certificate list shows each design as a picture", thumbs >= 2, thumbs); await shot(admin, "papers-list");

// A new certificate from ready-made wording, in another design and colour
await go(admin, "/app/certificates/new"); await admin.selectOption("#start", { label: "Sports award" });
ok("ready-made wording fills the form", (await admin.inputValue("#f-heading")) === "Sports Award" && /team spirit/.test(await admin.inputValue("#f-body")));
await admin.locator(".design", { hasText: "Royal" }).click(); await admin.locator("input[name=color][value=navy]").check({ force: true });
await admin.waitForFunction(() => document.querySelector(".studio > .stack + .stack > .sheet .cx-royal"));
ok("the big picture follows the chosen design", await admin.locator(".studio > .stack + .stack > .sheet .cx-royal").count() === 1); await shot(admin, "papers-studio", true);
await admin.fill("#f-signatory2", "Sports teacher"); await admin.locator("form button.primary").first().click(); await admin.waitForURL(/\/app\/certificates\/[0-9a-f-]{36}$/);
ok("it is saved with that design", await admin.locator(".cx-royal").count() === 1 && (await admin.innerText("main")).includes("Sports teacher"));
const certUrl = at(admin);

// Print for a whole class
await go(admin, `${certUrl}/print`); const cls = await admin.locator("#class option").nth(1).getAttribute("value"); await admin.selectOption("#class", cls); await admin.waitForURL(/class=/); await admin.waitForLoadState("networkidle");
const n = await admin.locator(".sheets .sheet").count(); const names = await admin.locator(".sheets .nm").allInnerTexts(); ok("a whole class prints, one certificate each, with their own names", n > 1 && new Set(names).size === n, `${n} ${names.join()}`);
ok("no word is left unfilled", !/\{\w+\}/.test(await admin.innerText(".sheets"))); await shot(admin, "papers-print");
await admin.emulateMedia({ media: "print" }); const printed = await admin.evaluate(() => [...document.querySelectorAll(".sheet")].map((x) => x.getBoundingClientRect().width)); ok("when printing, only the certificates show, each the width of A4", printed.every((w) => Math.abs(w - 1122.5) < 3) && !(await admin.locator(".side").isVisible()), printed.join()); await admin.emulateMedia({ media: "screen" });

// Every design opens without problems, with a long name and a long wording
for (const t of ["classic", "royal", "elegant", "diploma", "modern", "award", "junior", "letter"]) { await go(admin, `${certUrl}/edit`); await admin.locator(`input[name=template][value=${t}]`).check({ force: true }); await admin.waitForFunction((k) => document.querySelector(`.studio > .stack + .stack .cx-${k}, .studio > .stack + .stack .lx`), t); const over = await admin.evaluate(() => { const s = document.querySelector(".studio > .stack + .stack .sheet"); const r = s.getBoundingClientRect(); return [...s.querySelectorAll("h1, .nm, .txt, footer, .sch")].filter((e) => { const q = e.getBoundingClientRect(); return q.bottom > r.bottom + 1 || q.right > r.right + 1; }).map((e) => e.className); }); ok(`${t}: nothing spills off the page`, !over.length, over.join()); }

// Report cards
await go(admin, "/app/report-design"); await admin.locator(".design", { hasText: "Detailed" }).click(); await admin.locator("input[name=color][value=purple]").check({ force: true }); await admin.locator("label.check", { hasText: "Place in class" }).locator("input").uncheck();
await shot(admin, "report-studio", true); await admin.locator("form button.primary").click(); await admin.locator(".note.good").waitFor(); ok("a report card design is saved", (await admin.innerText(".note.good")).includes("Every report card"));
await go(admin, "/app/report-cards"); await admin.getByRole("link", { name: "Print the whole class" }).click(); await admin.waitForURL(/report-cards\/print/); await admin.waitForLoadState("networkidle");
const cards = await admin.locator(".sheets .rx-detailed").count(); ok("the whole class prints in the chosen design", cards > 1, cards); ok("place in class is left out, as chosen", !(await admin.innerText(".sheets")).includes("Place in class")); ok("the class average and chart show", await admin.locator(".sheets .chart").count() === cards && (await admin.innerText(".sheets")).includes("Class average")); await shot(admin, "report-print");
const teacher = await person("teacher@demo.local"); await go(teacher, "/app/report-cards"); await teacher.getByRole("link", { name: "Open report card" }).first().click(); await teacher.waitForURL(/report-cards\/[0-9a-f-]{36}/); ok("a teacher sees the school's design", await teacher.locator(".rx-detailed").count() === 1); ok("but can't change it", !(await teacher.innerText("main")).includes("Change the design") && (await teacher.request.get(base + "/app/report-design")).url().includes("denied"));
const parent = await person("parent@demo.local", 390); await go(parent, "/app/report-cards"); await parent.getByRole("link", { name: "Open report card" }).first().click(); await parent.waitForURL(/report-cards\/[0-9a-f-]{36}/); ok("on a phone, a parent gets a readable summary first", await parent.locator(".on-phone").isVisible() && await parent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot(parent, "report-phone", true);
for (const t of ["classic", "modern", "formal", "compact", "junior"]) { await go(admin, "/app/report-design"); await admin.locator(`input[name=template][value=${t}]`).check({ force: true }); await admin.locator("form button.primary").click(); await admin.locator(".note.good").waitFor(); await go(admin, "/app/report-cards"); await admin.getByRole("link", { name: "Print the whole class" }).click(); await admin.waitForURL(/print/); ok(`${t} report cards print`, await admin.locator(`.sheets .rx-${t}`).count() > 1); }

// Changing plan: a year of Starter becomes fewer days of Complete
const owner = await person("owner@demo.local");
const pay = async (plan, cycle, amount) => { await go(owner, "/platform/schools"); await owner.getByRole("link", { name: /Greenhill Academy/ }).first().click(); const f = owner.locator("form", { has: owner.locator("[name=plan]") }).first(); await f.locator("[name=plan]").selectOption({ label: plan }); await f.locator("[name=cycle]").selectOption(cycle); await f.locator("[name=amount]").fill(amount); await f.locator("button").last().click(); await f.locator(".note").first().waitFor(); };
await pay("Starter", "yearly", "250"); await go(admin, "/app/subscription"); const before = await admin.innerText("main"); ok("the subscription page offers the conversion", /If you change your plan/.test(before) && /days of Starter = \d+ days of Complete/.test(before), before.slice(0, 600)); await shot(admin, "plan-change", true);
await pay("Complete", "monthly", "99"); await go(admin, "/app/subscription"); const after = await admin.innerText("main"); const m = after.match(/(\d+) days of Starter became (\d+) days of Complete/);
ok("paying for Complete converts the Starter time by price", m && Math.abs(Number(m[2]) - Math.round(Number(m[1]) * 25 / 99)) <= 1, after.slice(0, 900));
await go(admin, "/app/vehicles"); ok("and Complete's parts open at once", at(admin) === "/app/vehicles", at(admin));

await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
