/* Follow-up texts to families who enquired or applied. Needs fresh demo data, and the app started with
   ZAMBOX_API_KEY=testkey SMS_TEST_URL=http://127.0.0.1:54500 next to tests/sms-stub.mjs: node tests/followup.mjs http://localhost:3230 http://127.0.0.1:54500 */
import { chromium } from "playwright-core";
const [base, stub] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 300)); };
const person = async (login) => { const p = await (await b.newContext({ viewport: { width: 1360, height: 900 } })).newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const go = (p, x) => p.goto(base + x, { waitUntil: "networkidle" }); const sent = async () => (await fetch(stub + "/__sent")).json(); const wait = async (n) => { for (let i = 0; i < 40; i++) { if ((await sent()).length >= n) return; await new Promise((r) => setTimeout(r, 250)); } };
const count = async (p, id) => Number((await p.locator(`#sms-to option[value='${id}']`).innerText()).match(/\((\d+)\)$/)[1]);
const send = async (p) => { await p.locator("form:has(#sms-text) button.primary").click(); await p.locator("form:has(#sms-text) .note.good").waitFor(); return (await p.innerText("form:has(#sms-text) .note.good")).trim(); };

// SMS to spend: the school buys a bundle and the owner confirms it.
const admin = await person("admin@demo.local"); await go(admin, "/app/sms"); await admin.selectOption("#sms-pack", "sms-200"); await admin.fill("#sms-ref", "AIRTEL.55120"); await admin.locator("#buy button.primary").click(); await admin.locator("#buy .note").first().waitFor();
const owner = await person("owner@demo.local"); owner.on("dialog", (d) => d.accept()); await go(owner, "/platform/payments"); await owner.locator("section", { hasText: "SMS bundle: 200" }).getByRole("button", { name: "Confirm payment" }).click(); await owner.getByText("No design payments are waiting.").waitFor();

// The receptionist answers enquiries, so starts from the enquiries list.
const rec = await person("receptionist@demo.local"); await go(rec, "/app/enquiries"); const link = rec.getByRole("link", { name: "Text them" }); ok("the enquiries list offers to text them", await link.count() === 1);
await link.click(); await rec.waitForURL(/\/app\/sms\?to=p:enquired-new/); await rec.waitForLoadState("networkidle");
ok("the group of enquiries not answered yet is chosen", await rec.inputValue("#sms-to") === "p:enquired-new");
ok("follow-up groups sit apart from the school's own families", await rec.locator("#sms-to optgroup").count() === 2 && /Families who enquired or applied/.test(await rec.locator("#sms-to optgroup").nth(1).getAttribute("label")));
ok("both demo enquiries are in it", await count(rec, "p:enquired-new") === 2, await rec.locator("#sms-to").innerText());
ok("the time choice is shown, 3 months first", await rec.inputValue("#sms-since") === "90");
ok("only the parent's name can be added, as an enquiry has no child", await rec.locator("form:has(#sms-text) button.slim", { hasText: "Child's name" }).count() === 0 && await rec.locator("form:has(#sms-text) button.slim", { hasText: "Parent's name" }).count() === 1);
await rec.getByRole("button", { name: "Places still available" }).click(); ok("a message to start from fills the box", /Places are still open/.test(await rec.inputValue("#sms-text")));
ok("the preview names a parent", /^Greenhill Academy: Dear Agnes, thank you for asking/.test((await rec.innerText(".sms-preview p")).trim()), await rec.innerText(".sms-preview p"));
ok("marking them as contacted is offered and ticked", await rec.locator("input[name=mark]").isChecked());
let b0 = (await sent()).length; let note = await send(rec); await wait(b0 + 2); let got = (await sent()).slice(b0);
ok("each person who enquired gets it with their own name", got.length === 2 && got.some((m) => /^Greenhill Academy: Dear Agnes, thank you for asking/.test(m.message ?? m.body ?? JSON.stringify(m))) && got.some((m) => /Dear Paul,/.test(JSON.stringify(m))), JSON.stringify(got));
ok("the answer says they are marked contacted", /2 enquiries are marked as contacted/.test(note), note);
await go(rec, "/app/enquiries"); ok("the enquiries now read contacted", (await rec.locator("main tbody tr", { hasText: "Contacted" }).count()) === 2, await rec.innerText("main tbody"));
await go(rec, "/app/sms"); ok("so nobody is left waiting for an answer", await count(rec, "p:enquired-new") === 0); ok("they still count among everyone who enquired", await count(rec, "p:enquired") === 2);
ok("the history names it a follow-up", (await rec.locator("table tbody tr", { hasText: "Follow-up" }).count()) === 2);

// People who typed a title are greeted with their name, not "Dear Mr".
for (const [name, phone] of [["Mr Banda", "0971000101"], ["Mrs Ruth Sakala", "0971000102"], ["Grace Mwale", "0971000103"]]) { await go(rec, "/app/enquiries/new"); await rec.fill("[name=name]", name); await rec.fill("[name=phone]", phone); await rec.fill("[name=message]", "Is there a place in Grade 1?"); await rec.locator("main form button.primary").click(); await rec.waitForURL((u) => !u.pathname.endsWith("/new")); }
await go(rec, "/app/sms?to=p:enquired-new"); await rec.getByRole("button", { name: "Places still available" }).click(); b0 = (await sent()).length; await send(rec); await wait(b0 + 3); got = (await sent()).slice(b0).map((m) => JSON.stringify(m));
ok("a title keeps the name after it", got.length === 3 && ["Dear Mr Banda,", "Dear Mrs Sakala,", "Dear Grace,"].every((x) => got.some((m) => m.includes(x))), got.join(" "));

// Applicants, from the applications list: one parent who also enquired, texted once with the child's name.
await go(rec, "/app/applications"); await rec.getByRole("link", { name: "Text them" }).click(); await rec.waitForURL(/to=p:applied/); await rec.waitForLoadState("networkidle");
ok("one applicant is waiting", await count(rec, "p:applied") === 1); ok("no marking for applicants", await rec.locator("input[name=mark]").count() === 0);
await rec.getByRole("button", { name: "Complete the application" }).click(); b0 = (await sent()).length; note = await send(rec); await wait(b0 + 1); got = (await sent()).slice(b0);
ok("the parent gets it with the child's name", got.length === 1 && /Dear Agnes, thank you for applying for Faraja\./.test(JSON.stringify(got[0])), JSON.stringify(got)); ok("nothing else is marked", !/marked/.test(note), note);
ok("nobody admitted yet", await count(rec, "p:admitted") === 0);
await rec.selectOption("#sms-to", "p:admitted"); await rec.fill("#sms-text", "Dear {parent}, welcome."); b0 = (await sent()).length; await rec.locator("form:has(#sms-text) button.primary").click(); await rec.getByText("Nobody is in this group.").waitFor(); ok("an empty group sends nothing", (await sent()).length === b0);

// Who else sees it
const acc = await person("accountant@demo.local"); await go(acc, "/app/sms"); ok("the accountant texts families, not enquiries", await acc.locator("#sms-to option[value^='p:']").count() === 0 && await acc.locator("#sms-to optgroup").count() === 0);
await go(acc, "/app/sms?to=p:enquired"); ok("even from a link", await acc.inputValue("#sms-to") === "parents");
await go(admin, "/app/enquiries"); ok("the administrator has the button too", await admin.getByRole("link", { name: "Text them" }).count() === 1);
await go(admin, "/app/visitors"); ok("other front office lists don't", await admin.getByRole("link", { name: "Text them" }).count() === 0);
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
