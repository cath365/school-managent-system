/* Extras paid by phone open by themselves, and logins go out by SMS. Needs fresh demo data, tests/bila-stub.mjs on 54700 and
   tests/sms-stub.mjs on 54500, and the app started with MOMO_TEST_URL=http://127.0.0.1:54700 ZAMBOX_API_KEY=testkey SMS_TEST_URL=http://127.0.0.1:54500:
   node tests/purchases.mjs http://localhost:3230 http://127.0.0.1:54500 */
import { chromium } from "playwright-core";
const [base, stub] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 300)); };
const person = async (login) => { const p = await (await b.newContext({ viewport: { width: 1360, height: 900 } })).newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); p.on("dialog", (d) => d.accept()); await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const go = (p, x) => p.goto(base + x, { waitUntil: "networkidle" }); const sent = async () => (await fetch(stub + "/__sent")).json();

// The owner charges in kwacha and switches on Bila for automatic payments
const owner = await person("owner@demo.local"); await go(owner, "/platform/settings"); await owner.selectOption("select[name=currency]", "ZMW"); await owner.getByRole("button", { name: "Save settings" }).click(); await owner.locator(".note.good").first().waitFor();
await go(owner, "/platform/settings"); const bila = owner.locator("#pay-bila"); ok("the owner's Bila note says the owner gets the whole amount", /you receive the whole amount/.test(await bila.textContent()));
await owner.locator("#pay-bila summary").click(); await owner.fill("[name=set_apiKey]", "sk_test_good1234567890"); await owner.fill("[name=set_walletId]", "cmrurfctf0002qci31ixsb3xg"); await bila.locator("button.primary").click(); await bila.locator(".note.good, .note.bad").first().waitFor();
ok("Bila is saved for the owner", await bila.locator(".note.good").count() > 0, await bila.innerText());

// SMS: paid by phone, there at once
const admin = await person("admin@demo.local"); await go(admin, "/app/sms"); const left = async () => { await go(admin, "/app/sms"); return Number((await admin.locator(".tile b").first().innerText()).trim()); };
const box = admin.locator("#buy .pay-now"); ok("the SMS page offers Pay now", await box.count() === 1, await admin.locator("#buy").innerText()); const start = await left();
const win = admin.locator("dialog.pay-window"); const pay = async (opener, phone) => { await opener.click(); await win.locator("#pay-phone").fill(phone); await win.getByRole("button", { name: /^Pay / }).click(); }; // the payment window: price, number, PIN on the phone
await pay(box.getByRole("button", { name: /: 1000 SMS$/ }), "0962222222");
await win.getByText(/The payment did not go through/).waitFor(); ok("a refused payment says so and adds nothing", await left() === start);
await pay(box.getByRole("button", { name: /: 200 SMS$/ }), "0961111111");
await win.getByText("Paid. It is yours now.").waitFor(); ok("paid, the 200 SMS are there with nobody confirming", await left() === start + 200);

// A premium certificate design
await go(admin, "/app/certificates/new?design=prestige"); const cert = admin.locator("#buy").getByRole("button", { name: /^Pay / }); ok("a premium design offers Pay now", await cert.count() === 1);
await admin.locator("label.design", { hasText: "Prestige" }).first().click(); await win.getByRole("button", { name: /All premium designs/ }).click(); ok("the whole pack can be chosen too", /All premium designs/.test(await win.locator("#pay-title").innerText()) && await win.locator("#pay-phone").count() === 1); await admin.keyboard.press("Escape"); await win.waitFor({ state: "detached" });
await pay(cert, "0971111111");
await admin.locator("#buy").waitFor({ state: "detached" }); ok("paid, the design is the school's", /Yours/.test(await admin.locator("label.design.on").innerText()));

// The owner sees both as paid, with nothing left to confirm
await go(owner, "/platform/payments"); const pays = await owner.innerText("main");
ok("the owner sees the purchases, already done", /SMS bundle: 200 messages/.test(pays) && /Prestige/.test(pays) && /No design payments are waiting/.test(pays), pays.slice(0, 600));

// A login by SMS
await go(admin, "/app/parents"); const parent = (await admin.locator("main a[href^='/app/parents/']").evaluateAll((a) => a.map((x) => x.getAttribute("href")).filter((h) => /[0-9a-f-]{36}$/.test(h))))[0]; await go(admin, parent);
const panel = admin.locator("section:has(h2:text-is('Login'))"); ok("the login can go by SMS", await panel.locator("[name=sms]").isChecked(), await panel.innerText());
const before = (await sent()).length; await panel.locator("button").last().click(); await panel.locator(".note.good").first().waitFor();
const shown = await panel.innerText(); const password = shown.match(/Password: (\S+)/)?.[1]; ok("the password is shown once", !!password, shown); ok("and it says it went by SMS", /also sent by SMS/.test(shown), shown);
for (let i = 0; i < 40 && (await sent()).length === before; i++) await new Promise((r) => setTimeout(r, 250)); const msg = (await sent()).at(-1);
ok("the phone gets the login and password", (await sent()).length === before + 1 && msg.body.includes(password) && /\/login/.test(msg.body) && msg.senderId !== undefined, JSON.stringify(msg));
await go(admin, "/app/sms"); const log = await admin.innerText("table"); ok("the list of sent messages hides the password", log.includes("******") && !log.includes(password) && /Login/.test(log), log.slice(0, 400));

await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
