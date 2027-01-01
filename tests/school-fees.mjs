/* School fees paid into the school's own balance at Bila (Bila Platforms), in the browser: the owner opens it, the school gives its details and goes to Bila's page,
   Bila says ready, a parent pays, and the owner sees the commission. First with test keys, then with real ones, as they would be used.
   Needs fresh demo data, tests/bila-stub.mjs on a port, and the app started with MOMO_TEST_URL=http://127.0.0.1:<port>:
   node tests/school-fees.mjs http://localhost:3240 http://127.0.0.1:54720 [folder for pictures] */
import { chromium } from "playwright-core";
const [base, stub, pics] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const person = async (who, width = 1280) => { const c = await b.newContext({ viewport: { width, height: 900 } }); await c.route(/usebila\.com/, (r) => r.fulfill({ contentType: "text/html", body: `<h1>Bila's page</h1>` })); // never the real Bila
  const p = await c.newPage(); p.setDefaultTimeout(60000); p.on("pageerror", (e) => ok(`no page error (${who})`, false, e.message)); await p.goto(base + "/login"); await p.fill("[name=login]", who); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p; };
const go = (p, x) => p.goto(base + x, { waitUntil: "networkidle" }); const text = (p, x = "main") => p.locator(x).innerText();
const note = async (p, x) => { const n = p.locator(`${x} .note.good, ${x} .note.bad`).last(); await n.waitFor(); return n.innerText(); };
const shot = async (p, name) => { const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${name} fits the screen`, wide <= 1, wide); if (pics) await p.screenshot({ path: `${pics}/${name}.png`, fullPage: true }); };
const schools = async () => (await fetch(`${stub}/__schools`)).json();
/** Bila decides something and sends its notice. The app answers first and asks Bila about the school just after, so wait until the school's page shows it. */
const bilaSays = async (status, needs = "") => { await fetch(`${stub}/__school/${status}?needs=${needs}`, { method: "POST" }); const all = await schools();
  for (const m of all) ok(`Bila's notice "${status}" is taken`, (await fetch(`${base}/momo/bila`, { method: "POST", headers: { "Content-Type": "application/json", "X-Bila-Event": `merchant.${status}` }, body: JSON.stringify({ id: m.id, reference: m.reference, status }) })).status === 200);
  let shown = null; for (let i = 0; i < 20 && shown !== status; i++) { if (i) await admin.waitForTimeout(500); await go(admin, "/app/mobile-money"); shown = await admin.locator("#bila-stage").getAttribute("data-stage"); } ok(`and the school's page shows "${status}"`, shown === status, shown); };

const [owner, admin, acc, parent] = [await person("owner@demo.local"), await person("admin@demo.local", 390), await person("accountant@demo.local"), await person("parent@demo.local", 390)];
const keys = async (live, platforms) => { await go(owner, "/platform/settings"); const d = owner.locator("#pay-bila details"); if (!(await d.evaluate((x) => x.open))) await owner.locator("#pay-bila summary").click();
  await owner.fill("[name=set_apiKey]", live ? "sk_live_good1234567890" : "sk_test_good1234567890"); await owner.fill("[name=set_walletId]", "cmrurfctf0002qci31ixsb3xg"); await owner.setChecked("#pay-bila [name=live]", live); await owner.setChecked("#pay-bila [name=platforms]", platforms); await owner.locator("#pay-bila button.primary").click(); return note(owner, "#pay-bila"); };

