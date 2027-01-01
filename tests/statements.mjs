/* Monthly statements in the browser: the owner makes them, the school sees and pays them (reported, then by phone in practice mode), the owner confirms,
   and nobody else can open them. Run tests/school-fees.mjs first, move its real payment back a month, as if Bila kept no commission on it (they must be in an ended month), then:
   node tests/statements.mjs http://localhost:3230 [folder for pictures] */
import { chromium } from "playwright-core";
const [base, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const login = async (who, width = 1280) => { const p = await (await b.newContext({ viewport: { width, height: 900 } })).newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok("no page error", false, e.message)); p.on("dialog", (d) => d.accept()); await p.goto(base + "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const go = (p, x) => p.goto(base + x, { waitUntil: "networkidle" }); const text = (p) => p.locator("main").innerText(); const num = (t) => Number(String(t).replace(/[^\d.-]/g, "")) || 0;
const shot = async (p, name) => { if (pics) await p.screenshot({ path: `${pics}/${name}.png`, fullPage: true }); };
const note = async (p, where = "main") => { await p.locator(`${where} .note.good, ${where} .note.bad`).first().waitFor(); return p.locator(`${where} .note.good, ${where} .note.bad`).first().innerText(); };
const until = async (p, x, f) => { for (let i = 0; i < 20; i++) { await go(p, x); if (await f()) return true; await p.waitForTimeout(1500); } return false; };

// The owner makes last month's statements.
const own = await login("owner@demo.local"); await go(own, "/platform/statements");
ok("the owner's menu has Statements", await own.locator("nav a[href='/platform/statements']").count() === 1);
await own.click("#issue button.primary"); const made = await note(own, "#issue"); ok("a statement is made", /1 statement made/.test(made), made);
await go(own, "/platform/statements"); const link = await own.locator("main table a[href^='/platform/statements/']").first().getAttribute("href"); const id = link.split("/").pop();
await own.click("#issue button.primary"); const again = await note(own, "#issue"); ok("making them again does nothing", /Nothing to bill|Not made/.test(again) && !/1 statement made/.test(again), again);
await go(own, link); let t = await text(own); const total = num(await own.locator("tfoot tr", { hasText: /^Total/ }).locator("td").last().innerText());
ok("the statement lists the payments billed", /STM-0001/.test(t) && /RCT-/.test(t) && total > 0, t.slice(0, 600)); await shot(own, "statement-owner");
const csv = await own.request.get(`${base}/platform/statements/export?what=lines&id=${id}`); ok("its CSV has the lines", csv.status() === 200 && /charge/.test(await csv.text()));
const list = await own.request.get(`${base}/platform/statements/export?what=list`); ok("the list CSV has it", list.status() === 200 && /STM-0001/.test(await list.text()));

// The school sees it, reports part of a payment, and the owner confirms it.
const ad = await login("admin@demo.local"); await go(ad, "/app/statements");
ok("the school's menu has Platform statements", await ad.locator("nav a[href='/app/statements']").count() === 1); t = await text(ad);
ok("the school sees it with what is left", /STM-0001/.test(t) && /Left to pay/.test(t), t.slice(0, 400)); await go(ad, `/app/statements/${id}`); await shot(ad, "statement-school");
const part = Math.max(0.01, Math.round(total * 50) / 100); await ad.fill("#report [name=amount]", String(part)); await ad.fill("#report [name=reference]", "MTN-STM-1"); await ad.click("#report button");
ok("the school reports a payment", /We check the payment/.test(await note(ad, "#report")));
await go(own, "/platform/statements"); ok("the owner sees it to check", /MTN-STM-1/.test(await own.locator("#pending").innerText()));
await own.locator("#pending tr", { hasText: "MTN-STM-1" }).locator("button", { hasText: "Confirm" }).click(); await own.waitForTimeout(1500);
await go(own, link); ok("confirmed, it counts", /Confirmed/.test(await text(own)) && num(await own.locator("tfoot tr", { hasText: /^Paid/ }).locator("td").last().innerText()) === part);
await assertCancelRefused();

// The rest by phone, in the owner's practice mode.
await go(own, "/platform/settings"); if (!(await own.locator("#practice").isChecked())) { await own.check("#practice"); await own.locator("button", { hasText: "Save practice mode" }).click(); await own.waitForTimeout(1500); }
await go(ad, `/app/statements/${id}`); const payBtn = ad.locator("#pay .pay-items button"), win = ad.locator("#pay dialog.pay-window"); ok("the school can pay the rest by phone", await payBtn.count() === 1 && num(await payBtn.innerText()) === Math.round(total * 100 - part * 100) / 100, await ad.locator("#pay").innerText());
await payBtn.click(); await win.locator("#pay-phone").fill("0971234567"); await win.getByRole("button", { name: /^Pay ZMW/ }).click(); const req = await win.getByText("Check your phone").waitFor().then(() => true, () => false); ok("the request is made", req, await ad.locator("#pay").innerText()); // the payment window: price, number, PIN on the phone
await win.getByRole("button", { name: "Pay", exact: true }).click();
ok("once the phone pays, the statement is paid", await until(ad, `/app/statements/${id}`, async () => /Paid online/.test(await text(ad)) && (await ad.locator(".paper .badge").first().innerText()) === "Paid"), await text(ad));
await go(ad, "/app/statements"); ok("nothing left to pay", !(await text(ad)).includes("Left to pay\n") || /Paid/.test(await text(ad)));
await go(own, "/platform/revenue"); const settled = num(await own.locator(`.tile:has(span:text-is("Settled")) b`).innerText()); ok("the revenue page shows it settled", settled > 0, settled);

// The accountant sees it but can't pay; teachers, parents and other schools can't open it.
const ac = await login("accountant@demo.local"); await go(ac, `/app/statements/${id}`); ok("the accountant sees it", /STM-0001/.test(await text(ac))); ok("but has no payment forms", await ac.locator("#pay, #report").count() === 0);
for (const who of ["teacher@demo.local", "parent@demo.local", "admin@hilltop.local"]) { const p = await login(who); const r = await p.goto(`${base}/app/statements/${id}`); const body = await p.locator("body").innerText(); ok(`${who} can't open it`, r.status() === 404 || !/STM-0001/.test(body), `${r.status()} ${body.slice(0, 200)}`); await p.context().close(); }
const r2 = await ad.request.get(`${base}/platform/statements/export?what=list`); ok("the school can't download the owner's CSV", r2.status() === 404);

const ph = await login("admin@demo.local", 390); await go(ph, `/app/statements/${id}`); const wide = await ph.evaluate(() => document.documentElement.scrollWidth); ok("it fits a phone", wide <= 400, wide); await shot(ph, "statement-phone");
await b.close(); console.log(bad ? `${bad} failed` : "all passed"); process.exit(bad ? 1 : 0);

async function assertCancelRefused() {
  await go(own, link); const cf = own.locator("main form", { has: own.locator("button", { hasText: "Cancel the statement" }) });
  await cf.locator("[name=why]").fill("Test"); await cf.locator("button").click();
  const seen = await own.getByText(/Payments were recorded on this statement/).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
  ok("a statement with payments can't be cancelled", seen && /To pay/.test(await own.locator(".paper .badge").first().innerText()), await text(own));
}
