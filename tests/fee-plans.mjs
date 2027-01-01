/* Bursaries, sibling discounts and payment plans. Needs fresh demo data, and the app started with
   ZAMBOX_API_KEY=testkey SMS_TEST_URL=http://127.0.0.1:3321 next to tests/sms-stub.mjs: node tests/fee-plans.mjs http://localhost:3320 http://127.0.0.1:3321 */
import { chromium } from "playwright-core";
const [base, stub] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const person = async (login) => {
  const c = await b.newContext({ viewport: { width: 1360, height: 900 } }); const p = await c.newPage(); p.setDefaultTimeout(60000);
  p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p;
};
const go = (p, x) => p.goto(base + x, { waitUntil: "networkidle" }); const plain = (s) => s.replace(/\s+/g, " ").trim();
const note = async (p, where) => { const n = p.locator(`${where} .note`).first(); await n.waitFor(); return plain(await n.innerText()); };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10); const sent = async () => (await fetch(stub + "/__sent")).json();
const amount = (t, label) => { const m = plain(t).match(new RegExp(label + "[^\\n]*?(-?)USD\\s?([\\d,]+(?:\\.\\d+)?)")); return m ? Number(m[1] + m[2].replace(/,/g, "")) : null; };

// ---- Sibling discounts
const admin = await person("admin@demo.local"); await go(admin, "/app/discounts"); let main = plain(await admin.innerText("main"));
ok("off until the school sets them", /Sibling discounts are off/.test(main), main.slice(0, 300));
ok("families with more than one child are listed, eldest first", /Families with more than one child \(24\)/.test(main) && /pays in full/.test(main), main.slice(0, 900));
await admin.fill("#sib-second", "10"); await admin.fill("#sib-third", "15"); await admin.locator("#sibling-rules button.primary").click(); let msg = await note(admin, "#sibling-rules");
ok("the school sets 10% for a second child", /take the sibling discount off/.test(msg), msg);
await go(admin, "/app/discounts"); const fam = plain(await admin.locator("main tr", { hasText: "pays in full" }).first().innerText()); ok("each family shows who gets what", /pays in full, 10% \(second child\)/.test(fam), fam);
const bad1 = admin.locator("#sib-third"); await bad1.fill("120"); await admin.locator("#sibling-rules button.primary").click(); msg = await note(admin, "#sibling-rules"); ok("a percentage above 100 is refused", /0 to 100/.test(msg), msg);

