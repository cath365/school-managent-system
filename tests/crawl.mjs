/* Opens every page as every role in a real browser and reports errors.
   Needs the demo data and a running app: node tests/crawl.mjs http://localhost:3000 [role] [phone] */
import { chromium } from "playwright-core";
const base = process.argv[2] ?? "http://localhost:3000"; const only = process.argv[3]; const phone = process.argv[4] === "phone";
const who = { admin: "admin@demo.local", teacher: "teacher@demo.local", accountant: "accountant@demo.local", librarian: "librarian@demo.local", receptionist: "receptionist@demo.local", hostel: "hostel@demo.local", parent: "parent@demo.local", student: "0001@greenhill-academy", driver: "driver@demo.local", proprietor: "proprietor@demo.local", owner: "owner@demo.local" };
const browser = await chromium.launch({ channel: "chrome" }); let bad = 0, n = 0;
for (const [role, login] of Object.entries(who)) {
  if (only && only !== role) continue;
  const c = await browser.newContext(phone ? { viewport: { width: 390, height: 800 } } : {}); const page = await c.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message)); page.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 300)));
  await page.goto(`${base}/login`); await page.fill("[name=login]", login); await page.fill("[name=password]", "demo1234"); await page.click("button.primary"); await page.waitForURL(/\/(app|platform)/, { timeout: 60000 });
  const seen = new Set(); const queue = [new URL(page.url()).pathname];
  while (queue.length) {
    const path = queue.shift(); const kind = path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id").replace(/\?.*/, ""); if (seen.has(kind)) continue; seen.add(kind); n++;
    const r = await page.goto(base + path, { waitUntil: "load" }).catch((e) => ({ status: () => e.message })); const text = await page.innerText("body").catch(() => "");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth).catch(() => 0);
    if (r.status() !== 200 || /Something went wrong|Page not found|can't open this page/.test(text) || errs.length || wide > 1) { bad++; console.log(role, path, r.status(), wide > 1 ? `overflows ${wide}px` : "", [...new Set(errs)].join(" | ").slice(0, 500)); } errs.length = 0;
    const links = await page.$$eval("a[href]", (a) => a.map((x) => x.getAttribute("href"))); for (const l of links) { const u = new URL(l, page.url()); if (u.origin === base && /^\/(app|platform)/.test(u.pathname) && !/(export|template|backup)$/.test(u.pathname)) queue.push(u.pathname + u.search); }
  }
  console.log(`${role}: ${seen.size} kinds of page opened`); await c.close();
}
await browser.close(); console.log(bad ? `${bad} problems in ${n} pages` : `All ${n} pages are fine`); process.exit(bad ? 1 : 0);
