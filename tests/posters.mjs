/* Social media posters in a real browser: the gallery, editing, a photo, sizes and the downloaded picture.
   Needs demo data and a running app: node tests/posters.mjs http://localhost:3000 [folder for pictures] */
import { chromium } from "playwright-core"; import { mkdirSync, readFileSync } from "node:fs"; import path from "node:path";
const base = process.argv[2] ?? "http://localhost:3000"; const shots = process.argv[3]; if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" }); let bad = 0; const errs = [];
const ok = (cond, what) => { if (!cond) bad++; console.log(cond ? "  ok  " : "  BAD ", what); };
async function as(login) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); const p = await c.newPage(); p.setDefaultTimeout(30000);
  p.on("pageerror", (e) => errs.push(`${login}: ${e.message}`));
  await p.goto(`${base}/login`); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("button.primary"); await p.waitForURL(/\/app/, { timeout: 60000 });
  return p;
}
const cards = (p) => p.locator(".pz-card").count();
// A canvas's picture, so a change can be seen
const look = (p, sel) => p.$eval(sel, (c) => { const g = c.getContext("2d"); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 997) n = (n * 31 + d[i]) >>> 0; return `${c.width}x${c.height}:${n}`; });
const png = (file) => { const b = readFileSync(file); return { png: b.subarray(1, 4).toString() === "PNG", w: b.readUInt32BE(16), h: b.readUInt32BE(20), size: b.length }; };

console.log("The gallery");
const a = await as("admin@demo.local"); await a.goto(`${base}/app/posters`, { waitUntil: "networkidle" });
ok(await a.locator(".side a[href='/app/posters']").count() > 0, "the menu has Social media posters");
const all = await cards(a); ok(all >= 150, `at least 150 designs to choose from (${all})`);
await a.fill("input[type=search]", "christmas"); ok(await cards(a) === 4, "searching for Christmas finds its four designs");
await a.fill("input[type=search]", ""); await a.click(".pz-chips button:text-is('Notices')"); const notices = await cards(a); ok(notices > 0 && notices < all, `the Notices group shows only notices (${notices})`);
await a.click(".pz-chips button:text-is('All')"); ok(await cards(a) === all, "All shows every design again");
await a.waitForTimeout(1500); if (shots) await a.screenshot({ path: `${shots}/1-gallery.png` });

console.log("Making a poster");
await a.fill("input[type=search]", "open day"); await a.locator(".pz-card", { hasText: "Photo and panel" }).first().click();
await a.waitForSelector(".pz-view canvas"); await a.waitForTimeout(800);
const v = ".pz-view canvas"; const before = await look(a, v); ok(before.startsWith("1080x1080"), `the preview is a square picture (${before.split(":")[0]})`);
const headline = a.locator("label:has-text('Headline') textarea"); ok((await headline.inputValue()) === "Open day", "the template's headline is filled in");
const contact = await a.locator("label:has-text('Contacts at the bottom') input").inputValue(); ok(/demo\.local/.test(contact) && /\/s\//.test(contact), `the school's contacts are filled in (${contact})`);
await headline.fill("Open day at Greenhill"); await a.waitForTimeout(300); const typed = await look(a, v); ok(typed !== before, "the preview changes as the headline is typed");
await a.setInputFiles("input[type=file]", path.resolve("public/icon-512.png")); await a.waitForSelector(".pz-photo img"); await a.waitForTimeout(400);
const withPhoto = await look(a, v); ok(withPhoto !== typed, "a photo shows in the design");
await a.fill("#pz-zoom", "1.6"); await a.waitForTimeout(200); ok((await look(a, v)) !== withPhoto, "the zoom moves the photo");
await a.click(".pz-sizes label:has-text('Status')"); await a.waitForTimeout(300); ok((await look(a, v)).startsWith("1080x1920"), "Status makes a tall picture for WhatsApp status");
await a.selectOption("label:has-text('Design') select", "royal"); await a.locator(".swatches label[title='Burgundy and gold']").click(); await a.waitForTimeout(300);
const restyled = await look(a, v); ok(!!restyled, "another design and colour can be chosen");
await a.locator(".pz-own input[type=color]").fill("#2a7a3b"); await a.waitForTimeout(300); ok((await look(a, v)) !== restyled, "the school's own colour can be used");
await a.selectOption("label:has-text('Lettering') select", "playful"); await a.uncheck("label:has-text(\"Show the school's logo\") input");
await a.locator("label:has-text('Details') textarea").fill(""); await a.waitForTimeout(300); if (shots) { await a.setViewportSize({ width: 1280, height: 1500 }); await a.screenshot({ path: `${shots}/2-editor.png` }); await a.setViewportSize({ width: 1280, height: 900 }); }
const [dl] = await Promise.all([a.waitForEvent("download"), a.click("button:has-text('Download picture')")]);
const file = path.join(shots ?? path.resolve(".tmp-posters"), dl.suggestedFilename()); await dl.saveAs(file); const pic = png(file);
ok(pic.png && pic.w === 1080 && pic.h === 1920, `the download is a 1080 × 1920 PNG picture (${pic.w} × ${pic.h}, ${Math.round(pic.size / 1024)} KB)`);
ok(/^greenhill-academy-open-day\.png$/.test(dl.suggestedFilename()), `it is named after the school and the occasion (${dl.suggestedFilename()})`);
ok(/in your downloads/.test(await a.innerText(".pz-view")), "it says where the picture went");
await a.click("button:has-text('Put back the original words')"); ok((await headline.inputValue()) === "Open day", "the original words can be put back");
await a.click("button:has-text('All designs')"); ok(/Your recent posters/.test(await a.innerText("main")), "the poster is kept under Your recent posters");
await a.reload({ waitUntil: "networkidle" }); ok(/Your recent posters/.test(await a.innerText("main")), "and is still there after the page is opened again");

console.log("Who may make posters");
const r = await as("receptionist@demo.local"); await r.goto(`${base}/app/posters`, { waitUntil: "networkidle" }); ok(await cards(r) >= 150, "the receptionist can make posters");
for (const who of ["teacher@demo.local", "parent@demo.local", "accountant@demo.local"]) { const p = await as(who); await p.goto(`${base}/app/posters`, { waitUntil: "networkidle" }); ok(!(await cards(p)) && (/denied/.test(p.url()) || /can't open this page|not allowed/i.test(await p.innerText("body"))), `${who.split("@")[0]} can't open the posters`); }

ok(!errs.length, `no errors in the page${errs.length ? `: ${errs.join(" | ")}` : ""}`);
await browser.close(); console.log(bad ? `${bad} failed` : "all passed"); process.exit(bad ? 1 : 0);