// Before the owner opens it: the school gives its name, and nothing more is asked.
await go(owner, "/platform/settings"); await owner.selectOption("select[name=currency]", "ZMW"); await owner.getByRole("button", { name: "Save settings" }).click(); await owner.locator(".note.good").first().waitFor();
await go(admin, "/app/settings"); await admin.selectOption("select[name=currency]", "ZMW"); await admin.locator("form:has(select[name=currency]) button.primary").click(); await admin.locator(".note.good").first().waitFor();
let n = await keys(false, false); ok("the owner's test keys are saved", !/can't/.test(n), n);
await go(admin, "/app/mobile-money"); await admin.fill("[name=businessName]", "Greenhill School"); await admin.getByRole("button", { name: "Save business name" }).click(); n = await note(admin, "#business-name"); ok("the name is saved", /as soon as paying fees by phone opens/.test(n), n);
await go(admin, "/app/mobile-money"); ok("nothing more is asked until the owner opens it", await admin.locator("#fee-balance").count() === 0 && /isn't open yet/.test(await text(admin)));

// The owner opens it; the school's administrator gives the details, and only they can.
n = await keys(false, true); ok("the owner lets schools take fees by phone", /^Saved/.test(n) && !/can't/.test(n), n);
await go(acc, "/app/mobile-money"); ok("the accountant doesn't see the setting up", await acc.locator("#fee-balance").count() === 0);
await go(admin, "/app/mobile-money"); ok("the school is told what the platform keeps", /keeps 1%/.test(await text(admin, "#share")), await text(admin, "#fee-balance")); await shot(admin, "fees-1-form");
const fill = async (tpin) => { for (const [k, v] of Object.entries({ legalName: "Greenhill School Limited", ownerPhone: "0971234567", tpin, companyNumber: "120180001234", line: "Plot 12, Chilimbulu Road", town: "Lusaka" })) await admin.fill(`#fee-balance [name=${k}]`, v); await admin.selectOption("#fee-balance [name=province]", "Lusaka"); await admin.getByRole("button", { name: "Save and continue on Bila's page" }).click(); };
await fill("123"); n = await note(admin, "#fee-balance"); ok("a wrong TPIN is caught here", /10-digit/.test(n), n); ok("and what was typed stays", await admin.inputValue("#fee-balance [name=line]") === "Plot 12, Chilimbulu Road"); ok("Bila heard nothing", (await schools()).length === 0);
await fill("1002345678"); await admin.waitForURL(/^https:\/\/www\.usebila\.com\/join#now\./); ok("the administrator is taken to Bila's page", true); const [m] = await schools(); ok("Bila got the school", m?.tradingName === "Greenhill School" && m.type === "business" && m.commissionPercent === 1 && m.address.province === "Lusaka", JSON.stringify(m));

// Not finished, then something missing, then ready. Parents can pay only at the end.
await go(admin, "/app/mobile-money"); ok("what is left to do is listed", /Accept Bila's terms/.test(await text(admin, "#bila-stage")) && await admin.locator("#fee-balance [name=tpin]").count() === 0, await text(admin, "#fee-balance")); await shot(admin, "fees-2-unfinished");
await admin.getByRole("button", { name: "Continue on Bila's page" }).click(); await admin.waitForURL(/usebila\.com\/join/); ok("the button goes back to Bila's page", true);
await bilaSays("needs_something", "papers"); await go(admin, "/app/mobile-money"); ok("the school sees what Bila still needs", /proof of address/.test(await text(admin, "#bila-stage")), await text(admin, "#bila-stage"));
await go(parent, "/app/invoices"); const links = [...new Set((await parent.locator("main a[href^='/app/invoices/']").evaluateAll((a) => a.map((x) => x.getAttribute("href")))).filter((h) => /[0-9a-f-]{36}$/.test(h)))]; const form = parent.locator("section:has(h2:text('Pay with mobile money'))");
const offered = async () => { for (const h of links.slice(0, 12)) { await go(parent, h); if (await form.count()) return h; } return null; }; ok("parents can't pay by phone yet", (await offered()) === null);
await bilaSays("pending"); await go(admin, "/app/mobile-money"); ok("the school knows Bila is checking", /checking the school/.test(await text(admin, "#bila-stage"))); await bilaSays("ready"); await go(admin, "/app/mobile-money"); ok("the school knows parents can pay", await admin.locator("#bila-stage").getAttribute("data-stage") === "ready" && /Parents can pay/.test(await text(admin, "#bila-stage")), await text(admin)); await shot(admin, "fees-3-ready");
await admin.getByRole("button", { name: "See the school's money at Bila" }).click(); await admin.waitForURL(/usebila\.com\/money/); ok("and can open its money at Bila", true);

// A parent pays.
const newest = async () => parent.locator("section:has(h2:text-is('Online payments')) tbody tr").first().innerText(); const receipts = () => parent.locator("section:has(h2:text-is('Payments')) tbody a[href^='/app/receipts/']").count();
const pay = async (phone, amount) => { const h = await offered(); ok("the invoice offers mobile money", !!h); if (!h) return ""; await form.locator("[name=phone]").fill(phone); await form.locator("[name=amount]").fill(String(amount)); await form.getByRole("button", { name: "Send the request to the phone" }).click(); await parent.locator(".note.good, .note.bad").first().waitFor(); const said = await parent.locator(".note.good, .note.bad").first().innerText();
  await go(parent, h); for (let i = 0; i < 40 && /Waiting/.test(await newest()); i++) await parent.waitForTimeout(1000); return said; }; // the page asks by itself every few seconds: not opened again meanwhile, or it would start over
const seen = async () => (await (await fetch(`${stub}/__seen`)).json());
await offered(); const had = await receipts(); n = await pay("0961111111", 50); ok("the request is sent", /Request sent/.test(n), n); let last = (await seen()).at(-1); ok("it names the school, so the money is the school's", last.who === m.id && last.amount === 50 && /^Greenhill School /.test(last.narration), JSON.stringify(last)); ok("the parent gets a receipt by itself", (await receipts()) === had + 1 && /ZMW 50/.test(await newest()) && /Paid/.test(await newest()), await newest()); await shot(parent, "fees-4-parent");
n = await pay("0962222222", 20); ok("a payment that fails says why, and makes no receipt", /Did not go through/.test(await newest()) && /not enough money/.test(await newest()) && (await receipts()) === had + 1, `${n} ${await newest()}`);

// With real keys, the school sets up again: nothing of the test side is used.
n = await keys(true, true); ok("the owner's live keys are saved", /^Saved/.test(n) && !/can't/.test(n), n); ok("parents can't pay before the school is ready for real", (await offered()) === null);
await go(admin, "/app/mobile-money"); ok("the school gives its details for real payments", await admin.locator("#fee-balance [name=tpin]").count() === 1); await fill("1002345678"); await admin.waitForURL(/usebila\.com\/join/); await bilaSays("ready"); const real = (await schools()).at(-1); ok("Bila has it on the live side", /live/.test(real.id) && real.id !== m.id, real.id);
n = await pay("0961111111", 100); last = (await seen()).at(-1); ok("a real payment goes to the live balance", last.side === "live" && last.who === real.id && last.amount === 100, JSON.stringify(last));
await go(owner, "/platform/settings"); const row = await text(owner, "#school-names table"); ok("the owner sees what came in and the commission", /Ready/.test(row) && /150/.test(row) && /1\.50/.test(row), row); ok("nothing lies in the owner's own wallet", await owner.locator("#held").count() === 0); if (pics) await owner.locator("#school-names").screenshot({ path: `${pics}/fees-5-owner.png` });
await go(owner, "/platform/revenue"); const tile = async (l) => Number((await owner.locator(`.tile:has(span:text-is("${l}")) b`).innerText()).replace(/[^\d.-]/g, "")); ok("the commission is already in", (await tile("Commission earned")) === 1 && (await tile("Settled")) === 1 && (await tile("Owed to you now")) === 0, await text(owner));

// Bila stops the school: parents are no longer offered it, and the school is told.
await bilaSays("paused"); ok("parents aren't offered a payment Bila would refuse", (await offered()) === null); await go(admin, "/app/mobile-money"); ok("the school is told", /stopped payments/.test(await text(admin, "#bila-stage"))); await bilaSays("ready"); ok("and it opens again by itself", !!(await offered()));
await b.close(); console.log(bad ? `${bad} problems` : "Everything worked"); process.exit(bad ? 1 : 0);
