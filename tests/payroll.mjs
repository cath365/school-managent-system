/* PAYE, NAPSA and NHIMA on payslips, and the owner's rates. Needs fresh demo data: node tests/payroll.mjs http://localhost:3310 */
import { chromium } from "playwright-core";
const [base] = process.argv.slice(2); const b = await chromium.launch({ channel: "chrome" }); let bad = 0;
const ok = (n, y, more = "") => { if (!y) bad++; console.log(y ? "ok  " : "FAIL", n, y ? "" : String(more).slice(0, 400)); };
const person = async (login) => {
  const c = await b.newContext({ viewport: { width: 1360, height: 900 } }); const p = await c.newPage(); p.setDefaultTimeout(60000);
  p.on("pageerror", (e) => ok(`no page error (${login})`, false, e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "/login"); await p.fill("[name=login]", login); await p.fill("[name=password]", "demo1234"); await p.click("form button.primary"); await p.waitForURL(/\/(app|platform)/); return p;
};
const go = (p, x) => p.goto(base + x, { waitUntil: "networkidle" });
const note = async (p, form) => { const n = p.locator(`${form} .note`).first(); await n.waitFor(); return (await n.innerText()).trim(); };
const month = new Date().toISOString().slice(0, 7); const plain = (s) => s.replace(/\s+/g, " ");
const row = async (p, name) => plain(await p.locator("main tr", { hasText: name }).first().innerText());
const nums = (t) => [...t.matchAll(/(-?)USD\s?([\d,]+(?:\.\d+)?)/g)].map((m) => Number(m[1] + m[2].replace(/,/g, ""))); const same = (a, x) => JSON.stringify(a) === JSON.stringify(x);
const amt = (t, label) => { const m = t.match(new RegExp(label + " (-?)USD\\s?([\\d,]+(?:\\.\\d+)?)")); return m ? Number(m[1] + m[2].replace(/,/g, "")) : null; };

// A worker paid in kwacha-sized amounts
const admin = await person("admin@demo.local"); await go(admin, "/app/staff?q=Daniel"); const href = await admin.locator("main a[href^='/app/staff/']", { hasText: "Daniel" }).first().getAttribute("href");
await go(admin, `${href}/edit`); await admin.fill("[name=basicSalary]", "10000"); await admin.fill("[name=allowances]", "2000"); await admin.fill("[name=deductions]", "0");
ok("the staff form asks for NRC, TPIN, NAPSA and NHIMA numbers", await admin.locator("[name=nrc], [name=tpin], [name=napsaNo], [name=nhimaNo]").count() === 4);
ok("and every worker pays all three unless unticked", await admin.locator("[name=paysPaye]").isChecked() && await admin.locator("[name=paysNapsa]").isChecked() && await admin.locator("[name=paysNhima]").isChecked());
await admin.fill("[name=nhimaNo]", "NH-55501"); await admin.locator("main form button.primary").first().click(); await admin.waitForURL((u) => !/\/edit$/.test(u.pathname));

// Off at first: the demo school charges in USD
await go(admin, `/app/payroll?month=${month}`); let main = plain(await admin.innerText("main"));
ok("a school outside ZMW starts with them off", /Payslips do not take these off\./.test(main) && await admin.locator("#payroll-tax select").inputValue() === "auto", main.slice(-400));
await admin.getByRole("button", { name: "Prepare payslips" }).click(); await note(admin, "form:has([name=month][type=hidden])");
await go(admin, `/app/payroll?month=${month}`); ok("payslips without taxes look as before", !/PAYE/.test(await admin.innerText("main table thead")) && await admin.locator("#remit").count() === 0);

// Switched on
await admin.selectOption("#payroll-tax select", "on"); await admin.locator("#payroll-tax button").click(); let msg = await note(admin, "#payroll-tax");
ok("the school can switch them on", /Unpaid payslips change when you work them out again/.test(msg), msg);
await go(admin, `/app/payroll?month=${month}`); ok("and is told the rates are in kwacha", /The rates are in Zambian kwacha\./.test(await admin.innerText("#payroll-tax")));
ok("and warned not to take PAYE off twice through Deductions", /come off twice/.test(await admin.innerText("#payroll-tax")));
await admin.getByRole("button", { name: "Work out unpaid payslips again" }).click(); await note(admin, "form:has([name=month][type=hidden])"); await go(admin, `/app/payroll?month=${month}`);
let d = await row(admin, "Daniel Okello"); const loan = nums(d)[6]; ok("PAYE, NAPSA and NHIMA come off: K12,000 pays 2,066, 600 and 100, then the loan repayment", same(nums(d), [10000, 2000, 2066, 600, 100, 0, loan, 9234 - loan]), d);
const sarah = await row(admin, "Sarah Nkurunziza"); ok("a small salary pays no PAYE but does pay NAPSA and NHIMA", same(nums(sarah).slice(0, 6), [840, 60, 0, 45, 8.4, 45]), sarah);
let remit = plain(await admin.innerText("#remit")); const line = async (k) => nums(plain(await admin.locator("#remit tbody tr", { hasText: k }).first().innerText()));
const [rp, rn, rh] = [await line("ZRA"), await line("NAPSA"), await line("NHIMA")];
ok("the month's totals to send: PAYE has no school share", rp[0] >= 2066 && rp[1] === 0 && rp[2] === rp[0] && /Due by/.test(remit), [rp, remit]);
ok("the school pays the same NAPSA and NHIMA again on top", rn[0] > 600 && rn[0] === rn[1] && rn[2] === rn[0] * 2 && rh[0] === rh[1], [rn, rh]);

// The payslip and the returns file
await admin.locator("main a", { hasText: "Daniel Okello" }).first().click(); await admin.waitForURL(/\/app\/payslips\//); main = plain(await admin.innerText("main"));
ok("the payslip shows gross pay and each tax", same([amt(main, "Gross pay"), amt(main, "PAYE"), amt(main, "NAPSA"), amt(main, "NHIMA"), amt(main, "To pay")], [12000, -2066, -600, -100, 9234 - loan]), main.slice(0, 900));
ok("with the worker's numbers and the school's own share", /NRC number 234510\/10\/1/.test(main) && /TPIN 1002345670/.test(main) && /NHIMA number NH-55501/.test(main) && /Paid by the school on top of this pay: NAPSA USD\s?600, NHIMA USD\s?100/.test(main), main.slice(0, 900));
const file = await admin.request.get(`${base}/app/payroll/export?month=${month}`); const text = await file.text();
ok("the returns download has a line per worker for ZRA, NAPSA and NHIMA", file.ok() && /NRC,TPIN,NAPSA number,NHIMA number/.test(text) && text.includes(`${month},Daniel Okello,S001,234510/10/1,1002345670,90012340,NH-55501,USD,10000.00,12000.00,2066.00,600.00,600.00,100.00,100.00,Not paid`), text.slice(0, 600));
const teacher = await person("teacher@demo.local"); const denied = await teacher.request.get(`${base}/app/payroll/export?month=${month}`, { maxRedirects: 0 }); ok("a teacher can't download it", denied.status() !== 200 || !/PAYE/.test(await denied.text()), denied.status());

// A worker who is exempt
await go(admin, "/app/staff?q=Sarah"); const sh = await admin.locator("main a[href^='/app/staff/']", { hasText: "Sarah" }).first().getAttribute("href"); await go(admin, `${sh}/edit`); await admin.uncheck("[name=paysNapsa]");
await admin.locator("main form button.primary").first().click(); await admin.waitForURL((u) => !/\/edit$/.test(u.pathname));
await go(admin, `/app/payroll?month=${month}`); await admin.getByRole("button", { name: "Work out unpaid payslips again" }).click(); await note(admin, "form:has([name=month][type=hidden])"); await go(admin, `/app/payroll?month=${month}`);
ok("an unticked tax is not taken", same(nums(await row(admin, "Sarah Nkurunziza")).slice(0, 6), [840, 60, 0, 0, 8.4, 45]), await row(admin, "Sarah Nkurunziza"));

// The owner corrects a year's rates
const owner = await person("owner@demo.local"); await go(owner, "/platform/payroll-tax"); main = plain(await owner.innerText("main"));
ok("the owner sees each year's rates and which is in use", /2027/.test(main) && /Above K37,000: 39\.5%/.test(main) && /In use this month/.test(main) && /Built in/.test(main), main.slice(0, 900));
const year = month.slice(0, 4) >= "2027" ? "2027" : "2026"; const sec = owner.locator(`#year-${year}`);
await sec.locator("summary").click(); await sec.locator("[name=upTo1]").fill("4000"); await sec.locator("button.primary, button").filter({ hasText: `Save ${year}` }).click(); msg = await note(owner, `#year-${year}`);
ok("bands out of order are refused", /Each band must end above the one before it\./.test(msg), msg);
await go(owner, "/platform/payroll-tax"); await sec.locator("summary").click(); await sec.locator("[name=ceiling]").fill("11000"); await sec.locator("button").filter({ hasText: `Save ${year}` }).click(); msg = await note(owner, `#year-${year}`);
ok("a corrected NAPSA ceiling is saved", new RegExp(`Rates for ${year} saved`).test(msg), msg);
await go(owner, "/platform/payroll-tax"); ok("and marked as corrected", /Corrected by you/.test(await owner.innerText(`#year-${year}`)));
await go(admin, `/app/payroll?month=${month}`); await admin.getByRole("button", { name: "Work out unpaid payslips again" }).click(); await note(admin, "form:has([name=month][type=hidden])"); await go(admin, `/app/payroll?month=${month}`);
d = await row(admin, "Daniel Okello"); ok("the school's next payroll uses it: NAPSA stops at K11,000", same(nums(d).slice(2, 5), [2066, 550, 100]), d);
await go(owner, "/platform/payroll-tax"); await owner.locator(`#year-${year}`).getByRole("button", { name: "Use the built-in rates" }).click(); await owner.waitForURL(/reset=/); msg = await owner.innerText("#reset-note");
ok("the owner can go back to the built-in rates", new RegExp(`${year} is back to the built-in rates`).test(msg), msg);
await go(owner, "/platform/payroll-tax"); const add = owner.locator("#add-year"); await add.locator("[name=year]").fill("2030");
for (const [i, [u, p]] of [["6000", "0"], ["", "30"]].entries()) { await add.locator(`[name=upTo${i}]`).fill(u); await add.locator(`[name=percent${i}]`).fill(p); }
await add.locator("[name=ceiling]").fill("50000"); await add.getByRole("button", { name: "Add the year" }).click(); msg = await note(owner, "#add-year");
ok("a new budget year can be added", /Rates for 2030 saved/.test(msg), msg); await go(owner, "/platform/payroll-tax"); ok("and shows", /Above K6,000: 30%/.test(await owner.innerText("#year-2030")));
await owner.locator("#year-2030").getByRole("button", { name: "Remove 2030" }).click(); await owner.waitForURL(/reset=2030/); msg = await owner.innerText("#reset-note"); ok("and removed", /2030 removed/.test(msg), msg);

// Off again, then on, paid, and seen by the worker
await go(admin, `/app/payroll?month=${month}`); await admin.selectOption("#payroll-tax select", "off"); await admin.locator("#payroll-tax button").click(); await note(admin, "#payroll-tax");
await go(admin, `/app/payroll?month=${month}`); await admin.getByRole("button", { name: "Work out unpaid payslips again" }).click(); await note(admin, "form:has([name=month][type=hidden])"); await go(admin, `/app/payroll?month=${month}`);
ok("switched off, payslips take nothing off", same(nums(await row(admin, "Daniel Okello")), [10000, 2000, 0, loan, 12000 - loan]) && await admin.locator("#remit").count() === 0, await row(admin, "Daniel Okello"));
await admin.selectOption("#payroll-tax select", "on"); await admin.locator("#payroll-tax button").click(); await note(admin, "#payroll-tax");
await go(admin, `/app/payroll?month=${month}`); await admin.getByRole("button", { name: "Work out unpaid payslips again" }).click(); await note(admin, "form:has([name=month][type=hidden])"); await go(admin, `/app/payroll?month=${month}`);
await admin.locator("thead input[type=checkbox], main label:has-text('Tick everyone') input").first().check(); await admin.getByRole("button", { name: "Mark as paid" }).click(); await admin.locator("main .note.good").first().waitFor();
await go(teacher, "/app/my-payslips"); await teacher.locator("main a[href^='/app/payslips/']").first().click(); await teacher.waitForURL(/\/app\/payslips\//); main = plain(await teacher.innerText("main"));
ok("the worker sees the taxes on their own payslip", amt(main, "PAYE") === -2066 && amt(main, "To pay") === 9234 - loan, main.slice(0, 700));
await go(admin, `/app/pay-summary?year=${month.slice(0, 4)}`); main = plain(await admin.innerText("main"));
ok("the yearly summary has PAYE, NAPSA and NHIMA columns", /PAYE NAPSA NHIMA Other deductions/.test(main) && /Taxes, deductions and loan repayments/.test(main), main.slice(0, 900));
const sum = await (await admin.request.get(`${base}/app/pay-summary/export?year=${month.slice(0, 4)}`)).text(); ok("and so does its download", /Gross pay,PAYE,NAPSA,NHIMA,Other deductions/.test(sum) && /Daniel Okello,S001,Active,USD,\d+,[\d.]+,[\d.]+,[\d.]+,2066\.00,600\.00,100\.00/.test(sum), sum.slice(0, 500));
await go(admin, `/app/payroll?month=${month}`); await admin.locator("main a", { hasText: "Daniel Okello" }).first().click(); await admin.waitForURL(/\/app\/payslips\//); ok("a paid payslip keeps its taxes", amt(plain(await admin.innerText("main")), "PAYE") === -2066);

await b.close();
console.log(bad ? `${bad} failed` : "All passed"); process.exit(bad ? 1 : 0);