// ---- A bursary
await go(admin, "/app/bursaries/new"); await admin.fill("#f-studentId", "0025"); await admin.locator("[role=option]").first().click();
await admin.fill("[name=name]", "CDF bursary"); await admin.fill("[name=sponsor]", "Constituency fund"); await admin.fill("[name=value]", "50"); await admin.locator("main form button.primary").first().click(); await admin.waitForURL(/\/app\/bursaries\/[0-9a-f-]{36}$/);
ok("a bursary is saved for a student", /CDF bursary/.test(await admin.innerText("main")));
await go(admin, "/app/bursaries/new"); await admin.fill("#f-studentId", "0026"); await admin.locator("[role=option]").first().click(); await admin.fill("[name=name]", "Too much"); await admin.fill("[name=value]", "150"); await admin.locator("main form button.primary").first().click();
msg = await note(admin, "main form"); ok("a bursary above 100% is refused", /can't be more than 100/.test(msg), msg);

// ---- Billing takes them off
await go(admin, "/app/invoices/new"); const many = admin.locator("section", { hasText: "Bill a whole class" });
ok("the discounts box is ticked by default", await many.locator("input[name=discounts]").isChecked());
await many.locator("select[name=class]").selectOption({ label: "Grade 1" }); await many.locator("input[name=title]").fill("Activity fees"); await many.locator("button.primary").click(); msg = await note(admin, "section:has-text('Bill a whole class')");
ok("billing a class says who got a discount: 4 younger siblings and 1 bursary", /12 invoices created\. 5 have a bursary or sibling discount\./.test(msg), msg);
const open = async (q) => { await go(admin, `/app/invoices?q=${q}`); await admin.locator("main tr", { hasText: "Activity fees" }).locator("a[href^='/app/invoices/']", { hasText: /^INV-/ }).first().click(); await admin.waitForURL(/\/app\/invoices\/[0-9a-f-]{36}$/); return admin.url(); }; // the one billed just now: early in a term the demo data's own invoices are dated later
const burl = await open("0025"); main = plain(await admin.innerText("main article"));
ok("the bursary is on the invoice, from the school fees", /Bursary: CDF bursary \(50%\)/.test(main) && amount(main, "Bursary: CDF bursary \\(50%\\)") === -242.5 && amount(main, "Total") === 242.5, main.slice(0, 900));
// The demo parent's two children are 0001 and 0049; the younger one gets the sibling discount
const links = []; for (const q of ["0001", "0049"]) { await go(admin, `/app/invoices?q=${q}`); links.push(...await admin.locator("main a[href^='/app/invoices/']", { hasText: /^INV-/ }).evaluateAll((l) => l.map((x) => x.getAttribute("href")))); } let sib = "", surl = "";
for (const h of links) { await go(admin, h); const t = plain(await admin.innerText("main article")); if (/Activity fees/.test(t) && /Sibling discount/.test(t)) { sib = t; surl = admin.url(); break; } }
ok("the younger sibling's invoice has 10% off", /Sibling discount: second child, 10%/.test(sib) && amount(sib, "Sibling discount: second child, 10%") === -48.5, sib.slice(0, 900));
await go(admin, "/app/discounts"); main = plain(await admin.innerText("main")); ok("the term's discounts are added up", /USD 242\.50 Bursaries/.test(main) && /USD 194 Sibling discounts/.test(main), main.slice(0, 800));

// ---- A payment plan
await go(admin, burl.replace(base, "")); const form = admin.locator("#plan-form");
ok("the invoice offers Pay in parts, split in three", await form.count() === 1 && await form.locator("[name=amount0]").inputValue() === "80.83" && await form.locator("[name=amount2]").inputValue() === "80.84");
await form.locator("[name=amount2]").fill("80"); await form.getByRole("button", { name: "Agree the payment plan" }).click(); msg = await note(admin, "#plan-form"); ok("parts that don't add up are refused", /must add up/.test(msg), msg);
await go(admin, burl.replace(base, "")); await form.locator("[name=due0]").fill(day(1)); await form.locator("[name=note]").fill("Agreed with the father by phone"); await form.getByRole("button", { name: "Agree the payment plan" }).click(); msg = await note(admin, "#plan-form");
ok("the plan is agreed", /Payment plan saved: 3 parts/.test(msg), msg);
await go(admin, burl.replace(base, "")); main = plain(await admin.innerText("#plan")); ok("the invoice shows the parts, and prints with them", /Payment plan Agreed with the father by phone/.test(main) && (await admin.locator("#plan [data-part]").count()) === 3 && /Due/.test(main), main);
await admin.fill("[name=amount]", "80.83"); await admin.getByRole("button", { name: "Save payment and print receipt" }).click(); await admin.waitForURL(/\/app\/receipts\//);
await go(admin, burl.replace(base, "")); ok("a payment pays the first part", /Paid/.test(await admin.innerText("#plan [data-part='1']")) && /Due/.test(await admin.innerText("#plan [data-part='2']")));
await go(admin, "/app/payment-plans"); main = plain(await admin.innerText("main")); ok("the payment plans page follows it", /1 Plans being paid/.test(main) && /1 \/ 3/.test(main), main.slice(0, 900));

// ---- Reminders, in the app and by SMS
await go(admin, "/app/sms"); await admin.selectOption("#sms-pack", "sms-200"); await admin.fill("#sms-ref", "AIRTEL.88120"); await admin.locator("#buy button.primary").click(); await admin.locator("#buy .note").first().waitFor();
const owner = await person("owner@demo.local"); await go(owner, "/platform/payments"); await owner.locator("section", { hasText: "SMS bundle: 200" }).getByRole("button", { name: "Confirm payment" }).click(); await owner.getByText("No design payments are waiting.").waitFor();
await go(admin, "/app/sms"); await admin.check("input[name=plans]"); await admin.locator("form:has(input[name=plans]) button").click(); await admin.locator("form:has(input[name=plans]) .note.good").waitFor();
await go(admin, surl.replace(base, "")); const f2 = admin.locator("#plan-form"); await f2.locator("[name=due0]").fill(day(2)); await f2.getByRole("button", { name: "Agree the payment plan" }).click(); await note(admin, "#plan-form");
const before = (await sent()).length; await go(admin, "/app/payment-plans"); await admin.getByRole("button", { name: "Send reminders now" }).click(); msg = await note(admin, "main form");
ok("the part due within 3 days is reminded; the paid one is not", /1 reminder sent\./.test(msg), msg);
const texts = (await sent()).slice(before); ok("by SMS too", texts.length >= 1 && texts.some((m) => /Payment plan: USD/.test(JSON.stringify(m))), JSON.stringify(texts).slice(0, 400));
await go(admin, "/app/payment-plans"); await admin.getByRole("button", { name: "Send reminders now" }).click(); msg = await note(admin, "main form"); ok("and only once", /No reminders are due today/.test(msg), msg);
const parent = await person("parent@demo.local"); await go(parent, "/app/alerts"); main = plain(await parent.innerText("main"));
ok("the parent is told in the app", /Payment plan agreed/.test(main) && /Payment plan: USD/.test(main), main.slice(0, 600));
await go(parent, surl.replace(base, "")); ok("the parent sees the plan on the invoice, without the form", (await parent.locator("#plan [data-part]").count()) === 3 && (await parent.locator("#plan-form").count()) === 0);

// ---- Ending a plan; who may see and change
await go(admin, surl.replace(base, "")); const dueWithPlan = plain(await admin.innerText("main article")); await admin.locator("#plan-form").getByRole("button", { name: "End the payment plan" }).click(); await admin.waitForURL(/plan=ended/); msg = plain(await admin.innerText("#plan-ended"));
ok("a plan can be ended", /Payment plan ended/.test(msg), msg); await go(admin, surl.replace(base, "")); ok("and the invoice is due on its old date again", (await admin.locator("#plan").count()) === 0 && plain(await admin.innerText("main article")) !== dueWithPlan);
const prop = await person("proprietor@demo.local"); await go(prop, "/app/payment-plans"); ok("the proprietor sees the plans", /Plans being paid/.test(await prop.innerText("main")) && (await prop.getByRole("button", { name: "Send reminders now" }).count()) === 0);
await go(prop, "/app/discounts"); ok("and the discounts, without changing them", await prop.locator("#sib-second").isDisabled() && (await prop.locator("#sibling-rules button.primary").count()) === 0);
const teacher = await person("teacher@demo.local"); await go(teacher, "/app/payment-plans"); ok("a teacher can't open payment plans", /denied/.test(teacher.url())); await go(teacher, "/app/bursaries"); ok("nor bursaries", /denied/.test(teacher.url()));
await go(admin, "/app/fees-due"); ok("unpaid fees still opens", /Unpaid fees/.test(await admin.innerText("main")));

await b.close(); console.log(bad ? `${bad} failed` : "All passed"); process.exit(bad ? 1 : 0);
