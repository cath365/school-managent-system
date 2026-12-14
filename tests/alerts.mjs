/* Notifications: homework and messages pop up and ring for the right people, on whatever page they are.
   Needs fresh demo data and a running app: node tests/alerts.mjs http://localhost:3000 */
import { chromium } from "playwright-core";
const base = process.argv[2] ?? "http://localhost:3000"; const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=user-gesture-required"] }); let bad = 0;
const ok = (name, yes, more = "") => { if (!yes) bad++; console.log(yes ? "ok  " : "FAIL", name, yes ? "" : more); };
const person = async (who, options = {}) => { const p = await (await browser.newContext(options)).newPage(); p.setDefaultTimeout(20000); p.on("pageerror", (e) => ok(`no page error (${e.message})`, false));
  // Counts the sounds that really play
  await p.addInitScript(() => { window.rings = 0; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { if (this.context.state === "running") window.rings++; return start.apply(this, a); }; });
  await p.goto(base + "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("button.primary"); await p.waitForURL(/\/app/); await p.waitForLoadState("networkidle"); return p; };
const go = (p, path) => p.goto(base + path, { waitUntil: "networkidle" }); const popup = (p) => p.locator(".popup"); const rings = (p) => p.evaluate(() => window.rings);
const settle = (p) => p.waitForTimeout(150).then(() => p.waitForFunction(() => !document.querySelector("[aria-busy=true]")));
const write = async (p, name, subject) => { await go(p, "/app/messages?box=new"); await p.fill("#to", name); await p.locator("[role=option]", { hasText: name }).first().click(); await p.fill("[name=subject]", subject); await p.fill("main [name=body]", "Please come."); await p.locator("main button.primary").last().click(); await settle(p); return p.locator(".note").allInnerTexts(); };

/* 1. Homework rings the student and the parent while they look at another page */
const [teacher, student, parent, desk] = [await person("teacher@demo.local"), await person("0001@greenhill-academy"), await person("parent@demo.local"), await person("receptionist@demo.local")];
const kidClass = /Grade \d+|Form \d+|Class \d+/.exec(await (async () => { await go(student, "/app/homework"); return student.innerText("main"); })())?.[0];
await go(student, "/app/calendar"); await student.mouse.click(600, 20); await go(teacher, "/app/homework/new");
const options = await teacher.locator("select[name=classId] option").allInnerTexts(); const cls = options.find((o) => o === kidClass) ?? options[1]; await teacher.selectOption("select[name=classId]", { label: cls }); await teacher.locator("select[name=subjectId]").selectOption({ index: 1 });
await teacher.fill("[name=title]", "Read chapter nine"); await teacher.fill("[name=dueOn]", new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10)); await teacher.locator("main button.primary").last().click(); await teacher.waitForURL(/homework\/[0-9a-f-]{36}/);
await popup(student).waitFor({ timeout: 25000 }).catch(() => {}); ok("homework pops up for the student without reloading", await popup(student).isVisible(), `class ${cls}, student's ${kidClass}`);
ok("it says what and from whom", /New homework/.test(await popup(student).innerText()) && /Read chapter nine/.test(await popup(student).innerText()), await popup(student).innerText());
await student.waitForTimeout(1500); const first = await rings(student); ok("it rings", first >= 8, `${first} sounds`); await student.waitForTimeout(9000); ok("it keeps ringing until answered", (await rings(student)) >= first + 8, `${first} then ${await rings(student)}`);
ok("the tab's title calls too", await (async () => { for (let i = 0; i < 8; i++) { if ((await student.title()).startsWith("🔔")) return true; await student.waitForTimeout(400); } return false; })());
ok("the teacher who wrote it isn't rung", !(await popup(teacher).isVisible()));

/* 2. Open takes them there and stops it */
await popup(student).getByRole("button", { name: "Open" }).click(); await student.waitForURL(/homework\/[0-9a-f-]{36}/); await student.waitForTimeout(1500); ok("Open shows the homework and closes the card", (await student.innerText("main")).includes("Read chapter nine") && !(await popup(student).isVisible()));
const quiet = await rings(student); await student.waitForTimeout(6000); ok("the ringing stops", (await rings(student)) === quiet); await go(student, "/app"); await student.waitForTimeout(1500); ok("it doesn't come back", !(await popup(student).isVisible()));

/* 3. A message rings the person it is for. Later quiets it, and it stays on the bell */
const said = await write(desk, "Daniel", "Visitor for you"); ok("the message is sent", said.join().includes("Message sent"), said.join());
await popup(teacher).waitFor({ timeout: 25000 }).catch(() => {}); ok("the message pops up for the teacher", /New message/.test(await popup(teacher).innerText().catch(() => "")) && /Visitor for you/.test(await popup(teacher).innerText().catch(() => "")));
await popup(teacher).getByRole("button", { name: "Later" }).click(); ok("Later closes the card", !(await popup(teacher).isVisible())); ok("the bell still counts it", (await teacher.locator(".top .icon-btn[href='/app/alerts'] .dot").innerText()) === "1");
await go(teacher, "/app/alerts"); ok("it is in the list", (await teacher.innerText("main")).includes("Visitor for you")); ok("Later is remembered on the next page", !(await popup(teacher).isVisible()));
await go(teacher, "/app/messages"); await teacher.locator(".feed a", { hasText: "Visitor for you" }).click(); await teacher.waitForTimeout(2500); ok("reading the message clears the bell", (await teacher.locator(".top .icon-btn[href='/app/alerts'] .dot").count()) === 0);

/* 4. Someone who was away finds it waiting; sound can be switched off; the phone layout fits */
await write(desk, "Daniel", "Second visitor"); const phone = await person("teacher@demo.local", { viewport: { width: 390, height: 780 } }); await popup(phone).waitFor({ timeout: 10000 }).catch(() => {}); ok("it is waiting at sign-in", await popup(phone).isVisible());
const box = await popup(phone).boundingBox(); ok("the card fits a phone", box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 780, JSON.stringify(box)); if (process.argv[3]) await phone.screenshot({ path: `${process.argv[3]}/al-phone.png` });
await go(phone, "/app/alerts"); await phone.locator("[name=sound]").uncheck(); await go(phone, "/app"); await phone.mouse.click(200, 400); const muted = await rings(phone); await phone.waitForTimeout(6000); ok("with sound off it only pops up", (await rings(phone)) === muted && (await popup(phone).isVisible()));
await go(phone, "/app/alerts"); await phone.getByRole("button", { name: "Mark all as read" }).click(); await phone.waitForTimeout(2000); ok("Mark all as read clears everything", !(await popup(phone).isVisible()) && (await phone.locator(".top .icon-btn[href='/app/alerts'] .dot").count()) === 0);

/* 5. The parent, and people it isn't for */
await popup(parent).waitFor({ timeout: 25000 }).catch(() => {}); const p = await popup(parent).innerText().catch(() => ""); ok("the parent is told about the homework too", /Read chapter nine/.test(p), p); if (process.argv[3]) await parent.screenshot({ path: `${process.argv[3]}/al-desk.png` });
ok("the receptionist isn't rung by others' messages", !(await popup(desk).isVisible())); const out = await (await browser.newContext()).request.post(`${base}/app/alerts/check`, { data: {} }); ok("signed-out visitors get nothing", out.status() === 401);
const evil = await parent.request.post(`${base}/app/alerts/check`, { data: { push: { endpoint: "https://evil.test/x", keys: { p256dh: "a", auth: "b" } } } }); ok("a made-up notification address is refused", evil.status() === 400);

await browser.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
