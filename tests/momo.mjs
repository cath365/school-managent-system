/* Mobile money in practice mode: a parent pays fees from the phone, reports a payment by code, and a school pays its rent.
   Needs fresh demo data and a running app: node tests/momo.mjs http://localhost:3000 */
import { chromium } from "playwright-core";
const base = process.argv[2] ?? "http://localhost:3000"; const browser = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (name, yes, more = "") => { if (!yes) bad++; console.log(yes ? "ok  " : "FAIL", name, yes ? "" : more); };
const person = async () => { const c = await browser.newContext(); const p = await c.newPage(); p.setDefaultTimeout(20000); p.on("pageerror", (e) => ok(`no page error (${e.message})`, false)); p.on("dialog", (d) => d.accept()); return p; };
const go = (p, path) => p.goto(base + path, { waitUntil: "networkidle" });
const settle = (p) => p.waitForTimeout(150).then(() => p.waitForFunction(() => !document.querySelector("[aria-busy=true]")));
const click = async (p, locator) => { await locator.click(); await settle(p); };
const note = (p) => p.locator(".note.good, .note.bad").allInnerTexts().then((x) => x.join(" | "));
const login = async (p, who) => { await go(p, "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("button.primary"); await p.waitForURL(/\/(app|platform)/); };
const until = async (p, test, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await p.waitForTimeout(500); } return false; };

/* 1. The administrator turns on practice mode */
const admin = await person(); await login(admin, "admin@demo.local"); await go(admin, "/app/mobile-money");
ok("the page opens", (await admin.innerText("main h1")).includes("Online payments"));
ok("only the business name is asked", !/API key|Lenco|M-Pesa|Flutterwave|Stripe/.test(await admin.innerText("main")));
await admin.fill("[name=businessName]", "Demo Fees Office"); await admin.locator("#business-name summary").click(); await admin.fill("[name=numbers]", "Paybill 123456, account: the invoice number"); await admin.check("[name=practice]");
await click(admin, admin.locator("button", { hasText: "Save business name" })); ok("practice mode saved", /Practice mode is on/.test(await note(admin)), await note(admin));

/* 2. A parent pays from the invoice and approves the request */
const parent = await person(); await login(parent, "parent@demo.local"); await go(parent, "/app/invoices");
let invoice = null;
for (const href of await parent.locator('main a[href^="/app/invoices/"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")))) {
  await go(parent, href); if ((await parent.innerText("main")).includes("Pay with mobile money")) { invoice = href; break; }
}
ok("an unpaid invoice offers mobile money", !!invoice); ok("the parent sees the business name", (await parent.innerText("main")).includes("You are paying Demo Fees Office"));
const receipts = async () => parent.locator('main section:has(h2:text-is("Payments")) tbody tr:has(a[href^="/app/receipts/"])').count();
const before = await receipts();
const pay = parent.locator("form:has([name=phone])").first(); await pay.locator("[name=phone]").fill("0712345678"); await pay.locator("[name=amount]").fill("10");
await click(parent, pay.locator("button")); ok("the request is made", /Practice request made/.test(await note(parent)), await note(parent));
await go(parent, invoice); ok("it waits for the phone", (await parent.innerText("main")).includes("Waiting for the payer"));
await click(parent, parent.locator("button", { hasText: /^Pay$/ }));
ok("approving it makes a receipt by itself", await until(parent, async () => (await receipts()) === before + 1 && (await parent.innerText("main")).includes("PRACTICE-")), await parent.innerText("main"));

/* 3. A request the payer turns down changes nothing */
await go(parent, invoice); const pay2 = parent.locator("form:has([name=phone])").first(); await pay2.locator("[name=phone]").fill("0712345678"); await pay2.locator("[name=amount]").fill("5");
await click(parent, pay2.locator("button")); await go(parent, invoice); await click(parent, parent.locator("button", { hasText: "Turn down" }));
ok("a turned-down request shows why", await until(parent, async () => (await parent.innerText("main")).includes("turned the request down")));
ok("and no receipt is made", (await receipts()) === before + 1);

/* 4. A parent reports money they sent by themselves; the accountant confirms it */
await go(parent, invoice); ok("the school's numbers are shown", (await parent.innerText("main")).includes("Paybill 123456"));
const code = `QX${Date.now().toString(36).toUpperCase()}`; const rep = parent.locator("form:has([name=code])");
await rep.locator("[name=code]").fill(code); await rep.locator("[name=amount]").fill("7"); await click(parent, rep.locator("button"));
ok("the code is sent", /will check the payment/.test(await note(parent)), await note(parent));
await rep.locator("[name=code]").fill(code); await rep.locator("[name=amount]").fill("7"); await click(parent, rep.locator("button")); ok("the same code can't be sent twice", /already sent/.test(await note(parent)), await note(parent));
const acc = await person(); await login(acc, "accountant@demo.local"); await go(acc, "/app/mobile-money");
ok("the accountant sees it to check", (await acc.innerText("main")).includes(code));
await click(acc, acc.locator("tr", { hasText: code }).locator("button", { hasText: "Confirm" })); await go(acc, "/app/mobile-money"); ok("confirming moves it to the paid list", /Paid/.test(await acc.locator("tr", { hasText: code }).innerText()) && !(await acc.innerText("main")).includes("Payments parents reported"), await acc.innerText("main"));
await go(parent, invoice); ok("the parent sees it on the invoice", (await receipts()) === before + 2);
await go(acc, "/app/payments"); ok("it is in Payments received as mobile money", (await acc.innerText("main")).includes(code));

/* 5. The owner turns on practice mode, and the school pays its rent by phone */
const owner = await person(); await login(owner, "owner@demo.local"); await go(owner, "/platform/settings");
const box = owner.locator("#pay-bila"); await box.locator("[name=number]").fill("0966 123 456"); await box.locator("[name=receiveName]").fill("Test Owner"); await click(owner, box.locator("button.primary")); ok("the owner's number is saved", /Schools now see this number/.test(await note(owner)), await note(owner));
ok("no other service is offered", !/Lenco|M-Pesa|Airtel Money|MTN Mobile/.test(await owner.innerText("#mobile-money"))); ok("the owner sees the school's name", (await owner.innerText("#school-names")).includes("Demo Fees Office"));
await go(admin, "/app/subscription"); const how = await admin.innerText("main"); ok("the school sees the number and name", ["0966 123 456", "Test Owner"].every((x) => how.includes(x)), how);
await owner.check("#practice"); await click(owner, owner.locator("button", { hasText: "Save practice mode" })); ok("owner's practice mode saved", /Practice mode is on/.test(await note(owner)), await note(owner));
await go(admin, "/app/subscription"); const until0 = await admin.locator("dl.facts dd").nth(2).innerText();
const plan = admin.getByRole("button", { name: /^Choose and pay: / }).first(), win = admin.locator("dialog.pay-window"); ok("the school can pay now by phone", await plan.isVisible());
await plan.click(); ok("it can choose how long to pay for", await win.locator("[name=pay-cycle]").count() > 1); await win.locator("#pay-phone").fill("0712345678"); await click(admin, win.getByRole("button", { name: /^Pay / }));
ok("the rent request is made", await until(admin, async () => /Check your phone/.test(await win.innerText())), await win.innerText());
await click(admin, win.getByRole("button", { name: "Pay", exact: true })); ok("the window says it is paid", await until(admin, async () => /Paid\. Your time has been added\./.test(await win.innerText())), await win.innerText()); await go(admin, "/app/subscription");
ok("paying it adds time by itself", await until(admin, async () => { const x = await admin.locator("dl.facts dd").nth(2).innerText(); return x !== until0; }), until0);
await go(owner, "/platform/payments"); ok("the owner sees it as confirmed", /Confirmed/.test(await owner.innerText("main")));

/* 6. Nobody else can follow or answer someone's request */
const kid = await person(); await login(kid, "teacher@demo.local"); const r = await kid.goto(`${base}/app/mobile-money`); ok("a teacher can't open the page", r.status() === 404 || /denied/.test(kid.url()), kid.url());

await browser.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
