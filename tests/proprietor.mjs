/* The proprietor and the expense approval workflow in a real browser, with pictures of each step.
   Needs fresh demo data and a running app: node tests/proprietor.mjs http://localhost:3000 [folder for pictures] */
import { chromium } from "playwright-core"; import { mkdirSync } from "node:fs";
const base = process.argv[2] ?? "http://localhost:3000"; const shots = process.argv[3]; if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" }); let bad = 0; const errs = [];
const ok = (cond, what) => { if (!cond) bad++; console.log(cond ? "  ok  " : "  BAD ", what); };
const settle = async (p) => { await p.waitForTimeout(150); await p.waitForFunction(() => !document.querySelector("[aria-busy=true]"), null, { timeout: 30000 }).catch(() => {}); await p.waitForLoadState("networkidle"); await p.waitForTimeout(300); };
// A window as tall as the page, so the menu and header sit where they belong in the picture
const snap = async (p, name) => { if (!shots) return; const h = await p.evaluate(() => document.documentElement.scrollHeight); await p.setViewportSize({ width: 1280, height: Math.min(h, 6000) }); await p.screenshot({ path: `${shots}/${name}.png` }); await p.setViewportSize({ width: 1280, height: 900 }); };
async function as(login) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const p = await c.newPage(); p.setDefaultTimeout(20000);
  p.on("pageerror", (e) => errs.push(`${login}: ${e.message}`)); p.on("dialog", (d) => d.accept());
  await p.goto(`${base}/login`); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("button.primary"); await p.waitForURL(/\/(app|platform)/, { timeout: 60000 }); if (/^proprietor@/.test(login)) await p.waitForURL(/\/app\/proprietor/, { timeout: 20000 }).catch(() => {}); await settle(p);
  p.go = async (x) => { const r = await p.goto(base + x, { waitUntil: "networkidle" }); return r.status(); }; p.text = () => p.innerText("main");
  return p;
}
const step = async (p, label, reason) => { const f = p.locator("main form", { has: p.locator(`button:text-is("${label}")`) }).first(); if (reason) await f.locator("[name=reason]").fill(reason); await f.locator(`button:text-is("${label}")`).click(); await settle(p); };

