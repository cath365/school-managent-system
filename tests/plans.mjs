/* What a school pays for is what works. Needs fresh demo data: node tests/plans.mjs http://localhost:3230 [folder for pictures] */
import { chromium } from "playwright-core";
const [base, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 500)); };
const person = async (login) => { const p = await (await b.newContext()).newPage(); p.setDefaultTimeout(60000); await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const go = (p, x) => p.goto(base + x, { waitUntil: "domcontentloaded" }); const at = (p) => new URL(p.url()).pathname + new URL(p.url()).search;
const pay = async (owner, plan) => { await go(owner, "/platform/schools"); await owner.getByRole("link", { name: /Greenhill Academy/ }).first().click(); const f = owner.locator("form", { has: owner.locator("[name=plan]") }).first(); await f.waitFor(); await f.locator("[name=plan]").selectOption({ label: plan }); await f.locator("[name=cycle]").selectOption("monthly"); await f.locator("[name=amount]").fill("25"); await f.locator("button").last().click(); await f.locator(".note").first().waitFor(); };
const LOCKED = { learning: ["homework", "materials", "lesson-plans", "live-classes", "online-exams"], hr: ["payroll", "my-payslips", "loans", "leave", "awards"], library: ["books", "book-loans", "book-categories"], hostel: ["hostels", "hostel-rooms", "hostel-allocations"], transport: ["routes", "vehicles", "transport-allocations"], inventory: ["inventory"], welfare: ["behaviour", "health"] };
const OPEN = ["students", "parents", "teachers", "classes", "timetable", "attendance", "attendance-report", "exams", "marks", "results", "report-cards", "invoices", "invoices/new", "payments", "mobile-money", "fees-due", "expenses", "accounts", "applications", "enquiries", "visitors", "notices", "messages", "calendar", "reports", "settings", "users", "subscription"];

const admin = await person("admin@demo.local"); const owner = await person("owner@demo.local"); const menu = (p) => p.locator(".side nav");
ok("a free trial has no padlocks", await menu(admin).locator(".lock").count() === 0);
await go(admin, "/app/subscription"); ok("the trial says what paying changes", (await admin.innerText("main")).includes("Once you pay"));
await go(admin, "/app/books/new"); await admin.fill("[name=title]", "Sneaky book"); // left open while the plan changes
await pay(owner, "Starter");
await admin.locator("main form button.primary").first().click(); await admin.waitForURL(/denied/).catch(() => {}); ok("a form opened before paying is refused after", at(admin) === "/app/denied?plan=library", at(admin));

await go(admin, "/app"); const locks = await menu(admin).locator("a:has(.lock)").allInnerTexts(); ok("Starter shows the other 8 parts with a padlock", locks.length === 8, locks.join());
if (pics) { await admin.setViewportSize({ width: 1280, height: 1000 }); await admin.screenshot({ path: `${pics}/plan-menu.png` }); }
await menu(admin).getByRole("link", { name: /^Library/ }).click(); await admin.waitForURL(/denied/); const said = await admin.innerText("main"); ok("a padlock explains itself", /Library/.test(said) && /Standard/.test(said) && /Complete/.test(said) && /Your plan: Starter/.test(said), said);
if (pics) await admin.screenshot({ path: `${pics}/plan-locked.png` });
const open = []; for (const [part, pages] of Object.entries(LOCKED)) for (const x of pages) for (const y of ["payroll", "my-payslips", "book-loans"].includes(x) ? [""] : ["", "/new", "/export"]) { const r = await admin.request.get(`${base}/app/${x}${y}`); if (new URL(r.url()).pathname !== "/app/denied" || !r.url().endsWith(part)) open.push(`${x}${y} ${r.status()} ${r.url()}`); }
ok("every page outside Starter is closed, with its new and download pages", !open.length, open.join("\n"));
const aiOpen = []; for (const x of ["assistant", "assistant/lesson", "assistant/usage", "report-cards/comments"]) { const r = await admin.request.get(`${base}/app/${x}`); if (!r.url().endsWith("/app/denied?plan=ai")) aiOpen.push(`${x} ${r.url()}`); }
ok("the AI pages are closed outside the plan", !aiOpen.length, aiOpen.join("\n"));
const aiChat = await admin.request.post(`${base}/app/assistant/chat`, { data: { messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "hi" }] }] }, maxRedirects: 0 }); ok("and so is asking the AI", aiChat.status() !== 200, aiChat.status());
ok("searching the library's books is closed", (await admin.request.get(`${base}/app/lookup?kind=books`)).status() === 403);
const shut = []; for (const x of OPEN) { const r = await admin.request.get(`${base}/app/${x}`); if (r.status() !== 200 || /denied/.test(r.url())) shut.push(`${x} ${r.status()} ${r.url()}`); } ok("everything in Starter works", !shut.length, shut.join("\n"));

// Nobody is sent to a closed page by a link on their own screens
for (const login of ["admin@demo.local", "teacher@demo.local", "accountant@demo.local", "librarian@demo.local", "receptionist@demo.local", "hostel@demo.local", "parent@demo.local", "0001@greenhill-academy"]) {
  const p = login.startsWith("admin") ? admin : await person(login); const seen = new Set(), todo = [["/app", 0, ""]], wrong = [];
  while (todo.length && seen.size < 90) { const [x, depth, from] = todo.shift(); if (seen.has(x)) continue; seen.add(x); await go(p, x); if (/\/app\/denied/.test(p.url())) { wrong.push(`${from} -> ${x}`); continue; }
    if (depth < 2) { const kinds = new Set(); for (const h of await p.locator("a[href^='/app']:not(:has(.lock))").evaluateAll((a) => a.map((y) => y.getAttribute("href")))) { const kind = h.replace(/[0-9a-f-]{36}/g, "*").replace(/\?.*/, ""); if (!/export|backup|template|denied/.test(h) && !kinds.has(kind)) { kinds.add(kind); if (!seen.has(h)) todo.push([h, depth + 1, x]); } } } }
  ok(`${login.split("@")[0]}: ${seen.size} pages, no link leads to a closed one`, !wrong.length, wrong.join("\n")); if (!login.startsWith("admin")) { await go(p, "/app"); if (await menu(p).locator(".lock").count()) ok("only the administrator sees padlocks", false, login); await p.context().close(); }
}

await pay(owner, "Standard"); await go(admin, "/app/books"); ok("moving to Standard opens the library", at(admin) === "/app/books" && await admin.locator("main table tbody tr").count() > 1, at(admin));
ok("the refused book was never saved", !(await admin.innerText("main")).includes("Sneaky book")); await go(admin, "/app/denied?plan=library"); ok("an old padlock link goes on to the dashboard", at(admin) === "/app", at(admin));
await go(admin, "/app/vehicles"); ok("but transport stays closed", at(admin) === "/app/denied?plan=transport", at(admin)); await pay(owner, "Complete"); await go(admin, "/app/vehicles"); ok("and Complete opens it, with no padlocks left", at(admin) === "/app/vehicles" && await menu(admin).locator(".lock").count() === 0, at(admin));
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
