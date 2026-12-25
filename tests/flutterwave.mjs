/* Fees paid through Flutterwave (pretend server: tests/flw-stub.mjs). node tests/flutterwave.mjs http://localhost:3230 [folder for pictures] */
import { chromium } from "playwright-core";
const [base, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 300)); };
const login = async (who) => { const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok("no page error", false, e.message)); await p.goto(base + "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const p = await login("admin@demo.local"); const go = (x) => p.goto(base + x, { waitUntil: "networkidle" });
// The school turns it on
await go("/app/mobile-money"); ok("Flutterwave starts off", /Flutterwave\s*Off/.test(await p.locator(".facts").first().innerText()));
await p.fill("[name=flwKey]", "FLWSECK_TEST-bad00000000000000000"); await p.getByRole("button", { name: "Save Flutterwave settings" }).click(); await p.locator("#flutterwave .note.bad").waitFor(); ok("a wrong key is refused", /did not accept this key/.test(await p.locator("#flutterwave .note.bad").innerText()));
await p.fill("[name=flwKey]", "FLWSECK_TEST-good0000000000000000"); await p.getByRole("button", { name: "Save Flutterwave settings" }).click(); await p.locator("#flutterwave .note.good").waitFor(); await go("/app/mobile-money");
ok("a good key turns it on, in test mode", /Flutterwave\s*On \(test mode\)/.test(await p.locator(".facts").first().innerText())); ok("the webhook address is shown", /\/momo\/flutterwave/.test(await p.locator("#flutterwave").innerText()));
// An invoice with money left to pay
await go("/app/invoices"); const links = await p.locator("main a[href^='/app/invoices/']").evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => /[0-9a-f-]{36}$/.test(h)));
let inv = null; for (const h of links.slice(0, 15)) { await go(h); if (await p.locator("#pay-online").count()) { inv = h; break; } } ok("an unpaid invoice offers Flutterwave", !!inv); if (!inv) process.exit(1);
const paid = async () => (await p.locator("article.paper tfoot tr").nth(1).innerText()).replace(/[^\d.]/g, "");
const before = Number(await paid()); const receipts = await p.locator("a[href^='/app/receipts/']").count();
await p.fill("#pay-online [name=amount]", "100"); await p.locator("#pay-online").getByRole("button", { name: "Pay now" }).click(); await p.waitForURL(/127\.0\.0\.1:54600\/pay\//);
const total = await p.locator("#total").innerText(); ok("Flutterwave's page asks for the amount plus the fee", /\b103\.5\b/.test(total), total); if (pics) await p.screenshot({ path: `${pics}/flw-page.png` });
await p.getByRole("button", { name: "Pay", exact: true }).click(); await p.waitForURL((u) => u.pathname === inv); await p.waitForLoadState("networkidle");
for (let i = 0; i < 20 && Number(await paid()) === before; i++) { await p.waitForTimeout(1500); await go(inv); }
ok("coming back, the payment is recorded: the school gets the full 100", Math.abs(Number(await paid()) - before - 100) < 0.001, `${before} -> ${await paid()}`); ok("and a receipt is made", (await p.locator("a[href^='/app/receipts/']").count()) === receipts + 1);
const row = await p.locator("section:has(h2:text('Online payments')) tbody tr").first().innerText(); ok("the online payments list shows Flutterwave, the fee and the transaction", /Flutterwave/.test(row) && /\+\s*\S*\s?3\.50 fee/.test(row) && /FLW-TEST-/.test(row), row); if (pics) await p.screenshot({ path: `${pics}/flw-invoice.png`, fullPage: true });
// A payment that fails
await p.fill("#pay-online [name=amount]", "50"); await p.locator("#pay-online").getByRole("button", { name: "Pay now" }).click(); await p.waitForURL(/\/pay\//); await p.getByRole("button", { name: "Fail" }).click(); await p.waitForURL((u) => u.pathname === inv);
for (let i = 0; i < 20 && !/Did not go through/.test(await p.locator("section:has(h2:text('Online payments')) tbody tr").first().innerText()); i++) { await p.waitForTimeout(1500); await go(inv); }
ok("a failed payment is marked failed and nothing is added", /Did not go through/.test(await p.locator("section:has(h2:text('Online payments')) tbody tr").first().innerText()) && Math.abs(Number(await paid()) - before - 100) < 0.001);
// Leaving the page and coming back carries on with the same payment; paying without coming back is caught by the webhook
await p.fill("#pay-online [name=amount]", "20"); await p.locator("#pay-online").getByRole("button", { name: "Pay now" }).click(); await p.waitForURL(/\/pay\//); const first = p.url(); await go(inv);
await p.fill("#pay-online [name=amount]", "20"); await p.locator("#pay-online").getByRole("button", { name: "Pay now" }).click(); await p.waitForURL(/\/pay\//); ok("pressing Pay again carries on with the same payment", p.url() === first, `${first} / ${p.url()}`);
await p.getByRole("button", { name: "Pay without coming back" }).click(); const ref = first.split("/pay/")[1];
const hook = await (await fetch(`${base}/momo/flutterwave`, { method: "POST", headers: { "content-type": "application/json", "verif-hash": "x" }, body: JSON.stringify({ event: "charge.completed", data: { tx_ref: ref, status: "successful" } }) })).json(); ok("the webhook answers", hook.received === true);
await go(inv); ok("the webhook records a payment the parent didn't come back from", Math.abs(Number(await paid()) - before - 120) < 0.001, await paid());
// A parent sees it too
const par = await login("parent@demo.local"); await par.goto(base + "/app/invoices", { waitUntil: "networkidle" }); const ph = await par.locator("main a[href^='/app/invoices/']").evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => /[0-9a-f-]{36}$/.test(h)));
let seen = false; for (const h of ph.slice(0, 10)) { await par.goto(base + h, { waitUntil: "networkidle" }); if (await par.locator("#pay-online").count()) { seen = true; break; } } ok("parents can pay their child's fees this way", seen);
// The owner sees the commission, 1% under the agreement the database starts with
const own = await login("owner@demo.local"); await own.goto(base + "/platform/payments", { waitUntil: "networkidle" }); const share = await own.locator("#fee-share tbody").innerText(); ok("the owner sees each school's online fees and the commission (1% to start with)", /Greenhill/.test(share) && /\b120\b/.test(share) && /1\.20/.test(share), share);
// Switching it off
await go("/app/mobile-money"); await p.check("#flutterwave [name=remove]"); await p.getByRole("button", { name: "Save Flutterwave settings" }).click(); await p.locator("#flutterwave .note.good").waitFor(); await go(inv); ok("switched off, invoices no longer offer it", await p.locator("#pay-online").count() === 0);
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
