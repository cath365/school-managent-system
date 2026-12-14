/* Card payments through Stripe's real test system: a parent pays fees and a school pays rent with Stripe's test card.
   Needs fresh demo data, a running app started with STRIPE_SECRET_KEY set to a Stripe test key, and the same key here:
   STRIPE_TEST_KEY=sk_test_... node tests/cards.mjs http://localhost:3000 */
import { chromium } from "playwright-core";
const base = process.argv[2] ?? "http://localhost:3000"; const key = process.env.STRIPE_TEST_KEY; if (!key?.startsWith("sk_test_")) { console.error("Set STRIPE_TEST_KEY to a Stripe test key."); process.exit(1); }
const browser = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (name, yes, more = "") => { if (!yes) bad++; console.log(yes ? "ok  " : "FAIL", name, yes ? "" : more); };
const person = async () => { const c = await browser.newContext(); const p = await c.newPage(); p.setDefaultTimeout(90000); p.on("dialog", (d) => d.accept()); return p; };
const go = (p, path) => p.goto(base + path, { waitUntil: "networkidle" });
const settle = (p) => p.waitForTimeout(150).then(() => p.waitForFunction(() => !document.querySelector("[aria-busy=true]")));
const note = (p) => p.locator(".note.good, .note.bad").allInnerTexts().then((x) => x.join(" | "));
const login = async (p, who) => { await go(p, "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("button.primary"); await p.waitForURL(/\/(app|platform)/); };
const until = async (p, test, ms = 40000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await p.waitForTimeout(1000); } return false; };
/** Fills Stripe's own payment page with the test card and pays. */
const payOnStripe = async (p, back) => {
  // Stripe's page can take over a minute to load here. Its form sits in one of Stripe's own frames.
  await p.waitForURL(/checkout\.stripe\.com/, { waitUntil: "commit" });
  let form = null; const end = Date.now() + 180000;
  while (!form && Date.now() < end) { for (const f of p.frames()) if (await f.locator("input[name=number]").count().catch(() => 0)) { form = f; break; } if (!form) await p.waitForTimeout(1000); }
  if (!form) throw new Error("Stripe's card form did not load");
  await form.locator("input[name=email]").fill("payer@example.com"); await form.locator("input[name=number]").fill("4242424242424242");
  await form.locator("input[name=expiry]").fill("12 / 34"); await form.locator("input[name=cvc]").fill("123"); await form.locator("input[name=name]").fill("Test Payer");
  const zip = form.locator("input[name=postalCode]"); if (await zip.isVisible().catch(() => false)) await zip.fill("10001");
  let pay = null; for (const f of p.frames()) { const b = f.locator("button.SubmitButton, button[type=submit], [data-testid=hosted-payment-submit-button]"); if (await b.count().catch(() => 0)) { pay = b.first(); break; } }
  if (!pay) throw new Error("Stripe's Pay button not found");
  await pay.click(); await p.waitForURL(back, { timeout: 180000 }); await p.waitForLoadState("networkidle");
};

/* 1. The school turns on cards with its Stripe key */
const admin = await person(); await login(admin, "admin@demo.local"); await go(admin, "/app/mobile-money");
ok("the page is now called Online payments", (await admin.innerText("main")).includes("Online payments"));
const cf = admin.locator("form:has([name=cardKey])"); await cf.locator("[name=cardKey]").fill("sk_test_wrongkey1234567890"); await cf.locator("button").click(); await settle(admin);
ok("a wrong key is refused", /did not accept this key/.test(await note(admin)), await note(admin));
await cf.locator("[name=cardKey]").fill(key); await cf.locator("button").click(); await settle(admin);
ok("the right key is saved, in test mode", /test mode/.test(await note(admin)), await note(admin));

/* 2. A parent pays an invoice by card */
const parent = await person(); await login(parent, "parent@demo.local"); await go(parent, "/app/invoices");
let invoice = null;
for (const href of await parent.locator('main a[href^="/app/invoices/"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")))) { await go(parent, href); if ((await parent.innerText("main")).includes("Pay by card")) { invoice = href; break; } }
ok("an unpaid invoice offers card payment", !!invoice);
const receipts = () => parent.locator('main section:has(h2:text-is("Payments")) tbody tr:has(a[href^="/app/receipts/"])').count(); const before = await receipts();
const card = parent.locator("form:has(button:text-is('Pay by card'))"); await card.locator("[name=amount]").fill("25"); await card.locator("button").click();
await payOnStripe(parent, new RegExp(invoice.replace(/\//g, "\\/")));
ok("back from Stripe, the receipt is made by itself", await until(parent, async () => (await receipts()) === before + 1), await parent.innerText("main"));
ok("it shows as a card payment", /pi_\w+/.test(await parent.innerText("main")));
const acc = await person(); await login(acc, "accountant@demo.local"); await go(acc, "/app/payments?method=card"); ok("Payments received lists it as Card", (await acc.innerText("main")).includes("Card") && /pi_\w+/.test(await acc.innerText("main")));

/* 3. Leaving Stripe's page without paying records nothing */
await go(parent, invoice); await parent.locator("form:has(button:text-is('Pay by card'))").locator("button").click(); await parent.waitForURL(/checkout\.stripe\.com/, { waitUntil: "commit" });
await go(parent, invoice); ok("an unfinished card payment waits and makes no receipt", (await parent.innerText("main")).includes("Waiting for the card payment") && (await receipts()) === before + 1);

await parent.locator("form:has(button:text-is('Pay by card'))").locator("button").click(); await parent.waitForURL(/checkout\.stripe\.com/, { waitUntil: "commit" }); await go(parent, invoice);
ok("a new card payment closes the earlier one", (await parent.innerText("main")).includes("Replaced by a newer card payment"));

/* 4. A school pays its rent by card */
await go(admin, "/app/subscription"); const until0 = await admin.locator("dl.facts dd").nth(2).innerText();
const rent = admin.locator("form:has(button:text-is('Pay by card'))"); ok("the school can pay rent by card", await rent.isVisible());
await rent.locator("select[name=plan]").selectOption({ index: 1 }); await rent.locator("button").click(); await payOnStripe(admin, /\/app\/subscription/);
ok("paying adds time by itself", await until(admin, async () => (await admin.locator("dl.facts dd").nth(2).innerText()) !== until0), until0);
const owner = await person(); await login(owner, "owner@demo.local"); await go(owner, "/platform/payments"); ok("the owner sees it as confirmed", /Confirmed/.test(await owner.innerText("main")) && /pi_\w+/.test(await owner.innerText("main")));
await go(owner, "/platform/settings"); ok("the owner's settings say test mode", /test mode/.test(await owner.innerText("main")));

await browser.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