console.log("The proprietor's own pages");
const prop = await as("proprietor@demo.local");
ok(new URL(prop.url()).pathname === "/app/proprietor", "signing in opens the proprietor dashboard");
let t = await prop.text(); ok(/Financial overview/.test(t) && /School fees collected/.test(t) && /Financial alerts/.test(t) && /Payments/.test(t) && /Expenses/.test(t), "the dashboard shows the overview, alerts, payments and expenses");
ok(/Expense approvals are off/.test(t), "it says approvals are off, rather than inventing a problem"); await snap(prop, "1-proprietor-dashboard");
const side = await prop.$$eval(".side a[href^='/app/']", (a) => a.map((x) => x.getAttribute("href")));
ok(!side.some((h) => /students|teachers|marks|attendance|staff|payroll/.test(h)), `the menu has no pupil or staff pages (${side.join(" ")})`);
for (const x of ["/app/students", "/app/staff", "/app/marks", "/app/users", "/app/payroll"]) { await prop.go(x); ok(/can't open this page|not allowed|denied/i.test(await prop.innerText("body")) || /denied/.test(prop.url()), `a proprietor can't open ${x}`); }
await prop.go("/app/expenses/new"); ok(!(await prop.locator("main form [name=amount]").count()), "a proprietor can't add an expense");

console.log("The proprietor sets the school's approval limits");
await prop.go("/app/finance-settings"); await prop.check("[name=approvalsOn]"); await prop.fill("[name=accountantLimit]", "100"); await prop.fill("[name=adminLimit]", "1000"); await prop.fill("[name=largeExpense]", "800");
await snap(prop, "2-approval-limits"); await prop.locator("main form button.primary").last().click(); await settle(prop);
ok(/saved|Saved/.test(await prop.innerText("body")) || (await prop.inputValue("[name=accountantLimit]")) === "100", "the limits are saved");
const admin = await as("admin@demo.local"); await admin.go("/app/finance-settings");
ok(await admin.locator("[name=accountantLimit]").isDisabled(), "the administrator can see but not change them, as the school has a proprietor");

console.log("An accountant asks for a large expense");
const acc = await as("accountant@demo.local"); await acc.go("/app/expenses/new");
await acc.fill("main form [name=title]", "New roof for Block B"); await acc.fill("main form [name=amount]", "4500"); await acc.fill("main form [name=reference]", "QUOTE-77").catch(() => {});
await acc.locator("main form button.primary").last().click(); await settle(acc); await acc.waitForURL(/\/app\/expenses\/[0-9a-f-]{36}/);
const href = new URL(acc.url()).pathname; t = await acc.text(); ok(/Draft/.test(t) && /Send for approval/.test(t), "it starts as a draft");
await step(acc, "Send for approval"); t = await acc.text(); ok(/Submitted/.test(t) && /Proprietor/.test(t), "sent: it needs the proprietor, because it is above the administrator's limit");
ok(!(await acc.locator('button:text-is("Approve")').count()), "the accountant who asked can't approve it"); await snap(acc, "3-sent-for-approval");

console.log("The administrator recommends it; only the proprietor can approve");
await admin.go(href); ok(!(await admin.locator('button:text-is("Approve")').count()) && (await admin.locator('button:text-is("Recommend")').count()) === 1, "the administrator may recommend, not approve");
await step(admin, "Recommend", "Three quotes compared, this is the lowest"); ok(/Pending approval/.test(await admin.text()), "recommended: now pending the proprietor");

console.log("The proprietor approves it");
await prop.go("/app/approvals"); t = await prop.text(); ok(/New roof for Block B/.test(t), "it is in the proprietor's queue"); await snap(prop, "4-approval-queue");
await prop.go(href); await snap(prop, "5-proprietor-deciding"); await step(prop, "Approve", "Before the rains");
t = await prop.text(); ok(/Approved/.test(t) && /Approved is not paid/.test(t), "approved, and it says plainly this is not paid");
ok(!(await prop.locator('button:text-is("Record payment")').count()), "the proprietor does not record payments");

console.log("The accountant pays it, and only then is it money out");
await acc.go(href); t = await acc.text(); ok(/Record the payment/.test(t), "the accountant can now record the payment");
await acc.selectOption("[name=method]", "bank"); await acc.fill("[name=reference]", ""); await acc.locator('button:text-is("Record payment")').click(); await settle(acc);
ok(/reference/i.test(await acc.innerText("body")) && !/Payment recorded\./.test(await acc.text()), "a bank payment needs a reference");
await acc.fill("[name=reference]", "TRF-20261225"); await acc.locator('button:text-is("Record payment")').click(); await settle(acc);
t = await acc.text(); ok(/Paid/.test(t) && /TRF-20261225/.test(t), "paid, with its reference");
ok(/submitted/i.test(t) && /recommended/i.test(t) && /approved/i.test(t) && /Before the rains/.test(t) && /Joseph Mulenga/.test(t), "the history shows each decision, who made it and why");
await snap(acc, "6-paid-with-history");
await acc.go(href + "/edit"); await acc.fill("main form [name=amount]", "450"); await acc.locator("main form button.primary").last().click(); await settle(acc);
ok(/reverse it/.test(await acc.innerText("body")), "a paid amount can't be edited: it is reversed instead"); await acc.go(href); ok(/4,500/.test(await acc.text()), "and the amount is unchanged");

console.log("A turned-down expense needs a reason");
await acc.go("/app/expenses/new"); await acc.fill("main form [name=title]", "Staff party"); await acc.fill("main form [name=amount]", "600"); await acc.locator("main form button.primary").last().click(); await settle(acc); await acc.waitForURL(/\/app\/expenses\/[0-9a-f-]{36}/);
const party = new URL(acc.url()).pathname; await step(acc, "Send for approval");
await admin.go(party); await step(admin, "Reject", "Not in this term's budget"); t = await admin.text(); ok(/Rejected/.test(t) && /Not in this term's budget/.test(t), "rejected, and the reason is kept"); await snap(admin, "7-rejected");

console.log("Reports, activity and the CSV");
await prop.go("/app/finance-activity"); t = await prop.text(); ok(/New roof for Block B/.test(t) && /Esther Mutua/.test(t), "the activity list shows the accountant's records without anyone sending a report"); await snap(prop, "8-financial-activity");
await prop.go("/app/finance-activity?kind=receipt"); ok(/Payment received/.test(await prop.text()) && !(await prop.locator("main a[href^='/app/receipts/']").count()), "receipts are listed, without links to pages the proprietor can't open");
await prop.go("/app/finance-activity?view=history"); ok(/Approved|approved/.test(await prop.text()), "the change history lists the decisions");
await prop.go("/app/finance-reports"); t = await prop.text(); ok(/Income and expenditure/.test(t) && /Payment reconciliation/.test(t) && /Cash flow/.test(t) && /Outstanding student balances/.test(t) && /Fees by class/i.test(t), "the reports page has every section"); await snap(prop, "9-financial-reports");
const csv = await prop.request.get(`${base}/app/finance-reports/export?what=summary&from=2026-01-01&to=2026-12-31`); const body = await csv.text();
ok(csv.status() === 200 && /text\/csv/.test(csv.headers()["content-type"]) && /Fees|fees/.test(body), "the CSV downloads");
await prop.go("/app/proprietor"); t = await prop.text(); ok(/4,500|4500/.test(t), "the dashboard counts the paid roof"); await snap(prop, "10-dashboard-after");

console.log("Nobody else gets in");
const teacher = await as("teacher@demo.local");
for (const x of ["/app/proprietor", "/app/approvals", "/app/finance-reports", "/app/finance-activity", "/app/finance-settings", "/app/purchasing", href]) { await teacher.go(x); ok(/can't open this page|not allowed|denied/i.test(await teacher.innerText("body")) || /denied/.test(teacher.url()), `a teacher can't open ${x.replace(/[0-9a-f-]{36}/, ":id")}`); }
const r1 = await teacher.request.get(`${base}/app/finance-reports/export?what=summary`); ok(r1.status() !== 200 || !/text\/csv/.test(r1.headers()["content-type"] ?? ""), "a teacher can't download the CSV");
const other = await as("proprietor@riverside.local"); await other.go(href); ok(/not found|Page not found|can't open/i.test(await other.innerText("body")), "another school's proprietor can't open this school's expense");
await other.go("/app/finance-activity"); ok(!/New roof for Block B/.test(await other.text()), "or see it in their activity list");
await acc.go("/app/finance-activity"); ok(/can't open this page|not allowed|denied/i.test(await acc.innerText("body")) || /denied/.test(acc.url()), "the full activity history is for the administrator and proprietor");

await browser.close(); if (errs.length) { bad += errs.length; console.log(errs.join("\n")); }
console.log(bad ? `${bad} problems` : "The proprietor and approvals work"); process.exit(bad ? 1 : 0);
