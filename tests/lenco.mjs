/* Fees paid through Lenco (pretend server: tests/lenco-stub.mjs, app started with MOMO_TEST_URL pointing at it). node tests/lenco.mjs http://localhost:3230 */
import { chromium } from "playwright-core";
const [base] = process.argv.slice(2); const STUB = "http://127.0.0.1:54700"; const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 300)); };
const login = async (who) => { const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok("no page error", false, e.message)); await p.goto(base + "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const p = await login("admin@demo.local"); const go = (x) => p.goto(base + x, { waitUntil: "networkidle" });
// Lenco takes kwacha, so the school charges in kwacha
await go("/app/settings"); await p.selectOption("select[name=currency]", "ZMW"); await p.getByRole("button", { name: "Save settings" }).click(); await p.locator(".note.good").first().waitFor();
// The school chooses Lenco
await go("/app/mobile-money"); await p.selectOption("select[name=provider]", "lenco"); ok("Lenco is offered, with what it needs", /Lenco/.test(await p.locator("main").innerText()) && await p.locator("[name=set_apiToken]").count() === 1);
await p.fill("[name=set_apiToken]", "wrongtoken"); await p.getByRole("button", { name: "Save mobile money settings" }).click(); await p.locator(".note.bad").first().waitFor(); ok("a wrong token is caught", /did not accept this token/.test(await p.locator(".note.bad").first().innerText()), await p.locator(".note.bad").first().innerText());
await go("/app/mobile-money"); await p.fill("[name=set_apiToken]", "testtoken"); await p.getByRole("button", { name: "Save mobile money settings" }).click(); await p.locator(".note.good").first().waitFor(); ok("the right token works", /keys work/.test(await p.locator(".note.good").first().innerText()));
await go("/app/mobile-money"); ok("the webhook address is shown", /\/momo\/lenco/.test(await p.locator("main").innerText()));
// An invoice with money left
await go("/app/invoices"); const links = await p.locator("main a[href^='/app/invoices/']").evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => /[0-9a-f-]{36}$/.test(h)));
let inv = null; for (const h of links.slice(0, 15)) { await go(h); const t = await p.locator("article.paper tfoot tr").nth(2).innerText(); if (Number(t.replace(/[^\d.]/g, "")) > 200) { inv = h; break; } } ok("found an unpaid invoice", !!inv); if (!inv) process.exit(1);
const box = p.locator("section:has(h2:text('Pay with mobile money'))"); ok("the invoice says Lenco's fee is added", /Lenco's small fee/.test(await box.innerText()));
const paid = async () => Number((await p.locator("article.paper tfoot tr").nth(1).innerText()).replace(/[^\d.]/g, "")); const before = await paid();
const pay = async (phone, amount) => { await go(inv); await box.locator("[name=phone]").fill(phone); await box.locator("[name=amount]").fill(String(amount)); await box.getByRole("button", { name: "Send the request to the phone" }).click(); await p.locator(".note.good, .note.bad").first().waitFor(); return p.locator(".note.good, .note.bad").first().innerText(); };
const top = () => p.locator("section:has(h2:text('Online payments')) tbody tr").first().innerText();
const until = async (re) => { for (let i = 0; i < 30; i++) { if (re.test(await top())) return true; await p.waitForTimeout(1500); } return false; }; // the page checks with Lenco every few seconds by itself
ok("an MTN number gets the request", /Request sent/.test(await pay("096 111 1111", 100)));
ok("once approved on the phone, it is recorded", await until(/Paid/), await top()); ok("the school gets the full 100", Math.abs((await paid()) - before - 100) < 0.001, `${before} -> ${await paid()}`);
ok("the fee the parent paid and the transaction are shown", /\+\s*K?\S*\s?2\.50 fee/.test(await top()) && /MP/.test(await top()), await top());
let seen = await (await fetch(`${STUB}/__seen`)).json(); ok("Lenco was asked for MTN, in kwacha, with the parent paying the fee", seen[0]?.operator === "mtn" && seen[0]?.phone === "0961111111" && seen[0]?.bearer === "customer" && seen[0]?.country === "zm", JSON.stringify(seen[0]));
ok("a payment that fails is marked so", /Request sent/.test(await pay("0962222222", 50)) && await until(/Did not go through/) && /Not enough funds/i.test(await top()), await top());
ok("a number from another network is refused", /MTN, Airtel or Zamtel/.test(await pay("0911111111", 50)));
await pay("0951234567", 10); seen = await (await fetch(`${STUB}/__seen`)).json(); ok("a Zamtel number goes to Zamtel", seen.at(-1)?.operator === "zamtel", JSON.stringify(seen.at(-1)));
await until(/Paid/);
// Paid while nobody watches: the webhook catches it
await pay("0977777777", 20); seen = await (await fetch(`${STUB}/__seen`)).json(); const ref = seen.at(-1).reference; ok("an Airtel number goes to Airtel", seen.at(-1).operator === "airtel");
await fetch(`${STUB}/__finish/${ref}`, { method: "POST" }); const hook = await (await fetch(`${base}/momo/lenco`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event: "collection.successful", data: { reference: ref } }) })).json();
ok("the webhook answers", hook.received === true); await go(inv); ok("and the payment is recorded", Math.abs((await paid()) - before - 130) < 0.001, `${before} -> ${await paid()}`);
// The owner's 1%
const own = await login("owner@demo.local"); await own.goto(base + "/platform/payments", { waitUntil: "networkidle" }); const share = await own.locator("#fee-share tbody").innerText(); ok("the owner sees the fees paid online and 1%", /Greenhill/.test(share) && /130/.test(share) && /1\.30/.test(share), share);
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
