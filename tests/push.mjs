/* A real notification while the school's site isn't open, through the browser maker's own service. Opens a Chrome window; needs the internet.
   Needs fresh demo data and a running app: node tests/push.mjs http://localhost:3000 */
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { chromium } from "playwright-core";
const base = process.argv[2] ?? "http://localhost:3000"; let bad = 0; const ok = (name, yes, more = "") => { if (!yes) bad++; console.log(yes ? "ok  " : "FAIL", name, yes ? "" : more); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "push-")); const me = await chromium.launchPersistentContext(dir, { channel: "chrome", headless: false, args: ["--window-position=0,0"], ignoreDefaultArgs: ["--disable-background-networking", "--disable-component-update", "--disable-default-apps"] });
await me.grantPermissions(["notifications"], { origin: base }); const p = me.pages()[0] ?? await me.newPage(); p.setDefaultTimeout(30000); p.on("console", (m) => m.type() === "error" && console.log("page:", m.text().slice(0, 200)));
const login = async (x, who) => { await x.goto(base + "/login"); await x.fill("[name=login]", who); await x.fill("[name=password]", "demo1234"); await x.click("button.primary"); await x.waitForURL(/\/app/); };
const shown = () => p.evaluate(async () => (await (await navigator.serviceWorker.getRegistration("/"))?.getNotifications() ?? []).map((n) => ({ title: n.title, body: n.body, data: n.data })));
const write = async (x, subject) => { await x.goto(base + "/app/messages?box=new", { waitUntil: "networkidle" }); await x.fill("#to", "Daniel"); await x.locator("[role=option]", { hasText: "Daniel" }).first().click(); await x.fill("[name=subject]", subject); await x.fill("main [name=body]", "x"); await x.locator("main button.primary").last().click(); await x.locator(".note.good").waitFor(); };
const wait = async (test, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await p.waitForTimeout(1000); } return false; };
try {
  await login(p, "teacher@demo.local"); await p.goto(base + "/app/alerts", { waitUntil: "networkidle" }); await p.locator("[name=push]").click();
  ok("this computer is set up", await wait(async () => (await p.locator("[name=push]").isChecked()) && (await p.locator("[name=push]").isEnabled()), 100000), await p.locator("[role=status]").allInnerTexts().then((x) => x.join()));
  const b = await chromium.launch({ channel: "chrome" }); const desk = await (await b.newContext()).newPage(); desk.setDefaultTimeout(30000); await login(desk, "receptionist@demo.local");
  await p.goto(base + "/privacy"); await write(desk, "Come to the office"); // the school's pages are closed now
  ok("the notification arrives with the school's pages closed", await wait(async () => (await shown()).length > 0, 45000)); const n = (await shown())[0]; ok("it says who and what", /^New message: /.test(n?.title ?? "") && n?.body === "Come to the office" && /^\/app\/messages\?open=/.test(n?.data ?? ""), JSON.stringify(n));
  await p.goto(base + "/app"); await p.locator("form button[aria-label='Sign out']").click(); await p.waitForURL((u) => !u.pathname.startsWith("/app")); await write(desk, "After sign-out"); await p.waitForTimeout(12000); const last = await shown(); ok("after signing out nothing more comes", !last.some((x) => x.body === "After sign-out"), JSON.stringify(last)); await b.close();
} finally { await me.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); }
console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
