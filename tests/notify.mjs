/* Notifications about money and help: the owner is rung when a school pays, buys or asks; the school is rung with the answer
   and when fees come in; everyone can choose their ringtone. Needs fresh demo data: node tests/notify.mjs http://localhost:3230 */
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";
const base = process.argv[2] ?? "http://localhost:3000"; const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (name, yes, more = "") => { if (!yes) bad++; console.log(yes ? "ok  " : "FAIL", name, yes ? "" : String(more).slice(0, 300)); };
const person = async (who) => { const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.setDefaultTimeout(30000); p.on("pageerror", (e) => ok(`no page error (${e.message})`, false)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("button.primary"); await p.waitForURL(/\/(app|platform)/); await p.waitForLoadState("networkidle"); return p; };
const go = (p, path) => p.goto(base + path, { waitUntil: "networkidle" });
const settle = (p) => p.waitForTimeout(150).then(() => p.waitForFunction(() => !document.querySelector("[aria-busy=true]")));
const click = async (p, l) => { await l.click(); await settle(p); };
const note = (p) => p.locator(".note.good, .note.bad").allInnerTexts().then((x) => x.join(" | "));
const popup = (p) => p.locator(".popup");
const rung = async (p, re) => { for (let i = 0; i < 40; i++) { if (await popup(p).isVisible() && re.test(await popup(p).innerText())) return true; await p.waitForTimeout(500); } return false; };
const answer = async (p) => { while (await popup(p).isVisible()) { await popup(p).getByRole("button", { name: "Open" }).first().click(); await p.waitForTimeout(800); } };

const owner = await person("owner@demo.local"); await go(owner, "/platform");
ok("the owner has a bell", await owner.locator(".top a[href='/platform/alerts']").count() === 1);
const admin = await person("admin@demo.local");

/* 1. A school buys SMS (like a certificate design): the owner is rung while on another page */
await go(owner, "/platform/schools"); await go(admin, "/app/sms");
const buy = admin.locator("#buy form"); await buy.locator("[name=reference]").fill("MP-NOTIFY-1"); await click(admin, buy.locator("button", { hasText: "Send payment details" }));
ok("the school sends the payment", /check(ing)? (the|your) payment/.test(await admin.innerText("main")), await admin.innerText("main"));
ok("the owner is rung: payment to check, from which school", await rung(owner, /Payment to check[\s\S]*Greenhill/), await popup(owner).innerText().catch(() => "no popup"));
ok("the bell counts it", /\(1\)/.test(await owner.locator(".top a[href='/platform/alerts']").getAttribute("aria-label")));
await popup(owner).getByRole("button", { name: "Open" }).click(); await owner.waitForURL(/\/platform\/payments/); ok("Open takes the owner to Payments", true);

/* 2. The owner confirms: the school is rung */
await go(admin, "/app"); const row = owner.locator("section.card", { hasText: "MP-NOTIFY-1" }); await click(owner, row.locator("button", { hasText: "Confirm payment" }));
ok("the school's administrator is rung with the answer", await rung(admin, /Your payment was confirmed/), await popup(admin).innerText().catch(() => "no popup")); await answer(admin);

/* 3. A subscription payment and a support question ring the owner too */
await go(owner, "/platform"); await go(admin, "/app/support");
await admin.fill("main [name=subject]", "How do I print report cards?"); await admin.fill("main [name=body]", "Please help."); await click(admin, admin.locator("main button", { hasText: /^Send$/ }));
ok("a question rings the owner", await rung(owner, /Support message[\s\S]*How do I print report cards/), await popup(owner).innerText().catch(() => "no popup"));
await popup(owner).getByRole("button", { name: "Open" }).click(); await owner.waitForURL(/\/platform\/support\?open=/); await go(admin, "/app/attendance");
await owner.fill("main [name=body]", "Open Report cards and press Print."); await click(owner, owner.locator("main button", { hasText: "Send reply" }));
ok("the owner's reply rings the school", await rung(admin, /Support message[\s\S]*How do I print report cards/), await popup(admin).innerText().catch(() => "no popup")); await answer(admin);

/* 4. Fees paid online ring the accountant */
await go(admin, "/app/mobile-money"); await admin.check("[name=practice]"); await admin.locator("#business-name summary").click(); await admin.fill("[name=numbers]", "Pay to 0970000000"); await click(admin, admin.locator("button", { hasText: "Save business name" }));
const acc = await person("accountant@demo.local"); await go(acc, "/app"); const parent = await person("parent@demo.local"); await go(parent, "/app/invoices");
let inv = null; for (const h of await parent.locator('main a[href^="/app/invoices/"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")))) { await go(parent, h); if ((await parent.innerText("main")).includes("Pay with mobile money")) { inv = h; break; } }
const pay = parent.locator("form:has([name=phone])").first(); await pay.locator("[name=phone]").fill("0712345678"); await pay.locator("[name=amount]").fill("10"); await click(parent, pay.locator("button"));
await go(parent, inv); await click(parent, parent.locator("button", { hasText: /^Pay$/ }));
ok("money paid online rings the accountant", await rung(acc, /Payment received[\s\S]*10/), await popup(acc).innerText().catch(() => "no popup")); await answer(acc);
const code = `QX${Date.now().toString(36).toUpperCase()}`; await go(parent, inv); const rep = parent.locator("form:has([name=code])"); await rep.locator("[name=code]").fill(code); await rep.locator("[name=amount]").fill("5"); await click(parent, rep.locator("button"));
ok("a payment the parent reports rings the accountant to check it", await rung(acc, new RegExp(`Payment to check[\\s\\S]*${code}`)), await popup(acc).innerText().catch(() => "no popup"));
await popup(acc).getByRole("button", { name: "Open" }).first().click(); await acc.waitForURL(/mobile-money/); await go(parent, "/app"); await click(acc, acc.locator("tr", { hasText: code }).locator("button", { hasText: "Confirm" }));
ok("the parent is rung when it is confirmed", await rung(parent, /Your payment was confirmed/), await popup(parent).innerText().catch(() => "no popup"));

/* 5. Everyone chooses a ringtone, or their own sound */
await go(parent, "/app/alerts"); const tone = (p) => p.evaluate(() => localStorage.getItem("alerts-tone"));
await parent.locator("label.tone", { hasText: "Marimba" }).click(); ok("a ringtone can be chosen", (await tone(parent)) === "marimba");
await go(parent, "/app/alerts"); ok("the choice stays on this device", await parent.locator("input[name=tone][value=marimba]").isChecked());
const wav = (secs) => { const n = Math.round(8000 * secs); const h = Buffer.alloc(44 + n); h.write("RIFF", 0); h.writeUInt32LE(36 + n, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(8000, 24); h.writeUInt32LE(8000, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write("data", 36); h.writeUInt32LE(n, 40); for (let i = 0; i < n; i++) h[44 + i] = 128 + Math.round(60 * Math.sin(i / 4)); return h; };
writeFileSync("../tone-small.wav", wav(1)); writeFileSync("../tone-big.wav", wav(150));
await parent.locator("input[name=own_tone]").setInputFiles("../tone-big.wav"); await parent.waitForTimeout(500); ok("a sound that is too big is refused", /too big/.test(await parent.locator("main").innerText()));
await parent.locator("input[name=own_tone]").setInputFiles("../tone-small.wav"); await parent.waitForTimeout(1500);
ok("their own sound becomes the ringtone", (await tone(parent)) === "own" && await parent.locator("input[name=tone][value=own]").isChecked(), await tone(parent));
await go(owner, "/platform/alerts"); await owner.locator("label.tone", { hasText: "Alarm" }).click(); ok("the owner can choose one too", (await tone(owner)) === "alarm");
ok("the owner's list shows what came", /Payment to check/.test(await owner.innerText("main")) && /Support message/.test(await owner.innerText("main")));

await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
