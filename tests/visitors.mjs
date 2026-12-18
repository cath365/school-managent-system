/* Visitors of the public pages, as the owner sees them. Needs fresh demo data: node tests/visitors.mjs http://localhost:3230 [folder for pictures] */
import { chromium } from "playwright-core";
const [base, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const visitor = async (ua, ip) => { const c = await b.newContext({ userAgent: ua, extraHTTPHeaders: { "x-forwarded-for": ip } }); const p = await c.newPage(); p.on("pageerror", (e) => ok("no page error", false, e.message)); return p; };
const open = async (p, path, referer) => { await p.goto(base + path, { waitUntil: "networkidle", referer }); await p.waitForTimeout(400); };

// A visitor from Google opens the front page, then sign-up
const a = await visitor(PC, "41.1.1.1"); await open(a, "/", "https://www.google.com/"); await a.click("a[href='/signup']").catch(() => a.goto(base + "/signup")); await a.waitForLoadState("networkidle"); await a.waitForTimeout(400);
await open(a, "/"); // the same page again soon: counted once
// Someone on a phone opens a school website from Facebook
const slug = (await (await fetch(base + "/s/greenhill-academy")).text()).includes("Greenhill") ? "greenhill-academy" : null; ok("the demo school has a website", !!slug);
const c = await visitor(PHONE, "41.2.2.2"); await open(c, `/s/${slug}`, "https://m.facebook.com/");
// A robot, and someone signed in using the system, are not counted
const bot = await visitor("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "66.249.0.1"); await open(bot, "/");
const r = await fetch(base + "/visit", { method: "POST", headers: { "user-agent": PC }, body: JSON.stringify({ path: "/app/students", first: true }) }); ok("the counter answers quietly", r.status === 204);

const owner = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage(); await owner.goto(base + "/login"); await owner.fill("[name=login]", "owner@demo.local"); await owner.fill("[name=password]", "demo1234"); await owner.click("button.primary"); await owner.waitForURL(/platform/);
ok("Visitors is in the owner's menu", await owner.locator("nav a[href='/platform/visitors']").count() === 1);
await owner.goto(base + "/platform/visitors?p=today", { waitUntil: "networkidle" }); const text = await owner.innerText("main");
const tile = async (name) => Number((await owner.locator(".tile", { hasText: name }).locator("b").innerText()).replace(/\D/g, ""));
ok("two people visited (the robot is left out)", (await tile("Visitors")) === 2, await tile("Visitors"));
ok("three pages were seen (the repeat counted once)", (await tile("Pages seen")) === 3, await tile("Pages seen"));
ok("both are on the site now", (await tile("On the site now")) === 2);
ok("pages are named plainly", /Front page/.test(text) && /Sign-up page/.test(text) && /Greenhill Academy website/.test(text), text);
ok("where they came from", /Google/.test(text) && /Facebook/.test(text) && !/\(inside\)/.test(text), text);
ok("phone or computer", /Phone/.test(text) && /Computer/.test(text));
ok("the school's website is listed", /School websites[\s\S]*Greenhill Academy/.test(text));
ok("pages of the system are not counted", !/\/app\/students/.test(text));
for (const p of ["week", "month", "year"]) { await owner.goto(base + `/platform/visitors?p=${p}`, { waitUntil: "networkidle" }); ok(`${p} view works`, (await tile("Visitors")) === 2, await tile("Visitors")); }
// The school sees only its own website
const admin = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage(); await admin.goto(base + "/login"); await admin.fill("[name=login]", "admin@demo.local"); await admin.fill("[name=password]", "demo1234"); await admin.click("button.primary"); await admin.waitForURL(/app/);
ok("the school has Website visitors in its menu", await admin.locator("a[href='/app/website-visitors']").count() >= 1);
await admin.goto(base + "/app/website", { waitUntil: "networkidle" }); await admin.locator("main a", { hasText: "Website visitors" }).click(); await admin.waitForURL(/website-visitors/); await admin.waitForLoadState("networkidle");
const st = await admin.innerText("main"); const stile = async (name) => Number((await admin.locator(".tile", { hasText: name }).locator("b").innerText()).replace(/\D/g, ""));
ok("the school counts only its own visitor", (await stile("Visitors")) === 1 && (await stile("Pages seen")) === 1, st);
ok("it shows the page, where from and the device", /Home page/.test(st) && /Facebook/.test(st) && /Phone/.test(st), st);
ok("visits to SchoolDesk itself are not shown to schools", !/Google/.test(st) && !/Front page|Sign-up page/.test(st) && !/Schools signed up/.test(st));
const teacher = await (await b.newContext()).newPage(); await teacher.goto(base + "/login"); await teacher.fill("[name=login]", "teacher@demo.local"); await teacher.fill("[name=password]", "demo1234"); await teacher.click("button.primary"); await teacher.waitForURL(/app/);
const tr = await teacher.goto(base + "/app/website-visitors", { waitUntil: "networkidle" }); ok("a teacher can't see it", !/Website visitors/.test(await teacher.locator("h1").first().innerText().catch(() => "")), teacher.url());
if (pics) { await admin.screenshot({ path: `${pics}/school-visitors.png`, fullPage: true }); }
if (pics) { await owner.goto(base + "/platform/visitors?p=week", { waitUntil: "networkidle" }); await owner.screenshot({ path: `${pics}/visitors.png`, fullPage: true }); }
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
