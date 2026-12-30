/* The owner's revenue page: totals, periods, filters, the lists and the exports, and that no one else can open them.
   Run it after tests/lenco.mjs, so there are online payments: node tests/revenue.mjs http://localhost:3230 [folder for pictures] */
import { chromium } from "playwright-core";
const [base, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 300)); };
const login = async (who, width = 1280) => { const p = await (await b.newContext({ viewport: { width, height: 900 } })).newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok("no page error", false, e.message)); await p.goto(base + "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const num = (t) => Number(String(t).replace(/[^\d.-]/g, "")) || 0;
const tile = async (p, label) => num(await p.locator(`.tile:has(span:text-is("${label}")) b`).innerText());
const csv = (t) => t.replace(/^\uFEFF/, "").split(/\r\n/).map((l) => { const out = []; let cur = "", q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c; } out.push(cur); return out; });
const cents = (n) => Math.round(n * 100);

// A payment through the owner's Bila account, against the pretend Bila.
const boss = await login("owner@demo.local"); await boss.goto(base + "/platform/settings", { waitUntil: "networkidle" }); await boss.locator("#pay-bila summary").click(); await boss.fill("[name=set_apiKey]", "sk_test_good1234567890"); await boss.fill("[name=set_walletId]", "cmrurfctf0002qci31ixsb3xg"); await boss.check("[name=schoolFees]"); await boss.locator("#pay-bila button.primary").click(); await boss.locator("#pay-bila .note.good").first().waitFor(); await boss.close();
const adm = await login("admin@demo.local"); await adm.goto(base + "/app/mobile-money", { waitUntil: "networkidle" }); await adm.getByRole("button", { name: "Save business name" }).click(); await adm.locator(".note.good").first().waitFor(); await adm.close();
const par = await login("parent@demo.local"); await par.goto(base + "/app/invoices", { waitUntil: "networkidle" });
const mine = await par.locator("main a[href^='/app/invoices/']").evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => /[0-9a-f-]{36}$/.test(h))); let box = null;
for (const h of mine.slice(0, 10)) { await par.goto(base + h, { waitUntil: "networkidle" }); const x = par.locator("section:has(h2:text('Pay with mobile money'))"); if (await x.count()) { box = x; break; } }
ok("a parent can pay an invoice through Lenco, for real", !!box); if (!box) process.exit(1);
await box.locator("[name=phone]").fill("096 111 1111"); await box.locator("[name=amount]").fill("100"); await box.getByRole("button", { name: "Send the request to the phone" }).click(); await par.locator(".note.good, .note.bad").first().waitFor();
ok("the request is sent", /Request sent/.test(await par.locator(".note.good, .note.bad").first().innerText()), await par.locator(".note.good, .note.bad").first().innerText());
const own = await login("owner@demo.local"); const go = (x) => own.goto(base + x, { waitUntil: "networkidle" });
for (let i = 0; i < 40; i++) { await go("/platform/revenue"); if (num(await own.locator('.tile:has(span:text-is("Commission earned")) b').innerText()) > 0) break; await own.waitForTimeout(1500); } // the parent's page checks with Lenco by itself
await par.close();
await go("/platform/revenue");
ok("the menu leads to Revenue", (await own.locator("nav a[href='/platform/revenue']").count()) === 1);
const main = await own.locator("main").innerText();
ok("platform revenue and school money are told apart", /Your revenue/.test(main) && /school money, not yours/.test(main) && /never your revenue/.test(main), main.slice(0, 500));
const earned = await tile(own, "Commission earned"), owed = await tile(own, "Owed to you now"), settled = await tile(own, "Settled"), reversed = await tile(own, "Reversed or refunded");
ok("commission earned is what is owed plus what is settled", cents(earned) === cents(owed) + cents(settled), `${earned} / ${owed} + ${settled}`);
ok("the real payment earns 1% of 100, and the sandbox ones nothing", cents(earned) === 100 && (await tile(own, "Successful payments")) === 1 && cents(await tile(own, "Payment volume")) === 10000, earned);
const schoolNets = await own.locator("#schools tbody tr td:nth-child(4)").allInnerTexts();
ok("the schools add up to the total", cents(schoolNets.reduce((x, y) => x + num(y), 0)) === cents(earned), `${schoolNets} / ${earned}`);
const provNets = await own.locator("#providers tbody tr td:nth-child(4)").allInnerTexts();
ok("the ways of paying add up to the total", cents(provNets.reduce((x, y) => x + num(y), 0)) === cents(earned), `${provNets} / ${earned}`);
ok("test payments are left out, and said so", (await own.locator("#left-out").count()) === 1 && /test payments? \(.*\) (is|are) left out/.test(await own.locator("#left-out").innerText()), await own.locator("main").innerText().then((x) => x.slice(0, 900)));
if (pics) await own.screenshot({ path: `${pics}/revenue.png`, fullPage: true });

// Every period
for (const g of ["Daily", "Weekly", "Monthly", "Termly", "Annual"]) {
  await own.locator("#trend nav").getByRole("link", { name: g, exact: true }).click(); await own.waitForLoadState("networkidle");
  const fine = (await own.locator("#trend svg[role=img]").count()) === 2 || /Nothing was earned/.test(await own.locator("#trend").innerText());
  const periods = await own.locator("#periods tbody tr td:last-child").allTextContents();
  ok(`${g}: the chart shows, and its periods add up to the total`, fine && periods.length > 0 && (g === "Annual" || g === "Monthly" ? cents(periods.reduce((x, y) => x + num(y), 0)) === cents(earned) : true), `${periods} / ${earned}`);
  if (pics && g === "Termly") await own.locator("#trend").screenshot({ path: `${pics}/revenue-terms.png` });
}

