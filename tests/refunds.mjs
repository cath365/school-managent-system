/* Refunds and payment checks in the browser: the administrator refunds part of a payment and cancels it, the receipt and lists show it,
   the school and the owner run payment checks, and nobody else can open them.
   Run it after tests/school-fees.mjs, so there are online payments: node tests/refunds.mjs http://localhost:3230 [folder for pictures] */
import { chromium } from "playwright-core";
const [base, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const login = async (who, width = 1280) => { const p = await (await b.newContext({ viewport: { width, height: 900 } })).newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok("no page error", false, e.message)); p.on("dialog", (d) => d.accept()); await p.goto(base + "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const text = (p) => p.locator("main").innerText(); const num = (t) => Number(String(t).replace(/[^\d.-]/g, "")) || 0;
const shot = async (p, name) => { if (pics) await p.screenshot({ path: `${pics}/${name}.png`, fullPage: true }); };

// The administrator finds a receipt paid online and opens its invoice.
const ad = await login("admin@demo.local"); const go = (p, x) => p.goto(base + x, { waitUntil: "networkidle" });
await go(ad, "/app/payments?from=2020-01-01"); const receipt = await ad.locator("main table a[href^='/app/receipts/']").first().getAttribute("href");
ok("there is a receipt to refund", !!receipt); await go(ad, receipt); const invoice = await ad.locator(".page-head a[href^='/app/invoices/']").first().getAttribute("href");
await go(ad, invoice); let t = await text(ad); ok("the invoice offers a refund to the administrator", await ad.locator("#refund").count() === 1, t.slice(0, 300));
ok("the finance menu has Refunds and Payment checks", await ad.locator("nav a[href='/app/refunds']").count() === 1 && await ad.locator("nav a[href='/app/payment-checks']").count() === 1);
const balance = async () => num(await ad.locator("tfoot tr", { hasText: "Balance" }).locator("td").last().innerText());
const before = await balance(); const left = Number(await ad.locator("#refund [name=amount]").getAttribute("max"));
ok("the most that can be refunded is what is left on the receipts", left > 0, left);

// Too much is refused by the server, with nothing recorded.
await ad.locator("#refund [name=amount]").evaluate((e) => e.removeAttribute("max")); await ad.fill("#refund [name=amount]", String(left + 1000)); await ad.fill("#refund [name=reason]", "Browser test");
await ad.click("#refund form button"); await ad.locator("#refund .note.bad").waitFor(); ok("more than was paid is refused", /At most|already refunded/.test(await ad.locator("#refund .note.bad").innerText()));

// A refund of 1: recorded, on the invoice, the receipt and the school's list.
await go(ad, invoice); await ad.fill("#refund [name=amount]", "1"); await ad.selectOption("#refund [name=method]", "cash"); await ad.fill("#refund [name=reference]", "SLIP-7"); await ad.fill("#refund [name=reason]", "Browser test");
const on = await ad.inputValue("#refund [name=payment]"); await ad.click("#refund form button"); await ad.locator("#refund .note.good").waitFor(); const said = await ad.locator("#refund .note.good").innerText();
ok("the refund is recorded with a number", /Refund RFD-\d+ of .*1 recorded/.test(said), said); const number = said.match(/RFD-\d+/)?.[0];
await go(ad, invoice); t = await text(ad);
ok("the invoice lists the refund", /Refunds/.test(t) && t.includes(number) && /SLIP-7/.test(t), t.slice(-800));
ok("it shows what was paid back", /Paid back to the payer \(refunds\)/.test(t));
const after = await balance(); ok("the balance goes up by 1 unless the money was extra", after === before + 1 || after === before, `${before} -> ${after}`);
ok("a refunded receipt can't be cancelled from the invoice", /Has refunds/.test(t)); await shot(ad, "refund-invoice");
await go(ad, `/app/receipts/${on}`); t = await text(ad); ok("the receipt shows the refund", /Refunded/.test(t) && t.includes(number), t.slice(0, 600));
await go(ad, "/app/refunds"); t = await text(ad); ok("the school's refund list has it", t.includes(number) && /Browser test/.test(t), t.slice(0, 500)); await shot(ad, "refunds");

// Cancelled: the balance goes back.
await go(ad, invoice); await ad.locator("#refunds tr", { hasText: number }).locator("[name=reason]").fill("Typed by mistake"); await ad.locator("#refunds tr", { hasText: number }).locator("button").click();
await ad.locator("#refunds", { hasText: "Typed by mistake" }).waitFor(); await go(ad, invoice); t = await text(ad);
ok("the refund shows as cancelled", /Cancelled: Typed by mistake/.test(t)); ok("the balance is back", await balance() === before, `${before} vs ${await balance()}`);

// The school's payment checks.
await go(ad, "/app/payment-checks"); await ad.click("main form button.primary"); await ad.locator("main .note.good, main .note.bad").first().waitFor({ timeout: 120000 });
const run = await ad.locator("main .note").first().innerText(); ok("a check runs over the last week", /Checked \d+ online payment/.test(run), run);
await go(ad, "/app/payment-checks"); t = await text(ad); ok("the check is listed", /Checks run/.test(t) && !/No checks yet/.test(t)); await shot(ad, "payment-checks");
const kinds = await ad.locator("#open tbody tr").count(); ok("problems are listed or none are found", kinds >= 0 && (/Problems to look at/.test(t)));
ok("the school doesn't see the platform's own kind of problem", !/Commission record doesn't match/.test(t));

// The accountant sees the refunds and the checks but can't refund.
const ac = await login("accountant@demo.local"); await go(ac, invoice); ok("the accountant has no refund form", await ac.locator("#refund").count() === 0);
await go(ac, "/app/refunds"); ok("the accountant sees the refunds", (await text(ac)).includes(number)); await go(ac, "/app/payment-checks"); ok("the accountant can open the checks", /Check the payments/.test(await text(ac)));

// Teachers and parents can't open either page.
for (const who of ["teacher@demo.local", "parent@demo.local"]) {
  const p = await login(who); for (const x of ["/app/refunds", "/app/payment-checks"]) { const r = await p.goto(base + x); const body = await p.locator("body").innerText(); ok(`${who.split("@")[0]} can't open ${x}`, r.status() === 404 || !/Check the payments|No refunds in these dates|RFD-/.test(body), `${r.status()} ${body.slice(0, 200)}`); }
  await p.context().close();
}

// The owner checks every school.
const own = await login("owner@demo.local"); await go(own, "/platform/reconciliation");
ok("the owner's menu has Payment checks", await own.locator("nav a[href='/platform/reconciliation']").count() === 1);
await own.click("main form button.primary"); await own.locator("main .note.good, main .note.bad").first().waitFor({ timeout: 120000 });
const all = await own.locator("main .note").first().innerText(); ok("the owner's check runs over every school", /Checked \d+ online payment/.test(all), all);
await go(own, "/platform/reconciliation?kind=overpaid"); ok("problems can be filtered by kind", /Problems to look at/.test(await text(own))); await shot(own, "reconciliation");
const sch = await own.locator("main form select[name=school] option").nth(1).getAttribute("value"); await go(own, `/platform/reconciliation?school=${sch}`); ok("and by school", /Problems to look at/.test(await text(own)));

// On a phone.
const ph = await login("admin@demo.local", 390); await go(ph, invoice); const wide = await ph.evaluate(() => document.documentElement.scrollWidth); ok("the invoice fits a phone", wide <= 400, wide); await shot(ph, "refund-phone");
await go(ph, "/app/payment-checks"); await shot(ph, "payment-checks-phone");

await b.close(); console.log(bad ? `${bad} failed` : "all passed"); process.exit(bad ? 1 : 0);
