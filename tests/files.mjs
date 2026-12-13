/* Checks that uploaded files go to file storage and are removed with what they belong to.
   Needs fresh demo data, tests/storage-stub.mjs, and the app started with SUPABASE_URL pointing at the stub:
   node tests/files.mjs http://localhost:3230 http://127.0.0.1:54399 */
import { chromium } from "playwright-core";
const [base = "http://localhost:3000", stub = "http://127.0.0.1:54399"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ctx = await browser.newContext(); const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.setDefaultNavigationTimeout(120000); p.on("dialog", (d) => d.accept());
const go = (x) => p.goto(base + x, { waitUntil: "networkidle" });
const settle = async () => { await p.waitForTimeout(150); await p.waitForFunction(() => !document.querySelector("[aria-busy=true]"), null, { timeout: 30000 }).catch(() => {}); await p.waitForLoadState("networkidle"); await p.waitForTimeout(300); };
const stored = async () => Object.keys(await (await fetch(stub + "/__list")).json());
const check = (ok, what) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", what); };
const login = async (who) => { await ctx.clearCookies(); await go("/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("button.primary"); await p.waitForURL(/\/(app|platform)/); };
const file = (name, mimeType, text) => ({ name, mimeType, buffer: Buffer.from(text) });
/** Runs a step and returns the stored paths it added and removed. */
async function change(step) { const before = new Set(await stored()); await step(); await settle(); const after = new Set(await stored()); return { added: [...after].filter((k) => !before.has(k)), removed: [...before].filter((k) => !after.has(k)) }; }
const same = async (path, text) => { const r = await p.request.get(`${base}/files/${path.split("/").pop()}`); return r.ok() && (await r.text()) === text; };

await login("admin@demo.local");
// The school logo: saved in storage, served back, and the old one removed when it is replaced
let d = await change(async () => { await go("/app/settings"); await p.setInputFiles("#logo", file("logo.png", "image/png", "first logo")); await p.locator("#logo").locator("xpath=ancestor::form").locator("button.primary").click(); });
check(d.added.length === 1, `logo saved in storage (${d.added})`); const logo = d.added[0];
check(logo && await same(logo, "first logo"), "logo comes back from /files");
d = await change(async () => { await go("/app/settings"); await p.setInputFiles("#logo", file("logo2.png", "image/png", "second logo")); await p.locator("#logo").locator("xpath=ancestor::form").locator("button.primary").click(); });
check(d.added.length === 1 && d.removed[0] === logo, "a new logo replaces the old one in storage"); const logo2 = d.added[0] ?? "";

// A notice with a file: added, taken off by "Remove the current file", added again, then the notice removed
let id;
d = await change(async () => { await go("/app/notices/new"); await p.fill("[name=title]", "Storage test"); await p.fill("[name=body]", "With a file"); await p.setInputFiles("input[name=fileId]", file("plan.pdf", "application/pdf", "%PDF notice one")); await p.locator("main form button.primary").first().click(); await p.waitForURL(/\/[0-9a-f-]{36}$/); id = p.url().split("/").pop(); });
check(d.added.length === 1, "notice file saved in storage"); check(d.added[0] && await same(d.added[0], "%PDF notice one"), "notice file comes back from /files");
const first = d.added[0];
d = await change(async () => { await go(`/app/notices/${id}/edit`); await p.check("[name=fileId__clear]"); await p.locator("main form button.primary").first().click(); await p.waitForURL(new RegExp(`${id}$`)); });
check(d.removed[0] === first && !d.added.length, "removing the file from the notice removes it from storage");
check(!(await p.request.get(`${base}/files/${first.split("/").pop()}`)).ok(), "the removed file can no longer be opened");
d = await change(async () => { await go(`/app/notices/${id}/edit`); await p.setInputFiles("input[name=fileId]", file("two.pdf", "application/pdf", "%PDF notice two")); await p.locator("main form button.primary").first().click(); await p.waitForURL(new RegExp(`${id}$`)); });
check(d.added.length === 1, "a file can be added to the notice again");
const second = d.added[0];
d = await change(async () => { await go(`/app/notices/${id}`); await p.locator("main button.danger", { hasText: "Remove" }).click(); await p.waitForURL(/\/app\/notices$/); });
check(d.removed[0] === second, "removing the notice removes its file from storage");

// Signed out, the public logo opens
const outside = (await browser.newContext()).request;
check((await outside.get(`${base}/files/${logo2.split("/").pop()}`)).ok(), "the public logo opens for visitors");

// A school that is deleted takes its stored files with it
await login("admin@riverside.local");
d = await change(async () => { await go("/app/settings"); await p.setInputFiles("#logo", file("r.png", "image/png", "riverside logo")); await p.locator("#logo").locator("xpath=ancestor::form").locator("button.primary").click(); });
const riverside = d.added[0]; check(!!riverside, "second school's logo stored");
const sid = riverside?.split("/")[1];
await login("owner@demo.local");
d = await change(async () => { await go(`/platform/schools/${sid}`); const form = p.locator("form", { has: p.locator("[name=confirm]") }); await form.locator("xpath=ancestor::details").locator("summary").click(); await p.fill("[name=confirm]", "Riverside Primary School"); await form.locator("button.danger").click(); await p.waitForURL(/\/platform\/schools$/); });
check(d.removed.length === 1 && d.removed[0] === riverside, "deleting a school removes its stored files");

await browser.close(); console.log(bad ? `${bad} file checks FAILED` : "All file checks passed"); process.exit(bad ? 1 : 0);
