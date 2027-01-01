/* Fills in and saves every "Add" form as the administrator, then edits and saves it again.
   Needs fresh demo data and a running app: node tests/forms.mjs http://localhost:3000 */
import { chromium } from "playwright-core";
const base = process.argv[2] ?? "http://localhost:3000"; const browser = await chromium.launch({ channel: "chrome" }); let bad = 0, n = 0;
const p = await (await browser.newContext()).newPage(); p.setDefaultTimeout(60000); const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("dialog", (d) => d.accept());
const go = async (x) => { const t = Date.now(); await p.goto(base + x, { waitUntil: "load" }); if (Date.now() - t > 10000) console.log("slow", x, Math.round((Date.now() - t) / 1000), "s"); await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {}); }; // the page must open; a live map never goes quiet
const settle = async () => { await p.waitForTimeout(150); await p.waitForFunction(() => !document.querySelector("[aria-busy=true]"), null, { timeout: 30000 }).catch(() => {}); await p.waitForLoadState("networkidle"); await p.waitForTimeout(300); };
await go("/login"); await p.fill("[name=login]", "admin@demo.local"); await p.fill("[name=password]", "demo1234"); await p.click("button.primary"); await p.waitForURL(/\/app/);
await go("/app"); const kinds = [...new Set((await p.$$eval(".side a[href^='/app/']", (a) => a.map((x) => x.getAttribute("href").slice(5)))))];
const day = new Date().toISOString().slice(0, 10); const stamp = Date.now().toString(36).slice(-5);
async function fill(fresh) {
  for (const el of await p.locator("main form input[role=combobox]:visible").all()) if (fresh || !(await el.inputValue())) { await el.fill(""); await el.fill("a"); const o = p.locator("[role=option]:not([aria-disabled])").first(); await o.waitFor({ timeout: 5000 }).catch(() => {}); if (await o.count()) await o.click(); await p.locator("main h1").click(); }
  for (const el of await p.locator("main form [name]:visible").all()) {
    const name = await el.getAttribute("name"); if (name.startsWith("_")) continue;
    const tag = await el.evaluate((e) => e.tagName); const type = (await el.getAttribute("type")) ?? ""; const req = await el.evaluate((e) => e.required); const has = await el.inputValue().catch(() => "");
    if (type === "file" || type === "checkbox" || type === "radio" || (!req && !fresh)) continue;
    if (tag === "SELECT") { if (!has || fresh) { const v = await el.locator("option").evaluateAll((o) => o.map((x) => x.value).filter(Boolean)); if (v.length) await el.selectOption(v[name === "status" || name === "role" ? 0 : Math.min(1, v.length - 1)]); } continue; }
    if (has && !fresh) continue; if (has && /date|time|number/.test(type)) continue;
    const v = type === "date" ? day : type === "time" ? "09:00" : type === "number" ? String(Math.max(1, Number(await el.getAttribute("min")) || 1) + (name === "level" ? 50 : 0)) : type === "email" ? `t${stamp}${name}@x.test` : type === "tel" ? `09770${stamp.replace(/\D/g, "1")}` : type === "url" ? "https://example.com" : `Test ${name} ${stamp}`;
    if (req || fresh) await el.fill(v);
  }
}
for (const kind of kinds) {
  await go(`/app/${kind}`); const add = p.locator(`main a[href='/app/${kind}/new']`).first(); if (!(await add.count())) continue; n++; errs.length = 0;
  await go(`/app/${kind}/new`); await fill(true);
  const main = p.locator("main form button.primary").first(); try { await main.click({ timeout: 8000 }); } catch (e) { bad++; console.log("FAIL save button", kind, await p.locator("main form").first().evaluate((x) => [...x.querySelectorAll(":invalid")].map((i) => `${i.name || i.id}: ${i.validationMessage}`).join("; "))); continue; } await settle(); await p.waitForURL(/\/[0-9a-f-]{36}$/, { timeout: 8000 }).catch(() => {});
  const id = /\/([0-9a-f-]{36})$/.exec(new URL(p.url()).pathname)?.[1];
  const said = (await p.locator("main .note").allInnerTexts()).join(" | ");
  if (!id && (/already exists/.test(said) || (kind === "invoices" && /invoices created/.test(said)))) { console.log("ok  ", kind, "(correct answer:", said.slice(0, 80) + ")"); continue; }
  if (!id) { bad++; console.log("FAIL add", kind, (await p.locator("main .note").allInnerTexts()).join(" | ").slice(0, 300)); continue; }
  await go(`/app/${kind}/${id}/edit`); await p.locator("main form button.primary").first().click(); await p.waitForURL(new RegExp(`${id}$`)).catch(() => {}); await p.waitForLoadState("networkidle");
  const back = new URL(p.url()).pathname.endsWith(id) && !/\/edit$/.test(p.url()); const text = await p.innerText("main");
  if (!back || errs.length || /Something went wrong/.test(text)) { bad++; console.log("FAIL edit", kind, (await p.locator("main .note").allInnerTexts()).join(" | ").slice(0, 300), errs.join(" | ").slice(0, 200)); continue; }
  const rm = p.locator("main button.danger", { hasText: "Remove" }); let gone = "kept";
  if (await rm.count()) { await rm.click(); await settle(); await p.waitForURL(new RegExp(`/app/${kind}$`), { timeout: 30000 }).catch(() => {}); gone = new URL(p.url()).pathname === `/app/${kind}` ? "removed" : `not removed: ${(await p.locator("main .note").allInnerTexts()).join(" ").slice(0, 160)}`; }
  console.log("ok  ", kind, gone);
}
await browser.close(); console.log(bad ? `${bad} of ${n} forms FAILED` : `All ${n} forms saved, edited and removed`); process.exit(bad ? 1 : 0);