// Filters: one school, one way of paying, dates with nothing, the status of test payments, search.
await go("/platform/revenue"); const green = await own.locator("#f-school option").evaluateAll((o) => o.find((x) => /Greenhill/.test(x.textContent))?.value);
await own.selectOption("#f-school", green); await own.getByRole("button", { name: "Show" }).click(); await own.waitForURL(/school=/); await own.waitForLoadState("networkidle");
const schoolsShown = await own.locator("#payments tbody tr td:nth-child(2)").allInnerTexts();
ok("one school: its payments only", /Revenue: Greenhill/.test(await own.locator("h1").innerText()) && schoolsShown.length > 0 && schoolsShown.every((x) => /Greenhill/.test(x)), schoolsShown.join(", "));
await go("/platform/revenue?provider=bila"); const provs = await own.locator("#providers tbody tr").allInnerTexts();
ok("one way of paying", provs.length === 1 && /Lenco/.test(provs[0]), provs.join(" | "));
await go("/platform/revenue?from=2091-01-01&to=2091-12-31");
ok("dates with no payments: zero, and the lists say so", (await tile(own, "Commission earned")) === 0 && /No payment matches these filters/.test(await own.locator("#payments").innerText()));
await go("/platform/revenue?status=test"); const testRows = await own.locator("#payments tbody tr").count();
ok("test payments on their own: listed, but no revenue", testRows > 0 && (await tile(own, "Commission earned")) === 0, testRows);
await go("/platform/revenue"); const receipt = (await own.locator("#payments tbody tr:first-child td:nth-child(4)").innerText()).split("\n")[0].trim();
await own.fill("#f-q", receipt); await own.getByRole("button", { name: "Show" }).click(); await own.waitForURL(/q=/); await own.waitForLoadState("networkidle");
ok("search finds a receipt", (await own.locator("#payments tbody tr").count()) === 1 && (await own.locator("#payments tbody tr").innerText()).includes(receipt), receipt);

// Exports follow the filters and are for the owner only.
const get = async (ctx, q) => { const r = await ctx.request.get(`${base}/platform/revenue/export${q}`, { maxRedirects: 0 }); return { status: r.status(), type: r.headers()["content-type"] ?? "", name: r.headers()["content-disposition"] ?? "", rows: r.status() === 200 ? csv(await r.text()) : [] }; };
await go("/platform/revenue");
const ov = await get(own, "?what=overview"); const all = ov.rows.find((r) => r[0] === "All time");
ok("the revenue export is a CSV with the same total", ov.status === 200 && /text\/csv/.test(ov.type) && /platform-revenue-/.test(ov.name) && all && cents(num(all[9])) === cents(earned), `${ov.status} ${ov.type} ${all}`);
const sc = await get(own, "?what=schools"); ok("by school", sc.status === 200 && sc.rows[0][0] === "School" && cents(sc.rows.slice(1).reduce((x, r) => x + num(r[8]), 0)) === cents(earned), sc.rows.slice(0, 3));
const tx = await get(own, "?what=transactions"); const pager = own.locator("#payments .row.between .muted"); const listed = (await pager.count()) ? num(await pager.innerText()) : await own.locator("#payments tbody tr").count();
ok("every payment, once", tx.status === 200 && tx.rows[0][0] === "Day" && tx.rows.length - 1 === listed, `${tx.rows.length - 1} / ${listed}`);
const one = await get(own, `?what=transactions&school=${green}`); ok("one school's payments", one.rows.length > 1 && one.rows.slice(1).every((r) => /Greenhill/.test(r[1])) && /greenhill/.test(one.name), one.name);
const mo = await get(own, "?what=monthly"); ok("the monthly commission report", mo.status === 200 && mo.rows[0].join() .startsWith("Month,School,Currency,Payments") && cents(mo.rows.slice(1).reduce((x, r) => x + num(r[9]), 0)) === cents(earned), mo.rows.slice(0, 3));
const none = await get(own, "?what=transactions&from=2091-01-01"); ok("an export with no payments has just its heading", none.rows.length === 1, none.rows.length);

const admin = await login("admin@demo.local"); await admin.goto(base + "/platform/revenue"); await admin.waitForLoadState("networkidle");
ok("a school's staff can't open it", !/\/platform/.test(admin.url()), admin.url());
ok("nor download its exports", (await get(admin, "?what=transactions")).status === 404 && (await get(admin, "?what=schools")).status === 404);
const parent = await login("parent@demo.local"); ok("nor can a parent", (await get(parent, "?what=overview")).status === 404);
const stranger = await b.newContext(); ok("nor anyone signed out", (await get(stranger, "?what=monthly")).status === 404);

// On a phone
const phone = await login("owner@demo.local", 390); await phone.goto(base + "/platform/revenue", { waitUntil: "networkidle" });
const wide = await phone.evaluate(() => document.documentElement.scrollWidth); ok("fits a phone screen", wide <= 400, wide);
if (pics) await phone.screenshot({ path: `${pics}/revenue-phone.png`, fullPage: true });
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
