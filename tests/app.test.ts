/* npm test. Uses an empty database in memory, so your own data is never touched. */
process.env.PGLITE_DIR = "memory"; delete process.env.DATABASE_URL;
import test from "node:test";
import assert from "node:assert/strict";
import { ALL_MODULES, addMonths, modulesFor, movedTime, nextPeriod, rentState } from "../src/lib/access";
import { gradeOf, rank, subjectPercents } from "../src/lib/grades";
import { invoiceState, payslipFor } from "../src/lib/money";
import { TAX_DEFAULTS, checkRules, dueDays, payeOn, remitTotals, rulesFor, statutory, taxOn } from "../src/lib/paye";
import { parseCsv, toCsv } from "../src/lib/csv";
import { readXlsx, sheetDay, sheetPhone } from "../src/lib/sheet";
import { makeXlsx } from "./make-xlsx.mjs";
import { translateMessage, translator } from "../src/lib/i18n";

const at = (d: string) => new Date(`${d}T00:00:00Z`);
const school = (o: object = {}) => ({ trialEndsAt: at("2026-03-31"), paidUntil: null as Date | null, suspendedAt: null as Date | null, ...o });

test("a trial opens everything, then locks with no grace days", () => {
  const on = rentState(school(), 5, at("2026-03-10")); assert.equal(on.state, "trial"); assert.equal(on.open, true); assert.equal(on.daysLeft, 21);
  assert.deepEqual(modulesFor(on, []), ALL_MODULES);
  const off = rentState(school(), 5, at("2026-04-01")); assert.equal(off.state, "expired"); assert.equal(off.open, false);
});
test("a paying school gets its plan, then grace days, then locks", () => {
  const x = school({ paidUntil: at("2026-06-30") });
  assert.equal(rentState(x, 5, at("2026-05-01")).state, "active"); assert.equal(rentState(x, 5, at("2026-07-03")).state, "grace"); assert.equal(rentState(x, 5, at("2026-07-06")).state, "expired");
  assert.deepEqual(modulesFor(rentState(x, 5, at("2026-05-01")), ["exams"]), ["exams"]); assert.deepEqual(modulesFor(rentState(x, 5, at("2026-07-03")), ["exams"]), ["exams"]);
  const early = rentState(x, 5, at("2026-03-10")); assert.equal(early.state, "trial"); assert.deepEqual(modulesFor(early, ["exams"]), ["exams"], "a plan paid for during the trial counts at once");
  assert.equal(rentState({ ...x, suspendedAt: at("2026-05-01") }, 5, at("2026-05-02")).open, false);
});
test("paying early never loses days", () => {
  const p = nextPeriod(school(), "monthly", at("2026-03-10")); assert.equal(p.start.toISOString().slice(0, 10), "2026-03-31"); assert.equal(p.end.toISOString().slice(0, 10), "2026-04-30");
  const late = nextPeriod(school({ paidUntil: at("2026-06-30") }), "yearly", at("2026-08-15")); assert.equal(late.start.toISOString().slice(0, 10), "2026-08-15"); assert.equal(late.end.toISOString().slice(0, 10), "2027-08-15");
  assert.equal(addMonths(at("2026-01-31"), 1).toISOString().slice(0, 10), "2026-02-28");
});
test("changing plan converts the paid time left by price", () => {
  const starter = { id: "s", name: "Starter", monthlyPrice: 3 }, complete = { id: "c", name: "Complete", monthlyPrice: 20 }; const now = at("2026-05-01");
  const x = school({ paidUntil: at("2026-08-09") }); // 100 paid days left
  const up = movedTime(x, starter, complete, now)!; assert.equal(up.daysBefore, 100); assert.equal(up.daysAfter, 15);
  const p = nextPeriod(x, "monthly", now, up); assert.equal(p.start.getTime(), now.getTime()); assert.equal(p.end.toISOString().slice(0, 10), "2026-06-16"); // 15 days, then a month
  assert.equal(movedTime(x, complete, starter, now)!.daysAfter, 667); assert.equal(movedTime(x, starter, starter, now), null); assert.equal(movedTime(x, null, starter, now), null);
  assert.equal(movedTime(x, { ...starter, monthlyPrice: 0 }, complete, now), null, "free plans have nothing to convert"); assert.equal(movedTime(school({ paidUntil: at("2026-04-20") }), starter, complete, now), null, "nothing is left");
  const early = movedTime(x, starter, complete, at("2026-03-01"))!; assert.equal(early.paidFrom.toISOString().slice(0, 10), "2026-03-31"); assert.equal(early.daysBefore, 131, "free trial days are kept, not converted");
});
test("grades, weights and shared places", () => {
  const scale = [{ name: "A", minPercent: 80, points: 1, remark: null }, { name: "F", minPercent: 0, points: 9, remark: null }, { name: "B", minPercent: 60, points: 2, remark: null }];
  assert.equal(gradeOf(80, scale)?.name, "A"); assert.equal(gradeOf(79.4, scale)?.name, "B"); assert.equal(gradeOf(10, scale)?.name, "F");
  const m = (studentId: string, examId: string, score: number, maxScore = 100) => ({ studentId, subjectId: "maths", examId, score, maxScore });
  const p = subjectPercents([m("a", "mid", 25, 50), m("a", "end", 100), m("b", "end", 80), m("c", "end", 40)], { mid: 40, end: 60 });
  assert.equal(Math.round(p.get("a")!.get("maths")!), 80); assert.equal(Math.round(p.get("b")!.get("maths")!), 80);
  const r = rank(p); assert.equal(r.get("a")!.place, 1); assert.equal(r.get("b")!.place, 1); assert.equal(r.get("c")!.place, 3);
});
test("PAYE, NAPSA and NHIMA follow the Zambian rates of each year", () => {
  const y26 = rulesFor("2026-12").rules, y27 = rulesFor("2027-01").rules, all = { paysPaye: true, paysNapsa: true, paysNhima: true };
  assert.equal(rulesFor("2025-06").year, "2026", "months before the first known year use it"); assert.equal(rulesFor("2031-03").year, "2027");
  // 2026: K10,000 basic and K2,000 allowances. PAYE: nothing on the first K5,100, then 20% of 2,000, 30% of 2,100 and 37% of 2,800
  assert.deepEqual(statutory(10000, 2000, y26, all), { paye: 2066, napsa: 600, nhima: 100, napsaEmployer: 600, nhimaEmployer: 100 });
  const slip = payslipFor({ basicSalary: 10000, allowances: 2000, deductions: 150 }, null, y26);
  assert.deepEqual([slip.paye, slip.napsa, slip.nhima, slip.deductions, slip.net], [2066, 600, 100, 150, 9084]);
  // 2027 adds 39.5% above K37,000; NAPSA stops at the ceiling
  assert.deepEqual(statutory(40000, 0, y27, all), { paye: 12501, napsa: 1861.8, nhima: 400, napsaEmployer: 1861.8, nhimaEmployer: 400 });
  assert.equal(payeOn(40000, y26.bands), 12426, "the same pay in 2026 has no 39.5% band");
  assert.equal(payeOn(5100, y26.bands), 0); assert.equal(payeOn(5101, y26.bands), 0.2); assert.equal(payeOn(0, y26.bands), 0);
  assert.deepEqual(statutory(3000, 500, y26, { paysPaye: true, paysNapsa: false, paysNhima: true }), { paye: 0, napsa: 0, nhima: 30, napsaEmployer: 0, nhimaEmployer: 30 }, "a worker NAPSA does not cover");
  // Without rules nothing changes, so schools outside Zambia keep their payslips as they were
  assert.deepEqual(payslipFor({ basicSalary: 10000, allowances: 2000, deductions: 150 }, null), { basic: 10000, allowances: 2000, deductions: 150, paye: 0, napsa: 0, nhima: 0, napsaEmployer: 0, nhimaEmployer: 0, loanRepayment: 0, net: 11850 });
  // A loan repayment only takes what is left after taxes
  assert.equal(payslipFor({ basicSalary: 6000, allowances: 0, deductions: 0 }, { amount: 9000, repaid: 0, monthlyRepayment: 9000 }, y26).net, 0);
  // The owner can correct a year, or add one
  const own = { "2027": { ...TAX_DEFAULTS["2027"], ceiling: 40000 }, "2029": { bands: [[6000, 0], [null, 30]] as [number | null, number][], napsa: 5, ceiling: 45000, nhima: 1 } };
  assert.equal(rulesFor("2027-05", own).rules.ceiling, 40000); assert.equal(rulesFor("2028-05", own).year, "2027"); assert.equal(rulesFor("2029-01", own).year, "2029");
  assert.equal(TAX_DEFAULTS["2027"].ceiling, 37236, "the built-in rates are not changed by a correction");
  assert.equal(checkRules(TAX_DEFAULTS["2027"]), null);
  assert.match(checkRules({ ...y26, bands: [[5100, 0], [5000, 20], [null, 30]] }) ?? "", /above the one before/);
  assert.match(checkRules({ ...y26, bands: [[5100, 0], [7100, 20]] }) ?? "", /last band/);
  assert.match(checkRules({ ...y26, bands: [[null, 0], [7100, 20]] }) ?? "", /last band/);
  assert.match(checkRules({ ...y26, bands: [[null, 120]] }) ?? "", /between 0 and 100/);
  assert.match(checkRules({ ...y26, ceiling: 0 }) ?? "", /ceiling/);
  // Which schools take them off, what to send, and by when
  assert.deepEqual([taxOn({ payrollTax: "auto", currency: "ZMW" }), taxOn({ payrollTax: "auto", currency: "USD" }), taxOn({ payrollTax: "on", currency: "USD" }), taxOn({ payrollTax: "off", currency: "ZMW" })], [true, false, true, false]);
  const z = remitTotals([statutory(10000, 2000, y26, all), statutory(3000, 0, y26, all), { paye: 0, napsa: 0, nhima: 0, napsaEmployer: 0, nhimaEmployer: 0 }]);
  assert.deepEqual(z, { paye: 2066, napsa: 750, napsaEmployer: 750, nhima: 130, nhimaEmployer: 130, workers: 2 });
  assert.deepEqual(dueDays("2026-12"), { paye: "2027-01-14", napsa: "2027-01-10", nhima: "2027-01-10" }); assert.equal(dueDays("2026-03").paye, "2026-04-14");
});
test("payslips and invoices add up", () => {
  const p = payslipFor({ basicSalary: 1000, allowances: 100, deductions: 50 }, { amount: 300, repaid: 280, monthlyRepayment: 50 });
  assert.equal(p.loanRepayment, 20); assert.equal(p.net, 1030);
  const i = { total: 100, paid: 0, dueOn: "2026-02-01", cancelled: false };
  const keys = [invoiceState(i, "2026-01-01"), invoiceState(i, "2026-03-01"), invoiceState({ ...i, paid: 40 }, "2026-01-01"), invoiceState({ ...i, paid: 100 }, "2026-03-01"), invoiceState({ ...i, cancelled: true }, "2026-03-01")].map((x: any) => x.label ?? x);
  assert.equal(new Set(keys).size, 5, keys.join());
});
test("spreadsheet files survive a round trip and can't run formulas", () => {
  const rows = [["a", "b"], ['say "hi", ok', "two\nlines"]]; assert.deepEqual(parseCsv(toCsv(rows)), rows);
  assert.ok(!/(^|,)"?=/m.test(toCsv([["=1+1"]])));
});
test("an Excel sheet is read as rows of text", () => {
  const rows = readXlsx(makeXlsx([["first_name", "class", "parent_phone", "birth_date"], ["Mwila & Co", "Grade 1", 971042831, 42125], [], ["Tasha", null, "0962185472", "2015-04-30"]]));
  assert.deepEqual(rows, [["first_name", "class", "parent_phone", "birth_date"], ["Mwila & Co", "Grade 1", "971042831", "42125"], ["Tasha", "", "0962185472", "2015-04-30"]]);
  assert.equal(sheetDay("42125"), "2015-05-01"); assert.equal(sheetDay("2015-04-30"), "2015-04-30"); assert.equal(sheetDay("2015"), "2015");
  assert.equal(sheetPhone("971042831"), "0971042831"); assert.equal(sheetPhone("260971042831"), "260971042831"); assert.equal(sheetPhone("0971042831"), "0971042831");
  assert.deepEqual(readXlsx(makeXlsx([["name", "phone"], ["Rose", 970000001]], "x:")), [["name", "phone"], ["Rose", "970000001"]]); // tags written <x:c>
  assert.throws(() => readXlsx(Buffer.from("not a workbook")));
});
test("translations", () => {
  assert.equal(translator("fr")("Students"), "Élèves"); assert.equal(translator("sw")("Something new"), "Something new");
  assert.equal(translateMessage("fr", "First name is required."), "Prénom : ce champ est obligatoire."); assert.equal(translateMessage("en", "Saved."), "Saved.");
});

/* ------------------------------------------------ one school can't reach another */
const world2 = () => world("gamma", "delta");
async function world(one = "alpha", two = "beta") {
  const { getDb, s } = await import("../src/db"); const { createSchool, ensurePlans } = await import("../src/lib/setup"); const { eq } = await import("drizzle-orm");
  const db = await getDb(); await ensurePlans(db);
  const make = async (n: string) => {
    const made: any = await createSchool(db, { name: n, email: `${n}@x.test`, currency: "USD", timezone: "UTC", adminName: n, passwordHash: "x", trialDays: 30, today: "2026-06-01" } as any);
    const sid = made.schoolId ?? made.school?.id ?? made.id; const [sch] = await db.select().from(s.schools).where(eq(s.schools.id, sid)); const [user] = await db.select().from(s.users).where(eq(s.users.schoolId, sid));
    const ctx: any = { db, sid, school: sch, plan: null, user, role: "admin", staffId: null, children: [], isStaff: true, t: (x: string) => x, lang: "en", tz: "UTC", today: "2026-06-01", rent: rentState(sch, 5), has: () => true };
    return ctx;
  };
  return { db, s, eq, a: await make(one), b: await make(two) };
}
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

test("schools are sealed off from each other, and roles are respected", async () => {
  const { db, s, eq, a, b } = await world(); const { saveRecord, deleteRecord, getRow, listRows } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources");
  const [cb] = await db.insert(s.classes).values({ schoolId: b.sid, name: "B class", level: 1 }).returning(); const [ca] = await db.insert(s.classes).values({ schoolId: a.sid, name: "A class", level: 1 }).returning();
  const [pb] = await db.insert(s.parents).values({ schoolId: b.sid, name: "Parent B", phone: "1" }).returning();
  const stu = await saveRecord(b, R.students, null, form({ firstName: "Bea", lastName: "Beta", classId: cb.id, parentId: pb.id, status: "active", admittedOn: "2026-01-10" })); assert.equal(stu.schoolId, b.sid);

  await assert.rejects(saveRecord(a, R.students, stu.id, form({ firstName: "Stolen", lastName: "X", classId: ca.id, status: "active" })), /no longer exists/);
  await assert.rejects(saveRecord(a, R.students, null, form({ firstName: "New", lastName: "X", classId: cb.id, status: "active", admittedOn: "2026-01-10" })), "can't use another school's class");
  await assert.rejects(saveRecord(a, R.students, null, form({ firstName: "New", lastName: "X", classId: ca.id, parentId: pb.id, status: "active", admittedOn: "2026-01-10" })), "can't use another school's parent");
  await assert.rejects(deleteRecord(a, R.students, stu.id)); assert.equal(await getRow(a, R.students, stu.id), null);
  assert.equal((await listRows(a, R.students, {})).rows.length, 0); assert.equal((await listRows(b, R.students, {})).rows.length, 1);
  // Every kind of record: school A's lists never contain a row that isn't school A's.
  for (const res of Object.values(R)) for (const row of (await listRows(a, res, {}, true)).rows as any[]) assert.equal(row.schoolId, a.sid, res.key);

  const own = await saveRecord(a, R.students, null, form({ firstName: "Al", lastName: "Pha", classId: ca.id, status: "active", admittedOn: "2026-01-10" }));
  const kid: any = { ...a, role: "student", isStaff: false, children: [{ ...own }] };
  await assert.rejects(saveRecord(kid, R.students, own.id, form({ firstName: "Hacked", lastName: "X", classId: ca.id, status: "active" })), /permission/);
  // A login can only be removed by an administrator, and a plan's student limit holds.
  const { checkStudentLimit } = await import("../src/lib/engine");
  const full: any = { ...a, plan: { name: "Tiny", studentLimit: 1 }, rent: { ...a.rent, state: "active" } }; await assert.rejects(checkStudentLimit(full, db, 1), /Tiny/); await checkStudentLimit(a, db, 500);
  assert.equal((await db.select().from(s.students).where(eq(s.students.schoolId, b.sid)))[0].firstName, "Bea");
});

test("every worker has a department and a position from their own school", async () => {
  const { db, s, eq, a, b } = await world2(); const { saveRecord, deleteRecord } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources");
  const of = async (sid: string, dep: string, job: string) => { const d = (await db.select().from(s.departments).where(eq(s.departments.schoolId, sid))).find((x) => x.name === dep)!; const p = (await db.select().from(s.positions).where(eq(s.positions.schoolId, sid))).find((x) => x.departmentId === d.id && x.name === job)!; return { departmentId: d.id, positionId: p.id }; };
  const cook = await of(a.sid, "Boarding", "Cook"); const bursar = await of(a.sid, "Finance", "Bursar"); const theirs = await of(b.sid, "Boarding", "Cook"); const who = { firstName: "Nia", lastName: "New", role: "support", status: "active" };
  const [owner] = await db.select().from(s.staff).where(eq(s.staff.schoolId, a.sid)); assert.ok(owner.departmentId && owner.positionId, "the school owner is placed from the start");
  await assert.rejects(saveRecord(a, R.staff, null, form(who)), /required/); await assert.rejects(saveRecord(a, R.staff, null, form({ ...who, departmentId: cook.departmentId })), /required/);
  await assert.rejects(saveRecord(a, R.staff, null, form({ ...who, ...cook, positionId: bursar.positionId })), /different department/); await assert.rejects(saveRecord(a, R.staff, null, form({ ...who, ...theirs })), /choose one from the list/);
  const ok = await saveRecord(a, R.staff, null, form({ ...who, ...cook })); assert.equal(ok.positionId, cook.positionId);
  await assert.rejects(deleteRecord(a, R.departments, cook.departmentId), "a department with workers can't be removed");
  await db.delete(s.schools).where(eq(s.schools.id, a.sid)); assert.equal((await db.select().from(s.positions).where(eq(s.positions.schoolId, a.sid))).length, 0, "a school can still be deleted whole");
});

test("a worker's mobile money number is checked, and the yearly pay summary adds up only what was paid", async () => {
  const { walletNumber, zambiaNetwork } = await import("../src/lib/wallet");
  assert.deepEqual(walletNumber("0971 234 567"), { number: "+260971234567" }); assert.deepEqual(walletNumber("+260 76 123 4567"), { number: "+260761234567" }); assert.equal(zambiaNetwork("+260761234567"), "mtn");
  assert.ok("error" in walletNumber("0211 234 567"), "a landline can't take mobile money"); assert.ok("error" in walletNumber("0971 23"), "too short");
  assert.deepEqual(walletNumber("0712 345 678", "Kenya"), { number: "+254712345678" }, "other countries keep their own numbers");

  const { db, s, eq, a, b } = await world("payee", "payer"); const { saveRecord } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources"); const P = await import("../src/lib/pay-summary");
  const d = (await db.select().from(s.departments).where(eq(s.departments.schoolId, a.sid)))[0]; const job = (await db.select().from(s.positions).where(eq(s.positions.departmentId, d.id)))[0];
  const worker = (o: Record<string, string>) => saveRecord(a, R.staff, null, form({ role: "support", status: "active", departmentId: d.id, positionId: job.id, ...o }));
  const ann = await worker({ firstName: "Ann", lastName: "Banda", momoNumber: "097 111 2223" }); assert.equal(ann.momoNumber, "+260971112223", "written the one way");
  await assert.rejects(worker({ firstName: "Bad", lastName: "Number", momoNumber: "0211 234 567" }), /Airtel, MTN or Zamtel/);
  const ben = await worker({ firstName: "Ben", lastName: "Phiri" }); assert.equal(ben.momoNumber, null, "the number can be left empty");

  const slip = (staffId: string, month: string, net: number, paidOn: string | null) => ({ schoolId: a.sid, staffId, month, basic: net + 100, allowances: 50, deductions: 100, loanRepayment: 50, net, paidOn, method: paidOn ? "mobile" : null });
  await db.insert(s.payslips).values([slip(ann.id, "2025-12", 1000, "2026-01-02"), slip(ann.id, "2026-01", 1000, "2026-01-30"), slip(ann.id, "2026-02", 1200, "2026-02-27"), slip(ann.id, "2026-03", 1200, null), slip(ben.id, "2026-01", 800, "2026-01-30")]);
  const { workers, total } = await P.yearPay(a, 2026);
  assert.deepEqual(workers.map((w) => [w.name, w.months, w.net, w.unpaidMonths, w.unpaid]), [["Ann Banda", 2, 2200, 1, 1200], ["Ben Phiri", 1, 800, 0, 0]], "December 2025 belongs to 2025, even though it was paid in January");
  assert.deepEqual([total.months, total.net, total.gross, total.basic, total.allowances, total.deductions, total.loanRepayment, total.unpaid], [3, 3000, 3450, 3300, 150, 300, 150, 1200]);
  assert.equal(workers.find((w) => w.name === "Ben Phiri")!.momoNumber, null, "the summary knows who has no number yet");
  assert.deepEqual(await P.payYears(a), [2026, 2025]);
  assert.deepEqual((await P.workerYear(a, ann.id, 2025)).total.net, 1000);
  assert.equal((await P.yearPay(b, 2026)).workers.length, 0, "another school sees none of it"); assert.equal((await P.workerYear(b, ann.id, 2026)).slips.length, 0);
});

test("a teacher works only with their own classes", async () => {
  const { db, s, eq, a } = await world("epsilon", "zeta"); const { saveRecord, deleteRecord, getRow } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources");
  const [mine, other] = await db.insert(s.classes).values([{ schoolId: a.sid, name: "Mine", level: 1 }, { schoolId: a.sid, name: "Other", level: 2 }]).returning();
  const deps = await db.select().from(s.positions).where(eq(s.positions.schoolId, a.sid)); const job = deps.find((p) => p.name === "Teacher")!;
  const [me] = await db.insert(s.staff).values({ schoolId: a.sid, staffNo: "T1", firstName: "Tess", lastName: "T", role: "teacher", departmentId: job.departmentId, positionId: job.id }).returning();
  const [sub] = await db.insert(s.subjects).values({ schoolId: a.sid, name: "Maths" }).returning(); await db.insert(s.classSubjects).values({ schoolId: a.sid, classId: mine.id, subjectId: sub.id, staffId: me.id });
  const t: any = { ...a, role: "teacher", staffId: me.id, isStaff: true }; const kid = (classId: string) => form({ firstName: "Kid", lastName: "K", classId, status: "active", admittedOn: "2026-01-10" });
  const ok = await saveRecord(t, R.students, null, kid(mine.id)); assert.equal(ok.classId, mine.id);
  await assert.rejects(saveRecord(t, R.students, null, kid(other.id)), /own classes/);
  const theirs = await saveRecord(a, R.students, null, kid(other.id)); assert.equal(await getRow(t, R.students, theirs.id), null);
  await assert.rejects(saveRecord(t, R.students, ok.id, kid(other.id)), /own classes/, "can't move a student out to another class");
  await assert.rejects(deleteRecord(t, R.students, ok.id), /permission/);
  const [p] = await db.insert(s.parents).values({ schoolId: a.sid, name: "Far Parent", phone: "9" }).returning(); await db.update(s.students).set({ parentId: p.id }).where(eq(s.students.id, theirs.id));
  await assert.rejects(saveRecord(t, R.parents, p.id, form({ name: "Changed", relation: "parent" })), /parents of students in your classes/);
  const np = await saveRecord(t, R.parents, null, form({ name: "New Parent", relation: "mother", phone: "123" })); assert.equal(np.name, "New Parent");
});

test("a department's notice reaches only that department", async () => {
  const { db, s, eq, a } = await world("eta", "theta"); const { listRows } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources");
  const deps = await db.select().from(s.departments).where(eq(s.departments.schoolId, a.sid)); const fin = deps.find((d) => d.name === "Finance")!; const lib = deps.find((d) => d.name === "Library")!;
  await db.insert(s.notices).values({ schoolId: a.sid, title: "Finance only", body: "x", audience: "department", departmentId: fin.id, publishOn: "2026-01-01" });
  const sees = async (o: object) => (await listRows({ ...a, ...o } as any, R.notices, {})).rows.some((r: any) => r.title === "Finance only");
  assert.equal(await sees({ role: "accountant", departmentId: fin.id }), true); assert.equal(await sees({ role: "librarian", departmentId: lib.id }), false);
  assert.equal(await sees({ role: "parent", isStaff: false, departmentId: null }), false); assert.equal(await sees({}), true, "the administrator sees every notice");
});

test("money shows cents only when there are some", async () => {
  const { fmtMoney } = await import("../src/lib/format");
  assert.equal(fmtMoney(3612.5, "USD"), "USD 3,612.50"); assert.equal(fmtMoney(1500, "USD"), "USD 1,500"); assert.equal(fmtMoney(0.1 + 0.2, "USD"), "USD 0.30");
});

/* ------------------------------------------------------------------ mobile money */
test("mobile money numbers are written the way the services want them", async () => {
  const { intlPhone } = await import("../src/lib/momo");
  assert.equal(intlPhone("0712 345 678", "254"), "254712345678"); assert.equal(intlPhone("+260 97-123-4567", "260"), "260971234567");
  assert.equal(intlPhone("712345678", "254"), "254712345678"); assert.equal(intlPhone("254712345678", "254"), "254712345678"); assert.equal(intlPhone("12", "254"), null);
});

test("card payments open Stripe's page, and a paid page becomes a receipt once", async (t) => {
  const http = await import("node:http"); const seen: Record<string, string> = {}; let paid = false;
  const server = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
      const send = (code: number, x: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(x)); };
      const u = req.url ?? ""; seen[`${req.method} ${u.split("?")[0]}`] = raw;
      if (req.headers.authorization !== "Bearer sk_test_good123456") return send(401, { error: { message: "Invalid API Key provided", type: "invalid_request_error" } });
      if (u.startsWith("/v1/balance")) return send(200, { object: "balance", available: [] });
      if (req.method === "POST" && u === "/v1/checkout/sessions") return send(200, { id: "cs_test_1", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_1", status: "open", payment_status: "unpaid" });
      if (u.startsWith("/v1/checkout/sessions/cs_test_1")) return send(200, { id: "cs_test_1", object: "checkout.session", status: paid ? "complete" : "open", payment_status: paid ? "paid" : "unpaid", payment_intent: paid ? "pi_123" : null });
      send(404, { error: { message: "no" } });
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); t.after(() => server.close());
  process.env.MOMO_TEST_URL = `http://127.0.0.1:${(server.address() as any).port}`;
  const { db, s, eq, a } = await world("lambda", "mu"); const M = await import("../src/lib/momo");
  await db.insert(s.momoAccounts).values({ schoolId: a.sid, cardKey: "sk_test_good123456" }); assert.equal(await M.cardKeyFor(db, "fee", a.sid), "sk_test_good123456");
  const page = await M.startCard("sk_test_good123456", { amount: 612.5, currency: "usd", name: "Fees", ref: "r1", back: "https://x.test/app/invoices/1" });
  assert.equal(page.url, "https://checkout.stripe.com/c/pay/cs_test_1"); const sent = new URLSearchParams(seen["POST /v1/checkout/sessions"]);
  assert.equal(sent.get("line_items[0][price_data][unit_amount]"), "61250"); assert.equal(sent.get("line_items[0][price_data][currency]"), "usd"); assert.equal(sent.get("client_reference_id"), "r1");
  await M.startCard("sk_test_good123456", { amount: 5000, currency: "UGX", name: "Fees", ref: "r2", back: "https://x.test/" });
  assert.equal(new URLSearchParams(seen["POST /v1/checkout/sessions"]).get("line_items[0][price_data][unit_amount]"), "5000", "shillings have no cents");
  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning();
  const [st] = await db.insert(s.students).values({ schoolId: a.sid, admissionNo: "C1", firstName: "Card", lastName: "Payer", classId: cls.id, status: "active", admittedOn: "2026-01-01" } as any).returning();
  const [inv] = await db.insert(s.invoices).values({ schoolId: a.sid, studentId: st.id, number: "INV-9", title: "Term", issuedOn: "2026-06-01", dueOn: "2026-06-30", total: 1000 }).returning();
  const [m] = await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "fee", provider: "stripe", phone: "", amount: 612.5, currency: "USD", invoiceId: inv.id, outsideId: "cs_test_1", token: M.newToken() }).returning();
  assert.equal((await M.refresh(db, m)).status, "waiting", "not paid yet");
  paid = true; await new Promise((r) => setTimeout(r, 3100)); assert.equal((await M.refresh(db, m)).status, "paid");
  await M.settle(db, m.id, { paid: true }); const pays = await db.select().from(s.payments).where(eq(s.payments.invoiceId, inv.id));
  assert.equal(pays.length, 1); assert.equal(pays[0].method, "card"); assert.equal(pays[0].reference, "pi_123"); assert.equal((await db.select().from(s.invoices).where(eq(s.invoices.id, inv.id)))[0].paid, 612.5);
  delete process.env.MOMO_TEST_URL;
});

test("Bila: calls go through the payment relay, its signed notice settles a payment only once Bila itself says it was paid", async (t) => {
  const http = await import("node:http"); const { createHmac } = await import("node:crypto");
  const GOOD = "sk_test_good1234567890", BLOCKED = "sk_test_blockedip12345", WALLET = "cmrurfctf0002qci31ixsb3xg", SECRET = "whsec_0123456789abcdef0123";
  const sent: Record<string, any> = {}; const paid = new Map<string, number>(); const made = new Set<string>(); let upstreamHits = 0;
  const bila = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
      upstreamHits++; const send = (code: number, x: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(x)); }; const u = req.url ?? "";
      assert.equal(req.headers["x-relay-key"], undefined, "the relay key stays with the relay");
      if (req.headers["x-api-key"] === BLOCKED) return send(403, { status: false, statusCode: 403, message: "Request cannot be processed" });
      if (req.headers["x-api-key"] !== GOOD) return send(401, { status: false, statusCode: 401, message: "Invalid API key" });
      if (u.startsWith("/api/v1/bila/accounts")) return send(200, { status: true, data: { data: [{ id: WALLET, name: "Main", type: "main", status: "active", currency: "ZMW" }], meta: { total: 1 } } });
      if (req.method === "POST" && u === "/api/v1/bila/collections/mobile-money") { const b = JSON.parse(raw); sent.collect = b; made.add(b.reference); return send(201, { status: true, message: "Mobile money collection initiated successfully", data: { id: "cmrv2k8qa0004qci3h7d1z9ne", reference: b.reference, status: "pending", amount: b.amount, currency: "ZMW" } }); }
      const st = /^\/api\/v1\/bila\/collections\/status\/(.+)$/.exec(u);
      if (st) { const ref = decodeURIComponent(st[1]); if (!made.has(ref)) return send(404, { status: false, statusCode: 404, message: "Collection not found" }); const amt = paid.get(ref);
        return send(200, { status: true, data: { id: "cmrv2k8qa0004qci3h7d1z9ne", reference: ref, status: amt === undefined ? "pending" : "successful", amount: amt ?? sent.collect.amount, currency: "ZMW", completedAt: amt === undefined ? null : new Date().toISOString() } }); }
      send(404, { status: false, statusCode: 404, message: "no" });
    });
  });
  await new Promise<void>((ok) => bila.listen(0, "127.0.0.1", ok)); t.after(() => bila.close());
  const up = `http://127.0.0.1:${(bila.address() as any).port}`; const RK = "relay-key-0123456789abcdef";
  const { startRelay } = await import("../scripts/bila-relay.mjs"); const relay = await startRelay({ key: RK, port: 0, upstream: { live: up, sandbox: up }, log: () => {} }); t.after(() => relay.close());
  const relayUrl = `http://127.0.0.1:${(relay.address() as any).port}`;
  delete process.env.MOMO_TEST_URL; process.env.BILA_RELAY_URL = relayUrl; process.env.BILA_RELAY_KEY = RK;
  t.after(() => { delete process.env.BILA_RELAY_URL; delete process.env.BILA_RELAY_KEY; });

  // The relay itself: only Bila's paths, only with its key.
  assert.equal(await (await fetch(`${relayUrl}/health`)).text(), "ok");
  assert.equal((await fetch(`${relayUrl}/live/api/v1/bila/accounts`, { headers: { "x-api-key": GOOD } })).status, 401, "no relay key, no call");
  assert.equal((await fetch(`${relayUrl}/live/etc/passwd`, { headers: { "x-relay-key": RK } })).status, 404, "nothing but Bila's own paths");
  assert.equal(await new Promise<number>((ok) => http.get(`${relayUrl}/live/api/v1/bila/../../admin`, { headers: { "x-relay-key": RK } }, (r) => { r.resume(); ok(r.statusCode!); })), 404, "no stepping out of them");
  assert.throws(() => startRelay({ key: "short" }), /at least 24/);

  const { db, s, eq, a } = await world("bilaone", "bilatwo"); const M = await import("../src/lib/momo"); const { POST } = await import("../src/app/momo/bila/route"); const { smsLeft } = await import("../src/lib/sms");
  const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
  const keys = { provider: "bila", set_apiKey: GOOD, set_walletId: WALLET, set_webhookSecret: SECRET };
  await assert.rejects(M.saveOwnerAccount(db, form({ ...keys, live: "on" })), /test key/, "a test key can't take real payments");
  await assert.rejects(M.saveOwnerAccount(db, form({ ...keys, set_apiKey: "sk_live_abcdefghijk" })), /live key/);
  await assert.rejects(M.saveOwnerAccount(db, form({ ...keys, set_walletId: "my wallet" })), /Wallet ID/);
  const own = await M.saveOwnerAccount(db, form(keys)); assert.ok(M.hasKeys(own)); assert.equal(M.accountCurrency(own), "ZMW");
  await M.testAccount(own);
  await assert.rejects(M.testAccount({ ...own, settings: { ...own.settings, walletId: "cmrurfctf0002qci31ixsb3xz" } }), /not one of the account's wallets/);
  await assert.rejects(M.testAccount({ ...own, settings: { ...own.settings, apiKey: BLOCKED } }), /IP allowlist/, "Bila's allowlist refusal is explained");
  await assert.rejects(M.testAccount({ ...own, settings: { ...own.settings, apiKey: "sk_test_wrong12345678" } }), /did not accept this API key/);
  process.env.BILA_RELAY_KEY = "not-the-relay-key-000000"; await assert.rejects(M.testAccount(own), /relay turned the call away/); process.env.BILA_RELAY_KEY = RK;

  // There is one box to fill, the number.
  { const acc = (provider: string) => ({ provider }) as any; const ids = (...p: string[]) => M.payThrough(p.map(acc)).map((x) => x.provider).join();
    // A failed payment says what to do next, even when the service gives no reason, as Bila does.
    assert.match(M.whyFailed("INSUFFICIENT_FUNDS"), /not enough money/); assert.match(M.whyFailed("Invalid PIN entered"), /PIN was wrong/); assert.match(M.whyFailed("Request timed out"), /in time/); assert.match(M.whyFailed(null), /gave no reason.*enough money/); assert.equal(M.whyFailed("Number is barred"), "Number is barred");
    assert.equal(ids("bila"), "bila"); assert.equal(ids("bila", "practice"), "practice"); assert.equal(ids(), ""); }

  // An SMS bundle bought from the owner: the request reaches the phone through the relay.
  const phone = M.payerPhone(own, "097 123 4567"); assert.equal(phone, "260971234567"); assert.throws(() => M.payerPhone(own, "0211 234 567"), /MTN, Airtel or Zamtel/);
  await assert.rejects(M.startRequest(own, { phone, amount: 0.5, currency: "ZMW", about: "SMS" }), /at least K1/);
  const ref = await M.startRequest(own, { phone, amount: 350, currency: "ZMW", about: "SMS bundle: 1000 messages" });
  assert.match(ref, /^[0-9a-f-]{36}$/); assert.deepEqual(sent.collect, { amount: 350, reference: ref, phone: "0971234567", operator: "airtel", country: "zm", walletId: WALLET, bearer: "customer", narration: "SMS bundle: 1000 messages" });
  const [m] = await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "purchase", item: "sms-1000", provider: "bila", phone, amount: 350, currency: "ZMW", outsideId: ref, token: M.newToken() }).returning();
  const before = await smsLeft(db, a.sid);

  // Bila's notice: unsigned, wrongly signed or old ones are turned away; a signed one only makes SchoolDesk ask Bila.
  const notice = (body: object, o: { secret?: string; ts?: number; sig?: string } = {}) => { const raw = JSON.stringify(body); const ts = o.ts ?? Math.floor(Date.now() / 1000);
    const sig = o.sig ?? `sha256=${createHmac("sha256", o.secret ?? SECRET).update(`${ts}.${raw}`).digest("hex")}`;
    return POST(new Request("https://x.test/momo/bila", { method: "POST", body: raw, headers: { "Content-Type": "application/json", "X-Bila-Event": "payment.completed", "X-Bila-Delivery": "d1", "X-Bila-Timestamp": String(ts), "X-Bila-Signature": sig } })); };
  const done = { id: "cmrv2k8qa0004qci3h7d1z9ne", transactionId: "t1", reference: ref, status: "COMPLETED", amount: 350 };
  assert.equal((await notice(done, { secret: "someone-elses-secret-123" })).status, 401);
  assert.equal((await notice(done, { ts: Math.floor(Date.now() / 1000) - 600 })).status, 401, "a notice older than five minutes");
  assert.equal((await notice(done, { sig: "" })).status, 401, "unsigned");
  assert.equal((await notice(done)).status, 200); assert.equal((await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, m.id)))[0].status, "waiting", "the notice alone proves nothing: Bila still says pending");
  paid.set(ref, 350); assert.equal((await notice(done)).status, 200);
  const after = (await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, m.id)))[0]; assert.equal(after.status, "paid"); assert.equal(after.receipt, "cmrv2k8qa0004qci3h7d1z9ne");
  assert.equal(await smsLeft(db, a.sid), before + 1000, "the bundle opens by itself");
  assert.equal((await notice(done)).status, 200, "the same notice again"); assert.equal(await smsLeft(db, a.sid), before + 1000, "and the bundle is still added once");
  assert.equal((await notice({ id: "x", amount: 5, status: "COMPLETED" })).status, 200, "payouts and other events are answered and left alone");

  // Bila says less was paid than asked: not recorded as paid.
  const ref2 = await M.startRequest(own, { phone: "260961234567", amount: 80, currency: "ZMW", about: "SMS bundle: 200 messages" }); assert.equal(sent.collect.operator, "mtn");
  paid.set(ref2, 8); const r2 = await M.checkRequest(own, ref2, { amount: 80, currency: "ZMW" }); assert.equal(r2.status, "failed"); assert.match(r2.message!, /Bila says ZMW 8 was paid, not ZMW 80/);
  assert.deepEqual(await M.checkRequest(own, "00000000-0000-0000-0000-000000000000"), { status: "waiting" }, "not at Bila yet");

  // Rent: paid rent extends the school's time.
  const [plan] = await db.select().from(s.plans).limit(1); const rentRef = await M.startRequest(own, { phone, amount: 250, currency: "ZMW", about: "Rent" });
  const [rent] = await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "rent", provider: "bila", phone, amount: 250, currency: "ZMW", planId: plan.id, cycle: "monthly", outsideId: rentRef, token: M.newToken() }).returning();
  paid.set(rentRef, 250); assert.equal((await M.refresh(db, rent, true)).status, "paid"); const [open] = await db.select().from(s.schools).where(eq(s.schools.id, a.sid)); assert.ok(open.paidUntil && open.paidUntil > new Date(), "time was added");

  // School fees: the school's business name alone opens nothing. The next test follows the fees.
  const name = (o: Record<string, string>) => M.saveSchoolAccount(db, a.sid, form(o)); const feesOn = async () => M.feeAccount(db, await M.momoAccount(db, a.sid));
  assert.equal(await feesOn(), null, "no name, no payment"); await assert.rejects(name({ businessName: "ab" }), /3 to 40/); await assert.rejects(name({ businessName: "<b>Bank</b>" }), /letters and numbers/);
  const mine = await name({ businessName: "  St. Mary's   School ", numbers: "0970000000" }); assert.equal(M.businessName(mine), "St. Mary's School"); assert.equal(mine.numbers, "0970000000"); assert.equal(mine.settings.apiKey, undefined, "the school holds no key");
  const via = await M.saveOwnerAccount(db, form({ ...keys, platforms: "on", number: "0977123456" })); assert.equal(await feesOn(), null, "the school has no balance of its own at Bila yet");
  process.env.DATABASE_URL = "postgres://online"; try { assert.equal(M.feesOpen(via), false, "a test key takes no fees online"); await assert.rejects(name({ businessName: "St. Mary's School", practice: "on" }), /only on your own computer/); await assert.rejects(M.savePractice(db, true), /only on your own computer/);
    assert.equal(M.rentAccounts([via], "ZMW").length, 0); assert.equal(M.rentAccounts([{ ...via, live: true }], "ZMW").length, 1); assert.equal(M.rentAccounts([{ ...via, live: true }], "USD").length, 0); } finally { process.env.DATABASE_URL = ""; }
  await name({ businessName: "" }); assert.equal((await M.momoAccount(db, a.sid))!.provider, "off"); await M.saveOwnerAccount(db, form(keys));
  assert.ok(upstreamHits > 5, "every call went through the relay");
});

test("Bila Platforms: each school has its own balance, parents pay into it once Bila says ready, and the platform's commission is kept as they pay", async (t) => {
  const http = await import("node:http"); const { createHmac } = await import("node:crypto"); const { and, isNull } = await import("drizzle-orm");
  const KEY = { test: "sk_test_good1234567890", live: "sk_live_good1234567890" }, WALLET = "cmrurfctf0002qci31ixsb3xg", SECRET = "whsec_0123456789abcdef0123";
  // A stand-in Bila with its own test and live side, answering with the words of Bila's documentation.
  const side = () => ({ open: false, merchants: new Map<string, any>(), pays: new Map<string, any>() }); const sides = { test: side(), live: side() }; const hits: string[] = []; const posted: any[] = [];
  let join = "https://www.usebila.com/join#now.Fl9MQI59", lose = 0, ignoreMerchant = false, made = 0;
  const bila = http.createServer((req, res) => { let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
    const u = new URL(req.url ?? "", "http://x"), path = u.pathname.replace("/api/v1/bila", ""); hits.push(`${req.method} ${path}`); const live = req.headers["x-api-key"] === KEY.live; const B = sides[live ? "live" : "test"];
    const send = (code: number, x: any) => { if (lose > 0 && req.method === "POST") { lose--; return req.socket.destroy(); } res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(x)); };
    const ok = (data: any, message = "ok", code = 200) => send(code, { status: true, message, data }), no = (statusCode: number, message: string) => send(statusCode, { status: false, statusCode, message });
    if (!Object.values(KEY).includes(String(req.headers["x-api-key"]))) return no(401, "Invalid API key");
    const body = raw ? JSON.parse(raw) : null; const view = (m: any) => ({ id: m.id, reference: m.reference, name: m.body.tradingName, status: m.status, commissionPercent: m.body.commissionPercent, needs: m.needs });
    if (path === "/merchants/test-setup") { if (live) return no(403, "You can only set yourself up in the sandbox. Bila does it for live accounts."); B.open = body.type === "platform"; return ok({}, "ok", 201); }
    if (path.startsWith("/merchants") && !B.open) return no(403, "Your account is not set up to work with other merchants.");
    if (path === "/merchants" && req.method === "GET") return ok({ merchants: [...B.merchants.values()].map(view) });
    if (path === "/merchants") { const old = [...B.merchants.values()].find((m) => m.reference === body.reference);
      if (old && JSON.stringify(old.body) !== JSON.stringify(body)) return no(409, "You have already used this reference for another merchant.");
      const m = old ?? { id: `cmya7cx9d000e729zdzr${String(++made).padStart(4, "0")}`, reference: body.reference, status: "invited", needs: ["terms", "id_check", "questions", "papers", "payout_account"], body }; B.merchants.set(m.id, m);
      return ok({ ...view(m), joinLink: "https://www.usebila.com/join#Fl9MQI59owg", linkExpiresAt: new Date().toISOString(), texted: false }, old ? "Repeated request. Merchant invited" : "Merchant invited", 201); }
    const one = /^\/merchants\/(\w+)(?:\/(visit|money))?$/.exec(path); if (one) { const m = B.merchants.get(one[1]); if (!m) return no(404, "Merchant not found");
      if (one[2] === "visit" && !m.needs.length) return no(409, "This merchant has nothing left to do."); if (one[2] === "money" && m.status !== "ready") return no(409, "This merchant is not ready yet. Send them to finish setting up.");
      if (one[2]) { posted.push({ page: one[2], ...body }); return ok({ joinLink: join, linkExpiresAt: new Date().toISOString() }); } return ok(view(m)); }
    if (path === "/collections/mobile-money") { const who = req.headers["bila-merchant"] as string | undefined; posted.push({ ...body, who }); const m = who && !ignoreMerchant ? B.merchants.get(who) : null;
      if (who && !ignoreMerchant) { if (!m) return no(404, "Merchant not found"); if (m.status !== "ready") return no(403, "This merchant is not ready yet."); if (m.full) return no(403, "This merchant has reached the limit for its first 30 days."); }
      const old = B.pays.get(body.reference); const fee = Math.round(body.amount) / 100, commission = m ? Math.round(body.amount * m.body.commissionPercent) / 100 : 0;
      const p = old ?? { id: `cmrv2k8qa0004qci3h7d${++made}`, status: "pending", fee, feeBearer: body.bearer, currency: "ZMW", ...body, ...(m && { splits: [{ merchant: m.id, amount: body.amount, fee, feeFromMerchant: 0, commission, net: body.amount - commission, status: "pending" }] }) }; B.pays.set(body.reference, p);
      return ok(p, old ? "Repeated request. Mobile money collection initiated successfully" : "Mobile money collection initiated successfully", 201); }
    const st = /^\/collections\/status\/(.+)$/.exec(path); if (st) { const p = B.pays.get(st[1]); return p ? ok(p) : no(404, "Collection not found"); }
    no(404, "no");
  }); });
  await new Promise<void>((ok) => bila.listen(0, "127.0.0.1", ok)); t.after(() => { bila.closeAllConnections(); bila.close(); }); const up = `http://127.0.0.1:${(bila.address() as any).port}`; const RK = "relay-key-0123456789abcdef";
  const { startRelay } = await import("../scripts/bila-relay.mjs"); const relay = await startRelay({ key: RK, port: 0, upstream: { live: up, sandbox: up }, log: () => {} }); t.after(() => { relay.closeAllConnections(); relay.close(); });
  const relayUrl = `http://127.0.0.1:${(relay.address() as any).port}`; delete process.env.MOMO_TEST_URL; process.env.BILA_RELAY_URL = relayUrl; process.env.BILA_RELAY_KEY = RK; t.after(() => { delete process.env.BILA_RELAY_URL; delete process.env.BILA_RELAY_KEY; });

  const { db, s, eq, a, b } = await world("platone", "plattwo"); const M = await import("../src/lib/momo"); const P = await import("../src/lib/merchants"); const K = await import("../src/lib/commission"); const { CHARGE_KEYS } = await import("../src/lib/charges"); const { POST } = await import("../src/app/momo/bila/route");
  const keys = (live = false) => ({ provider: "bila", set_apiKey: live ? KEY.live : KEY.test, set_walletId: WALLET, set_webhookSecret: SECRET, ...(live && { live: "on" }) }); const owner = (o: Record<string, string> = {}, live = false) => M.saveOwnerAccount(db, form({ ...keys(live), ...o })); t.after(() => owner());
  const agree = (o: Record<string, string>, types = CHARGE_KEYS) => { const f = form({ school: a.sid, model: "percent", percent: "2.5", currency: "ZMW", startsOn: "2026-01-01", ...o }); for (const x of types) f.append("types", x); return K.saveAgreement(db, f, "Owner"); };
  const row = async (sid = a.sid) => (await M.momoAccount(db, sid))!; const at = async (sid = a.sid) => M.merchantOf(await row(sid)); const open = async (sid = a.sid) => M.feeAccount(db, await row(sid));
  const told = async (kind: string, sid = a.sid) => (await db.select().from(s.alerts).where(and(eq(s.alerts.schoolId, sid), eq(s.alerts.kind, kind)))).length;
  const notice = (event: string, body: object, secret = SECRET) => { const raw = JSON.stringify(body), ts = String(Math.floor(Date.now() / 1000));
    return POST(new Request("https://x.test/momo/bila", { method: "POST", body: raw, headers: { "Content-Type": "application/json", "X-Bila-Event": event, "X-Bila-Delivery": "d1", "X-Bila-Timestamp": ts, "X-Bila-Signature": `sha256=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}` } })); };
  const papers = { type: "business", legalName: "Plat One School Limited", ownerPhone: "0971 234 567", tpin: "1002 345 678", companyNumber: "120180001234", line: "Plot 12, Chilimbulu Road", town: "Lusaka", province: "Lusaka" };
  const add = (o: Record<string, string> = {}, sid = a.sid) => P.addMerchant(db, sid, form({ ...papers, ...o }));

  // The percentage Bila can keep: one percentage of everything, at most 5%, and never more than the agreement asks.
  const rule = (o: object) => K.percentAtOnce({ model: "percent", percent: 2.5, fixed: 0, minimum: null, maximum: null, types: CHARGE_KEYS, ...o } as any);
  assert.deepEqual([rule({}), rule({ percent: 8 }), rule({ percent: 1.239 }), rule({ model: "both", fixed: 2 }), rule({ model: "fixed", percent: 0 }), rule({ maximum: 50 }), rule({ types: ["fees"] }), K.percentAtOnce(null)], [2.5, 5, 1.23, 2.5, 0, 0, 0, 0]);

  // Nothing before the owner opens it, before the business name, or with a detail missing.
  await owner(); await M.saveSchoolAccount(db, a.sid, form({ businessName: "Plat One School" })); await assert.rejects(add(), /isn't open yet/);
  await owner({ platforms: "on" }); await assert.rejects(add({}, b.sid), /Save your business name first/); await assert.rejects(add(), /Kwacha \(ZMW\) only/); await db.update(s.schools).set({ currency: "ZMW" });
  await agree({}); const quiet = hits.length;
  for (const [bad, why] of [[{ tpin: "12345" }, /10-digit/], [{ companyNumber: "" }, /PACRA number/], [{ ownerPhone: "0211 234 567" }, /MTN, Airtel or Zamtel/], [{ province: "Gauteng" }, /Choose the province/], [{ town: " " }, /Town is required/], [{ legalName: "" }, /Registered name is required/], [{ type: "individual", legalName: "" }, /owner's full name is required/]] as const) await assert.rejects(add(bad as any), why);
  assert.equal(hits.length, quiet, "Bila hears nothing until the details are right");

  // The school's balance is made once. In the test system Bila is told first that this is a platform.
  const first = await add(); assert.deepEqual(hits.slice(quiet), ["POST /merchants", "POST /merchants/test-setup", "POST /merchants"]); assert.deepEqual([first.status, first.percent, first.live, first.needs.length], ["invited", 2.5, false, 5]);
  assert.deepEqual(sides.test.merchants.get(first.id).body, { reference: `school-${a.sid}`, type: "business", name: "Plat One School Limited", tradingName: "Plat One School", phone: "0971234567", category: "education", description: "School fees and other school charges, paid by parents of Plat One School.", tpin: "1002345678", companyNumber: "120180001234", address: { line: "Plot 12, Chilimbulu Road", town: "Lusaka", province: "Lusaka" }, commissionPercent: 2.5 });
  assert.equal((await add()).id, first.id); assert.equal(sides.test.merchants.size, 1, "pressed twice, made once"); assert.equal(await open(), null, "not ready: parents can't pay yet");
  assert.doesNotMatch(JSON.stringify((await row()).settings), /joinLink|usebila/, "the link is never kept");

  // The pages at Bila: a fresh link each time, and only Bila's own address is trusted.
  assert.equal(await P.merchantPage(db, a.sid, "visit", "https://x.test/app/mobile-money"), join); assert.deepEqual(posted.at(-1), { page: "visit", returnUrl: "https://x.test/app/mobile-money" }); await P.merchantPage(db, a.sid, "visit", null); assert.deepEqual(posted.at(-1), { page: "visit" });
  for (const bad of ["https://usebila.com.evil.example/join", "https://notusebila.com/join", "http://www.usebila.com/join", "javascript:alert(1)", ""]) { const was = join; join = bad; await assert.rejects(P.merchantPage(db, a.sid, "visit", null), /no answer we could use/, bad); join = was; }
  await assert.rejects(P.merchantPage(db, a.sid, "money", null), /once the school is ready/); await assert.rejects(P.merchantPage(db, b.sid, "visit", null), /Set up where your fees are paid first/);

  // How far it is: Bila's notice only makes SchoolDesk ask, a stranger's is turned away, and each step is announced once.
  const X = sides.test.merchants.get(first.id); X.status = "needs_something"; X.needs = ["papers"]; assert.equal((await notice("merchant.ready", { id: first.id }, "someone-elses-secret")).status, 401); assert.equal((await at())!.status, "invited");
  assert.equal((await notice("merchant.ready", { id: first.id })).status, 200); assert.deepEqual([(await at())!.status, (await at())!.needs, await open()], ["needs_something", ["papers"], null], "the notice said ready, but Bila did not"); assert.equal(await told("feesNeeds"), 1);
  X.status = "ready"; X.needs = []; const before = hits.length; await P.refreshMerchant(db, a.sid); assert.equal(hits.length, before, "asked a moment ago: not again"); assert.equal(await open(), null);
  await Promise.all([notice("merchant.ready", { id: first.id }), P.refreshMerchant(db, a.sid, true)]); await notice("merchant.ready", { id: first.id }); assert.equal(await told("feesReady"), 1, "told once"); assert.equal(await told("feesReady", b.sid), 0);
  const via = (await open())!; assert.deepEqual([via.schoolId, via.settings.apiKey], [null, KEY.test], "through the owner's key"); assert.equal((await notice("merchant.ready", { id: "cmunknown000000000" })).status, 200);
  await assert.rejects(P.merchantPage(db, a.sid, "visit", null), /needs nothing more/); assert.equal(await P.merchantPage(db, a.sid, "money", null), join);

  // The relay passes the school's name on, and never sends a payment whose name it can't read.
  const n = hits.length; assert.equal((await fetch(`${relayUrl}/sandbox/api/v1/bila/collections/mobile-money`, { method: "POST", body: "{}", headers: { "x-relay-key": RK, "x-api-key": KEY.test, "Bila-Merchant": "a b" } })).status, 400); assert.equal(hits.length, n, "Bila never saw it");

  // Now real payments: the live side knows nothing of the test one, so the school is added there too.
  await owner({ platforms: "on" }, true); assert.equal(await open(), null, "ready on the test side only"); assert.equal(P.currentMerchant(await row(), await M.ownerBila(db)), null);
  await assert.rejects(add(), /Bila Platforms isn't switched on/); sides.live.open = true; const L = await add(); assert.equal(L.live, true); assert.notEqual(L.id, first.id); sides.live.merchants.get(L.id).status = "ready"; await P.refreshMerchant(db, a.sid, true); const pay = (await open())!; assert.equal(pay.live, true);
  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "Class", level: 1 }).returning(); const [kid] = await db.insert(s.students).values({ schoolId: a.sid, admissionNo: "P1", firstName: "Pay", lastName: "Er", classId: cls.id, status: "active", admittedOn: "2026-01-01" } as any).returning(); let nr = 0;
  const ask = async (amount: number) => { // what the pay button does
    const [inv] = await db.insert(s.invoices).values({ schoolId: a.sid, studentId: kid.id, number: `INV-P${++nr}`, title: "Term", issuedOn: "2026-06-01", dueOn: "2026-06-30", total: amount }).returning(); await db.insert(s.invoiceItems).values({ invoiceId: inv.id, label: "Fees", amount, category: "fees" });
    const reference = M.newReference(pay), merchant = (await at())!.id; const [m] = await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "fee", provider: "bila", phone: "260971234567", amount, currency: "ZMW", invoiceId: inv.id, token: M.newToken(), outsideId: reference, merchant }).returning();
    await M.startRequest(pay, { phone: m.phone, amount, currency: "ZMW", about: `Plat One School ${inv.number}`, merchant, reference }); return { m, inv, bila: sides.live.pays.get(reference) };
  };
  const now = async (x: { m: { id: string } }) => (await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, x.m.id)))[0]; const com = async (paymentId: string | null) => (await db.select().from(s.platformCommissions).where(eq(s.platformCommissions.paymentId, paymentId!)))[0];

  // A fee: into the school's balance, with the commission kept and nothing left to bill. The answer to the request was lost once: it is sent again, and the parent is asked once.
  lose = 1; const one = await ask(600); const sent = posted.filter((x) => x.reference === one.m.outsideId); assert.equal(sent.length, 2); assert.deepEqual(sent[0], sent[1]); assert.deepEqual([sent[0].who, sent[0].amount, sent[0].bearer, sent[0].narration], [L.id, 600, "customer", "Plat One School INV-P1"]); assert.equal(sides.live.pays.size, 1, "one payment at Bila");
  await notice("payment.completed", { reference: one.m.outsideId }); assert.equal((await now(one)).status, "waiting", "Bila still says pending"); one.bila.status = "successful"; await notice("payment.completed", { reference: one.m.outsideId }); await notice("payment.completed", { reference: one.m.outsideId });
  const got = await now(one); assert.deepEqual([got.status, got.merchant, got.fee, got.taken, got.message], ["paid", L.id, 6, 15, null], "1% paid by the parent on top, 2.5% kept for the platform"); assert.equal((await db.select().from(s.payments).where(eq(s.payments.invoiceId, one.inv.id))).length, 1, "one receipt");
  const c = await com(got.paymentId); assert.deepEqual([c.commission, c.collected, c.status, c.test], [15, 15, "settled", false]);

  // Bila keeps less than the agreement asks, because the percentage there wasn't changed with it: only the rest is owed.
  const atL = sides.live.merchants.get(L.id).body; atL.commissionPercent = 2; const two = await ask(400); atL.commissionPercent = 2.5; two.bila.status = "successful"; await M.refresh(db, two.m, true); const c2 = await com((await now(two)).paymentId); assert.deepEqual([c2.commission, c2.collected, c2.status], [10, 8, "owed"]);

  // The network says no, then that it was paid after all. Only Bila's own word counts, and it is recorded once.
  const three = await ask(100); three.bila.status = "failed"; await notice("payment.failed", { reference: three.m.outsideId }); assert.equal((await now(three)).status, "failed"); await notice("payment.completed", { reference: three.m.outsideId }); assert.equal((await now(three)).status, "failed", "Bila still says failed");
  three.bila.status = "successful"; await Promise.all([1, 2, 3].map(() => notice("payment.completed", { reference: three.m.outsideId }))); assert.equal((await now(three)).status, "paid"); assert.equal((await db.select().from(s.payments).where(eq(s.payments.invoiceId, three.inv.id))).length, 1);

  // If Bila ever puts a fee in the owner's own wallet, the parent's receipt stands, and both the school and the owner are told where the money is.
  const [boss] = await db.insert(s.users).values({ schoolId: null, login: "boss@platform.test", name: "Boss", role: "owner", passwordHash: "x" }).returning(); t.after(() => db.delete(s.users).where(eq(s.users.id, boss.id)));
  ignoreMerchant = true; const lost = await ask(250); ignoreMerchant = false; lost.bila.status = "successful"; await M.refresh(db, lost.m, true); const L4 = await now(lost); assert.deepEqual([L4.status, L4.merchant, L4.taken], ["paid", null, 0]); assert.ok(L4.message!.startsWith(M.ASTRAY)); assert.ok(L4.paymentId);
  const bell = await db.select().from(s.alerts).where(eq(s.alerts.userId, boss.id)); assert.equal(bell.filter((x) => x.title.includes(M.ASTRAY)).length, 1); assert.deepEqual([(await com(L4.paymentId)).collected, (await com(L4.paymentId)).status], [0, "owed"]);
  const list = (await M.feeSchools(db)).find((x) => x.id === a.sid)!; assert.deepEqual([list.shown, list.got, list.held, list.taken, list.merchant!.status], ["Plat One School", 1350, 250, 25.5, "ready"], "15, 8 and 2.50 kept; 250 still to be paid on");

  // Bila's refusals, in words a parent or school can act on.
  sides.live.merchants.get(L.id).full = true; await assert.rejects(ask(50), /limit for new schools/); sides.live.merchants.get(L.id).full = false;
  const stop = sides.live.merchants.get(L.id); stop.status = "paused"; await assert.rejects(ask(50), /isn't taking payments for this school/); await P.refreshMerchant(db, a.sid, true); assert.equal(await open(), null); assert.equal(await told("feesStopped"), 1);
  stop.status = "ready"; await P.refreshMerchant(db, a.sid, true); assert.ok(await open());

  // Taking the name away closes fees and keeps the balance: with the name back, the same one is used.
  await M.saveSchoolAccount(db, a.sid, form({ businessName: "" })); assert.equal(await open(), null); assert.equal((await at())!.id, L.id); await M.saveSchoolAccount(db, a.sid, form({ businessName: "Plat One Academy" })); assert.ok(await open()); assert.equal((await at())!.id, L.id);

  // Another school: Bila made its balance but the answer was lost, and the school corrected its street before trying again. The same balance is found, not a second one.
  await M.saveSchoolAccount(db, b.sid, form({ businessName: "Plat Two" })); const person = { type: "individual", legalName: "Chileshe Mwansa", tpin: "", companyNumber: "" }; lose = 1; await assert.rejects(add({ ...person, line: "Plot 1" }, b.sid)); assert.equal(await at(b.sid), null);
  const B1 = await add({ ...person, line: "Plot 11" }, b.sid); const atBila = [...sides.live.merchants.values()].filter((m) => m.reference.includes(b.sid)); assert.equal(atBila.length, 1); assert.equal(B1.id, atBila[0].id); assert.equal("tpin" in atBila[0].body, false, "no tax number is asked of a person"); assert.equal((await at())!.id, L.id, "the first school is untouched");
  // It says no on Bila's page, so a new try is a new one there. When Bila no longer knows it, it can also start again.
  atBila[0].status = "declined"; await P.refreshMerchant(db, b.sid, true); const B2 = await add({ ...person, line: "Plot 11" }, b.sid); assert.notEqual(B2.id, B1.id); assert.equal(B2.ref, `school-${b.sid}-2`);
  sides.live.merchants.delete(B2.id); await P.refreshMerchant(db, b.sid, true); assert.equal((await at(b.sid))!.status, "gone"); assert.equal(P.currentMerchant(await row(b.sid), await M.ownerBila(db)), null); assert.notEqual((await add(person, b.sid)).id, B2.id);
  // Bila can't be reached: what was known stays.
  const keep = process.env.BILA_RELAY_KEY; process.env.BILA_RELAY_KEY = "not-the-relay-key-000000"; await P.refreshMerchant(db, a.sid, true); assert.ok(await open()); process.env.BILA_RELAY_KEY = keep;
  // The owner closes fees: parents can't start a payment, and the school's page at Bila still opens.
  await owner({}, true); assert.equal(await open(), null); assert.equal(await P.merchantPage(db, a.sid, "money", null), join); void isNull;
});

/* ----------------------------------------------------------------- notifications */
test("homework, exams, classes and leave notify the right people, and only them", async () => {
  const { db, s, eq, a, b } = await world("nu", "xi"); const { saveRecord } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources"); const A = await import("../src/lib/alerts");
  const login = async (sid: string, name: string, role: string) => (await db.insert(s.users).values({ schoolId: sid, login: `${name}@${sid}.test`, name, role, passwordHash: "x" }).returning())[0];
  const [kid, mum, other, tess, stranger] = [await login(a.sid, "kid", "student"), await login(a.sid, "mum", "parent"), await login(a.sid, "other", "student"), await login(a.sid, "tess", "teacher"), await login(b.sid, "far", "student")];
  const [mine, far] = await db.insert(s.classes).values([{ schoolId: a.sid, name: "Mine", level: 1 }, { schoolId: a.sid, name: "Far", level: 2 }]).returning(); const [maths] = await db.insert(s.subjects).values({ schoolId: a.sid, name: "Maths" }).returning();
  const [par] = await db.insert(s.parents).values({ schoolId: a.sid, userId: mum.id, name: "Mum" }).returning();
  await db.insert(s.students).values([{ schoolId: a.sid, admissionNo: "1", firstName: "Kid", lastName: "K", classId: mine.id, userId: kid.id, parentId: par.id, admittedOn: "2026-01-01" }, { schoolId: a.sid, admissionNo: "2", firstName: "Oth", lastName: "E", classId: far.id, userId: other.id, admittedOn: "2026-01-01" }] as any);
  const [dep] = await db.select().from(s.positions).where(eq(s.positions.schoolId, a.sid)); const [st] = await db.insert(s.staff).values({ schoolId: a.sid, staffNo: "T9", userId: tess.id, firstName: "Tess", lastName: "T", role: "teacher", departmentId: dep.departmentId, positionId: dep.id }).returning();
  const got = async (u: { id: string }) => (await db.select().from(s.alerts).where(eq(s.alerts.userId, u.id))).map((x) => x.kind).sort().join();

  const hw = await saveRecord(a, R.homework, null, form({ classId: mine.id, subjectId: maths.id, title: "Page 4", dueOn: "2026-07-01", maxMarks: "20" }));
  assert.equal(await got(kid), "homework"); assert.equal(await got(mum), "homework"); assert.equal(await got(other), "", "another class isn't disturbed");
  await saveRecord(a, R.homework, hw.id, form({ classId: mine.id, subjectId: maths.id, title: "Page 5", dueOn: "2026-07-01", maxMarks: "20" })); assert.equal(await got(kid), "homework", "a correction doesn't ring again");
  const exam = (published: boolean) => form({ classId: mine.id, subjectId: maths.id, title: "Quiz", minutes: "30", opensOn: "2026-07-01", closesOn: "2026-07-02", ...(published && { published: "on" }) });
  const q = await saveRecord(a, R["online-exams"], null, exam(false)); assert.equal(await got(kid), "homework", "a hidden exam stays quiet"); await saveRecord(a, R["online-exams"], q.id, exam(true)); assert.equal(await got(kid), "exam,homework");
  await saveRecord(a, R["class-subjects"], null, form({ classId: mine.id, subjectId: maths.id, staffId: st.id })); assert.equal(await got(tess), "class");
  const asTess: any = { ...a, user: tess, role: "teacher", staffId: st.id, departmentId: dep.departmentId, headOf: [] };
  const leave = await saveRecord(asTess, R.leave, null, form({ kind: Object.keys(R.leave.fields.find((x) => x.name === "kind")!.options as any)[0], fromDay: "2026-07-03", toDay: "2026-07-04" })); assert.equal(await got(a.user), "leave");
  assert.equal(await got(tess), "class", "the person asking isn't rung"); assert.ok(leave.id); assert.equal(await got(stranger), "");

  const seen = await A.unseen(db, kid.id, "fr"); assert.equal(seen.n, 2); assert.ok(seen.items.some((i) => i.kind === "Nouveau devoir" && i.title.startsWith("Maths: Page 4. Due date: ") && i.href === `/app/homework/${hw.id}`));
  await A.markSeen(db, mum.id, { ids: seen.items.map((i) => i.id) }); assert.equal((await A.unseen(db, kid.id, "en")).n, 2, "nobody can clear someone else's");
  await A.markSeen(db, kid.id, { href: `/app/homework/${hw.id}` }); assert.equal((await A.unseen(db, kid.id, "en")).n, 1); await A.markSeen(db, kid.id, {}); assert.equal((await A.unseen(db, kid.id, "en")).n, 1); await A.markSeen(db, kid.id, { all: true }); assert.equal((await A.unseen(db, kid.id, "en")).n, 0);
});
test("notifications go only to real browser services, and stop at sign-out", async () => {
  const { db, s, eq, a } = await world("omicron", "pi"); const A = await import("../src/lib/alerts");
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) assert.ok(A.pushHostOk(ok), ok);
  for (const no of ["http://fcm.googleapis.com/x", "https://evil.test/x", "https://fcm.googleapis.com.evil.test/x", "https://localhost/x", "https://fcm.googleapis.com:8080/x", "x"]) assert.ok(!A.pushHostOk(no), no);
  const k = await A.pushKeys(db); assert.equal((await A.pushKeys(db)).publicKey, k.publicKey, "the keys are made once");
  await db.insert(s.userSessions).values({ id: "sess-1", userId: a.user.id, expiresAt: new Date(Date.now() + 1e6) });
  await A.savePush(db, { userId: a.user.id, sessionId: "sess-1", lang: "en" }, { endpoint: "https://fcm.googleapis.com/1", p256dh: "p", auth: "a" }); await A.savePush(db, { userId: a.user.id, sessionId: "sess-1", lang: "fr" }, { endpoint: "https://fcm.googleapis.com/1", p256dh: "p", auth: "a" });
  const subs = () => db.select().from(s.pushSubscriptions).where(eq(s.pushSubscriptions.userId, a.user.id)); assert.equal((await subs()).length, 1);
  await db.delete(s.userSessions).where(eq(s.userSessions.id, "sess-1")); assert.equal((await subs()).length, 0);
});

test("a school's website keeps only what is safe and its own", async () => {
  const { siteOf, sitePhotos, keepPhotos, marked, roundish, whatsappLink, IDEAS } = await import("../src/lib/site"); const id = "0b7d4e00-1111-4222-8333-444455556666";
  const empty = siteOf(null); assert.equal(empty.color, "navy"); assert.equal(empty.showStudents, false, "nothing is counted before the school agrees"); assert.deepEqual(sitePhotos(empty), []);
  const x = siteOf({ color: "pink", headline: "A".repeat(500), hero: id, campus: "../../secret", facilities: [{ title: "Library", icon: "nonsense", text: 5, photo: id }, { title: "" }, "x"], strengths: Array(9).fill({ title: "Good" }), facebook: "javascript:alert(1)", instagram: "@my.school", youtube: "https://evil.test/x", tiktok: "https://www.tiktok.com/@school", founded: "1999", awards: -4, passRate: 101 });
  assert.equal(x.color, "navy"); assert.equal(x.headline.length, 110); assert.equal(x.campus, null); assert.deepEqual(x.facilities, [{ icon: "classroom", title: "Library", text: "", photo: id }]); assert.equal(x.strengths.length, 4);
  assert.equal(x.facebook, ""); assert.equal(x.instagram, "https://www.instagram.com/my.school"); assert.equal(x.youtube, ""); assert.equal(x.tiktok, "https://www.tiktok.com/@school"); assert.equal(x.founded, 1999); assert.equal(x.awards, null); assert.equal(x.passRate, null);
  const none = keepPhotos(x, new Set()); assert.equal(none.hero, null); assert.equal(none.facilities[0].photo, null);
  assert.deepEqual(marked("We grow Leaders here", "leaders"), ["We grow ", "Leaders", " here"]); assert.deepEqual(marked("Hello", "zzz"), ["Hello", "", ""]);
  assert.equal(roundish(72), "70+"); assert.equal(roundish(7), "7"); assert.equal(roundish(1543), "1,500+");
  assert.equal(whatsappLink("0973 914 432", "Zambia"), "https://wa.me/260973914432"); assert.equal(whatsappLink("+254 700 000 000", null), "https://wa.me/254700000000"); assert.equal(whatsappLink("12", null), null);
  for (const l of [IDEAS.facilities, IDEAS.programmes]) for (const d of l) assert.ok(siteOf({ facilities: [{ ...d, photo: null }] }).facilities[0].text === d.text);
});

test("premium designs: what a school may change is kept safe, and prices have a sensible start", async () => {
  const { certOptions, designPrices, ownColor, isPremium, PREMIUM } = await import("../src/lib/papers"); const id = "0b7d4e00-1111-4222-8333-444455556666";
  assert.deepEqual(certOptions({ main: "#7A1F3D", metal: "silver", head: "old", name: "nonsense", sign1: id, stamp: "../x", back: 5, top: 99, mark: "yes", number: true }), { main: "#7a1f3d", metal: "silver", head: "old", sign1: id, number: true });
  const { markOnly, reportStyle } = await import("../src/lib/papers"); assert.deepEqual(markOnly(certOptions({ mark: true, markLook: "strong", markSize: "huge", metal: "silver" })), { mark: true, markLook: "strong" }, "free designs keep only the watermark"); assert.deepEqual(markOnly({ markLook: "faint" }), {}); assert.equal(reportStyle({ markSize: "x" }).markSize, "medium"); assert.equal(reportStyle({}).parts.watermark, false);
  assert.equal(ownColor("#ffffff").main !== "#ffffff", true, "a pale colour is darkened so words stay readable"); assert.equal(ownColor("#17386b").main, "#17386b");
  const p = designPrices(null, "ZMW"); assert.equal(p.prices.prestige, 50); assert.equal(p.prices.own, 100); assert.equal(p.pack, 400); assert.equal(designPrices({ prices: { prestige: 75 }, pack: -1 }, "ZMW").prices.prestige, 75); assert.equal(designPrices({ pack: -1 }, "ZMW").pack, 400);
  assert.ok(isPremium("heritage") && !isPremium("classic") && Object.keys(PREMIUM).length === 43);
});

test("the gallery: every design has its drawing, its words in each language, and prints light", async () => {
  const { GALLERY, GALLERY_GROUPS } = await import("../src/lib/gallery"); const { PAPER_COLORS, METALS, PREMIUM, designPrices } = await import("../src/lib/papers"); const { GALLERY_ONE } = await import("../src/components/certificate-gallery"); const { GALLERY_TWO } = await import("../src/components/certificate-gallery-more");
  const { renderToStaticMarkup } = await import("react-dom/server"); const { createElement } = await import("react"); const { fr } = await import("../src/lib/lang/fr"); const { sw } = await import("../src/lib/lang/sw"); const art = { ...GALLERY_ONE, ...GALLERY_TWO };
  assert.equal(Object.keys(GALLERY).length, 30); assert.deepEqual(Object.keys(art).sort(), Object.keys(GALLERY).sort()); const price = designPrices(null, "ZMW");
  for (const [k, d] of Object.entries(GALLERY)) {
    assert.ok(PAPER_COLORS[d.color] && GALLERY_GROUPS[d.group] && (!d.metal || METALS[d.metal]), k); assert.equal(PREMIUM[k].label, d.label); assert.equal(price.prices[k], 50);
    for (const x of [d.label, d.about, GALLERY_GROUPS[d.group]]) for (const l of [fr, sw] as Record<string, string>[]) assert.ok(l[x], `${k}: "${x}" is not translated`);
    const svg = renderToStaticMarkup(createElement("svg", null, art[k]("url(#g)", "g"))); assert.ok(!/<(pattern|filter|mask|image)\b/.test(svg), `${k} would print as a huge picture`); assert.ok(!/NaN|undefined/.test(svg), `${k} has a broken number`); assert.ok(svg.length < 400_000, `${k} is ${svg.length} letters long`);
  }
});

test("the date stamp is free for three months, then each payment adds three more", async () => {
  const { stampTime, stampOf } = await import("../src/lib/stamp");
  assert.equal(stampTime(null, [], "2027-01-01").active, true, "not saved yet: nothing has started");
  assert.deepEqual(stampTime("2026-12-16", [], "2027-03-15"), { state: "free", until: "2027-03-16", active: true }); assert.equal(stampTime("2026-12-16", [], "2027-03-16").state, "ended");
  assert.deepEqual(stampTime("2026-12-16", ["2027-03-01"], "2027-05-01"), { state: "paid", until: "2027-06-16", active: true }, "paying early never loses days");
  assert.equal(stampTime("2026-12-16", ["2027-08-01"], "2027-09-01").until, "2027-11-01", "after a gap, three months start from the payment");
  assert.equal(stampOf({}, { name: "X", address: null, city: null, country: null, phone: null }).since, null); assert.equal(stampOf({ top: "X" }, { name: "X", address: null, city: null, country: null, phone: null }).since, "2026-12-16");
  const { placeOf, PLACE_START, certPaper } = await import("../src/lib/stamp");
  assert.deepEqual(placeOf(undefined), PLACE_START, "a new stamp sits where it always did");
  const p = placeOf({ receipts: { x: 150, y: -4, size: 2, turn: 90 }, reports: { x: "10", y: 33.33 } });
  assert.deepEqual(p.receipts, { x: 98, y: 2, size: 6, turn: 45 }, "kept on the paper"); assert.deepEqual(p.reports, { ...PLACE_START.reports, y: 33.3 }); assert.equal(certPaper("letter"), "letters"); assert.equal(certPaper("royal"), "certificates");
});

test("SMS are counted as the networks count them, and numbers are written the international way", async () => {
  const { smsParts, smsNumber, fillSms, smsPrices } = await import("../src/lib/sms-count");
  assert.equal(smsParts("a".repeat(160)), 1); assert.equal(smsParts("a".repeat(161)), 2); assert.equal(smsParts("a".repeat(306)), 2); assert.equal(smsParts("[]".repeat(40)), 1); assert.equal(smsParts("[]".repeat(80)), 3, "brackets count double"); assert.equal(smsParts("ü".repeat(160)), 1, "ü is in the plain set");
  assert.equal(smsParts("é✓".repeat(35)), 1); assert.equal(smsParts("✓".repeat(71)), 2);
  assert.equal(smsNumber("0971 234 567"), "+260971234567"); assert.equal(smsNumber("+254 712 345678", "Zambia"), "+254712345678"); assert.equal(smsNumber("0712345678", "Kenya"), "+254712345678"); assert.equal(smsNumber("12345"), null); assert.equal(smsNumber(null), null);
  assert.equal(fillSms("Hi {parent}, {child} {nope}", { parent: "Mary", child: "Chanda" }), "Hi Mary, Chanda {nope}"); assert.equal(smsPrices(undefined, "ZMW")[1000], 300);
});

/* ------------------------------------------------------------- emails to parents */
test("parents are emailed about their own children, once, and can stop it", async (t) => {
  const { db, s, eq, a, b } = await world("rho", "sigma"); const { saveRecord } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources"); const M = await import("../src/lib/mail");
  const { mailServer, readMail } = await import("./mail-stub.mjs" as string); const got: any[] = []; const server = mailServer(got); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); t.after(() => server.close()); const port = String(server.address().port);
  const set = (o: Record<string, string>) => M.saveMailSettings(db, form({ service: "other", fromEmail: "school@mail.test", host: "127.0.0.1", port, password: "right", ...o }), "https://school.test");
  const [cls, far] = await db.insert(s.classes).values([{ schoolId: a.sid, name: "One", level: 1 }, { schoolId: a.sid, name: "Far", level: 2 }]).returning(); const [maths] = await db.insert(s.subjects).values({ schoolId: a.sid, name: "Maths" }).returning();
  const [mumUser] = await db.insert(s.users).values({ schoolId: a.sid, login: "mum@rho.test", name: "Mum", role: "parent", passwordHash: "x" }).returning();
  const [mum, dad, none, gone] = await db.insert(s.parents).values([{ schoolId: a.sid, name: "Mum <b>", email: "mum@rho.test", userId: mumUser.id }, { schoolId: a.sid, name: "Dad", email: "dad@rho.test" }, { schoolId: a.sid, name: "No Email", phone: "1" }, { schoolId: a.sid, name: "Gone", email: "gone@rho.test" }]).returning();
  const kid = (n: number, name: string, classId: string, parentId: string) => ({ schoolId: a.sid, admissionNo: `${n}`, firstName: name, lastName: "X", classId, parentId, admittedOn: "2026-01-01" });
  const [ann] = await db.insert(s.students).values([kid(1, "Ann", cls.id, mum.id), kid(2, "Ben", cls.id, mum.id), kid(3, "Cat", cls.id, dad.id), kid(4, "Dan", far.id, none.id), kid(5, "Eve", far.id, gone.id)] as any).returning();
  const homework = (title: string, classId = cls.id) => saveRecord(a, R.homework, null, form({ classId, subjectId: maths.id, title, dueOn: "2026-07-01", maxMarks: "20" })); const waiting = async () => (await db.select().from(s.emails).where(eq(s.emails.status, "queued"))).length;

  await homework("Before set-up"); assert.equal(await waiting(), 0, "nothing is kept while email is off");
  await assert.rejects(set({ password: "wrong" }), /did not accept the user name and password/); assert.equal(await M.mailSettings(db), null, "a wrong password isn't saved"); await set({}); assert.equal(got.length, 1, "the test email arrived"); got.length = 0;
  await assert.rejects(set({ password: "", host: "localhost" }), /Enter the password/, "the saved password isn't given to another server");

  const hw = await homework("Page 4"); assert.equal(await waiting(), 2); await M.sendQueue(db); const mails: any[] = got.map(readMail); assert.deepEqual(mails.map((m) => m.to[0]).sort(), ["dad@rho.test", "mum@rho.test"]);
  const toMum = mails.find((m) => m.to[0] === "mum@rho.test")!; const toDad = mails.find((m) => m.to[0] === "dad@rho.test")!;
  assert.equal(toMum.subject, "New homework: Ann, Ben", "two children in one class are one email"); assert.match(toMum.text, /Maths: Page 4/); assert.ok(toMum.text.includes(`https://school.test/app/homework/${hw.id}`)); assert.match(toMum.from, /rho/); assert.ok(!toMum.html.includes("<b>"), "names can't add web code");
  assert.ok(!toDad.text.includes("/app/homework"), "no link without a login"); assert.match(toDad.text, /Ask the school for a login/); await M.sendQueue(db); assert.equal(got.length, 2, "nothing is sent twice"); got.length = 0;

  // Health stays private, several things become one email, and a fixed record stays quiet
  const ill = await saveRecord(a, R.health, null, form({ studentId: ann.id, day: "2026-06-01", complaint: "Secret illness" })); await saveRecord(a, R.behaviour, null, form({ studentId: ann.id, kind: "praise", title: "Helped a friend", day: "2026-06-01" })); await saveRecord(a, R.health, ill.id, form({ studentId: ann.id, day: "2026-06-01", complaint: "Other" }));
  await M.sendQueue(db); assert.equal(got.length, 1); const two = readMail(got[0]); assert.equal(two.subject, "News about Ann (2)"); assert.match(two.text, /Helped a friend/); assert.ok(!/Secret illness/.test(got[0].raw + two.text + two.html)); got.length = 0;

  await homework("For Far", far.id); assert.equal(await waiting(), 1, "a parent without an address is skipped"); await M.sendQueue(db); const [lost] = await db.select().from(s.emails).where(eq(s.emails.parentId, gone.id)); assert.equal(lost.status, "failed", "a dead address isn't tried for ever"); assert.equal(got.length, 0);
  await db.update(s.parents).set({ emailOff: true }).where(eq(s.parents.id, mum.id)); await homework("After stopping"); await M.sendQueue(db); assert.deepEqual(got.map((m) => m.to[0]), ["dad@rho.test"]); got.length = 0;
  await saveRecord(a, R.parents, mum.id, form({ name: "Mum", relation: "mother", email: "new@rho.test" })); assert.equal((await db.select().from(s.parents).where(eq(s.parents.id, mum.id)))[0].emailOff, false, "a new address starts with emails on");
  await db.update(s.schools).set({ emailParents: false }).where(eq(s.schools.id, a.sid)); await homework("School switched off"); assert.equal(await waiting(), 0); assert.equal((await db.select().from(s.emails).where(eq(s.emails.schoolId, b.sid))).length, 0);
});

test("a design, the date stamp or SMS paid by phone or card open by themselves, once", async () => {
  const { db, s, eq, a } = await world("omicron", "pi"); const M = await import("../src/lib/momo"); const { smsLeft } = await import("../src/lib/sms");
  const buy = async (item: string, provider = "practice") => (await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "purchase", item, provider, phone: "260971234567", amount: 300, currency: "ZMW", token: M.newToken() }).returning())[0];
  assert.equal(await smsLeft(db, a.sid), 0); const m = await buy("sms-1000");
  await M.settle(db, m.id, { paid: true, receipt: "MP1" }); await M.settle(db, m.id, { paid: true, receipt: "MP1" }); // a second report of the same payment
  const rows = await db.select().from(s.designPurchases).where(eq(s.designPurchases.schoolId, a.sid));
  assert.equal(rows.length, 1); assert.equal(rows[0].status, "approved", "nobody has to confirm it"); assert.equal(rows[0].item, "sms-1000"); assert.ok(rows[0].decidedAt);
  assert.equal(await smsLeft(db, a.sid), 1000); assert.equal((await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, m.id)))[0].purchaseId, rows[0].id);
  const no = await buy("stamp"); await M.settle(db, no.id, { paid: false, message: "Declined" });
  assert.equal((await db.select().from(s.designPurchases).where(eq(s.designPurchases.schoolId, a.sid))).length, 1, "a refused payment opens nothing");
  const card = await buy("prestige", "stripe"); await M.settle(db, card.id, { paid: true }); const [r] = await db.select().from(s.designPurchases).where(eq(s.designPurchases.item, "prestige"));
  assert.equal(r.method, "card"); assert.equal(M.purchasePage("sms-200"), "/app/sms"); assert.equal(M.purchasePage("stamp"), "/app/date-stamp"); assert.equal(M.purchasePage("prestige"), "/app/certificates");
  assert.equal(M.toOwner("purchase"), true); assert.equal(M.toOwner("rent"), true); assert.equal(M.toOwner("fee"), false);
});

test("a login sent by SMS reaches the phone, and the list of sent messages hides the password", async (t) => {
  const http = await import("node:http"); const got: any[] = [];
  const server = http.createServer((req, res) => { let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => { got.push({ auth: req.headers.authorization, ...JSON.parse(raw) }); res.writeHead(201, { "Content-Type": "application/json" }); res.end(JSON.stringify({ id: `msg_${got.length}`, status: "queued", channel: "sms" })); }); });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); t.after(() => { server.close(); delete process.env.ZAMBOX_API_KEY; delete process.env.SMS_TEST_URL; delete process.env.ZAMBOX_SENDER; });
  process.env.SMS_TEST_URL = `http://127.0.0.1:${(server.address() as any).port}`; process.env.ZAMBOX_API_KEY = "omk_test_abc"; process.env.ZAMBOX_SENDER = "SCHOOLDESK";
  const { db, s, eq, a } = await world("tau", "upsilon"); const { sendSms } = await import("../src/lib/sms");
  await db.insert(s.designPurchases).values({ schoolId: a.sid, item: "sms-200", amount: 70, currency: "ZMW", method: "mobile", reference: "x", status: "approved", decidedAt: new Date() });
  const n = await sendSms(db, { id: a.sid, country: "Zambia" }, [{ to: "0971 234 567", kind: "login", body: "Login: kid@a Password: Secret-123", shown: "Login: kid@a Password: ******" }], "Admin");
  assert.equal(n, 1); assert.equal(got.length, 1); assert.equal(got[0].body, "Login: kid@a Password: Secret-123", "the phone gets the real password");
  assert.equal(got[0].to, "+260971234567"); assert.equal(got[0].senderId, "SCHOOLDESK"); assert.equal(got[0].auth, "Bearer omk_test_abc");
  const [row] = await db.select().from(s.smsMessages).where(eq(s.smsMessages.schoolId, a.sid));
  assert.equal(row.body, "Login: kid@a Password: ******"); assert.ok(!JSON.stringify(row).includes("Secret-123"), "the password is kept nowhere"); assert.equal(row.status, "sent"); assert.equal(row.outsideId, "msg_1");
});

test("the owner texts schools from the owner's own wallet, and it never uses up a school's SMS", async (t) => {
  const http = await import("node:http"); const got: any[] = [];
  const server = http.createServer((req, res) => { let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => { got.push(JSON.parse(raw)); res.writeHead(201, { "Content-Type": "application/json" }); res.end(JSON.stringify({ id: `own_${got.length}` })); }); });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); t.after(() => { server.close(); delete process.env.ZAMBOX_API_KEY; delete process.env.SMS_TEST_URL; });
  process.env.SMS_TEST_URL = `http://127.0.0.1:${(server.address() as any).port}`; process.env.ZAMBOX_API_KEY = "omk_test_owner";
  const { db, s, eq, a, b } = await world("phi", "chi"); const { sendOwnerSms, pickSchools, smsLeft } = await import("../src/lib/sms"); const { fillSms } = await import("../src/lib/sms-count");
  await db.update(s.schools).set({ phone: "0971 111 222", country: "Zambia" }).where(eq(s.schools.id, a.sid)); await db.update(s.schools).set({ phone: null }).where(eq(s.schools.id, b.sid));
  const day = 86_400_000, now = new Date(); const rows = [{ id: "t", trialEndsAt: new Date(+now + day), paidUntil: null, suspendedAt: null }, { id: "p", trialEndsAt: new Date(+now - 9 * day), paidUntil: new Date(+now + 9 * day), suspendedAt: null }, { id: "x", trialEndsAt: new Date(+now + day), paidUntil: null, suspendedAt: new Date() }];
  assert.deepEqual(pickSchools(rows, "all", 7, now).map((r) => r.id), ["t", "p"], "a suspended school is left out"); assert.deepEqual(pickSchools(rows, "trial", 7, now).map((r) => r.id), ["t"]); assert.deepEqual(pickSchools(rows, "paying", 7, now).map((r) => r.id), ["p"]); assert.deepEqual(pickSchools(rows, "school:x", 7, now).map((r) => r.id), ["x"], "one school chosen by name is reached");
  const schools = await db.select().from(s.schools).where(eq(s.schools.id, a.sid)).then(async (r) => [...r, ...(await db.select().from(s.schools).where(eq(s.schools.id, b.sid)))]);
  const r = await sendOwnerSms(db, schools.map((x) => ({ school: x, body: fillSms("Merry Christmas, {school}!", { school: x.name }) })), "Owner");
  assert.deepEqual(r, { sent: 1, skipped: 1 }, "the school without a phone number is skipped"); assert.equal(got.length, 1); assert.equal(got[0].to, "+260971111222"); assert.equal(got[0].body, `Merry Christmas, ${schools[0].name}!`);
  const [row] = await db.select().from(s.smsMessages).where(eq(s.smsMessages.schoolId, a.sid)); assert.equal(row.kind, "owner"); assert.equal(row.status, "sent"); assert.equal(row.outsideId, "own_1");
  assert.equal(await smsLeft(db, a.sid), 0, "the school's own SMS are untouched, not below zero");
});

test("a Zambox key pasted with Bearer, quotes or spaces still works, and the owner sees only its shape", async () => {
  const { cleanSetting, zamboxKeyShape } = await import("../src/lib/sms");
  for (const x of ["omk_abc123", " omk_abc123\n", '"omk_abc123"', "'omk_abc123'", "Bearer omk_abc123", "bearer  omk_abc123", "Authorization: Bearer omk_abc123", '"Bearer omk_abc123"']) assert.equal(cleanSetting(x), "omk_abc123", JSON.stringify(x));
  assert.equal(cleanSetting(undefined), ""); assert.equal(cleanSetting(' "SCHOOLDESK" '), "SCHOOLDESK");
  const shape = (k: string) => { process.env.ZAMBOX_API_KEY = k; try { return zamboxKeyShape(); } finally { delete process.env.ZAMBOX_API_KEY; } };
  assert.deepEqual(shape("Bearer omk_live_123"), { length: 12, kind: "live", shortened: false, spaces: false });
  assert.equal(shape("omk_test_9").kind, "test"); assert.equal(shape("sk_live_1").kind, "other"); assert.equal(shape("omk_599e258f…").shortened, true); assert.equal(shape("omk_1 2").spaces, true);
});

/* ---------------------------------------------------------- payment safety (phase A) */
test("money is worked out in whole cents", async () => {
  const C = await import("../src/lib/cents");
  assert.equal(C.toCents(0.1 + 0.2), 30); assert.equal(C.toCents(1234.56), 123456); assert.equal(C.fromCents(123456), 1234.56);
  assert.equal(C.percentOf(1235, 1), 12, "1% of 12.35 is 0.12"); assert.equal(C.percentOf(1250, 1), 13, "half a cent goes up"); assert.equal(C.percentOf(1249, 1), 12);
  assert.equal(C.percentOf(1234567, 1.5), 18519, "1.5% of 12 345.67 is 185.19"); assert.equal(C.percentOf(100000, 2.25), 2250); assert.equal(C.percentOf(0, 5), 0);
  assert.deepEqual(C.shareOut(100, [1, 1, 1]), [34, 33, 33]); assert.deepEqual(C.shareOut(1001, [700, 300]), [701, 300]); assert.deepEqual(C.shareOut(5, [0, 0]), [5, 0]);
  for (const [c, w] of [[99999, [3, 7, 11]], [1, [1, 1]], [12345, [0.5, 0.25, 0.25]]] as const) assert.equal(C.shareOut(c, [...w]).reduce((a, b) => a + b, 0), c, "the parts add up exactly");
  assert.equal(invoiceState({ total: 100, paid: 150, dueOn: "2026-02-01", cancelled: false }, "2026-01-01").key, "overpaid");
});

test("one invoice can't be paid twice: waiting payments hold the balance, and money that still arrives is kept and flagged", async () => {
  const { db, s, eq, a } = await world("lambda", "mu"); const M = await import("../src/lib/momo"); const F = await import("../src/lib/fees"); const { and } = await import("drizzle-orm");
  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning();
  const [st] = await db.insert(s.students).values({ schoolId: a.sid, admissionNo: "L1", firstName: "Lea", lastName: "L", classId: cls.id, status: "active", admittedOn: "2026-01-01" } as any).returning();
  let n = 0; const invoice = async (total: number) => (await db.insert(s.invoices).values({ schoolId: a.sid, studentId: st.id, number: `INV-L${++n}`, title: "Term", issuedOn: "2026-06-01", dueOn: "2026-06-30", total }).returning())[0];
  const row = (invoiceId: string, amount: number, provider = "practice") => ({ schoolId: a.sid, kind: "fee", provider, phone: "260971234567", amount, currency: "USD", invoiceId, token: M.newToken(), outsideId: `X${Math.random()}` });
  const inv = (id: string) => db.select().from(s.invoices).where(eq(s.invoices.id, id)).then((r) => r[0]); const pays = (id: string) => db.select().from(s.payments).where(eq(s.payments.invoiceId, id));
  const cash = (invoiceId: string, amount: number) => F.recordReceipt(a, { invoiceId, amount, method: "cash", reference: null, paidOn: "2026-06-02" });

  // A request that is still waiting holds the balance: nothing else can take it, by phone, by hand, or by cancelling.
  const one = await invoice(1000); await M.reserveFee(db, row(one.id, 1000));
  await assert.rejects(M.reserveFee(db, row(one.id, 1)), /rest of this invoice is still waiting/);
  await assert.rejects(cash(one.id, 500), /still waiting for an answer. Take at most USD 0/);
  await assert.rejects(F.cancelInvoiceRecord(a, one.id), /still waiting/);
  const part = await invoice(1000); await M.reserveFee(db, row(part.id, 600));
  await assert.rejects(M.reserveFee(db, row(part.id, 500)), /at most USD 400 can be paid now/); await M.reserveFee(db, row(part.id, 400));
  await assert.rejects(M.reserveFee(db, row(part.id, 1001)), /still waiting/);

  // Two payments started at the same moment can't both take the same balance.
  const race = await invoice(1000); const tries = await Promise.allSettled([M.reserveFee(db, row(race.id, 700)), M.reserveFee(db, row(race.id, 700)), M.reserveFee(db, row(race.id, 700))]);
  assert.equal(tries.filter((x) => x.status === "fulfilled").length, 1, "only one of three fits"); assert.equal(tries.filter((x) => x.status === "rejected").length, 2);

  // Two payments for the whole balance that both go through anyway (made before this fix, or by the provider twice): both are kept, the second is marked as extra.
  const both = await invoice(1000); const [r1] = await db.insert(s.momoPayments).values(row(both.id, 1000, "lenco")).returning(); const [r2] = await db.insert(s.momoPayments).values(row(both.id, 1000, "lenco")).returning();
  await Promise.all([M.settle(db, r1.id, { paid: true, receipt: "A" }), M.settle(db, r2.id, { paid: true, receipt: "B" }), M.settle(db, r1.id, { paid: true, receipt: "A" })]);
  const bp = await pays(both.id); assert.equal(bp.length, 2, "one receipt per payment, the repeated answer is ignored"); assert.equal((await inv(both.id)).paid, 2000, "all the money is counted");
  assert.deepEqual(bp.map((p) => p.excess).sort(), [0, 1000], "the second payment is all extra"); assert.equal(invoiceState(await inv(both.id), "2026-06-02").key, "overpaid");
  const flagged = (await db.select().from(s.momoPayments).where(eq(s.momoPayments.invoiceId, both.id))).filter((m) => m.message); assert.equal(flagged.length, 1); assert.match(flagged[0].message!, /USD 1,000 more than INV-L\d+ still owed. Refund it or keep it as credit/);
  assert.equal((await db.select().from(s.auditLog).where(and(eq(s.auditLog.schoolId, a.sid), eq(s.auditLog.action, "Received more than was owed")))).length, 1);

  // Partial payments add up, by phone and by hand, and nothing more than the balance can be taken by hand.
  const parts = await invoice(1000); const r3 = await M.reserveFee(db, row(parts.id, 300)); await M.settle(db, r3.id, { paid: true });
  assert.equal(invoiceState(await inv(parts.id), "2026-06-02").key, "partial"); await assert.rejects(cash(parts.id, 700.01), /Only USD 700 is left/);
  const c = await cash(parts.id, 700); assert.equal((await inv(parts.id)).paid, 1000); assert.equal(invoiceState(await inv(parts.id), "2026-06-02").key, "paid"); await assert.rejects(cash(parts.id, 1), /Only USD 0 is left/);
  // Cancelling a receipt puts the balance back.
  await F.voidReceipt(a, c.id, "Counted twice"); assert.equal((await inv(parts.id)).paid, 300); await assert.rejects(F.voidReceipt(a, c.id, "again"), /already cancelled/);

  // Money that arrives on a cancelled invoice is kept, and all of it is extra.
  const gone = await invoice(500); const [r4] = await db.insert(s.momoPayments).values(row(gone.id, 500, "lenco")).returning(); await db.update(s.invoices).set({ cancelled: true }).where(eq(s.invoices.id, gone.id));
  await M.settle(db, r4.id, { paid: true }); const [gp] = await pays(gone.id); assert.equal(gp.amount, 500); assert.equal(gp.excess, 500); await assert.rejects(M.reserveFee(db, row(gone.id, 1)), /cancelled/);
  // An invoice with nothing waiting and nothing paid can still be cancelled.
  const free = await invoice(200); await F.cancelInvoiceRecord(a, free.id); assert.equal((await inv(free.id)).cancelled, true);

  // The owner's share leaves out cancelled receipts and money paid beyond the invoice, and is exact to the cent.
  const share = await invoice(5000); const [r5] = await db.insert(s.momoPayments).values(row(share.id, 1000.5, "lenco")).returning(); const [r6] = await db.insert(s.momoPayments).values(row(share.id, 2000, "lenco")).returning();
  await M.settle(db, r5.id, { paid: true }); await M.settle(db, r6.id, { paid: true }); const [p6] = await db.select().from(s.payments).where(eq(s.payments.id, (await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, r6.id)))[0].paymentId!));
  await F.voidReceipt(a, p6.id, "Refunded");
  const { feeShare } = await import("../src/lib/commission"); const mine = (await feeShare(db)).filter((x) => x.schoolId === a.sid);
  assert.equal(mine.length, 1); assert.equal(mine[0].n, 4, "both payments on the double-paid invoice, the cancelled-invoice payment, and 1000.50"); assert.equal(mine[0].total, 2000.5, "1000 + 0 extra + 0 extra + 1000.50; the cancelled receipt is left out");
  assert.equal(mine[0].share, 20.01, "1% of 2000.50 is 20.005, rounded up to 20.01");
});

/* ------------------------------------------------------ the platform's commission (phase B) */
test("commission follows the agreement: percentage, fixed, both, smallest, largest, kinds of charge and currency", async () => {
  const { calcCommission, allocate, describeRule } = await import("../src/lib/commission"); const all = ["fees", "registration", "exam", "transport", "uniform", "event", "service", "other"];
  const rule = (o: object) => ({ model: "percent", percent: 0, fixed: 0, minimum: null, maximum: null, currency: "ZMW", types: all, includeManual: false, ...o } as any);
  const fees = (c: number) => [{ type: "fees", cents: c }]; const c = (r: object, parts: { type: string; cents: number }[], cur = "ZMW") => calcCommission(rule(r), parts, cur).commission;
  assert.equal(c({ percent: 1.5 }, fees(100000)), 1500, "1.5% of 1000.00 is 15.00");
  assert.equal(c({ percent: 1 }, fees(123457)), 1235, "1% of 1234.57 is 12.3457, so 12.35");
  assert.equal(c({ model: "fixed", fixed: 2 }, fees(50000)), 200); assert.equal(c({ model: "fixed", fixed: 2 }, fees(150)), 150, "never more than the payment itself");
  assert.equal(c({ model: "both", percent: 1, fixed: 2 }, fees(50000)), 700, "1% of 500 plus 2");
  assert.equal(c({ percent: 1, minimum: 5 }, fees(10000)), 500, "at least 5"); assert.equal(c({ percent: 1, maximum: 50 }, fees(10_000_000)), 5000, "at most 50");
  assert.equal(c({ percent: 1, minimum: 5 }, fees(0)), 0, "nothing covered, nothing owed, whatever the smallest");
  const mixed = [{ type: "fees", cents: 60000 }, { type: "exam", cents: 40000 }]; const r = calcCommission(rule({ percent: 2, types: ["exam"] }), mixed, "ZMW");
  assert.equal(r.base, 40000); assert.equal(r.commission, 800, "only the exam part"); assert.deepEqual(r.categories.map((x) => x.commission), [0, 8]);
  const other = calcCommission(rule({ model: "both", percent: 1, fixed: 2, minimum: 5 }), fees(10000), "USD"); assert.equal(other.commission, 100, "another currency: the percentage only"); assert.match(other.note!, /in ZMW and this payment is in USD/);
  assert.equal(calcCommission(null, fees(10000), "ZMW").commission, 0, "no agreement, nothing owed");
  // A payment is shared over the invoice's lines by their amounts, discount and all.
  assert.deepEqual(allocate([{ category: "fees", amount: 800 }, { category: "uniform", amount: 200 }], 90000), [{ type: "fees", cents: 72000 }, { type: "uniform", cents: 18000 }]);
  assert.deepEqual(allocate([{ category: "fees", amount: 1 }, { category: "fees", amount: 2 }, { category: "nonsense", amount: 1 }], 1001), [{ type: "fees", cents: 1001 }], "unknown kinds count as school fees");
  assert.equal(describeRule(rule({ model: "both", percent: 1.5, fixed: 2, minimum: 5 })), "1.5% plus ZMW 2 a payment, at least ZMW 5");
});

test("every eligible payment gets exactly one commission record, under its own school's agreement", async () => {
  const { db, s, eq, a, b } = await world("nu", "xi"); const M = await import("../src/lib/momo"); const F = await import("../src/lib/fees"); const K = await import("../src/lib/commission"); const { and } = await import("drizzle-orm");
  await db.insert(s.momoAccounts).values({ schoolId: a.sid, provider: "lenco", live: true, settings: { apiToken: "t" } }); // school b has no live account: its payments are tests
  const deal = (o: Record<string, string | string[]>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return K.saveAgreement(db, f, "Owner"); };
  const ownA = await deal({ school: a.sid, model: "both", percent: "2", fixed: "1", minimum: "3", currency: "USD", types: ["fees", "exam"], startsOn: "2026-01-01" });
  await assert.rejects(deal({ school: a.sid, model: "percent", percent: "0", currency: "USD", types: ["fees"], startsOn: "2026-01-01" }), /above 0/);
  await assert.rejects(deal({ school: a.sid, model: "percent", percent: "1", currency: "USD", startsOn: "2026-01-01" }), /at least one kind/);
  await assert.rejects(deal({ school: a.sid, model: "percent", percent: "1", minimum: "9", maximum: "2", currency: "USD", types: ["fees"], startsOn: "2026-01-01" }), /smallest commission is more/);

  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning(); const [clsB] = await db.insert(s.classes).values({ schoolId: b.sid, name: "C", level: 1 }).returning();
  const kid = async (sid: string, classId: string) => (await db.insert(s.students).values({ schoolId: sid, admissionNo: `K${Math.random()}`, firstName: "K", lastName: "K", classId, status: "active", admittedOn: "2026-01-01" } as any).returning())[0];
  const [sa, sb] = [await kid(a.sid, cls.id), await kid(b.sid, clsB.id)]; let n = 0;
  const invoice = async (sid: string, studentId: string, lines: [string, number][]) => { const [i] = await db.insert(s.invoices).values({ schoolId: sid, studentId, number: `INV-N${++n}`, title: "Term", issuedOn: "2026-06-01", dueOn: "2026-06-30", total: lines.reduce((x, l) => x + l[1], 0) }).returning(); await db.insert(s.invoiceItems).values(lines.map(([category, amount]) => ({ invoiceId: i.id, label: category, amount, category }))); return i; };
  const pay = async (sid: string, invoiceId: string, amount: number, fee?: number) => { const m = await M.reserveFee(db, { schoolId: sid, kind: "fee", provider: "lenco", phone: "260971234567", amount, currency: "USD", invoiceId, token: M.newToken(), outsideId: `L${Math.random()}` }); await M.settle(db, m.id, { paid: true, fee }); return (await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, m.id)))[0]; };
  const recs = (sid: string) => db.select().from(s.platformCommissions).where(eq(s.platformCommissions.schoolId, sid));

  // School A: its own terms (2% plus 1 on school fees and exams, at least 3), not the uniform.
  const ia = await invoice(a.sid, sa.id, [["fees", 800], ["exam", 200], ["uniform", 100]]); const m1 = await pay(a.sid, ia.id, 1100, 5);
  await Promise.all([M.settle(db, m1.id, { paid: true }), M.settle(db, m1.id, { paid: true })]); // answered again, twice at once
  let ra = await recs(a.sid); assert.equal(ra.length, 1, "one record for the payment, however often it is answered");
  assert.deepEqual([ra[0].gross, ra[0].base, ra[0].commission, ra[0].schoolNet, ra[0].providerFee, ra[0].feePaidBy, ra[0].channel, ra[0].test, ra[0].online], [1100, 1000, 21, 1079, 5, "payer", "lenco", false, true]);
  assert.equal(ra[0].agreementId, ownA.id); assert.equal((ra[0].rule as any).percent, 2, "the terms are kept with the record");
  assert.deepEqual(ra[0].categories.map((x) => [x.type, x.base, x.commission]), [["fees", 800, 16.8], ["exam", 200, 4.2], ["uniform", 0, 0]]);
  // School B has no agreement of its own: the one for every school (1%), and a sandbox payment owes nothing.
  const ib = await invoice(b.sid, sb.id, [["fees", 500]]); await pay(b.sid, ib.id, 500); const rb = await recs(b.sid);
  assert.equal(rb.length, 1); assert.equal(rb[0].commission, 5); assert.equal(rb[0].test, true); assert.equal(rb[0].rule && (rb[0].rule as any).forSchool, false); assert.ok(ra.every((x) => x.schoolId === a.sid) && rb.every((x) => x.schoolId === b.sid));

  // Partial payments: each is a payment of its own, with the fixed amount and the smallest each time.
  const ip = await invoice(a.sid, sa.id, [["fees", 1000]]); await pay(a.sid, ip.id, 300); await pay(a.sid, ip.id, 700);
  ra = (await recs(a.sid)).filter((x) => x.invoiceId === ip.id); assert.deepEqual(ra.map((x) => x.commission).sort((x, y) => x - y), [7, 15], "300: 6 + 1 = 7; 700: 14 + 1 = 15");
  // Money beyond the balance earns nothing.
  const [extra] = await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "fee", provider: "lenco", phone: "x", amount: 400, currency: "USD", invoiceId: ip.id, token: M.newToken(), outsideId: "late" }).returning(); await M.settle(db, extra.id, { paid: true });
  const late = (await recs(a.sid)).find((x) => x.momoPaymentId === extra.id)!; assert.deepEqual([late.gross, late.excess, late.base, late.commission], [400, 400, 0, 0]);

  // Payments taken by hand earn nothing unless the agreement says so. A new agreement ends the old one the day before, and older records keep their terms.
  const { today, addDays } = await import("../src/lib/format"); const T = today("UTC"), next = addDays(T, 1);
  await assert.rejects(deal({ school: a.sid, model: "percent", percent: "1", currency: "USD", types: ["fees"], startsOn: T }), new RegExp(`Payments up to ${T} were already recorded`), "today's payments keep today's agreement");
  const ic = await invoice(a.sid, sa.id, [["fees", 1000]]); await F.recordReceipt(a, { invoiceId: ic.id, amount: 100, method: "cash", reference: null, paidOn: T });
  assert.equal((await recs(a.sid)).filter((x) => x.invoiceId === ic.id).length, 0, "cash: no record");
  await deal({ school: a.sid, model: "percent", percent: "1", currency: "USD", types: ["fees"], includeManual: "on", startsOn: next });
  assert.equal((await db.select().from(s.commissionAgreements).where(eq(s.commissionAgreements.id, ownA.id)))[0].endsOn, T, "the old one ends the day before");
  const cash = await F.recordReceipt(a, { invoiceId: ic.id, amount: 200, method: "cash", reference: null, paidOn: addDays(next, 1) });
  const rc = (await recs(a.sid)).find((x) => x.paymentId === cash.id)!; assert.deepEqual([rc.commission, rc.online, rc.channel], [2, false, "cash"]);
  assert.equal((await recs(a.sid)).find((x) => x.momoPaymentId === m1.id)!.commission, 21, "the older record is untouched");
  await assert.rejects(deal({ school: a.sid, model: "percent", percent: "3", currency: "USD", types: ["fees"], startsOn: next }), /already has commission records/);
  await assert.rejects(K.endAgreement(db, ownA.id, T), /already ends on/); await assert.rejects(K.endAgreement(db, ownA.id, "2026-05-01"), /were already recorded under this agreement/);

  // A cancelled receipt gives its commission back. The record stays, marked as reversed, and the owner's totals leave it out.
  await F.voidReceipt(a, cash.id, "Typed twice"); const gone = (await recs(a.sid)).find((x) => x.paymentId === cash.id)!; assert.equal(gone.status, "reversed"); assert.match(gone.reverseReason!, /Typed twice/);
  const totals = await K.commissionTotals(db, a.sid); assert.equal(totals.find((x) => x.status === "reversed")!.commission, 2);
  assert.equal(totals.filter((x) => x.status === "owed" && !x.test).reduce((n, x) => n + x.commission, 0), 21 + 7 + 15 + 0, "what school A owes");
  assert.equal((await db.select().from(s.platformCommissions).where(and(eq(s.platformCommissions.schoolId, a.sid), eq(s.platformCommissions.status, "owed")))).length, 4);
});

test("past payments get their commission once, under the agreement of their own day", async () => {
  const { db, s, eq, a } = await world("omicron", "pi"); const M = await import("../src/lib/momo"); const K = await import("../src/lib/commission"); const { inArray } = await import("drizzle-orm");
  await db.insert(s.momoAccounts).values({ schoolId: a.sid, provider: "mtn", live: true, settings: {} });
  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning(); const [st] = await db.insert(s.students).values({ schoolId: a.sid, admissionNo: "O1", firstName: "O", lastName: "O", classId: cls.id, status: "active", admittedOn: "2026-01-01" } as any).returning();
  const [inv] = await db.insert(s.invoices).values({ schoolId: a.sid, studentId: st.id, number: "INV-O1", title: "Term", issuedOn: "2025-01-01", dueOn: "2025-02-01", total: 3000, paid: 3000 }).returning(); await db.insert(s.invoiceItems).values({ invoiceId: inv.id, label: "Fees", amount: 3000 });
  // Receipts as they were before commission was recorded: online, online then cancelled, and cash.
  const old = async (amount: number, provider: string | null, voided = false) => { const [p] = await db.insert(s.payments).values({ schoolId: a.sid, invoiceId: inv.id, studentId: st.id, number: `RCT-O${Math.random()}`, amount, method: provider ? "mobile" : "cash", paidOn: "2025-03-01", voided, voidReason: voided ? "Refunded" : null }).returning();
    if (provider) await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "fee", provider, status: "paid", phone: "x", amount, currency: "USD", invoiceId: inv.id, token: M.newToken(), paymentId: p.id }); return p; };
  const ps = [await old(1000, "mtn"), await old(1000, "mtn", true), await old(1000, null)];
  // Two agreements of this school's own, one per year: a payment of 2025 follows the 2025 one.
  const deal = (o: Record<string, string | string[]>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return K.saveAgreement(db, f, "Owner"); };
  await deal({ school: a.sid, model: "percent", percent: "3", currency: "USD", types: ["fees"], startsOn: "2025-01-01" }); await deal({ school: a.sid, model: "percent", percent: "5", currency: "USD", types: ["fees"], startsOn: "2026-01-01" });
  const mine = () => db.select().from(s.platformCommissions).where(inArray(s.platformCommissions.paymentId, ps.map((p) => p.id)));
  assert.equal((await mine()).length, 0);
  const [first, second] = [await K.backfillCommissions(db), await Promise.all([K.backfillCommissions(db), K.backfillCommissions(db)])];
  assert.ok(first.made >= 2); assert.deepEqual(second.map((x) => x.made), [0, 0], "running it again, even twice at once, adds nothing");
  const rows = await mine(); assert.equal(rows.length, 2, "the two online payments; cash is not covered"); assert.ok(rows.every((x) => x.source === "backfill" && x.commission === 30 && (x.rule as any).percent === 3), "the 2025 terms, 3%");
  assert.equal(rows.find((x) => x.paymentId === ps[1].id)!.status, "reversed"); assert.equal(rows.find((x) => x.paymentId === ps[0].id)!.status, "owed");
});

/* ------------------------------------------------------------- platform revenue (Phase C) */

test("the revenue page reads its filters safely", async () => {
  const R = await import("../src/lib/revenue");
  const f = R.readFilters({ school: "x' or 1=1", provider: "bitcoin", type: "fees", from: "2031-05-01", to: "2031-01-01", status: "owed", pay: "nope", q: "  50%_off ", group: "fortnight", page: "-3", currency: "usd" });
  assert.deepEqual([f.school, f.provider, f.type, f.from, f.to, f.status, f.pay, f.q, f.group, f.page, f.currency], [null, null, "fees", "2031-01-01", "2031-05-01", "owed", null, "50%_off", "month", 1, null]);
  assert.equal(R.filterQuery(f, { page: 2 }), "?type=fees&from=2031-01-01&to=2031-05-01&status=owed&q=50%25_off&page=2");
  assert.equal(R.periodStart("week", "2031-01-10"), "2031-01-06", "weeks start on Monday"); assert.equal(R.periodStart("term", "2031-06-30"), "2031-05-01"); assert.equal(R.periodStart("term", "2031-12-31"), "2031-09-01");
  assert.equal(R.periodLabel("term", "2031-05-01"), "Term 2, 2031 (May–Aug)");
  const p = R.periods({ ...f, from: null, to: null, group: "day" }, "2031-02-03"); assert.equal(p.list.length, 30); assert.equal(p.list.at(-1), "2031-02-03"); assert.equal(p.first, "2031-01-05");
});

test("platform revenue adds up the ledger only: test, reversed and extra money are kept apart, and filters narrow every figure", async () => {
  const { db, s, eq, a, b } = await world("rho", "sigma"); const R = await import("../src/lib/revenue");
  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning(); const [clsB] = await db.insert(s.classes).values({ schoolId: b.sid, name: "C", level: 1 }).returning();
  const kid = async (sid: string, classId: string, first: string) => (await db.insert(s.students).values({ schoolId: sid, admissionNo: `R${Math.random()}`, firstName: first, lastName: "Banda", classId, status: "active", admittedOn: "2026-01-01" } as any).returning())[0];
  const [ka, kb] = [await kid(a.sid, cls.id, "Chanda"), await kid(b.sid, clsB.id, "Mwila")]; let n = 0;
  const inv = async (sid: string, st: string) => (await db.insert(s.invoices).values({ schoolId: sid, studentId: st, number: `INV-R${++n}`, title: "Term", issuedOn: "2031-01-01", dueOn: "2031-12-31", total: 5000 }).returning())[0];
  const [ia, ib] = [await inv(a.sid, ka.id), await inv(b.sid, kb.id)];
  type Rec = { sid: string; invoiceId: string; studentId: string; day: string; channel: string; gross: number; base?: number; excess?: number; commission: number; status?: string; test?: boolean; fee?: number; cats?: [string, number, number][] };
  const rec = async (r: Rec) => {
    const [p] = await db.insert(s.payments).values({ schoolId: r.sid, invoiceId: r.invoiceId, studentId: r.studentId, number: `RCT-R${++n}`, amount: r.gross, excess: r.excess ?? 0, method: r.channel === "cash" ? "cash" : "mobile", paidOn: r.day, voided: r.status === "reversed" }).returning();
    await db.insert(s.platformCommissions).values({ schoolId: r.sid, paymentId: p.id, invoiceId: r.invoiceId, paidOn: r.day, currency: "USD", online: r.channel !== "cash", channel: r.channel, gross: r.gross, excess: r.excess ?? 0, providerFee: r.fee ?? 0, feePaidBy: r.fee ? "payer" : null,
      base: r.base ?? r.gross, commission: r.commission, schoolNet: r.gross - r.commission, categories: (r.cats ?? [["fees", r.base ?? r.gross, r.commission]]).map(([type, amount, commission]) => ({ type, amount, base: amount, commission })), test: !!r.test, status: r.status ?? "owed" }); return p;
  };
  const A = { sid: a.sid, invoiceId: ia.id, studentId: ka.id }, B = { sid: b.sid, invoiceId: ib.id, studentId: kb.id };
  await rec({ ...A, day: "2031-01-10", channel: "lenco", gross: 1000, commission: 10, fee: 15 });
  const p2 = await rec({ ...A, day: "2031-02-03", channel: "mtn", gross: 500, base: 400, excess: 100, commission: 4, status: "settled", cats: [["fees", 300, 3], ["exam", 100, 1]] });
  await rec({ ...A, day: "2031-02-20", channel: "lenco", gross: 200, commission: 2, status: "reversed" });
  await rec({ ...A, day: "2031-03-05", channel: "lenco", gross: 300, commission: 3, test: true });
  await rec({ ...B, day: "2031-05-15", channel: "flutterwave", gross: 800, commission: 8, fee: 20, cats: [["transport", 800, 8]] });
  await rec({ ...B, day: "2031-09-01", channel: "cash", gross: 100, commission: 1 });
  const f = (o: Partial<Awaited<ReturnType<typeof R.readFilters>>> = {}) => ({ ...R.readFilters({ from: "2031-01-01", to: "2031-12-31", currency: "USD" }), ...o });

  const t = await R.summary(db, f());
  assert.deepEqual([t.volume, t.excess, t.base, t.gross, t.reversed, t.net, t.owed, t.settled, t.payments, t.reversals, t.schools, t.average], [2400, 100, 2300, 25, 2, 23, 19, 4, 4, 1, 2, 5.75]);
  assert.deepEqual([t.tests, t.testVolume, t.fees, t.feeUnknown], [1, 300, 35, 1], "the test payment is left out; MTN's fee is not known, not taken as zero");
  assert.equal(t.net, t.gross - t.reversed); assert.equal(t.net, t.owed + t.settled);
  // Every breakdown adds up to the same total.
  const sch = await R.bySchool(db, f()); assert.equal(sch.total, 2); assert.deepEqual(sch.rows.map((x) => [x.name, x.net, x.owed, x.settled, x.reversed, x.payments, x.last, x.tests]), [["rho", 14, 10, 4, 2, 2, "2031-02-03", 1], ["sigma", 9, 9, 0, 0, 2, "2031-09-01", 0]]);
  const prov = await R.byProvider(db, f()); assert.deepEqual(prov.map((x) => [x.channel, x.net, x.gross, x.payments]), [["lenco", 10, 12, 1], ["flutterwave", 8, 8, 1], ["mtn", 4, 4, 1], ["cash", 1, 1, 1]]);
  const types = await R.byType(db, f()); assert.deepEqual(types.map((x) => [x.type, x.net, x.volume, x.reversed]), [["fees", 14, 1400, 2], ["transport", 8, 800, 0], ["exam", 1, 100, 0]]);
  for (const list of [sch.rows, prov, types]) assert.equal(list.reduce((x, y) => x + Math.round(y.net * 100), 0) / 100, t.net);
  // Periods: by month, term, week and year, every period present, empty ones at zero.
  const months = await R.series(db, f()); assert.equal(months.length, 12); assert.deepEqual(months.map((x) => x.net), [10, 4, 0, 0, 8, 0, 0, 0, 1, 0, 0, 0]); assert.deepEqual([months[1].gross, months[1].reversed, months[2].tests], [6, 2, 1]);
  assert.deepEqual((await R.series(db, f({ group: "term" }))).map((x) => [x.start, x.net]), [["2031-01-01", 14], ["2031-05-01", 8], ["2031-09-01", 1]]);
  assert.deepEqual((await R.series(db, f({ group: "year" }))).map((x) => [x.key, x.net]), [["2031", 23]]);
  assert.deepEqual((await R.series(db, f({ group: "week", from: "2031-01-06", to: "2031-01-19" }))).map((x) => [x.start, x.net]), [["2031-01-06", 10], ["2031-01-13", 0]], "the database's weeks and ours agree");
  // Filters: school, provider, kind of charge, dates, commission status and receipt status.
  assert.equal((await R.summary(db, f({ school: a.sid }))).net, 14); assert.equal((await R.summary(db, f({ school: b.sid }))).net, 9);
  assert.deepEqual(await R.summary(db, f({ provider: "lenco" })).then((x) => [x.gross, x.reversed, x.net, x.tests]), [12, 2, 10, 1]);
  assert.deepEqual(await R.summary(db, f({ from: "2031-02-01", to: "2031-02-28" })).then((x) => [x.net, x.payments, x.reversed]), [4, 1, 2]);
  assert.deepEqual((await R.paymentPage(db, f({ type: "exam" }))).rows.map((x) => x.receipt), [p2.number]); assert.deepEqual((await R.byType(db, f({ type: "exam" }))).map((x) => [x.type, x.net]), [["exam", 1]]);
  assert.deepEqual((await R.paymentPage(db, f({ status: "reversed" }))).rows.map((x) => [x.commission, x.voided]), [[2, true]]); assert.equal((await R.paymentPage(db, f({ status: "test" }))).total, 1);
  assert.equal((await R.summary(db, f({ status: "test" }))).net, 0, "a test payment is never revenue, even when shown on its own");
  assert.equal((await R.paymentPage(db, f({ pay: "cancelled" }))).total, 1); assert.equal((await R.paymentPage(db, f({ pay: "paid" }))).total, 5);
  // The list of payments: newest first, every column the owner needs, and search.
  const all = await R.paymentPage(db, f()); assert.equal(all.total, 6); assert.deepEqual(all.rows.map((x) => x.paidOn), ["2031-09-01", "2031-05-15", "2031-03-05", "2031-02-20", "2031-02-03", "2031-01-10"]);
  const row = all.rows.find((x) => x.receipt === p2.number)!; assert.deepEqual([row.school, row.student, row.invoice, row.gross, row.excess, row.base, row.commission, row.status, row.voided], ["rho", "Chanda Banda", ia.number, 500, 100, 400, 4, "settled", false]);
  assert.equal(R.feeText(row, String), "Not known yet (to be matched with the provider)");
  assert.equal((await R.paymentPage(db, f({ q: "mwila" }))).total, 2, "by student"); assert.equal((await R.paymentPage(db, f({ q: p2.number }))).total, 1, "by receipt"); assert.equal((await R.paymentPage(db, f({ q: "%" }))).total, 0, "a % is a letter, not a wildcard");
  assert.equal((await R.bySchool(db, f({ q: "sig" }))).rows.length, 1);
  // Another currency is never added in.
  const zm = await rec({ ...A, day: "2031-04-01", channel: "lenco", gross: 1000, commission: 99 }); await db.update(s.platformCommissions).set({ currency: "ZMW" }).where(eq(s.platformCommissions.paymentId, zm.id));
  assert.deepEqual((await R.currencies(db)).filter((c) => c === "ZMW" || c === "USD").sort(), ["USD", "ZMW"]);
  assert.equal((await R.summary(db, f())).net, 23, "a ZMW record doesn't change the USD figures"); assert.equal((await R.summary(db, f({ currency: "ZMW" }))).net, 99);
});

test("revenue follows real payments: failed, cancelled and sandbox ones never count", async () => {
  const { db, s, a, b } = await world("tau", "upsilon"); const M = await import("../src/lib/momo"); const F = await import("../src/lib/fees"); const R = await import("../src/lib/revenue"); const { today } = await import("../src/lib/format");
  await db.insert(s.momoAccounts).values({ schoolId: a.sid, provider: "lenco", live: true, settings: { apiToken: "t" } }); // b's account is a sandbox
  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning(); const [clsB] = await db.insert(s.classes).values({ schoolId: b.sid, name: "C", level: 1 }).returning();
  const kid = async (sid: string, classId: string) => (await db.insert(s.students).values({ schoolId: sid, admissionNo: `T${Math.random()}`, firstName: "T", lastName: "T", classId, status: "active", admittedOn: "2026-01-01" } as any).returning())[0];
  const invoice = async (sid: string, st: string, no: string) => { const [i] = await db.insert(s.invoices).values({ schoolId: sid, studentId: st, number: no, title: "Term", issuedOn: "2026-06-01", dueOn: "2026-06-30", total: 1000 }).returning(); await db.insert(s.invoiceItems).values({ invoiceId: i.id, label: "Fees", amount: 1000 }); return i; };
  const [ia, ib] = [await invoice(a.sid, (await kid(a.sid, cls.id)).id, "INV-T1"), await invoice(b.sid, (await kid(b.sid, clsB.id)).id, "INV-T2")];
  const start = (sid: string, invoiceId: string, amount: number) => M.reserveFee(db, { schoolId: sid, kind: "fee", provider: "lenco", phone: "260971234567", amount, currency: "USD", invoiceId, token: M.newToken(), outsideId: `T${Math.random()}` });
  const T = today("UTC"); const mine = { ...R.readFilters({ from: T, to: T, currency: "USD" }), school: a.sid };
  const failed = await start(a.sid, ia.id, 400); await M.settle(db, failed.id, { paid: false, message: "Declined" });
  assert.equal((await R.paymentPage(db, mine)).total, 0, "a failed payment has no record");
  const ok = await start(a.sid, ia.id, 400); await M.settle(db, ok.id, { paid: true }); await M.settle(db, ok.id, { paid: true });
  let t = await R.summary(db, mine); assert.deepEqual([t.payments, t.volume, t.net], [1, 400, 4], "one payment, once, at 1%");
  const sandbox = await start(b.sid, ib.id, 500); await M.settle(db, sandbox.id, { paid: true });
  const theirs = await R.summary(db, { ...mine, school: b.sid }); assert.deepEqual([theirs.payments, theirs.net, theirs.tests, theirs.schools], [0, 0, 1, 0], "a sandbox payment is not revenue");
  const [{ paymentId }] = await db.select({ paymentId: s.momoPayments.paymentId }).from(s.momoPayments).where((await import("drizzle-orm")).eq(s.momoPayments.id, ok.id));
  await F.voidReceipt(a, paymentId!, "Paid by mistake"); t = await R.summary(db, mine);
  assert.deepEqual([t.payments, t.volume, t.gross, t.reversed, t.net, t.owed], [0, 0, 4, 4, 0, 0], "a cancelled receipt's commission is shown as reversed and leaves the net");
});

test("revenue stays exact and quick over a long history", async () => {
  const { db, s, a } = await world("phi", "chi"); const R = await import("../src/lib/revenue");
  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning(); const [st] = await db.insert(s.students).values({ schoolId: a.sid, admissionNo: "P1", firstName: "P", lastName: "P", classId: cls.id, status: "active", admittedOn: "2026-01-01" } as any).returning();
  const [inv] = await db.insert(s.invoices).values({ schoolId: a.sid, studentId: st.id, number: "INV-P1", title: "Term", issuedOn: "2032-01-01", dueOn: "2032-12-31", total: 1 }).returning();
  const N = 6000; let cents = 0, fee = 0;
  for (let i = 0; i < N; i += 1000) {
    const ps = await db.insert(s.payments).values(Array.from({ length: 1000 }, (_, k) => ({ schoolId: a.sid, invoiceId: inv.id, studentId: st.id, number: `RCT-P${i + k}`, amount: 10.01 + ((i + k) % 7), method: "mobile", paidOn: `2032-${String(1 + ((i + k) % 12)).padStart(2, "0")}-${String(1 + ((i + k) % 28)).padStart(2, "0")}` }))).returning();
    await db.insert(s.platformCommissions).values(ps.map((p) => { const c = Math.round(p.amount * 1.5) / 100; cents += Math.round(c * 100); fee += Math.round(p.amount * 100); return { schoolId: a.sid, paymentId: p.id, invoiceId: inv.id, paidOn: p.paidOn, currency: "USD", online: true, channel: "airtel", gross: p.amount, base: p.amount, commission: c, schoolNet: p.amount - c, categories: [{ type: "fees", amount: p.amount, base: p.amount, commission: c }] }; }));
  }
  const f = R.readFilters({ from: "2032-01-01", to: "2032-12-31", currency: "USD", school: a.sid }); const t0 = Date.now();
  const [t, months, page2] = await Promise.all([R.summary(db, f), R.series(db, f), R.paymentPage(db, { ...f, page: 2 })]);
  assert.equal(t.payments, N); assert.equal(Math.round(t.net * 100), cents, "to the cent"); assert.equal(Math.round(t.volume * 100), fee);
  assert.equal(months.reduce((x, m) => x + Math.round(m.net * 100), 0), cents); assert.equal(page2.total, N); assert.equal(page2.rows.length, R.PER_PAGE);
  const seen = new Set<string>(); let rows = 0; for await (const batch of R.allPayments(db, f, 1500)) for (const r of batch) { seen.add(r.id); rows++; }
  assert.equal(rows, N); assert.equal(seen.size, N, "an export has every payment once");
  assert.ok(Date.now() - t0 < 20_000, `took ${Date.now() - t0} ms`);
});

/* ------------------------------------------------ refunds and payment checks */
async function refundWorld(one: string, two: string) {
  const w = await world(one, two); const { db, s, eq, a } = w; const M = await import("../src/lib/momo"); const K = await import("../src/lib/commission"); const { today } = await import("../src/lib/format");
  await db.insert(s.momoAccounts).values({ schoolId: null, provider: "bila", live: true, settings: { apiKey: "sk_live_test12345", walletId: "cmrurfctf0002qci31ixsb3xg" } });
  const f = new FormData(); for (const [k, v] of Object.entries({ school: a.sid, model: "both", percent: "2", fixed: "1", minimum: "3", currency: "USD", types: "fees", startsOn: "2026-01-01" })) f.append(k, v); await K.saveAgreement(db, f, "Owner");
  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning();
  const [st] = await db.insert(s.students).values({ schoolId: a.sid, admissionNo: `F${Math.random()}`, firstName: "Mutale", lastName: "Phiri", classId: cls.id, status: "active", admittedOn: "2026-01-01" } as any).returning(); let n = 0;
  const invoice = async (total: number) => { const [i] = await db.insert(s.invoices).values({ schoolId: a.sid, studentId: st.id, number: `INV-${one}${++n}`, title: "Term", issuedOn: "2026-06-01", dueOn: "2026-06-30", total }).returning(); await db.insert(s.invoiceItems).values({ invoiceId: i.id, label: "Fees", amount: total, category: "fees" }); return i; };
  const momo = async (invoiceId: string, amount: number, outsideId = `L${Math.random()}`) => (await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "fee", provider: "bila", phone: "260971234567", amount, currency: "USD", invoiceId, token: M.newToken(), outsideId }).returning())[0];
  const paid = async (invoiceId: string, amount: number, outsideId?: string) => { const m = await momo(invoiceId, amount, outsideId); await M.settle(db, m.id, { paid: true }); const [r] = await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, m.id)); return r; };
  const T = today("UTC"); const pay = async (id: string) => (await db.select().from(s.payments).where(eq(s.payments.id, id)))[0];
  const inv = async (id: string) => (await db.select().from(s.invoices).where(eq(s.invoices.id, id)))[0];
  const com = async (paymentId: string) => (await db.select().from(s.platformCommissions).where(eq(s.platformCommissions.paymentId, paymentId)))[0];
  return { ...w, M, T, st, invoice, momo, paid, pay, inv, com };
}

test("refunds take money off the invoice, use up the extra first, and give back the matching commission", async () => {
  const { db, s, a, b, M, T, invoice, paid, pay, inv, com } = await refundWorld("omega", "psi"); const Rf = await import("../src/lib/refunds"); const F = await import("../src/lib/fees"); const R = await import("../src/lib/revenue"); const L = await import("../src/lib/ledger");
  const i = await invoice(1000); const m = await paid(i.id, 1100); const p = await pay(m.paymentId!);
  assert.deepEqual([p.amount, p.excess, (await inv(i.id)).paid], [1100, 100, 1100]); let c = await com(p.id); assert.deepEqual([c.gross, c.excess, c.commission], [1100, 100, 21], "2% of 1000 plus 1");
  assert.deepEqual(Rf.refundable(p), { left: 110000, excessLeft: 10000 });
  const give = (amount: number, o: Partial<Parameters<typeof Rf.recordRefund>[1]> = {}, who = a) => Rf.recordRefund(who, { paymentId: p.id, amount, method: "mobile", reference: "MTN1", refundedOn: T, reason: "Paid twice", token: M.newToken(), ...o });

  // The checks before anything is recorded.
  await assert.rejects(give(10, { method: "gold" }), /how the money was paid back/); await assert.rejects(give(10, { reason: " " }), /why the money is paid back/);
  await assert.rejects(give(10, { token: "short" }), /fill in the refund once more/); await assert.rejects(give(0), /above zero/);
  await assert.rejects(give(10, { refundedOn: "2020-01-01" }), /before the payment/); await assert.rejects(give(1100.01), /At most USD 1,100 of RCT/);
  await assert.rejects(give(10, {}, b), /no longer exists/, "another school can't refund it");

  // The extra first: the invoice still counts as paid in full, and no commission comes back, since the extra earned none.
  const r1 = await give(100); assert.deepEqual([r1.again, r1.refund.fromExcess, r1.refund.commission], [false, 100, 0]); assert.match(r1.refund.number, /^RFD-/);
  assert.deepEqual([(await inv(i.id)).paid, (await pay(p.id)).refunded, (await com(p.id)).commission, (await com(p.id)).commissionRefunded], [1000, 100, 21, 0]);
  // Half of what was owed: half the commission back, the fixed amount and the smallest included.
  const token = M.newToken(); const r2 = await give(500, { token }); assert.equal(r2.refund.commission, 10.5);
  assert.deepEqual((await give(500, { token })).again, true, "the same form sent again is recorded once"); assert.equal((await pay(p.id)).refunded, 600);
  c = await com(p.id); assert.deepEqual([c.refunded, c.commissionRefunded, c.commission, c.categories.reduce((x, y) => x + (y.refunded ?? 0), 0)], [600, 10.5, 21, 10.5]); assert.equal((await inv(i.id)).paid, 500);
  // Two refunds at once can't together pay back more than is left (500).
  const both = await Promise.allSettled([give(300), give(300)]); assert.equal(both.filter((x) => x.status === "fulfilled").length, 1); assert.match(String((both.find((x) => x.status === "rejected") as PromiseRejectedResult).reason), /At most USD 200/);
  assert.equal((await com(p.id)).commissionRefunded, 16.8, "200 of 1000 kept: 4.20 left of 21");
  // A receipt with refunds can't be cancelled; the rest of it can be refunded instead, which gives the whole commission back.
  await assert.rejects(F.voidReceipt(a, p.id, "Mistake"), /already refunded on this payment/);
  const last = await give(200); c = await com(p.id); assert.deepEqual([c.commissionRefunded, (await inv(i.id)).paid, Rf.refundable(await pay(p.id)).left], [21, 0, 0]);
  await assert.rejects(give(1), /already refunded in full/);
  // Cancelling a refund puts everything back as it was.
  await assert.rejects(Rf.cancelRefund(a, last.refund.id, ""), /why this refund/); await assert.rejects(Rf.cancelRefund(b, last.refund.id, "x"), /no longer exists/);
  await Rf.cancelRefund(a, last.refund.id, "Typed by mistake"); await assert.rejects(Rf.cancelRefund(a, last.refund.id, "again"), /already cancelled/);
  c = await com(p.id); assert.deepEqual([c.commissionRefunded, c.refunded, (await inv(i.id)).paid, (await pay(p.id)).refunded], [16.8, 900, 200, 900]);
  const list = await Rf.schoolRefunds(db, a.sid, { invoiceId: i.id }); assert.equal(list.length, 4); assert.equal(list.filter((x) => x.r.voided).length, 1); assert.equal((await Rf.schoolRefunds(db, b.sid)).length, 0);

  // A cancelled receipt has nothing to refund.
  const i2 = await invoice(300); const cash = await F.recordReceipt(a, { invoiceId: i2.id, amount: 300, method: "cash", reference: null, paidOn: T }); await F.voidReceipt(a, cash.id, "Wrong child");
  await assert.rejects(Rf.recordRefund(a, { paymentId: cash.id, amount: 10, method: "cash", reference: null, refundedOn: T, reason: "x", token: M.newToken() }), /was cancelled/);

  // The platform's revenue counts only the commission kept, and the kinds of charge still add up to it.
  const fl = { ...R.readFilters({ from: T, to: T, currency: "USD" }), school: a.sid }; const t = await R.summary(db, fl);
  assert.deepEqual([t.gross, t.refundedCommission, t.net, t.refundedVolume, t.refunds], [21, 16.8, 4.2, 900, 1]);
  const types = await R.byType(db, fl); assert.equal(Math.round(types.reduce((x, y) => x + y.net, 0) * 100), 420);
  // The school's own books show fees net of what was paid back.
  const book = await L.ledger(a, T.slice(0, 4)); assert.equal(book.totals.fees, 1100 - 900, "cash that was cancelled doesn't count, and refunds come off");
});

test("payment checks compare each online payment with the service, and the records with each other", async (t) => {
  const http = await import("node:http"); const said: Record<string, any> = {};
  const server = http.createServer((req, res) => {
    const id = decodeURIComponent((req.url ?? "").split("/collections/status/")[1] ?? ""); const x = said[id]; const send = (code: number, body: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (!x) return send(404, { status: false, message: "Not found" }); if (x === "error") return send(500, { status: false, message: "Busy" });
    send(200, { status: true, data: { status: x.status, amount: String(x.amount ?? 0), currency: x.currency ?? "USD", fee: String(x.fee ?? 0), feeBearer: "customer", reasonForFailure: x.reason ?? null, id: `LR-${id}` } });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); t.after(() => server.close()); process.env.MOMO_TEST_URL = `http://127.0.0.1:${(server.address() as any).port}`;
  const { db, s, eq, a, b, M, T, invoice, momo, paid, pay, inv, com } = await refundWorld("aleph", "beth"); const C = await import("../src/lib/reconcile"); const Rf = await import("../src/lib/refunds"); const F = await import("../src/lib/fees");
  const { addDays } = await import("../src/lib/format"); const { and } = await import("drizzle-orm"); const me = { id: a.user.id, name: a.user.name };
  const open = async (sid: string | null, owner = false) => Object.fromEntries((await C.issues(db, { schoolId: sid, owner })).map((r) => [r.x.kind, r.x]));
  const run = (sid: string | null) => C.runChecks(db, { schoolId: sid, from: addDays(T, -1), to: T, by: "Test" });

  // A: agrees with Bila, which also says the fee the payer paid. It was 20 more than the invoice owed.
  const iA = await invoice(80); const mA = await paid(iA.id, 100, "okA"); said.okA = { status: "successful", amount: 100, fee: 2 };
  // B: marked as not gone through, but Bila says it was paid.
  const iB = await invoice(200); const mB = await momo(iB.id, 200, "missB"); await M.settle(db, mB.id, { paid: false, message: "No answer" }); said.missB = { status: "successful", amount: 200 };
  // C: recorded, but Bila says it failed. Its commission record was changed by hand too.
  const iC = await invoice(50); const mC = await paid(iC.id, 50, "nrC"); said.nrC = { status: "failed", reason: "Insufficient funds" }; await db.update(s.platformCommissions).set({ gross: 51 }).where(eq(s.platformCommissions.paymentId, mC.paymentId!));
  // D: Bila says another amount, and its commission record went missing.
  const iD = await invoice(60); const mD = await paid(iD.id, 60, "amtD"); said.amtD = { status: "successful", amount: 40 }; await db.delete(s.platformCommissions).where(eq(s.platformCommissions.paymentId, mD.paymentId!));
  // E: Bila can't answer.
  const iE = await invoice(70); await paid(iE.id, 70, "errE"); said.errE = "error";
  // X: an invoice whose paid amount was changed by hand.
  const iX = await invoice(500); await F.recordReceipt(a, { invoiceId: iX.id, amount: 100, method: "cash", reference: null, paidOn: T }); await db.update(s.invoices).set({ paid: 150 }).where(eq(s.invoices.id, iX.id));

  const r1 = await run(a.sid); assert.equal(r1.status, "done"); assert.deepEqual([r1.looked, r1.matched, r1.errors], [5, 1, 1]); assert.ok(r1.fixed >= 2, "the fee learned and the missing commission record");
  let o = await open(a.sid); assert.deepEqual(Object.keys(o).sort(), ["amount", "invoice_total", "missed", "not_received", "overpaid", "unchecked"], "the school doesn't see the platform's own kinds");
  assert.equal(o.overpaid.amount, 20); assert.equal(o.invoice_total.amount, 100); assert.equal(o.missed.momoPaymentId, mB.id);
  const all = await open(a.sid, true); assert.ok(all.ledger, "the owner sees the commission record that doesn't match"); assert.equal((await db.select().from(s.platformCommissions).where(eq(s.platformCommissions.paymentId, mD.paymentId!))).length, 1, "the missing record was made");
  assert.equal((await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, mA.id)))[0].fee, 2); assert.equal((await com(mA.paymentId!)).providerFee, 2);
  assert.equal((await run(a.sid)).found, 0, "checking again opens nothing twice");

  // Another school sees none of it and can't act on it; the owner can't record a school's payment, nor a school close the owner's kinds.
  assert.deepEqual(await open(b.sid), {}); assert.equal((await run(b.sid)).looked, 0);
  await assert.rejects(C.recordMissed(db, o.missed.id, { id: b.user.id, name: "b" }, b.sid), /no longer exists/); await assert.rejects(C.recordMissed(db, o.missed.id, me, null), /school's payment/);
  await assert.rejects(C.resolve(db, all.ledger.id, "a", "Looked", a.sid), /already dealt with, or no longer exists/); await assert.rejects(C.resolve(db, o.amount.id, "a", " ", a.sid), /what was done/);

  // Fixing: the missed payment is recorded once Bila says paid again; the invoice is set to its receipts; the extra is refunded.
  said.missB = { status: "failed" }; await assert.rejects(C.recordMissed(db, o.missed.id, me, a.sid), /no longer says it was paid/);
  said.missB = { status: "successful", amount: 200 }; await C.recordMissed(db, o.missed.id, me, a.sid);
  const [b2] = await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, mB.id)); assert.equal(b2.status, "paid"); assert.equal((await inv(iB.id)).paid, 200); assert.ok(await com(b2.paymentId!), "with its commission record");
  await assert.rejects(C.recordMissed(db, o.missed.id, me, a.sid), /already dealt with/);
  assert.equal(await C.recountInvoice(db, o.invoice_total.id, me, a.sid), 100); assert.equal((await inv(iX.id)).paid, 100);
  await C.resolve(db, o.not_received.id, me.name, "The money is on our statement", a.sid);
  await Rf.recordRefund(a, { paymentId: mA.paymentId!, amount: 20, method: "mobile", reference: null, refundedOn: T, reason: "Paid more than owed", token: M.newToken() });

  const r2 = await run(a.sid); o = await open(a.sid); assert.deepEqual(Object.keys(o).sort(), ["amount", "unchecked"], "fixed ones close by themselves; one closed by hand stays closed");
  assert.equal(r2.closed, 1, "the overpayment; the others were closed by hand"); const closed = await C.issues(db, { schoolId: a.sid, status: "resolved" }); assert.equal(closed.find((x) => x.x.kind === "overpaid")!.x.resolvedBy, C.SYSTEM);
  assert.equal(closed.find((x) => x.x.kind === "not_received")!.x.resolvedBy, me.name);
  said.errE = { status: "successful", amount: 70 }; await run(a.sid); assert.deepEqual(Object.keys(await open(a.sid)), ["amount"], "answered at last");
  await C.resolve(db, all.ledger.id, "Owner", "Put right", null); assert.equal((await C.lastRuns(db, a.sid)).length, 4); assert.equal((await C.lastRuns(db, b.sid)).length, 1);
  void and; void pay;
});

/* ------------------------------------------------ the proprietor and the school's money controls */

test("approval levels follow the school's own limits, and nobody approves their own expense", async () => {
  const { levelFor, decisionFor } = await import("../src/lib/approval-rules");
  const lim = { accountantLimit: 100, adminLimit: 1000 };
  assert.equal(levelFor(100, lim), 1); assert.equal(levelFor(100.01, lim), 2); assert.equal(levelFor(1000, lim), 2); assert.equal(levelFor(1000.01, lim), 3);
  assert.equal(levelFor(5, { accountantLimit: 0, adminLimit: null }), 2, "with no accountant limit, accountants approve nothing themselves");
  assert.equal(levelFor(9_999_999, { accountantLimit: 0, adminLimit: null }), 2, "with no administrator limit, there is no proprietor level");
  const item = (level: number, by: string | null = "x", status = "submitted") => ({ level, requestedBy: by, status }); const off = { selfApproval: false };
  const who = (role: string, userId = "me", support = false) => ({ role, userId, support });
  assert.equal(decisionFor(who("accountant"), item(1), off).approve, true); assert.equal(decisionFor(who("accountant"), item(2), off).approve, false); assert.equal(decisionFor(who("accountant"), item(2), off).recommend, true);
  assert.equal(decisionFor(who("accountant"), item(2, "x", "pending"), off).recommend, false, "recommended once is enough");
  assert.equal(decisionFor(who("admin"), item(1), off).approve, true, "a higher level may approve a lower one"); assert.equal(decisionFor(who("admin"), item(3), off).approve, false); assert.equal(decisionFor(who("proprietor"), item(3), off).approve, true);
  assert.equal(decisionFor(who("proprietor", "x"), item(3, "x"), off).approve, false, "not one's own"); assert.equal(decisionFor(who("proprietor", "x"), item(3, "x"), { selfApproval: true }).approve, true, "unless the school's policy allows it");
  assert.equal(decisionFor(who("admin", "me", true), item(1), { selfApproval: true }).approve, false, "platform support never decides");
  for (const r of ["teacher", "librarian", "receptionist", "parent", "student", "owner"]) assert.equal(decisionFor(who(r), item(1), { selfApproval: true }).approve, false, r);
  assert.equal(decisionFor(who("proprietor"), item(3, "x", "approved"), off).approve, false, "only what is waiting");
});

/** A school with its admin, two accountants and a proprietor, and a second school with its own proprietor. */
async function moneyWorld(one: string, two: string) {
  const w = await world(one, two); const { db, s } = w; w.a.today = w.b.today = "2026-06-30";
  const user = async (c: any, role: string, name: string) => (await db.insert(s.users).values({ schoolId: c.sid, login: `${name}@${one}`, name, role, passwordHash: "x" }).returning())[0];
  const as = (c: any, u: any, more: object = {}) => ({ ...c, user: u, role: u.role, isStaff: u.role !== "proprietor", ...more });
  const [acc, acc2, prop, propB] = [await user(w.a, "accountant", "Acc"), await user(w.a, "accountant", "Acc2"), await user(w.a, "proprietor", "Prop"), await user(w.b, "proprietor", "PropB")];
  return { ...w, acc: as(w.a, acc), acc2: as(w.a, acc2), prop: as(w.a, prop), propB: as(w.b, propB), support: { ...w.a, supportBy: "owner-id" } };
}

test("a proprietor login is the school's own, and sees money but no pupil, staff or other school's records", async () => {
  const { db, s, eq, a, b, prop, propB } = await moneyWorld("pi", "rho"); const { RESOURCES: R } = await import("../src/lib/resources"); const { canRead, canWrite, saveRecord, getRow, listRows } = await import("../src/lib/engine");
  const { navFor, PAGES } = await import("../src/lib/nav"); const { ROLES, ROLE_LABEL, isStaffRole } = await import("../src/lib/access");
  assert.ok((ROLES as readonly string[]).includes("proprietor")); assert.equal(ROLE_LABEL.proprietor, "Proprietor"); assert.equal(ROLE_LABEL.owner, "Platform owner", "the platform owner is still its own role");
  assert.equal(isStaffRole("proprietor"), false, "a proprietor is not staff, so gets no staff screens");
  const [u] = await db.select().from(s.users).where(eq(s.users.id, prop.user.id)); assert.equal(u.schoolId, a.sid); assert.equal(u.role, "proprietor");
  for (const k of ["expenses", "other-income", "expense-categories", "fee-structure", "suppliers", "budgets"]) { assert.ok(canRead(prop, R[k]), k); assert.ok(!canWrite(prop, R[k]), `${k}: sees, doesn't change`); }
  for (const k of ["students", "staff", "parents", "teachers", "marks", "health", "behaviour", "payroll", "loans", "users"].filter((k) => R[k])) assert.ok(!canRead(prop, R[k]), k);
  for (const k of ["payroll", "pay-summary"]) assert.ok(!PAGES[k].roles.includes("proprietor"), `${k}: the proprietor sees salary totals in the reports, not what each worker earns`);
  for (const k of ["proprietor", "approvals", "purchasing", "finance-reports", "finance-activity", "finance-settings"]) assert.ok(PAGES[k].roles.includes("proprietor") && PAGES[k].module === "finance", k);
  for (const k of ["invoices/new", "payments", "students" in PAGES ? "students" : "promotion", "users", "settings", "marks"]) if (PAGES[k]) assert.ok(!PAGES[k].roles.includes("proprietor"), k);
  // Teachers and other staff get none of it
  for (const r of ["teacher", "librarian", "receptionist", "hostel_manager", "driver", "support", "parent", "student"]) {
    for (const k of ["expenses", "other-income", "suppliers", "budgets"]) assert.ok(!canRead({ ...a, role: r } as any, R[k]), `${r} ${k}`);
    for (const k of ["proprietor", "approvals", "purchasing", "finance-reports", "finance-activity", "finance-settings"]) assert.ok(!PAGES[k].roles.includes(r), `${r} ${k}`);
  }
  const items = (c: any) => navFor(c).flatMap((g) => g.items.map((i) => i.href)); assert.ok(items(prop).includes("/app/proprietor")); assert.ok(!items(prop).some((h) => /students|teachers|marks|attendance/.test(h)));
  assert.ok(!items({ ...prop, has: (m?: string) => m !== "finance" }).includes("/app/proprietor"), "a plan without finance has no proprietor dashboard");
  // Another school's money is out of reach
  const ex = await saveRecord(a, R.expenses, null, form({ title: "A's spend", amount: "50", spentOn: "2026-06-01" }));
  assert.equal(await getRow(propB, R.expenses, ex.id), null); assert.equal((await listRows(propB, R.expenses, {})).rows.length, 0); assert.equal((await listRows(prop, R.expenses, {})).rows.length, 1);
  await assert.rejects(saveRecord(prop, R.expenses, null, form({ title: "x", amount: "1", spentOn: "2026-06-01" })), /permission/);
  const P = await import("../src/lib/proprietor"); const mine = await P.activity(prop, {}); const theirs = await P.activity(propB, {});
  assert.ok(mine.rows.some((r) => r.id === ex.id)); assert.ok(!theirs.rows.some((r) => r.id === ex.id)); assert.equal((await P.moneyIn(propB, { from: "2026-01-01", to: "2026-12-31" })).expenses, 0);
  const A = await import("../src/lib/approvals"); await assert.rejects(A.submitExpense(propB, ex.id), /no longer exists/); await assert.rejects(A.decideExpense(propB, ex.id, "approve"), /no longer exists/);
  void b;
});

test("approval limits: set by the school, by the proprietor once there is one, never by platform support", async () => {
  const { a, acc, prop, support, db, s, eq } = await moneyWorld("sigma", "tau"); const A = await import("../src/lib/approvals");
  const v = { approvalsOn: true, accountantLimit: 100, adminLimit: 1000, selfApproval: false, largeExpense: 800, unusualTimes: 3, overduePercent: 25, waitingDays: 3 };
  assert.equal((await A.getSettings(db, a.sid)).approvalsOn, false, "approvals start off, so the school works as before");
  await assert.rejects(A.saveSettings(a, v), /proprietor sets/, "the school has a proprietor, so the administrator can't raise the limits");
  await assert.rejects(A.saveSettings(acc, v), /Only the proprietor/); await assert.rejects(A.saveSettings({ ...prop, supportBy: "x" }, v), /Platform support/); await assert.rejects(A.saveSettings(support, v), /Platform support/);
  await assert.rejects(A.saveSettings(prop, { ...v, adminLimit: 50 }), /can't be below the accountant's/);
  await A.saveSettings(prop, v); const x = await A.getSettings(db, a.sid); assert.equal(x.accountantLimit, 100); assert.equal(x.adminLimit, 1000); assert.equal(x.updatedBy, "Prop");
  const [c] = await db.select().from(s.financeChanges).where(eq(s.financeChanges.entity, "settings")); assert.equal(c.schoolId, a.sid); assert.deepEqual(c.after, { approvalsOn: true, accountantLimit: 100, adminLimit: 1000, largeExpense: 800, updatedBy: "Prop" });
  // Without a proprietor, the administrator sets them
  await db.update(s.users).set({ active: false }).where(eq(s.users.id, prop.user.id)); await A.saveSettings(a, { ...v, adminLimit: null }); assert.equal((await A.getSettings(db, a.sid)).adminLimit, null);
  await assert.rejects(A.saveSettings(a, v), /no proprietor login/, "a proprietor level needs a proprietor");
});

test("expenses: drafts, three approval levels, rejection with a reason, and approval is not payment", async () => {
  const { db, s, eq, a, acc, acc2, prop, support } = await moneyWorld("upsilon", "phi"); const A = await import("../src/lib/approvals"); const P = await import("../src/lib/proprietor");
  const { saveRecord, deleteRecord } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources"); const { ledger } = await import("../src/lib/ledger");
  const year = { from: "2026-01-01", to: "2026-12-31" }; const out = async () => (await P.moneyIn(a, year)).expenses;
  // Approvals off: recorded as paid at once, as before, with its history
  const old = await saveRecord(acc, R.expenses, null, form({ title: "Chalk", amount: "20", spentOn: "2026-06-01" })); assert.equal(old.status, "paid"); assert.equal(old.requestedName, "Acc"); assert.equal(await out(), 20);
  const [added] = await db.select().from(s.financeChanges).where(eq(s.financeChanges.entityId, old.id)); assert.equal(added.action, "added"); assert.equal(added.userName, "Acc"); assert.equal(added.role, "accountant");
  await A.saveSettings(prop, { approvalsOn: true, accountantLimit: 100, adminLimit: 1000, selfApproval: false, largeExpense: 800, unusualTimes: 3, overduePercent: 25, waitingDays: 3 });
  const make = async (who: any, title: string, amount: number) => saveRecord(who, R.expenses, null, form({ title, amount: String(amount), spentOn: "2026-06-05", method: "bank" }));

  // Level 1: an accountant, but not the one who asked
  const small = await make(acc, "Pens", 80); assert.equal(small.status, "draft"); assert.equal(await out(), 20, "a draft is not money out");
  const sent = await A.submitExpense(acc, small.id); assert.equal(sent.status, "submitted"); assert.equal(sent.level, 1);
  await assert.rejects(A.decideExpense(acc, small.id, "approve"), /asked for this yourself/);
  await assert.rejects(saveRecord(acc, R.expenses, small.id, form({ title: "Pens", amount: "99", spentOn: "2026-06-05" })), /waiting for approval/, "no changing it while it waits");
  await A.decideExpense(acc2, small.id, "approve", "Fine"); let e = (await db.select().from(s.expenses).where(eq(s.expenses.id, small.id)))[0]; assert.equal(e.status, "approved");
  assert.equal(await out(), 20, "approved is not paid"); assert.equal((await ledger(a, "2026")).totals.expenses, 20);
  await assert.rejects(saveRecord(acc, R.expenses, small.id, form({ title: "Pens", amount: "70", spentOn: "2026-06-05" })), /approved for USD 80/);
  await assert.rejects(A.payExpense(acc, small.id, { method: "bank", reference: null, paidOn: "2026-06-06" }), /reference/);
  await assert.rejects(A.payExpense(acc, small.id, { method: "bank", reference: "TR1", paidOn: "2099-01-01" }), /future/);
  await assert.rejects(A.payExpense(prop, small.id, { method: "cash", reference: null, paidOn: "2026-06-01" }), /Only accountants and administrators/);
  await A.expensePaymentPending(acc, small.id); e = (await db.select().from(s.expenses).where(eq(s.expenses.id, small.id)))[0]; assert.equal(e.status, "payment_pending"); assert.equal(await out(), 20, "being paid is not paid");
  e = await A.payExpense(acc, small.id, { method: "bank", reference: "TR1", paidOn: "2026-06-06" }); assert.equal(e.status, "paid"); assert.equal(e.spentOn, "2026-06-06"); assert.equal(e.paidBy, "Acc"); assert.equal(await out(), 100);
  assert.equal((await ledger(a, "2026")).totals.expenses, 100);

  // Level 2: an accountant may only recommend; the administrator decides
  const mid = await make(acc, "Desks", 600); await A.submitExpense(acc, mid.id);
  await assert.rejects(A.decideExpense(acc2, mid.id, "approve"), /administrator/); await A.decideExpense(acc2, mid.id, "recommend", "Checked the invoice");
  assert.equal((await db.select().from(s.expenses).where(eq(s.expenses.id, mid.id)))[0].status, "pending");
  await assert.rejects(A.decideExpense(a, mid.id, "reject"), /Say why/); await A.decideExpense(a, mid.id, "reject", "Too dear this term");
  e = (await db.select().from(s.expenses).where(eq(s.expenses.id, mid.id)))[0]; assert.equal(e.status, "rejected"); assert.equal(await out(), 100);
  const again = await saveRecord(acc, R.expenses, mid.id, form({ title: "Desks", amount: "550", spentOn: "2026-06-05" })); assert.equal(again.status, "draft", "a turned-down expense, changed, is a draft again");

  // Level 3: only the proprietor; not the administrator, not platform support
  const big = await make(a, "Roof", 5000); await A.submitExpense(a, big.id);
  await assert.rejects(A.decideExpense(a, big.id, "approve"), /asked for this yourself/); await assert.rejects(A.decideExpense(acc, big.id, "approve"), /proprietor/);
  await assert.rejects(A.decideExpense(support, big.id, "approve"), /Platform support/); await assert.rejects(A.submitExpense(support, mid.id), /Platform support/);
  await A.decideExpense(prop, big.id, "approve", "Rainy season"); assert.equal((await db.select().from(s.expenses).where(eq(s.expenses.id, big.id)))[0].status, "approved");

  // Every decision is kept: who, as what, how much, what, why, when and on what
  const h = await A.approvalHistory(db, a.sid, { expenseId: mid.id });
  assert.deepEqual(h.map((d) => [d.decision, d.userName, d.role, d.level, d.amount, d.reason]), [["submitted", "Acc", "accountant", 2, 600, null], ["recommended", "Acc2", "accountant", 2, 600, "Checked the invoice"], ["rejected", a.user.name, "admin", 2, 600, "Too dear this term"]]);
  assert.ok(h.every((d) => d.reference === "Desks" && d.createdAt instanceof Date && d.currency === "USD"));
  await assert.rejects(db.update(s.expenseApprovals).set({ reason: "changed" }).where(eq(s.expenseApprovals.expenseId, mid.id)), "decisions can't be rewritten");

  // A paid expense is corrected by a reversal, not by an edit or a removal
  await assert.rejects(saveRecord(acc, R.expenses, small.id, form({ title: "Pens", amount: "8", spentOn: "2026-06-06" })), /reverse it/);
  await assert.rejects(deleteRecord(acc, R.expenses, small.id), /Only a draft/); await assert.rejects(deleteRecord(acc, R.expenses, old.id), /Only a draft/);
  await assert.rejects(A.reverseExpense(acc, small.id, ""), /Say why/);
  const rev = await A.reverseExpense(acc, small.id, "Paid twice by mistake"); assert.equal(rev.amount, -80); assert.equal(rev.reversalOf, small.id); assert.equal(rev.status, "paid");
  assert.equal(await out(), 20, "the reversal takes the amount back"); await assert.rejects(A.reverseExpense(acc, small.id, "again"), /already reversed/); await assert.rejects(A.reverseExpense(acc, rev.id, "again"), /can't be reversed/);
  assert.equal((await db.select().from(s.expenses).where(eq(s.expenses.id, small.id)))[0].amount, 80, "the original stays as it was");
  // A change to a paid expense's details is kept, before and after, and the proprietor is told
  await saveRecord(acc, R.expenses, old.id, form({ title: "Chalk and dusters", amount: "20", spentOn: "2026-06-01" }));
  const [ch] = (await db.select().from(s.financeChanges).where(eq(s.financeChanges.entityId, old.id))).filter((c) => c.action === "changed"); assert.deepEqual([ch.before?.title, ch.after?.title], ["Chalk", "Chalk and dusters"]);
  const rang = await db.select().from(s.alerts).where(eq(s.alerts.userId, prop.user.id)); assert.ok(rang.some((x) => x.kind === "finance" && /Chalk and dusters/.test(x.title))); assert.ok(rang.some((x) => x.kind === "approval" && /Roof/.test(x.title)));
  assert.ok(rang.some((x) => x.kind === "bigExpense" && /Roof/.test(x.title)), "the large expense rang the proprietor");
  await assert.rejects(db.update(s.financeChanges).set({ note: "quiet" }).where(eq(s.financeChanges.entityId, old.id)), "the history can't be rewritten");
  await assert.rejects(db.delete(s.financeChanges).where(eq(s.financeChanges.entityId, old.id)), "or removed");
  // Cancelling one that isn't paid
  await assert.rejects(A.cancelExpense(acc, small.id, "x x"), /Reverse it instead/); await A.cancelExpense(prop, big.id, "Found a cheaper roofer");
  assert.equal((await db.select().from(s.expenses).where(eq(s.expenses.id, big.id)))[0].status, "cancelled"); assert.equal(await out(), 20);
  // Activity shows who made each record and where it stands
  const act = await P.activity(prop, { kind: "expense" }); const row = act.rows.find((r) => r.id === small.id)!; assert.equal(row.by, "Acc"); assert.equal(row.status, "paid"); assert.equal(row.check, "paid:bank"); assert.ok(row.changedAt >= row.createdAt);
});

test("a purchase: quotations compared, one chosen and approved, then an approved expense paid the usual way, against its budget", async () => {
  const { db, s, eq, a, acc, prop } = await moneyWorld("xi", "omicron"); const A = await import("../src/lib/approvals"); const { saveRecord } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources");
  await A.saveSettings(prop, { approvalsOn: true, accountantLimit: 100, adminLimit: 1000, selfApproval: false, largeExpense: null, unusualTimes: 3, overduePercent: 25, waitingDays: 3 });
  const [cat] = await db.insert(s.expenseCategories).values({ schoolId: a.sid, name: "Supplies" }).returning();
  const budget = await saveRecord(acc, R.budgets, null, form({ name: "Supplies 2026", categoryId: cat.id, startsOn: "2026-01-01", endsOn: "2026-12-31", amount: "1000" }));
  const cheap = await saveRecord(acc, R.suppliers, null, form({ name: "Cheap Co", active: "on" })); const dear = await saveRecord(acc, R.suppliers, null, form({ name: "Dear Co", active: "on" }));
  const p = await A.savePurchase(acc, null, { title: "Exercise books", description: null, departmentId: null, categoryId: cat.id, budgetId: budget.id, neededBy: null, estimate: 700 }); assert.match(p.number, /^PR-\d{4}$/);
  await assert.rejects(A.submitPurchase(acc, p.id), /Choose one of the quotations/);
  const q1 = await A.addQuote(acc, p.id, { supplierId: cheap.id, amount: 640, validUntil: null, reference: "Q-1", notes: null, fileId: null }); await A.addQuote(acc, p.id, { supplierId: dear.id, amount: 720, validUntil: null, reference: "Q-2", notes: null, fileId: null });
  await A.chooseQuote(acc, p.id, q1.id); const sent = await A.submitPurchase(acc, p.id); assert.equal(sent.level, 2, "the chosen price decides the level");
  await assert.rejects(A.addQuote(acc, p.id, { supplierId: dear.id, amount: 1, validUntil: null, reference: null, notes: null, fileId: null }), /before the request is sent/);
  await assert.rejects(A.decidePurchase(acc, p.id, "approve"), /asked for this yourself/); await A.decidePurchase(a, p.id, "approve");
  const [done] = await db.select().from(s.purchaseRequests).where(eq(s.purchaseRequests.id, p.id)); assert.equal(done.status, "approved");
  const [e] = await db.select().from(s.expenses).where(eq(s.expenses.id, done.expenseId!)); assert.equal(e.status, "approved"); assert.equal(e.amount, 640); assert.equal(e.supplierId, cheap.id); assert.equal(e.purchaseId, p.id); assert.equal(e.requestedName, "Acc");
  let use = await A.budgetUse(db, a.sid, budget as any); assert.deepEqual(use, { spent: 0, held: 640, left: 360 });
  await A.payExpense(acc, e.id, { method: "cheque", reference: "CHQ 12", paidOn: "2026-06-01" }); use = await A.budgetUse(db, a.sid, budget as any); assert.deepEqual(use, { spent: 640, held: 0, left: 360 });
  const h = await A.approvalHistory(db, a.sid, { expenseId: e.id, purchaseId: p.id }); assert.deepEqual(h.map((d) => d.decision), ["submitted", "approved"]);
});

test("the proprietor's figures add up: fees, partial payments, expenses, salaries, periods, reconciliation and cash flow", async () => {
  const { db, s, a, acc, prop } = await moneyWorld("mu", "nu"); const P = await import("../src/lib/proprietor"); const F = await import("../src/lib/fees"); const M = await import("../src/lib/momo");
  const { saveRecord } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources");
  const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "Grade 1", level: 1 }).returning();
  const [st] = await db.insert(s.students).values({ schoolId: a.sid, admissionNo: "Z1", firstName: "Zed", lastName: "Z", classId: cls.id, status: "active", admittedOn: "2026-01-01" } as any).returning();
  const inv = async (no: string, total: number, issuedOn = "2026-02-01", dueOn = "2026-03-01") => (await db.insert(s.invoices).values({ schoolId: a.sid, studentId: st.id, number: no, title: "Fees", issuedOn, dueOn, total }).returning())[0];
  const i1 = await inv("INV-Z1", 1000), i2 = await inv("INV-Z2", 500), i3 = await inv("INV-Z3", 300, "2026-05-01", "2026-12-31");
  await F.recordReceipt(a, { invoiceId: i1.id, amount: 1000, method: "cash", reference: null, paidOn: "2026-02-10" });
  await F.recordReceipt(a, { invoiceId: i2.id, amount: 200, method: "bank", reference: "B1", paidOn: "2026-03-15" });
  const gone = await F.recordReceipt(a, { invoiceId: i3.id, amount: 100, method: "cash", reference: null, paidOn: "2026-05-02" }); await F.voidReceipt(a, gone.id, "Typed twice");
  // One paid online and confirmed by the service: matched
  const online = await F.recordReceipt(a, { invoiceId: i3.id, amount: 50, method: "mobile", reference: "LN-1", paidOn: "2026-05-03" });
  await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "fee", provider: "lenco", status: "paid", phone: "260971234567", amount: 50, currency: "USD", invoiceId: i3.id, token: M.newToken(), paymentId: online.id });
  await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "fee", provider: "lenco", status: "failed", phone: "260971234567", amount: 70, currency: "USD", invoiceId: i3.id, token: M.newToken() });
  await saveRecord(acc, R["other-income"], null, form({ title: "Hall hire", amount: "150", receivedOn: "2026-04-01" }));
  await saveRecord(acc, R.expenses, null, form({ title: "Water", amount: "120", spentOn: "2026-03-20", method: "bank" }));
  const [sf] = await db.insert(s.staff).values({ schoolId: a.sid, staffNo: "S9", firstName: "Sal", lastName: "S", role: "teacher" } as any).returning();
  await db.insert(s.payslips).values({ schoolId: a.sid, staffId: sf.id, month: "2026-03", basic: 300, allowances: 0, deductions: 0, net: 300, paidOn: "2026-03-31", method: "bank" });
  const r = { from: "2026-01-01", to: "2026-06-01" }; const m = await P.moneyIn(prop, r);
  assert.deepEqual([m.fees, m.receipts, m.other, m.income, m.expenses, m.salaries, m.out, m.net], [1250, 3, 150, 1400, 120, 300, 420, 980]);
  const o = await P.feesOwed({ ...prop, today: "2026-06-01" }); assert.deepEqual([o.owed, o.open, o.overdue], [550, 2, 300]); assert.deepEqual(o.partial, { count: 2, paid: 250, left: 550 });
  const pay = await P.paymentOverview(prop, r); assert.deepEqual([pay.successful, pay.cash, pay.mobile, pay.bank, pay.cancelled, pay.matched, pay.unmatched, pay.failed], [{ count: 3, sum: 1250 }, { count: 1, sum: 1000 }, { count: 1, sum: 50 }, { count: 1, sum: 200 }, { count: 1, sum: 100 }, { count: 1, sum: 50 }, { count: 2, sum: 1200 }, { count: 0, sum: 0 }]);
  const months = await P.byPeriod(prop, r, "month"); assert.deepEqual(months.map((x) => [x.label, x.fees, x.other, x.expenses, x.salaries, x.net]), [["2026-02", 1000, 0, 0, 0, 1000], ["2026-03", 200, 0, 120, 300, -220], ["2026-04", 0, 150, 0, 0, 150], ["2026-05", 50, 0, 0, 0, 50]]);
  assert.equal(months.reduce((x, y) => x + y.net, 0), m.net, "the periods add up to the whole");
  const rec = await P.reconciliation(prop, r); assert.deepEqual(rec.map((x) => [x.how, x.count, x.sum, x.cancelled]).sort(), [["hand:bank", 1, 200, 0], ["hand:cash", 1, 1000, 1], ["lenco", 1, 50, 0]]);
  const cf = await P.cashFlow(prop, { from: "2026-03-01", to: "2026-06-01" }); assert.equal(cf.opening, 1000); assert.equal(cf.closing, 980); assert.deepEqual(cf.lines.find((l) => l.method === "bank"), { method: "bank", in: 200, out: 420, net: -220 });
  const byClass = await P.feesByClass(prop, r); assert.deepEqual(byClass.map((c) => [c.name, c.invoices, c.billed, c.paid, c.owed]), [["Grade 1", 3, 1800, 1250, 550]]);
  const bal = await P.balances({ ...prop, today: "2026-06-01" }); assert.deepEqual(bal.map((b) => [b.number, b.owed, b.overdue]), [["Z1", 550, 300]]);
  const csv = (await import("../src/lib/csv")).toCsv([["Class", "Billed"], ...byClass.map((c) => [c.name, c.billed.toFixed(2)])]); assert.match(csv, /Grade 1,1800\.00/);
  const al = await P.financeAlerts({ ...prop, today: "2026-06-01" }); assert.ok(al.some((x) => x.title === "Expense approvals are off")); assert.ok(al.some((x) => x.title === "Changes to money records" && /1 receipt\(s\) cancelled/.test(x.detail)));
  assert.ok(al.some((x) => x.title === "Payments that failed"), "a failed online payment in the last 7 days is flagged");
  assert.ok(!al.some((x) => x.title === "Unusually high expense"), "nothing is called unusual without enough history");
});

test("unusually high expenses are flagged only against enough history, and subscription plans are unchanged", async () => {
  const { db, s, a, acc, prop } = await moneyWorld("bet", "gimel"); const P = await import("../src/lib/proprietor"); const { saveRecord } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources");
  const [cat] = await db.insert(s.expenseCategories).values({ schoolId: a.sid, name: "Fuel" }).returning();
  for (let i = 0; i < 5; i++) await saveRecord(acc, R.expenses, null, form({ title: `Fuel ${i}`, categoryId: cat.id, amount: "100", spentOn: `2026-0${i + 1}-10` }));
  await saveRecord(acc, R.expenses, null, form({ title: "Fuel big", categoryId: cat.id, amount: "290", spentOn: "2026-05-28" }));
  let al = await P.financeAlerts({ ...prop, today: "2026-06-01" }); assert.ok(!al.some((x) => x.title === "Unusually high expense"), "2.9 times is below 3");
  await saveRecord(acc, R.expenses, null, form({ title: "Fuel huge", categoryId: cat.id, amount: "400", spentOn: "2026-05-30" }));
  al = await P.financeAlerts({ ...prop, today: "2026-06-01" }); const hit = al.filter((x) => x.title === "Unusually high expense"); assert.equal(hit.length, 1); assert.match(hit[0].detail, /Fuel huge/);
  const { DEFAULT_PLANS } = await import("../src/lib/setup"); const { CYCLES } = await import("../src/lib/access");
  assert.deepEqual(DEFAULT_PLANS.map((p) => [p.name, p.studentLimit]), [["Starter", 150], ["Standard", 600], ["Complete", null]]); assert.ok(DEFAULT_PLANS.every((p) => p.modules.includes("finance")), "every plan has finance, so every school's proprietor has a dashboard");
  assert.deepEqual(Object.fromEntries(Object.entries(CYCLES).map(([k, v]) => [k, v.months])), { monthly: 1, term: 4, yearly: 12 });
});

test("the money activity list reads the same whichever kind of record it is filtered to", async () => {
  const { a, acc, prop } = await moneyWorld("dalet", "he"); const P = await import("../src/lib/proprietor"); const { saveRecord } = await import("../src/lib/engine"); const { RESOURCES: R } = await import("../src/lib/resources");
  await saveRecord(acc, R.expenses, null, form({ title: "Soap", amount: "12", spentOn: "2026-06-01" })); await saveRecord(acc, R["other-income"], null, form({ title: "Uniform sales", amount: "40", receivedOn: "2026-06-01" }));
  for (const kind of [undefined, "expense", "income"]) for (const r of (await P.activity(prop, { kind })).rows) { assert.equal(r.by, "Acc", `${kind}: ${r.title}`); assert.ok(r.amount > 0 && r.status && r.changedAt instanceof Date && !isNaN(+r.changedAt), `${kind}: ${r.title}`); }
  assert.deepEqual((await P.activity(prop, { kind: "income" })).rows.map((r) => [r.kind, r.title, r.amount, r.check]), [["income", "Uniform sales", 40, "hand"]]);
  void a;
});

test("the proprietor writes to the administrator and accountants, and they can answer", async () => {
  const { db, s, eq, a, acc, prop, propB } = await moneyWorld("vav", "zayin"); const { searchUsers } = await import("../src/lib/people");
  await db.insert(s.users).values([{ schoolId: a.sid, login: "teach@vav", name: "Tess Teacher", role: "teacher", passwordHash: "x" }, { schoolId: a.sid, login: "mum@vav", name: "Mum Parent", role: "parent", passwordHash: "x" }]);
  const names = async (c: any) => (await searchUsers(c, "")).map((u) => u.role).sort();
  assert.deepEqual(await names(prop), ["accountant", "accountant", "admin"], "no teachers, parents or pupils");
  assert.ok((await names(acc)).includes("proprietor"), "an accountant can write to the proprietor");
  assert.ok((await names(a)).includes("proprietor"), "so can the administrator");
  const mine = new Set((await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.schoolId, a.sid))).map((u) => u.id));
  const theirs = await searchUsers(propB, ""); assert.ok(theirs.length && theirs.every((u) => !mine.has(u.id)), "another school's proprietor reaches only their own school");
});

test("the proprietor's figures take refunds off the fees, as the ledger does, and show open payment problems", async () => {
  const { db, s, a, M, T, invoice, paid, pay } = await refundWorld("tet", "yod"); const Rf = await import("../src/lib/refunds"); const P = await import("../src/lib/proprietor"); const { ledger } = await import("../src/lib/ledger");
  const i = await invoice(1000); const m = await paid(i.id, 1100); const p = await pay(m.paymentId!);
  await Rf.recordRefund(a, { paymentId: p.id, amount: 100, method: "mobile", reference: "MTN9", refundedOn: T, reason: "Paid too much", token: M.newToken() });
  const r = { from: `${T.slice(0, 4)}-01-01`, to: `${T.slice(0, 4)}-12-31` }; const x = await P.moneyIn(a, r);
  assert.deepEqual([x.received, x.refunds, x.refundCount, x.fees, x.income], [1100, 100, 1, 1000, 1000]);
  assert.equal(x.fees, (await ledger(a, T.slice(0, 4))).totals.fees, "the same as the ledger");
  assert.equal((await P.byPeriod(a, r, "month")).reduce((t, y) => t + y.fees, 0), 1000, "and the periods add up to it");
  assert.deepEqual((await P.paymentOverview(a, r)).refunded, { count: 1, sum: 100 });
  assert.deepEqual((await P.cashFlow(a, r)).lines.find((l) => l.method === "mobile")?.in, 1000, "paid back the way it came in");
  // Problems the payment checks left open reach the proprietor's alerts and the reconciliation report.
  await db.insert(s.paymentIssues).values({ schoolId: a.sid, kind: "amount", subject: m.id, detail: "x", amount: 5, currency: "USD" });
  const al = await P.financeAlerts(a); assert.ok(al.some((y) => y.title === "Payment problems not yet put right" && /1 problem/.test(y.detail)));
  assert.deepEqual((await P.checkState(a)).open, [{ kind: "amount", label: "Amount differs from the service", count: 1 }]);
  // Receipts in the proprietor's activity list are not links to pages they can't open
  const act = await P.activity({ ...a, role: "proprietor" }, { kind: "receipt" }); assert.ok(act.rows.length && act.rows.every((y) => y.href === null));
  assert.ok((await P.activity(a, { kind: "receipt" })).rows.every((y) => y.href?.startsWith("/app/receipts/")));
});

test("monthly statements bill each payment once, carry later changes and credit forward, and settle only on confirmed money", async () => {
  const { db, s, eq, a, b, M, T, invoice, paid, inv } = await refundWorld("gimel", "daleth"); const St = await import("../src/lib/statements"); const Rf = await import("../src/lib/refunds"); const F = await import("../src/lib/fees"); const R = await import("../src/lib/revenue");
  const { addDays, today } = await import("../src/lib/format"); const { and, inArray } = await import("drizzle-orm"); const owner = { id: a.user.id, name: "Owner" }; const now = today(St.ZONE); const due = addDays(now, 14);
  const m1 = St.lastMonth(now), m0 = St.lastMonth(`${m1}-01`); const day = (m: string, d: number) => `${m}-${String(d).padStart(2, "0")}`;
  const rec = async (pid: string) => (await db.select().from(s.platformCommissions).where(eq(s.platformCommissions.paymentId, pid)))[0];
  const back = async (m: { paymentId: string | null }, d: string) => { await db.update(s.payments).set({ paidOn: d }).where(eq(s.payments.id, m.paymentId!)); await db.update(s.platformCommissions).set({ paidOn: d }).where(eq(s.platformCommissions.paymentId, m.paymentId!)); return m.paymentId!; };
  // Two months ago: 1000 (2% + 1 = 21) and 500 (11). School b's payments are sandbox ones: never billed.
  const p1 = await back(await paid((await invoice(1000)).id, 1000), day(m0, 5)), p2 = await back(await paid((await invoice(500)).id, 500), day(m0, 20));
  const [clsB] = await db.insert(s.classes).values({ schoolId: b.sid, name: "C", level: 1 }).returning(); const [kb] = await db.insert(s.students).values({ schoolId: b.sid, admissionNo: "SB1", firstName: "B", lastName: "B", classId: clsB.id, status: "active", admittedOn: "2026-01-01" } as any).returning();
  const [ib] = await db.insert(s.invoices).values({ schoolId: b.sid, studentId: kb.id, number: "INV-SB1", title: "Term", issuedOn: "2026-06-01", dueOn: "2026-06-30", total: 400 }).returning(); await db.insert(s.invoiceItems).values({ invoiceId: ib.id, label: "Fees", amount: 400, category: "fees" });
  const mb = await M.reserveFee(db, { schoolId: b.sid, kind: "fee", provider: "lenco", phone: "260971234567", amount: 400, currency: "USD", invoiceId: ib.id, token: M.newToken(), outsideId: "SB" }); await M.settle(db, mb.id, { paid: true });
  assert.equal((await db.select().from(s.platformCommissions).where(eq(s.platformCommissions.schoolId, b.sid)))[0].test, true);

  await assert.rejects(St.issueStatement(db, { schoolId: a.sid, month: now.slice(0, 7), currency: "USD", dueOn: due, by: owner }), /once it has ended/);
  await assert.rejects(St.issueStatement(db, { schoolId: a.sid, month: m0, currency: "USD", dueOn: "2020-01-01", by: owner }), /due date/);
  let run = await St.issueMonth(db, { month: m0, schoolId: null, dueOn: due, by: owner }); // other tests' schools are in this database too
  assert.equal(run.made.filter((x) => x.schoolId === a.sid).length, 1); assert.equal(run.made.filter((x) => x.schoolId === b.sid).length, 0, "school b has nothing to bill");
  const A = run.made.find((x) => x.schoolId === a.sid)!; assert.deepEqual([A.schoolId, A.charges, A.total, A.payments, A.status, A.number], [a.sid, 32, 32, 2, "issued", "STM-0001"]);
  assert.deepEqual([(await rec(p1)).billed, (await rec(p2)).billed, (await rec(p1)).statementId], [21, 11, A.id]);
  assert.ok((await db.select().from(s.alerts).where(and(eq(s.alerts.schoolId, a.sid), eq(s.alerts.kind, "statement")))).length > 0, "the school is told");
  run = await St.issueMonth(db, { month: m0, schoolId: a.sid, dueOn: due, by: owner }); assert.deepEqual([run.made.length, run.skipped.length], [0, 0], "nothing new to bill");
  await assert.rejects(St.issueStatement(db, { schoolId: a.sid, month: m0, currency: "USD", dueOn: due, by: owner }), /already has a statement for/);
  assert.equal(await St.statementView(db, A.id, b.sid), null, "another school can't open it");

  // Paying: the owner records part, the school reports the rest, and money confirmed online settles it. Reported money that also came is credit.
  await assert.rejects(St.recordPayment(db, { statementId: A.id, amount: 33, method: "bank", reference: null, paidOn: now, by: owner }), /At most USD 32/);
  let st = await St.recordPayment(db, { statementId: A.id, amount: 12, method: "bank", reference: "BNK1", paidOn: now, by: owner }); assert.deepEqual([st.paid, st.status], [12, "issued"]);
  assert.equal((await rec(p1)).status, "owed", "not settled until paid in full");
  await assert.rejects(St.reportPayment(db, { schoolId: a.sid, statementId: A.id, amount: 20, method: "mobile", reference: " ", paidOn: now, by: a.user }), /transaction or slip number/);
  await assert.rejects(St.reportPayment(db, { schoolId: b.sid, statementId: A.id, amount: 20, method: "mobile", reference: "X", paidOn: now, by: b.user }), /no longer exists/);
  const told = await St.reportPayment(db, { schoolId: a.sid, statementId: A.id, amount: 20, method: "mobile", reference: "MTN9", paidOn: now, by: a.user });
  assert.equal((await St.statementView(db, A.id))!.st.paid, 12, "a reported payment doesn't count until checked");
  const [mo] = await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "statement", provider: "practice", phone: "260971234567", amount: 20, currency: "USD", statementId: A.id, token: M.newToken(), outsideId: "PR1" }).returning();
  await Promise.all([M.settle(db, mo.id, { paid: true }), M.settle(db, mo.id, { paid: true })]);
  st = (await St.statementView(db, A.id))!.st; assert.deepEqual([st.paid, st.status], [32, "settled"], "paid once, however often it is answered");
  assert.deepEqual([(await rec(p1)).status, (await rec(p2)).status], ["settled", "settled"]); assert.ok((await rec(p1)).settledAt);
  await assert.rejects(St.decidePayment(db, { paymentId: told.id, approve: false, note: "", by: owner }), /Say why/);
  const r = await St.decidePayment(db, { paymentId: told.id, approve: true, note: "", by: owner }); assert.deepEqual([r.st.paid, St.leftCents(r.st)], [52, -2000], "20 more than was asked: credit");
  await assert.rejects(St.decidePayment(db, { paymentId: told.id, approve: true, note: "", by: owner }), /already answered/);
  const fl = { ...R.readFilters({ from: day(m0, 1), to: St.monthEnd(m0), currency: "USD" }), school: a.sid }; let t = await R.summary(db, fl); assert.deepEqual([t.settled, t.owed], [32, 0], "the revenue page shows it settled");

  // After it was settled: half of the 1000 is refunded, and the 500 receipt is cancelled. Last month: a new payment of 300 (7).
  await Rf.recordRefund(a, { paymentId: p1, amount: 500, method: "mobile", reference: null, refundedOn: T, reason: "Left the school", token: M.newToken() });
  await F.voidReceipt(a, p2, "Paid by mistake"); assert.equal((await rec(p2)).status, "reversed", "a settled record is reversed too");
  const p3 = await back(await paid((await invoice(300)).id, 300), day(m1, 3));
  const both = await Promise.allSettled([St.issueStatement(db, { schoolId: a.sid, month: m1, currency: "USD", dueOn: due, by: owner }), St.issueStatement(db, { schoolId: a.sid, month: m1, currency: "USD", dueOn: due, by: owner })]);
  assert.equal(both.filter((x) => x.status === "fulfilled").length, 1, "two at once make one"); const B = (both.find((x) => x.status === "fulfilled") as PromiseFulfilledResult<any>).value;
  assert.deepEqual([B.charges, B.adjustments, B.credit, B.total, B.status, B.payments], [7, -21.5, -20, -34.5, "settled", 1], "7 new; 10.50 and 11 given back; 20 credit");
  const lines = (await St.statementView(db, B.id))!.lines; assert.deepEqual(lines.map((l) => [l.kind, l.amount]), [["charge", 7], ["adjustment", -10.5], ["adjustment", -11], ["credit", -20]]);
  assert.deepEqual([(await rec(p1)).billed, (await rec(p2)).billed, (await rec(p3)).status], [10.5, 0, "settled"]);
  assert.equal((await St.statementView(db, A.id))!.st.carriedTo, B.id);
  await assert.rejects(St.issueStatement(db, { schoolId: a.sid, month: m0, currency: "USD", dueOn: due, by: owner }), /already has a statement/);

  // Cancelling: not the earlier one while the later one stands, nor a payment whose credit was taken; the later one puts everything back as it was.
  await assert.rejects(St.cancelStatement(db, { statementId: A.id, why: "x", by: owner }), /Payments were recorded/);
  const ownerPay = (await St.statementView(db, A.id))!.pays.find((p) => p.source === "owner")!;
  await assert.rejects(St.cancelPayment(db, { paymentId: ownerPay.id, why: "Typed twice", by: owner }), /already taken to STM-0002/);
  await assert.rejects(St.cancelStatement(db, { statementId: B.id, why: "", by: owner }), /Say why/);
  await St.cancelStatement(db, { statementId: B.id, why: "Wrong month", by: owner });
  assert.deepEqual([(await rec(p1)).billed, (await rec(p2)).billed, (await rec(p3)).statementId, (await rec(p3)).status, (await St.statementView(db, A.id))!.st.carriedTo], [21, 11, null, "owed", null]);
  const B2 = await St.issueStatement(db, { schoolId: a.sid, month: m1, currency: "USD", dueOn: due, by: owner }); assert.deepEqual([B2!.total, B2!.number], [-34.5, "STM-0003"], "made again, the same");
  t = await R.summary(db, { ...fl, from: day(m0, 1), to: St.monthEnd(m1) }); assert.deepEqual([t.settled, t.owed, t.net], [17.5, 0, 17.5], "10.50 kept on the 1000, 7 on the 300");
  assert.equal((await St.statementList(db, { schoolId: b.sid })).length, 0); assert.equal((await St.openBalances(db, a.sid)).length, 0, "nothing open");
  void inv; void inArray;
});

test("commission Bila kept as the parent paid is never billed again, and comes back as credit when the fee is refunded or its receipt cancelled", async () => {
  const { db, s, eq, a, M, T, invoice, com } = await refundWorld("hetkept", "tetkept"); const St = await import("../src/lib/statements"); const Rf = await import("../src/lib/refunds"); const F = await import("../src/lib/fees"); const R = await import("../src/lib/revenue");
  const { addDays, today } = await import("../src/lib/format"); const owner = { id: a.user.id, name: "Owner" }; const now = today(St.ZONE); const due = addDays(now, 14);
  const m1 = St.lastMonth(now), m0 = St.lastMonth(`${m1}-01`); const AT = "cmya7cx9d000e729zdzr6u0xl";
  const kept = async (total: number, taken: number, d: string) => {
    const i = await invoice(total); const [m] = await db.insert(s.momoPayments).values({ schoolId: a.sid, kind: "fee", provider: "bila", phone: "260971234567", amount: total, currency: "USD", invoiceId: i.id, token: M.newToken(), outsideId: `K${Math.random()}`, merchant: AT }).returning();
    const id = (await M.settle(db, m.id, { paid: true, merchant: AT, taken }))!.paymentId!;
    await db.update(s.payments).set({ paidOn: d }).where(eq(s.payments.id, id)); await db.update(s.platformCommissions).set({ paidOn: d }).where(eq(s.platformCommissions.paymentId, id)); return id;
  };
  // The agreement is 2% and 1, and Bila can take only a percentage: all of it, a part of it, or nothing was kept.
  const all = await kept(1000, 21, `${m0}-05`), part = await kept(500, 10, `${m0}-06`), none = await kept(1000, 0, `${m0}-07`);
  const of = async (id: string) => { const c = await com(id); return [c.commission, c.collected, c.status, c.billed]; };
  assert.deepEqual([await of(all), await of(part), await of(none)], [[21, 21, "settled", 0], [11, 10, "owed", 0], [21, 0, "owed", 0]]); assert.ok((await com(all)).settledAt);
  const fl = { ...R.readFilters({ from: `${m0}-01`, to: St.monthEnd(m0), currency: "USD" }), school: a.sid }; let t = await R.summary(db, fl); assert.deepEqual([t.settled, t.owed], [31, 22], "what Bila kept is in; only the rest is owed");

  const A = (await St.issueStatement(db, { schoolId: a.sid, month: m0, currency: "USD", dueOn: due, by: owner }))!; assert.deepEqual([A.charges, A.total, A.payments, A.status], [22, 22, 2, "issued"], "1 left on the 500, and 21");
  assert.equal((await com(all)).statementId, null, "nothing to bill on the first"); assert.match((await St.statementView(db, A.id))!.lines[0].detail, /already kept by Bila/);

  // Bila doesn't give commission back when a fee is refunded, so the school gets it as credit from the platform.
  await Rf.recordRefund(a, { paymentId: all, amount: 1000, method: "mobile", reference: null, refundedOn: T, reason: "Left the school", token: M.newToken() }); await F.voidReceipt(a, part, "Paid by mistake");
  const more = await kept(300, 6, `${m1}-03`), gone = await kept(300, 7, `${m1}-04`), bare = await kept(300, 0, `${m1}-05`); await F.voidReceipt(a, gone, "Paid by mistake"); await F.voidReceipt(a, bare, "Paid by mistake");
  const issue = () => St.issueStatement(db, { schoolId: a.sid, month: m1, currency: "USD", dueOn: due, by: owner }); const B = (await issue())!;
  assert.deepEqual([B.charges, B.adjustments, B.total, B.payments, B.status], [-27, -11, -38, 3, "settled"], "1 new, 21 and 7 given back; the 500: 1 billed and 10 kept, both given back");
  assert.deepEqual([(await com(all)).billed, (await com(part)).billed, (await com(more)).billed, (await com(gone)).billed, (await com(bare)).statementId], [-21, -10, 1, -7, null], "a cancelled receipt Bila kept nothing on is not billed");
  await St.cancelStatement(db, { statementId: B.id, why: "Wrong month", by: owner }); assert.deepEqual([(await com(all)).billed, (await com(part)).billed], [0, 1]);
  const again = (await issue())!; assert.equal(again.total, -38, "made again, the same");
  const stand = (await db.select().from(s.platformCommissions).where(eq(s.platformCommissions.schoolId, a.sid))).reduce((n, c) => n + c.billed + c.collected, 0); assert.equal(stand, 28, "billed and kept together are the commission that stands: 21 and 7");
  t = await R.summary(db, { ...fl, to: St.monthEnd(m1) }); assert.deepEqual([t.settled, t.owed], [7, 21], "only the first statement is still to be paid");
});

test("poster designs: at least 150, each complete, and the wording filled in", async () => {
  const P = await import("../src/lib/posters"); const { POSTER_ICONS } = await import("../src/lib/poster-icons");
  assert.ok(P.POSTERS.length >= 150, `${P.POSTERS.length} designs`); assert.equal(new Set(P.POSTERS.map((x) => x.id)).size, P.POSTERS.length, "every design has its own id");
  assert.equal(new Set(P.POSTERS.map((x) => `${x.occasion} ${x.layout} ${x.palette} ${x.type}`)).size, P.POSTERS.length, "no two designs of an occasion look the same");
  for (const x of P.POSTERS) {
    assert.ok(P.POSTER_LAYOUTS[x.layout] && P.POSTER_PALETTES[x.palette] && P.POSTER_TYPES[x.type] && POSTER_ICONS[x.icon], `${x.id} uses only known choices`);
    assert.equal(x.w.length, 7); assert.ok(x.w[1].trim(), `${x.id} has a headline`); assert.ok(P.POSTER_GROUPS[P.occasionOf(x.occasion)!.group]);
  }
  for (const k of Object.keys(P.POSTER_LAYOUTS)) assert.ok(P.POSTERS.some((x) => x.layout === k), `design ${k} is used`);
  for (const p of Object.values(P.POSTER_PALETTES)) for (const c of [p.main, p.deep, p.gold, p.paper, p.ink, ...p.more]) assert.match(c, /^#[0-9a-f]{6}$/, p.label);
  assert.equal(new Set(P.OCCASIONS.map((o) => o.key)).size, P.OCCASIONS.length);
  const w = P.fillWording(["{year}", "Enrol for {next}", "{school}", "", "", "", ""], { year: 2026, school: "Hill School" }); assert.deepEqual(w.slice(0, 3), ["2026", "Enrol for 2027", "Hill School"]);
  assert.ok(!P.POSTERS.some((x) => P.fillWording(x.w, { year: 2026, school: "S" }).join(" ").includes("{")), "no placeholder is left unfilled");
  const { PAGES } = await import("../src/lib/nav"); assert.deepEqual(PAGES.posters.roles, ["admin", "receptionist"], "only the administrator and the receptionist make posters");
});
test("follow-up texts: each group holds the right families, once per phone, within the days chosen", async () => {
  const P = await import("../src/lib/prospects"); const now = at("2026-06-30"); const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
  const p = (kind: "enquiry" | "application", id: string, status: string, phone: string | null, days: number, child = "") => ({ kind, id, name: `Parent ${id}`, child, phone, status, at: ago(days) });
  const list = [
    p("application", "a1", "new", "+260 971 000 001", 5, "Faraja"), p("application", "a2", "admitted", "0972000002", 10, "Mwila"), p("application", "a3", "rejected", "0973000003", 3, "Bupe"),
    p("application", "a4", "interview", "0974000004", 200, "Chola"),
    p("enquiry", "e1", "new", "0971000001", 6), p("enquiry", "e2", "contacted", "0975000005", 40), p("enquiry", "e3", "closed", "0976000006", 2),
    p("enquiry", "e4", "new", null, 1), p("enquiry", "e5", "new", "12", 1), p("enquiry", "e6", "new", "+260975000005", 50),
  ];
  const ids = (g: Parameters<typeof P.prospectsIn>[1], d: number) => P.prospectsIn(list, g, d, now).map((x) => x.id);
  assert.deepEqual(ids("applied", 0), ["a1", "a4"], "new and interview applications; turned down ones never");
  assert.deepEqual(ids("applied", 90), ["a1"], "only those who asked within the days chosen");
  assert.deepEqual(ids("admitted", 90), ["a2"]);
  assert.deepEqual(ids("enquired-new", 90), ["e1", "e6"], "no phone or a too short number is left out");
  assert.deepEqual(ids("enquired", 90), ["e1", "e2"], "the same phone written two ways is texted once, closed enquiries never");
  assert.deepEqual(ids("enquired", 30), ["e1"]);
  assert.equal(P.phoneKey("+260 971 000 001"), P.phoneKey("0971000001"));
  assert.equal(P.prospectDays("365"), 365); assert.equal(P.prospectDays("0"), 0); assert.equal(P.prospectDays("7"), 90, "an unknown choice falls back to 3 months"); assert.equal(P.prospectDays(null), 90);
  assert.ok(P.isProspectGroup("admitted")); assert.ok(!P.isProspectGroup("toString"), "only real groups, not inherited names");
  const has = (on: boolean) => () => on;
  assert.ok(P.mayFollowUp({ role: "receptionist", has: has(true) })); assert.ok(!P.mayFollowUp({ role: "accountant", has: has(true) }), "accountants text parents about fees, not enquiries");
  assert.ok(!P.mayFollowUp({ role: "admin", has: has(false) }), "only on plans with the front office");
  for (const g of Object.keys(P.PROSPECT_GROUPS) as (keyof typeof P.PROSPECT_GROUPS)[]) assert.ok(P.PROSPECT_IDEAS.some((x) => x.for.includes(g)), `every group has a message to start from: ${g}`);
  assert.ok(!P.PROSPECT_IDEAS.some((x) => x.text.includes("{child}") && x.for.some((g) => g.startsWith("enquired"))), "enquiries have no child's name, so their messages don't use it");
  const { fillSms, smsParts } = await import("../src/lib/sms-count");
  for (const lang of ["en", "fr", "sw"]) for (const x of P.PROSPECT_IDEAS) { const text = translator(lang)(x.text); assert.ok(lang === "en" || text !== x.text, `translated: ${lang}`);
    assert.equal(smsParts(`Greenhill Primary School: ${fillSms(text, { parent: "Agnes", child: "Faraja", balance: "", school: "" })}`), 1, `a message to start from costs one SMS: ${lang} ${x.label}`); }
});
test("boarding and bus fares: billed once a term for who boards or rides in it, from the room's cost and the route's fare", async () => {
  const { db, s, eq, a, b } = await world("kappa", "lambda"); const X = await import("../src/lib/extras"); const { CHARGE_TYPES } = await import("../src/lib/charges");
  assert.equal(CHARGE_TYPES.boarding, "Boarding (hostel)");
  const one = async (ctx: any, tag: string) => {
    const [y] = await db.insert(s.years).values({ schoolId: ctx.sid, name: "2026", startsOn: "2026-01-10", endsOn: "2026-12-10", isCurrent: true }).returning();
    const [term] = await db.insert(s.terms).values({ schoolId: ctx.sid, yearId: y.id, name: "Term 2", startsOn: "2026-05-01", endsOn: "2026-08-07", isCurrent: true } as any).returning();
    const [cls] = await db.insert(s.classes).values({ schoolId: ctx.sid, name: "C", level: 1 }).returning();
    const kids = await db.insert(s.students).values(["Ann", "Ben", "Cat", "Dan", "Eve"].map((n, i) => ({ schoolId: ctx.sid, admissionNo: `${tag}${i}`, firstName: n, lastName: tag, classId: cls.id, status: i === 4 ? "left" : "active", admittedOn: "2026-01-10" } as any))).returning();
    const [h] = await db.insert(s.hostels).values({ schoolId: ctx.sid, name: "Lake House" }).returning();
    const [r1, r2] = await db.insert(s.hostelRooms).values([{ schoolId: ctx.sid, hostelId: h.id, name: "Room 1", beds: 4, cost: 90 }, { schoolId: ctx.sid, hostelId: h.id, name: "Room 2", beds: 4, cost: 120 }]).returning();
    const [north, free] = await db.insert(s.routes).values([{ schoolId: ctx.sid, name: "North road", fare: 40 }, { schoolId: ctx.sid, name: "Walk", fare: 0 }]).returning();
    await db.insert(s.hostelAllocations).values([
      { schoolId: ctx.sid, studentId: kids[0].id, roomId: r1.id, fromDay: "2026-01-10", toDay: "2026-05-20" }, { schoolId: ctx.sid, studentId: kids[0].id, roomId: r2.id, fromDay: "2026-05-21" }, // moved rooms: the latest is billed
      { schoolId: ctx.sid, studentId: kids[1].id, roomId: r1.id, fromDay: "2026-01-10", toDay: "2026-04-30" }, // left before the term
      { schoolId: ctx.sid, studentId: kids[4].id, roomId: r1.id, fromDay: "2026-01-10" }, // not an active student
    ]);
    await db.insert(s.transportAllocations).values([{ schoolId: ctx.sid, studentId: kids[0].id, routeId: north.id, fromDay: "2026-06-15" }, { schoolId: ctx.sid, studentId: kids[2].id, routeId: north.id, fromDay: "2026-08-01", toDay: "2026-09-30" }, { schoolId: ctx.sid, studentId: kids[3].id, routeId: free.id, fromDay: "2026-01-10" }]);
    return { term, kids };
  };
  const A = await one(a, "K"); await one(b, "L"); const school = { id: a.sid, lang: "en" };
  let m = await X.termExtras(db, school, A.term);
  assert.deepEqual([...m.keys()].sort(), [A.kids[0].id, A.kids[2].id].sort(), "the boarder, and the riders who ride in the term at a fare; nobody of the other school");
  assert.deepEqual(m.get(A.kids[0].id), [{ label: "Boarding: Lake House, Room 2", amount: 120, category: "boarding" }, { label: "Bus fare: North road", amount: 40, category: "transport" }]);
  assert.deepEqual(X.countExtras(m), { boarding: 1, transport: 2, students: 2 });
  assert.deepEqual([...(await X.termExtras(db, school, A.term, [A.kids[2].id])).keys()], [A.kids[2].id], "only the students asked about");
  const [inv] = await db.insert(s.invoices).values({ schoolId: a.sid, studentId: A.kids[0].id, number: "INV-K1", title: "Fees", termId: A.term.id, issuedOn: "2026-05-02", dueOn: "2026-06-01", total: 120 }).returning();
  await db.insert(s.invoiceItems).values({ invoiceId: inv.id, label: "Boarding", amount: 120, category: "boarding" });
  m = await X.termExtras(db, school, A.term); assert.deepEqual(m.get(A.kids[0].id)?.map((x) => x.category), ["transport"], "boarding already billed this term; the bus fare not yet");
  await db.update(s.invoices).set({ cancelled: true }).where(eq(s.invoices.id, inv.id)); m = await X.termExtras(db, school, A.term); assert.equal(m.get(A.kids[0].id)?.length, 2, "a cancelled invoice doesn't count");
  // Existing commission agreements that covered every kind of charge now cover boarding too (migration 0023)
  const { describeTypes } = await import("../src/lib/commission"); assert.equal(describeTypes([...Object.keys(CHARGE_TYPES)]), "Every kind of charge"); assert.notEqual(describeTypes(["fees", "registration", "exam", "transport", "uniform", "event", "service", "other"]), "Every kind of charge");
  const { PAGES } = await import("../src/lib/nav"); assert.deepEqual(PAGES["invoices/new"].roles, ["admin", "accountant"], "billing stays with the money people");
  const { readFileSync } = await import("node:fs"); const { sql } = await import("drizzle-orm"); const up = readFileSync("drizzle/0023_bus_fees_gps.sql", "utf8").split("--> statement-breakpoint").find((x) => x.includes(`UPDATE "commission_agreements"`))!.replace(/^\s*--.*$/gm, "");
  const old = ["fees", "registration", "exam", "transport", "uniform", "event", "service", "other"]; const ag = (types: string[]) => ({ schoolId: a.sid, model: "percent", percent: 1, currency: "USD", types, startsOn: "2026-01-01" } as any);
  const [every, some] = await db.insert(s.commissionAgreements).values([ag(old), ag(["fees", "transport"])]).returning(); await db.execute(sql.raw(up)); await db.execute(sql.raw(up));
  const [e2] = await db.select().from(s.commissionAgreements).where(eq(s.commissionAgreements.id, every.id)); const [s2] = await db.select().from(s.commissionAgreements).where(eq(s.commissionAgreements.id, some.id));
  assert.deepEqual(e2.types, [...old, "boarding"], "every kind still means every kind, added once"); assert.deepEqual(s2.types, ["fees", "transport"], "a chosen list is left as it was");
});
test("where is the bus: distances, when a family is told, and who may see which bus", async () => {
  const B = await import("../src/lib/bus"); const L = await import("../src/lib/bus-live");
  const market = { lat: -15.3875, lng: 28.3228 }, hospital = { lat: -15.4012, lng: 28.3391 };
  const d = B.metres(market, hospital); assert.ok(d > 2200 && d < 2400, `about 2.3 km: ${d}`); assert.equal(B.metres(market, market), 0);
  assert.equal(B.minutesAway(2300, null), 7, "25 km/h on roads 1.3 times longer"); assert.equal(B.minutesAway(2300, 15), 3); assert.equal(B.minutesAway(10, 0), 1, "never 0 minutes");
  for (const [lat, lng, ok] of [[-15.4, 28.3, true], [0, 0, false], [91, 0, false], [NaN, 1, false], ["1", 2, false]] as const) assert.equal(B.isPoint(lat, lng), ok, `${lat},${lng}`);
  let trail: [number, number][] = []; trail = B.addToTrail(trail, market); trail = B.addToTrail(trail, { lat: market.lat + 0.00005, lng: market.lng }); assert.equal(trail.length, 1, "standing still adds nothing");
  for (let i = 0; i < B.TRAIL_MAX + 20; i++) trail = B.addToTrail(trail, { lat: market.lat + i * 0.001, lng: market.lng }); assert.equal(trail.length, B.TRAIL_MAX);
  const spots = [{ id: "m", ...market }, { id: "h", ...hospital }, { id: "x", lat: null, lng: null }];
  const near = { lat: market.lat + 0.005, lng: market.lng }; // about 550 m from the market
  assert.deepEqual(B.nearNow(near, spots, []).map((x) => x.id), ["m"]); assert.deepEqual(B.nearNow(near, spots, ["m"]), [], "told once a trip");
  assert.deepEqual(B.nearNow({ ...near, accuracy: 900 }, spots, []), [], "a position this unsure tells nobody");
  const at = new Date(); assert.ok(B.onRoad({ endedAt: null, at, createdAt: at })); assert.ok(!B.onRoad({ endedAt: null, at: new Date(Date.now() - B.OFF_ROAD_MS - 1000), createdAt: at }), "forgotten trips end by themselves"); assert.ok(!B.onRoad({ endedAt: at, at, createdAt: at }));
  assert.equal(B.kindAt(6), "pickup"); assert.equal(B.kindAt(15), "dropoff"); assert.equal(B.busKind("dropoff"), "dropoff"); assert.equal(B.busKind("other"), "pickup");
  const { PAGES } = await import("../src/lib/nav"); for (const r of ["teacher", "accountant", "librarian", "driver"]) assert.ok(!PAGES.bus.roles.includes(r), `${r} doesn't watch every family's bus`);
  assert.deepEqual(PAGES["bus/drive"].roles, B.DRIVE_ROLES); const { ALERT_KINDS } = await import("../src/lib/alerts"); assert.ok("bus" in ALERT_KINDS);

  // On the road: the driver's phone moves the bus; the family on the route is told once; others see nothing.
  const { db, s, eq, a, b } = await world("mu", "nu"); const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning();
  const [pu] = await db.insert(s.users).values({ schoolId: a.sid, login: "parent@mu.test", name: "Grace", role: "parent", passwordHash: "x" } as any).returning();
  const [par] = await db.insert(s.parents).values({ schoolId: a.sid, name: "Grace Banda", userId: pu.id, phone: "0971000001" }).returning();
  const kids = await db.insert(s.students).values(["Chanda", "Mwila"].map((n, i) => ({ schoolId: a.sid, admissionNo: `M${i}`, firstName: n, lastName: "Banda", classId: cls.id, parentId: i === 0 ? par.id : null, status: "active", admittedOn: "2026-01-10" } as any))).returning();
  const [north, south] = await db.insert(s.routes).values([{ schoolId: a.sid, name: "North road" }, { schoolId: a.sid, name: "South road" }]).returning();
  const [place] = await db.insert(s.transportAllocations).values([{ schoolId: a.sid, studentId: kids[0].id, routeId: north.id, fromDay: "2026-05-01", ...market }, { schoolId: a.sid, studentId: kids[1].id, routeId: south.id, fromDay: "2026-05-01", ...hospital }]).returning();
  const [trip] = await db.insert(s.busTrips).values({ schoolId: a.sid, routeId: north.id, driverUserId: a.user.id, driverName: "Moses", kind: "pickup" }).returning();
  const [tripB] = await db.insert(s.busTrips).values({ schoolId: b.sid, routeId: (await db.insert(s.routes).values({ schoolId: b.sid, name: "B road" }).returning())[0].id, driverUserId: b.user.id, driverName: "Other", kind: "pickup", lat: 1, lng: 1, at: new Date() }).returning();
  const driver = { ...a, role: "driver" }; const parent = { ...a, role: "parent", user: pu, children: [kids[0]], isStaff: false };
  assert.deepEqual(await L.recordPosition(driver, tripB.id, { ...market, accuracy: 10, speed: null }), { ok: false, why: "not yours" }, "another school's trip");
  assert.equal((await L.recordPosition(driver, trip.id, { lat: 0, lng: 0, accuracy: 10, speed: null })).ok, false, "0,0 is refused");
  let r = await L.recordPosition(driver, trip.id, { lat: market.lat - 0.03, lng: market.lng, accuracy: 15, speed: 8 }); assert.deepEqual(r, { ok: true, told: 0 }, "3 km away: not yet");
  let live = await L.liveFor(parent); assert.deepEqual(live.trips.map((x) => x.id), [trip.id], "the parent sees the bus of their child's route only");
  assert.equal(live.spots.length, 1); assert.ok(live.spots[0].metres! > 3000 && live.spots[0].minutes! >= 5, JSON.stringify(live.spots[0]));
  r = await L.recordPosition(driver, trip.id, { ...near, accuracy: 15, speed: 8 }); assert.deepEqual(r, { ok: true, told: 1 });
  r = await L.recordPosition(driver, trip.id, { lat: near.lat - 0.002, lng: near.lng, accuracy: 15, speed: 8 }); assert.deepEqual(r, { ok: true, told: 0 }, "told once a trip");
  const said = await db.select().from(s.alerts).where(eq(s.alerts.userId, pu.id)); assert.equal(said.length, 1); assert.equal(said[0].kind, "bus"); assert.match(said[0].title, /^The bus is about \d+ minutes from Chanda's pick-up point\.$/); assert.equal(said[0].href, "/app/bus");
  const [row] = await db.select().from(s.busTrips).where(eq(s.busTrips.id, trip.id)); assert.deepEqual(row.told, [place.id]); assert.equal(row.trail.length, 3);
  const all = await L.liveFor(a); assert.deepEqual(all.trips.map((x) => x.id), [trip.id], "the school sees its own buses, not another school's"); assert.equal(all.spots.length, 0, "and no family's pick-up point");
  const other = await L.liveFor({ ...parent, children: [kids[1]] }); assert.deepEqual(other.trips, [], "a family on another route sees no bus");
  await db.update(s.busTrips).set({ endedAt: new Date() }).where(eq(s.busTrips.id, trip.id)); assert.deepEqual(await L.recordPosition(driver, trip.id, { ...market, accuracy: 10, speed: null }), { ok: false, ended: true });
  assert.deepEqual((await L.liveFor(parent)).trips, [], "an ended trip is off the map");
});

test("GPS trackers and road times: what a tracker sends, trips that start and end by themselves, minutes by road", async () => {
  const K = await import("../src/lib/tracker"); const R = await import("../src/lib/routing"); const L = await import("../src/lib/bus-live");
  const now = new Date(); const sec = Math.floor(now.getTime() / 1000) - 5;
  // What comes in: the OsmAnd way (speed in knots), a form, Traccar Client's JSON, Traccar's forwarding JSON. Bad points are left out.
  let f = K.readFixes(new URLSearchParams(`id=bus-abcdefghijklmnop&lat=-15.4&lon=28.3&speed=10&accuracy=8&timestamp=${sec}`), "", now);
  assert.equal(f.length, 1); assert.equal(f[0].id, "bus-abcdefghijklmnop"); assert.ok(Math.abs(f[0].speed! - 5.14444) < 0.001, "knots to metres a second"); assert.equal(f[0].accuracy, 8); assert.equal(f[0].at.getTime(), sec * 1000);
  f = K.readFixes(new URLSearchParams(), `id=356307042441013&lat=-15.41&lon=28.31&hdop=2`, now); assert.equal(f[0].id, "356307042441013"); assert.equal(f[0].accuracy, 10, "hdop: about 5 m each"); assert.equal(f[0].speed, null);
  f = K.readFixes(new URLSearchParams(), JSON.stringify({ device_id: "bus-abcdefghijklmnop", location: { timestamp: new Date(sec * 1000).toISOString(), coords: { latitude: -15.42, longitude: 28.32, accuracy: 12, speed: 4 } } }), now);
  assert.deepEqual(f.map((x) => [x.lat, x.lng, x.speed, x.accuracy]), [[-15.42, 28.32, 4, 12]], "Traccar Client's JSON: metres a second");
  f = K.readFixes(new URLSearchParams(), JSON.stringify({ position: { latitude: -15.43, longitude: 28.33, speed: 20, accuracy: 0, fixTime: "2026-12-28 07:15:00" }, device: { uniqueId: "356307042441013" } }), now);
  assert.equal(f[0].id, "356307042441013"); assert.ok(Math.abs(f[0].speed! - 10.289) < 0.01); assert.equal(f[0].at.toISOString(), "2026-12-28T07:15:00.000Z");
  assert.deepEqual(K.readFixes(new URLSearchParams("id=bus-abcdefghijklmnop&lat=0&lon=0"), "", now), [], "0,0 is no place");
  assert.deepEqual(K.readFixes(new URLSearchParams("id=x y;drop&lat=-15&lon=28"), "", now), [], "a strange id");
  assert.equal(K.readFixes(new URLSearchParams(`id=bus-abcdefghijklmnop&lat=-15&lon=28&timestamp=${sec + 3600}`), "", now)[0].at.getTime(), now.getTime(), "a time ahead of the clock is now");
  assert.ok(K.isAppCode(K.newAppCode())); assert.ok(K.newAppCode().length >= 20); assert.ok(!K.isAppCode("356307042441013"), "an IMEI isn't a code"); assert.notEqual(K.newAppCode(), K.newAppCode());
  assert.deepEqual(K.schoolClock("Africa/Lusaka", new Date("2026-12-28T05:30:00Z")), { hour: 7, weekday: true }); assert.equal(K.schoolClock("UTC", new Date("2026-12-26T09:00:00Z")).weekday, false, "Saturday");
  assert.deepEqual(R.readMatrix({ code: "Ok", durations: [[0, 300, null]], distances: [[0, 2500, null]] }, 2), [{ s: 300, m: 2500 }, null]); assert.equal(R.readMatrix({ code: "NoRoute" }, 1), null);
  const B = await import("../src/lib/bus"); const A = { id: "a", lat: -15.40, lng: 28.30 }, Bp = { id: "b", lat: -15.41, lng: 28.30 }, C = { id: "c", lat: -15.38, lng: 28.30 };
  assert.deepEqual(B.orderStops({ lat: -15.42, lng: 28.30 }, [C, A, Bp]).map((x) => x.id), ["b", "a", "c"], "the nearest next each time, from the start");
  assert.deepEqual(B.orderStops(null, [C, A]).map((x) => x.id), ["c", "a"], "without a start, from the first"); assert.deepEqual(B.orderStops(null, []), []);
  assert.deepEqual(B.straightLegs([A, A]), [0]); assert.equal(B.straightLegs([A, Bp])[0], Math.round((B.metres(A, Bp) * B.ROAD) / B.SLOW));
  assert.deepEqual(R.readWay({ code: "Ok", routes: [{ geometry: { coordinates: [[28.3, -15.4], [28.31, -15.41], [28.32, -15.42]] }, legs: [{ duration: 60.4 }, { duration: 90 }] }] }, 2), { line: [[-15.4, 28.3], [-15.41, 28.31], [-15.42, 28.32]], legs: [60, 90] });
  assert.equal(R.readWay({ code: "Ok", routes: [{ geometry: { coordinates: [[28.3, -15.4], [28.31, -15.41]] }, legs: [{ duration: 60 }] }] }, 2), null, "a part missing");
  assert.equal(R.readWay({ code: "Ok", routes: [{ geometry: { coordinates: Array.from({ length: 4000 }, (_, i) => [28 + i / 1e4, -15]) }, legs: [{ duration: 9 }] }] }, 1)!.line.length <= 1501, true, "kept small");
  const at = new Date(Date.now() - 60_000); assert.deepEqual(L.byRoad({ roads: { p: { s: 600, m: 5000 } }, roadsAt: at }, "p"), { m: 5000, min: 9 }, "10 minutes asked a minute ago");
  assert.equal(L.byRoad({ roads: { p: { s: 600, m: 5000 } }, roadsAt: new Date(Date.now() - R.ROADS_FRESH_MS - 1000) }, "p"), null, "too old: the straight line again");
  assert.deepEqual(L.byRoad({ roads: { p: { s: 600, m: 5000, d: 4000 } }, roadsAt: at }, "p", Date.now(), 1000), { m: 1250, min: 3 }, "a quarter of the way left: a quarter of the road");

  // A bus with the Traccar Client app: starts by itself when it drives off on a school day, tells the family, ends when it stands still.
  const { db, s, eq, a } = await world("ga", "gb"); const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning();
  const [pu] = await db.insert(s.users).values({ schoolId: a.sid, login: "parent@ga.test", name: "Grace", role: "parent", passwordHash: "x" } as any).returning();
  const [par] = await db.insert(s.parents).values({ schoolId: a.sid, name: "Grace Banda", userId: pu.id, phone: "0971000002" }).returning();
  const [kid] = await db.insert(s.students).values({ schoolId: a.sid, admissionNo: "G1", firstName: "Chanda", lastName: "Banda", classId: cls.id, parentId: par.id, status: "active", admittedOn: "2026-01-10" } as any).returning();
  const code = K.newAppCode(); const [bus, box] = await db.insert(s.vehicles).values([{ schoolId: a.sid, plate: "ABZ 1", seats: 30, driverName: "Moses", tracker: code }, { schoolId: a.sid, plate: "ABZ 2", seats: 30, tracker: "356307042441013" }]).returning();
  const [route] = await db.insert(s.routes).values({ schoolId: a.sid, name: "North road", vehicleId: bus.id }).returning();
  const home = { lat: -15.3875, lng: 28.3228 }; const [place] = await db.insert(s.transportAllocations).values({ schoolId: a.sid, studentId: kid.id, routeId: route.id, fromDay: "2026-01-01", ...home }).returning();
  const school = () => ({ hour: 7, weekday: true }); let t = Date.now(); const at2 = (ms: number) => new Date(t + ms);
  const fx = (lat: number, lng: number, speed: number | null, ms: number, id = code) => ({ id, lat, lng, speed, accuracy: 10, at: at2(ms) });
  assert.deepEqual(await K.trackerFix(db, fx(-15.5, 28.3, 5, 0, "bus-nobodyhasthiscode"), false, at2(0), school), { ok: false, why: "unknown" });
  assert.deepEqual(await K.trackerFix(db, fx(-15.5, 28.3, 0, 0, "356307042441013"), false, at2(0), school), { ok: false, why: "relay" }, "a box's IMEI only through the relay");
  assert.deepEqual(await K.trackerFix(db, fx(-15.5, 28.3, 0, 0, "356307042441013"), true, at2(0), school), { ok: true, did: "parked" }, "no route: the box is seen, no trip");
  assert.equal((await db.select().from(s.vehicles).where(eq(s.vehicles.id, box.id)))[0].seenLat, -15.5);
  const school2 = { lat: home.lat - 0.05, lng: home.lng }; // about 5.5 km from home
  assert.deepEqual(await K.trackerFix(db, fx(school2.lat, school2.lng, 0, 0), false, at2(0), school), { ok: true, did: "parked" }, "parked at school");
  assert.deepEqual(await K.trackerFix(db, fx(school2.lat, school2.lng, 6, 1000), false, at2(1000), () => ({ hour: 7, weekday: false })), { ok: true, did: "parked" }, "driving on a Saturday starts nothing");
  assert.deepEqual(await K.trackerFix(db, fx(school2.lat, school2.lng, 6, 2000), false, at2(2000), () => ({ hour: 21, weekday: true })), { ok: true, did: "parked" }, "nor at night");
  assert.deepEqual(await K.trackerFix(db, fx(school2.lat + 0.001, school2.lng, 6, 3000), false, at2(3000), school), { ok: true, did: "started" });
  let [trip] = await db.select().from(s.busTrips).where(eq(s.busTrips.vehicleId, bus.id)); assert.equal(trip.source, "tracker"); assert.equal(trip.kind, "pickup"); assert.equal(trip.driverName, "Moses"); assert.equal(trip.routeId, route.id);
  assert.deepEqual(trip.plan?.start, [school2.lat + 0.001, school2.lng], "the way starts where the bus drove off"); assert.deepEqual(trip.plan?.stops.map((p) => p.id), [place.id]); assert.equal(trip.plan?.road, false);
  assert.ok(trip.plan!.stops[0].s > 600 && trip.plan!.stops[0].s < 1100, `about 5.4 km at 25 km/h on roads 1.3 longer: ${trip.plan!.stops[0].s}`); assert.ok(trip.told.includes("start"));
  let left = (await db.select().from(s.alerts).where(eq(s.alerts.userId, pu.id))).filter((x) => /has left/.test(x.title)); assert.equal(left.length, 1, "the family is told the bus has left");
  assert.match(left[0].title, /^The bus has left for the morning pick-up\. It should reach Chanda's pick-up point in about \d+ minutes\.$/, left[0].title);
  const staffTold = await db.select().from(s.alerts).where(eq(s.alerts.userId, a.user.id)); assert.ok(staffTold.some((x) => x.title === "The bus has left on North road: morning pick-up."), JSON.stringify(staffTold.map((x) => x.title)));
  const P = await import("../src/lib/bus-plan"); assert.equal(await P.tellStart(db, a.sid, a.today, trip.id), 0, "told once a trip");
  assert.deepEqual(await K.trackerFix(db, fx(school2.lat + 0.001, school2.lng, 6, 2500), false, at2(4000), school), { ok: true, did: "old" }, "sent again, or out of order");
  assert.deepEqual(await K.trackerFix(db, fx(home.lat - 0.005, home.lng, 8, 60_000), false, at2(60_000), school), { ok: true, did: "moved" });
  const said = (await db.select().from(s.alerts).where(eq(s.alerts.userId, pu.id))).filter((x) => /^The bus is about/.test(x.title)); assert.equal(said.length, 1, "the family is told the bus is near"); assert.match(said[0].title, /Chanda's pick-up point/);
  const parent = { ...a, role: "parent", user: pu, children: [kid], isStaff: false }; let live = await L.liveFor(parent);
  assert.equal(live.trips[0].source, "tracker"); assert.equal(live.spots[0].road, false, "no routing service: the straight line"); assert.ok(live.spots[0].metres! > 400 && live.spots[0].metres! < 700);
  for (const ms of [5 * 60_000, 15 * 60_000]) assert.deepEqual(await K.trackerFix(db, fx(home.lat - 0.0052, home.lng, 0, ms), false, at2(ms), school), { ok: true, did: "moved" }, "stopped, not long enough");
  assert.deepEqual(await K.trackerFix(db, fx(home.lat - 0.0051, home.lng, 0, 22 * 60_000), false, at2(22 * 60_000), school), { ok: true, did: "ended" }, "20 minutes still: the trip is over");
  [trip] = await db.select().from(s.busTrips).where(eq(s.busTrips.id, trip.id)); assert.ok(trip.endedAt);
  assert.deepEqual(await K.trackerFix(db, fx(home.lat, home.lng + 0.01, 7, 30 * 60_000), false, at2(30 * 60_000), school), { ok: true, did: "parked" }, "no new trip straight after the last one");
  // The driver started a trip on the phone: the tracker keeps it going, and never ends it.
  const [phone] = await db.insert(s.busTrips).values({ schoolId: a.sid, routeId: route.id, vehicleId: bus.id, driverUserId: a.user.id, driverName: "Moses", kind: "dropoff" }).returning();
  assert.deepEqual(await K.trackerFix(db, fx(home.lat - 0.02, home.lng, 0, 31 * 60_000), false, at2(31 * 60_000), school), { ok: true, did: "moved" });
  assert.deepEqual(await K.trackerFix(db, fx(home.lat - 0.02, home.lng, 0, 80 * 60_000), false, at2(80 * 60_000), school), { ok: true, did: "moved" }, "a phone's trip isn't ended by standing still");
  let [p2] = await db.select().from(s.busTrips).where(eq(s.busTrips.id, phone.id)); assert.equal(p2.lat, home.lat - 0.02); assert.equal(p2.endedAt, null);

  // Road times from a routing service (here a small stand-in that answers like OSRM).
  const http = await import("node:http"); let asked = ""; const srv = http.createServer((q, res) => { asked = q.url ?? ""; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ code: "Ok", durations: [[0, 420]], distances: [[0, 3100]] })); });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok)); process.env.ROUTING_URL = `http://127.0.0.1:${(srv.address() as any).port}`;
  try {
    assert.equal(await L.refreshRoads(db, a.sid, phone.id, a.today), true); assert.match(asked, /^\/table\/v1\/driving\/28\.322800,-15\.407500;28\.322800,-15\.387500\?sources=0&annotations=duration%2Cdistance$/, asked);
    [p2] = await db.select().from(s.busTrips).where(eq(s.busTrips.id, phone.id)); assert.deepEqual(p2.roads, { [place.id]: { s: 420, m: 3100, d: 2224 } }, JSON.stringify(p2.roads));
    assert.equal(await L.refreshRoads(db, a.sid, phone.id, a.today), false, "asked at most once a minute");
    live = await L.liveFor(parent); assert.equal(live.spots[0].road, true); assert.equal(live.spots[0].metres, 3100); assert.equal(live.spots[0].minutes, 7);
    process.env.ROUTING_URL = "http://127.0.0.1:9"; await db.update(s.busTrips).set({ roadsAt: null }).where(eq(s.busTrips.id, phone.id));
    assert.equal(await L.refreshRoads(db, a.sid, phone.id, a.today), false, "no answer"); live = await L.liveFor(parent); assert.equal(live.spots[0].road, false, "an old answer isn't shown as new");
    // The way along the roads, when the service answers; the family sees the line but not the other children.
    process.env.ROUTING_URL = `http://127.0.0.1:${(srv.address() as any).port}`; srv.removeAllListeners("request");
    srv.on("request", (q, res) => { asked = q.url ?? ""; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ code: "Ok", routes: [{ geometry: { coordinates: [[28.3228, -15.4075], [28.33, -15.40], [28.3228, -15.3875]] }, legs: [{ duration: 500 }] }] })); });
    const plan = await P.planTrip(db, a.sid, a.today, phone.id, { lat: -15.4075, lng: 28.3228 }); assert.match(asked, /^\/route\/v1\/driving\/28\.322800,-15\.407500;28\.322800,-15\.387500\?overview=full/, asked);
    assert.deepEqual(plan, { start: [-15.4075, 28.3228], stops: [{ id: place.id, at: [home.lat, home.lng], s: 500, raw: 500 }], line: [[-15.4075, 28.3228], [-15.4, 28.33], [-15.3875, 28.3228]], road: true });
    live = await L.liveFor(parent); assert.equal(live.trips[0].plan!.line.length, 3); assert.deepEqual(live.trips[0].plan!.stops, [], "a family doesn't see the other pick-up points"); assert.deepEqual(live.spots[0].stop, { n: 1, of: 1 });
    const school3 = await L.liveFor(a); assert.deepEqual(school3.trips[0].plan!.stops.map((p) => [p.n, p.name]), [[1, "Chanda · near Victoria Hospital, Kalundu"]], "the school sees them in order, by child and place");
  } finally { delete process.env.ROUTING_URL; srv.close(); }
});

test("the best way: the order of the stops, the school at the end, traffic, stops ticked off, and the way from here", async () => {
  const B = await import("../src/lib/bus"); const R = await import("../src/lib/routing"); const L = await import("../src/lib/bus-live"); const P = await import("../src/lib/bus-plan");
  // Nearest next goes back and forth; the best order doesn't.
  const at = (id: string, x: number) => ({ id, lat: -15.4, lng: 28.3 + x }); const row = [at("a", 0.01), at("b", -0.012), at("c", 0.034), at("d", -0.05)];
  const long = (o: B2[]) => o.reduce((n, p, i) => n + B.metres(i ? o[i - 1] : at("s", 0), p), 0); type B2 = { lat: number; lng: number };
  const best = B.bestOrder(at("s", 0), row, null); assert.ok(long(best) <= long(B.orderStops(at("s", 0), row))); assert.deepEqual(best.map((x) => x.id).sort(), ["a", "b", "c", "d"]);
  assert.deepEqual(B.bestOrder(at("s", 0), [at("a", 0.01), at("b", -0.012)], at("end", 0.05)).map((x) => x.id), ["b", "a"], "the school is east, so the west one goes first");
  assert.deepEqual(B.bestOrder(null, [], null), []);
  assert.equal(B.bearing(at("", 0), at("", 0.01)), 90); assert.equal(B.facing([[-15.4, 28.3], [-15.39, 28.3]]), 0); assert.equal(B.facing([[-15.4, 28.3]], [[-15.4, 28.3], [-15.41, 28.3]]), 180, "standing at the start: along the way"); assert.equal(B.facing([]), 0);
  const stop = [{ id: "a", at: [-15.4, 28.3] as [number, number] }]; const near = { lat: -15.4003, lng: 28.3, accuracy: 10 };
  assert.deepEqual(B.stopsHere(near, stop, []), ["a"]); assert.deepEqual(B.stopsHere(near, stop, ["a"]), []); assert.deepEqual(B.stopsHere({ ...near, speed: 14 }, stop, []), [], "driving past"); assert.deepEqual(B.stopsHere({ ...near, accuracy: 200 }, stop, []), [], "not sure where it is"); assert.deepEqual(B.stopsHere({ ...near, lat: -15.402 }, stop, []), []);
  // What the service answers: slow parts by place on the line, kept when the line is thinned.
  const line = (n: number) => Array.from({ length: n }, (_, i) => [28 + i / 1e4, -15] as [number, number]); const cong = (n: number, f: (i: number) => string) => Array.from({ length: n - 1 }, (_, i) => f(i));
  const w = R.readWay({ code: "Ok", routes: [{ duration: 700, duration_typical: 500, geometry: { coordinates: line(6) }, legs: [{ duration: 700, distance: 900, summary: "Great East Road", annotation: { congestion: ["low", "heavy", "heavy", "severe", "unknown"] } }] }] }, 1)!;
  assert.deepEqual([w.jams, w.late, w.via, w.dists], [[[2, 1, 3], [3, 3, 4]], 200, "Great East Road", [900]]);
  const big = R.readWay({ code: "Ok", routes: [{ geometry: { coordinates: line(4000) }, legs: [{ duration: 9, annotation: { congestion: cong(4000, (i) => (i >= 2000 && i < 2600 ? "heavy" : "low")) } }] }] }, 1)!;
  assert.equal(big.jams!.length, 1); const [, a0, b0] = big.jams![0]; assert.ok(Math.abs(big.line[a0][1] - 28.2) < 0.001 && Math.abs(big.line[b0][1] - 28.26) < 0.001, "the same place on the thinned line"); assert.ok(b0 < big.line.length);
  assert.equal(R.readWay({ code: "Ok", routes: [{ geometry: { coordinates: line(6) }, legs: [{ duration: 1, annotation: { congestion: ["heavy"] } }] }] }, 1)!.jams, undefined, "words that don't fit the line are left out");
  const dark = R.readWay({ code: "Ok", routes: [{ duration: 1314, duration_typical: 1140, geometry: { coordinates: line(6) }, legs: [{ duration: 1314, annotation: { congestion: cong(6, () => "unknown") } }] }] }, 1)!; assert.equal(dark.jams, undefined, "Lusaka: not known is not light traffic"); assert.equal(dark.late, 174);
  assert.deepEqual(R.readOrder({ code: "Ok", waypoints: [{ waypoint_index: 0 }, { waypoint_index: 2 }, { waypoint_index: 1 }] }, 3), [0, 2, 1]); assert.equal(R.readOrder({ code: "Ok", waypoints: [{ waypoint_index: 0 }, { waypoint_index: 0 }] }, 2), null);
  assert.deepEqual(L.roadsOf({ lat: 0, lng: 0 }, [{ id: "x", lat: 0, lng: 0.01 }, { id: "y", lat: 0, lng: 0.02 }], { line: [], legs: [60, 90], dists: [1500, 1600] }), { x: { s: 60, m: 1500, d: 1112 }, y: { s: 150, m: 3100, d: 2224 } }, "through the stop before it");

  // A morning trip in the database, with a stand-in for Mapbox that is slow on the straight-line order.
  const { db, s, eq, a } = await world("wa", "wb"); const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning(); const school = { lat: -15.4, lng: 28.36 }; await db.update(s.schools).set(school).where(eq(s.schools.id, a.sid));
  const kids = await db.insert(s.students).values(["Ada", "Ben", "Cho"].map((n, i) => ({ schoolId: a.sid, admissionNo: `W${i}`, firstName: n, lastName: "Z", classId: cls.id, status: "active", admittedOn: "2026-01-10" })) as any).returning();
  const [route] = await db.insert(s.routes).values({ schoolId: a.sid, name: "East" }).returning(); const spot = [0.01, 0.02, 0.03].map((x) => ({ lat: -15.4, lng: 28.3 + x })); const start = { lat: -15.4, lng: 28.3 };
  const places = await db.insert(s.transportAllocations).values(kids.map((k: any, i: number) => ({ schoolId: a.sid, studentId: k.id, routeId: route.id, fromDay: "2026-01-01", ...spot[i] }))).returning(); const [A, Be, C] = places.map((p: any) => p.id);
  const [trip] = await db.insert(s.busTrips).values({ schoolId: a.sid, routeId: route.id, driverUserId: a.user.id, driverName: "Moses", kind: "pickup", ...start }).returning(); const get = async () => (await db.select().from(s.busTrips).where(eq(s.busTrips.id, trip.id)))[0];
  let plan = (await P.planTrip(db, a.sid, a.today, trip.id, start))!; assert.deepEqual(plan.stops.map((p) => p.id), [A, Be, C], "no service: in a straight line east"); assert.deepEqual(plan.end, [school.lat, school.lng]); assert.deepEqual(plan.line.at(-1), [school.lat, school.lng], "the morning way ends at the school"); assert.equal(plan.road, false);
  const http = await import("node:http"); const asked: string[] = []; const srv = http.createServer((q, res) => {
    asked.push(q.url ?? ""); res.setHeader("content-type", "application/json"); const u = new URL(q.url!, "http://x"); const pts = u.pathname.split("/").at(-1)!.split(";").map((p) => p.split(",").map(Number));
    if (u.pathname.startsWith("/optimized-trips")) return res.end(JSON.stringify({ code: "Ok", waypoints: pts.map((_, i) => ({ waypoint_index: [0, 2, 1, 3, 4][i] })) }));
    const jam = pts.length > 2 && pts[1][0] < pts[2][0] && pts.length === 5; // the straight-line order meets the jam
    res.end(JSON.stringify({ code: "Ok", routes: [{ duration: 1, geometry: { coordinates: pts }, legs: pts.slice(1).map(() => ({ duration: jam ? 600 : 300, distance: 2000, annotation: { congestion: [jam ? "severe" : "low"] } })) }] })); });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok)); process.env.MAPBOX_TOKEN = "pk.test"; process.env.MAPBOX_TEST_URL = `http://127.0.0.1:${(srv.address() as any).port}`;
  try {
    plan = (await P.planTrip(db, a.sid, a.today, trip.id, start))!; assert.deepEqual(plan.stops.map((p) => [p.id, p.s]), [[Be, 300], [A, 600], [C, 900]], "round the jam is faster"); assert.equal(plan.road, true); assert.deepEqual(plan.jams, []);
    assert.ok(asked.some((x) => /optimized-trips\/v1\/mapbox\/driving-traffic\/.*source=first&destination=last&roundtrip=false/.test(x))); assert.ok(asked.some((x) => /directions\/v5\/mapbox\/driving-traffic\/.*annotations=congestion/.test(x)));
    let now = await get(); assert.deepEqual(now.roads[C], { s: 900, m: 6000, d: 3216 }, JSON.stringify(now.roads));
    // The bus reaches Ben's stop: ticked off, and the next minute's way leaves it out.
    await L.recordPosition(a, trip.id, { ...spot[1], accuracy: 8, speed: 1 }); now = await get(); assert.deepEqual(now.plan?.done, [Be]);
    await db.update(s.busTrips).set({ roadsAt: null }).where(eq(s.busTrips.id, trip.id)); asked.length = 0; assert.equal(await L.refreshRoads(db, a.sid, trip.id, a.today), true); assert.equal(asked.length, 1, "one question a minute"); now = await get();
    assert.deepEqual(Object.keys(now.roads).sort(), [A, C].sort()); assert.equal(now.plan!.line.length, 4, "the bus, two stops, the school"); assert.deepEqual(now.plan!.done, [Be]); assert.deepEqual(now.plan!.start, [start.lat, start.lng]);
    const way = (await L.driverWay(a, trip.id, true))!; assert.equal(way.next?.id, A); assert.equal(way.ways?.length, 1); assert.equal(way.minutes[A], 5); assert.equal(await L.driverWay(a, route.id, true), null, "only the driver's own trip");
    plan = (await P.planTrip(db, a.sid, a.today, trip.id, spot[1], true))!; assert.equal(plan.stops[0].id, Be, "done stops keep their place"); assert.deepEqual(plan.done, [Be]); assert.equal(plan.stops.length, 3); assert.deepEqual(plan.start, [start.lat, start.lng], "still where the trip began");
    // Going home: the bus starts at the school and doesn't come back to it on the plan.
    const [home] = await db.insert(s.busTrips).values({ schoolId: a.sid, routeId: route.id, driverUserId: a.user.id, driverName: "Moses", kind: "dropoff" }).returning(); plan = (await P.planTrip(db, a.sid, a.today, home.id, null))!; assert.deepEqual(plan.start, [school.lat, school.lng]); assert.equal(plan.end, undefined); assert.equal(plan.stops.length, 3);
    // Before the start: the same order, the roads to the first stop, and nothing saved.
    const n1 = (await db.select().from(s.busTrips)).length; const pre = (await P.previewTrip(db, a.sid, a.today, route.id, "pickup", start, "en"))!; assert.deepEqual([pre.first.id, pre.order.length, pre.ways.length, pre.road, pre.seconds], [Be, 3, 1, true, 1200]); assert.equal(pre.first.name, "Ben Z"); assert.equal((await db.select().from(s.busTrips)).length, n1);
    // Every child done: the driver goes home, and families no longer see the bus.
    await db.update(s.busTrips).set({ endedAt: new Date() }).where(eq(s.busTrips.id, trip.id)); await db.update(s.routes).set({ startLat: -15.35, startLng: 28.2 }).where(eq(s.routes.id, route.id)); await db.update(s.busTrips).set({ lat: school.lat, lng: school.lng, at: new Date(), plan: { ...plan, done: [A, Be] } }).where(eq(s.busTrips.id, home.id));
    const family = { ...a, role: "parent", isStaff: false, children: [kids[0]] } as any; assert.equal((await L.driverWay(a, home.id, false))!.next?.id, C); assert.equal((await L.liveFor(family)).trips.length, 1);
    await db.update(s.busTrips).set({ plan: { ...plan, done: [A, Be, C] } }).where(eq(s.busTrips.id, home.id)); assert.deepEqual((await L.driverWay(a, home.id, false))!.next, { id: "home", lat: -15.35, lng: 28.2 }); assert.equal((await L.liveFor(family)).trips.length, 0, "the driver's way home is private"); assert.equal((await L.liveFor(a)).trips.length, 1, "the school still sees the bus");
  } finally { delete process.env.MAPBOX_TOKEN; delete process.env.MAPBOX_TEST_URL; srv.close(); }
});

test("the bus learns from its trips: real minutes, the drivers' own road, slow places, the best order; and texts parents by itself", async () => {
  const G = await import("../src/lib/bus-learn"); const L = await import("../src/lib/bus-live"); const P = await import("../src/lib/bus-plan"); const D = await import("../src/lib/bus-learned"); const M = await import("../src/lib/sms");
  type Pt = [number, number]; const p = (x: number, y = 0) => ({ lat: -15.4 + y, lng: 28.3 + x, accuracy: 10, speed: 0 });
  // One part of a trip: the clock starts when the bus leaves the stop and ends at the next; the time it stood is kept apart.
  let leg: any = null, driven: any = null; const go = (x: number, t: number, to: Pt | null = null) => { const r = G.nextLeg(leg, p(x), t, to, [-15.4, 28.3]); leg = r.leg; driven = r.driven; };
  go(0, 1000); go(0.0001, 1030); go(0, 1060); go(0.002, 1090); go(0.005, 1120); go(0.01, 1160, [-15.4, 28.31]); assert.equal(driven.seconds, 100); assert.equal(driven.wait, 60); assert.ok(Math.abs(driven.metres - 1072) < 5, String(driven.metres)); assert.deepEqual(driven.line[0].slice(2), [0]);
  assert.deepEqual(leg.from, [-15.4, 28.31]); go(0.012, 1200); go(0.015, 1500); go(0.02, 1530, [-15.4, 28.32]); assert.equal(driven, null, "five minutes without a position: not learned"); go(0.022, 1500); assert.equal(leg.last, 1530, "an older position changes nothing");
  leg = null; go(0.05, 1); assert.equal(leg, null, "not at the start: waits for the first stop");
  const from = p(0), to = p(0.01); const k = (seconds: number, est: number | null = 100, wait = 30) => ({ trip: "t", from, to, seconds, est, road: true, wait });
  assert.equal(G.usualFactor([k(150), k(150), k(150), k(150)], true, from, to), 1, "four drives: not enough yet"); const five = [k(150), k(140), k(160), k(150), k(900)]; assert.equal(G.usualFactor(five, true, from, to), 1.5, "one bad day doesn't count"); assert.equal(G.usualFactor(five, false, from, to), 1, "straight-line guesses are another matter"); assert.equal(G.usualFactor(five, true, to, from), 1, "nor the way back");
  assert.equal(G.usualWait(five, from), 30); assert.equal(G.usualWait(five, to), 0); assert.deepEqual(G.realLegs(five, [from, to], [200], true), [300]); assert.deepEqual(G.realLegs([], [from, to], [200], true), [200]);
  const crawl = (trip: string, slow: number) => ({ trip, line: Array.from({ length: 21 }, (_, i) => [-15.4, 28.3 + i * 0.001, i * 12 + (i > 10 ? slow : 0)] as [number, number, number]) });
  assert.deepEqual(G.slowPlaces([crawl("a", 120), crawl("b", 120)]), [], "two trips: not yet"); const sl = G.slowPlaces([crawl("a", 120), crawl("b", 150), crawl("c", 180), crawl("d", 0)]); assert.equal(sl.length, 1); assert.ok(Math.abs(sl[0].lng - 28.3105) < 0.0006, String(sl[0].lng)); assert.ok(sl[0].s > 130 && sl[0].s < 165, String(sl[0].s));
  assert.deepEqual(G.slowPlaces([crawl("a", 120), crawl("b", 150), crawl("c", 180), ...["d", "e", "f", "g"].map((x) => crawl(x, 0))]), [], "slow on fewer than half of the trips");
  const u = G.usedRoads([crawl("a", 0), crawl("b", 20), crawl("c", 40)], p(0.01)); assert.equal(u.length, 1); assert.equal(u[0].n, 3); assert.ok(Math.abs(u[0].seconds - 140) < 5, "the rest of the way from here: " + u[0].seconds); assert.deepEqual(G.usedRoads([crawl("a", 0), crawl("b", 0), crawl("c", 0)], p(0.01, 0.01)), [], "the bus is on another road");

  // Six mornings in the database: the drivers go round by the north, which takes less time than the service says for its own road.
  const { db, s, eq, a, b } = await world("la", "lb"); const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning(); const school = { lat: -15.4, lng: 28.33 }; await db.update(s.schools).set(school).where(eq(s.schools.id, a.sid));
  const fam = await db.insert(s.parents).values([{ schoolId: a.sid, name: "Mrs A", phone: "0977000001" }, { schoolId: a.sid, name: "Mrs B", phone: "0977000002" }]).returning();
  const kids = await db.insert(s.students).values(["Ada", "Ben"].map((n, i) => ({ schoolId: a.sid, admissionNo: `L${i}`, firstName: n, lastName: "Z", classId: cls.id, parentId: fam[i].id, status: "active", admittedOn: "2026-01-10" })) as any).returning();
  const [route] = await db.insert(s.routes).values({ schoolId: a.sid, name: "East" }).returning(); const spot = [{ lat: -15.4, lng: 28.31 }, { lat: -15.4, lng: 28.32 }]; const start = { lat: -15.4, lng: 28.3 };
  const [A, B] = (await db.insert(s.transportAllocations).values(kids.map((c: any, i: number) => ({ schoolId: a.sid, studentId: c.id, routeId: route.id, fromDay: "2026-01-01", ...spot[i] }))).returning()).map((x: any) => x.id);
  const drive = async (day: number, secs: number, sid = a) => { // round by the north to each stop, then to the school
    const [trip] = await db.insert(s.busTrips).values({ schoolId: sid.sid, routeId: route.id, driverUserId: sid.user.id, driverName: "Moses", kind: "pickup" }).returning(); await P.planTrip(db, sid.sid, sid.today, trip.id, start); let t = Date.UTC(2026, 0, day, 5);
    for (const [x0, x1] of [[0, 0.01], [0.01, 0.02], [0.02, 0.03]]) for (let i = 0; i <= 10; i++) { const y = Math.min(i, 10 - i, 3) * 0.001; const r = await L.recordPosition(sid, trip.id, { lat: -15.4 + y, lng: 28.3 + x0 + ((x1 - x0) * i) / 10, accuracy: 8, speed: i % 10 ? 9 : 0 }, new Date(t)); assert.ok(r.ok); t += (secs / 10) * 1000; }
    await db.update(s.busTrips).set({ endedAt: new Date() }).where(eq(s.busTrips.id, trip.id)); return (await db.select().from(s.busTrips).where(eq(s.busTrips.id, trip.id)))[0];
  };
  const first = await drive(5, 400); assert.equal(first.leg, null, "at the school nothing more is followed"); assert.deepEqual(first.plan!.done, [A, B]); let legs = await db.select().from(s.busLegs).where(eq(s.busLegs.schoolId, a.sid)); assert.equal(legs.length, 3, "start to Ada, Ada to Ben, Ben to the school");
  assert.ok(legs.every((x: any) => x.seconds === 400 && x.est > 190 && x.est < 210 && !x.road && x.line.length >= 10), JSON.stringify(legs.map((x: any) => [x.seconds, x.est, x.line.length]))); assert.ok(!JSON.stringify(legs).includes("Moses") && !JSON.stringify(legs).includes(a.user.id), "no driver is named");
  // Nobody wrote anything: the school never chose, has 3 SMS, so both parents are texted that the bus is near, once each.
  let sms = await db.select().from(s.smsMessages).where(eq(s.smsMessages.schoolId, a.sid)); assert.equal(sms.length, 0, "no SMS bought: none sent, and the trip isn't stopped");
  assert.equal((await db.select().from(s.alerts).where(eq(s.alerts.schoolId, a.sid))).filter((x: any) => /SMS are finished/.test(x.title)).length, 0, "a school that never used SMS isn't bothered");
  const [before] = await db.select().from(s.busTrips).where(eq(s.busTrips.id, first.id)); assert.ok(before.plan!.stops.every((x: any, i: number) => Math.abs(x.s - 201 * (i + 1)) <= 3), "the first plan is the plain guess: " + JSON.stringify(before.plan!.stops));
  await db.insert(s.designPurchases).values({ schoolId: a.sid, item: "sms-3", price: 1, amount: 1, currency: "ZMW", status: "approved", reference: "x" } as any); await drive(6, 400);
  sms = await db.select().from(s.smsMessages).where(eq(s.smsMessages.schoolId, a.sid)); assert.deepEqual(sms.map((x: any) => x.to).sort().map((x: string) => x.slice(-9)), ["977000001", "977000002"], JSON.stringify(sms)); assert.ok(sms.every((x: any) => x.kind === "bus" && x.userName === "Transport" && /The bus is about \d+ minutes? from (Ada|Ben)'s pick-up point/.test(x.body)), sms[0].body);
  await drive(7, 400); sms = await db.select().from(s.smsMessages).where(eq(s.smsMessages.schoolId, a.sid)); assert.equal(sms.length, 3, "one SMS left: one parent still gets it"); const short = async () => (await db.select().from(s.alerts).where(eq(s.alerts.schoolId, a.sid))).filter((x: any) => /SMS are finished/.test(x.title)); assert.equal((await short()).length, 1, "the administrator hears it");
  await drive(8, 400); assert.equal((await short()).length, 1, "once a day"); await db.update(s.schools).set({ sms: { bus: false } }).where(eq(s.schools.id, a.sid)); assert.equal(M.smsAuto({}).bus, true); assert.equal(M.smsAuto({ bus: false }).bus, false); assert.equal(M.smsAuto({}).busStart, false);
  // Four trips in, the guess is still plain; after the fifth the minutes are the bus's own.
  const planNow = async () => { const [t] = await db.insert(s.busTrips).values({ schoolId: a.sid, routeId: route.id, driverUserId: a.user.id, driverName: "Moses", kind: "pickup", endedAt: new Date() }).returning(); return (await P.planTrip(db, a.sid, a.today, t.id, start))!; };
  await drive(9, 400); const plan = await planNow(); assert.ok(Math.abs(plan.stops[0].s - 400) <= 4, "the first stop in 400 seconds, not 200: " + plan.stops[0].s); assert.ok(plan.stops[0].raw! < 210, "what was said is kept apart");
  assert.equal((await D.knownOf(db, a.sid, route.id, "dropoff")).length, 0, "mornings and afternoons apart"); assert.equal((await D.knownOf(db, b.sid, route.id, "pickup")).length, 0, "another school learns nothing from this one"); assert.deepEqual((await D.learnedOf(db, a.sid, route.id, "pickup")).trips, 5);
  // Another order driven every day joins the race.
  const spots = [{ id: A, ...spot[0] }, { id: B, ...spot[1] }]; assert.deepEqual((await D.drivenOrders(db, a.sid, route.id, "pickup", spots)).map((o: any) => o.map((x: any) => x.id)), [[A, B]]); assert.deepEqual(await D.drivenOrders(db, a.sid, route.id, "pickup", [...spots, { id: "new", ...spot[0] }] as any), [], "a new child on the route: the old order says nothing");
  // The drivers' own road is offered with its turns, when it is faster than the service's.
  const http = await import("node:http"); const asked: string[] = []; const srv = http.createServer((q, res) => { asked.push(q.url ?? ""); res.setHeader("content-type", "application/json"); const u = new URL(q.url!, "http://x"); const pts = u.pathname.split("/").at(-1)!.split(";").map((x) => x.split(",").map(Number));
    const via = u.searchParams.get("waypoints"); res.end(JSON.stringify({ code: "Ok", routes: [{ duration: 900, duration_typical: 840, geometry: { coordinates: via ? pts : [pts[0], [(pts[0][0] + pts.at(-1)![0]) / 2, -15.41], pts.at(-1)] }, legs: (via ? [0] : pts.slice(1)).map(() => ({ duration: 900, distance: 2000, summary: via ? "North Road" : "South Road", steps: [{ distance: 1000, name: "x", maneuver: { type: "turn", modifier: "left", instruction: "Turn left." } }] })) }] })); });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok)); process.env.MAPBOX_TOKEN = "pk.test"; process.env.MAPBOX_TEST_URL = `http://127.0.0.1:${(srv.address() as any).port}`;
  try {
    const pre = (await P.previewTrip(db, a.sid, a.today, route.id, "pickup", start, "en"))!; assert.deepEqual(pre.ways.map((w: any) => [w.via, !!w.own]), [["North Road", true], ["South Road", false]], JSON.stringify(pre.ways)); assert.equal(pre.ways[0].legs[0], 460, "400 as driven, and the minute the traffic adds today"); assert.equal(pre.ways[0].known, 5); assert.ok(pre.ways[0].guide, "with its turns"); assert.equal(pre.learned.trips, 5);
    assert.ok(asked.some((x) => /waypoints=0%3B\d+/.test(x)), asked.join("\n")); const { whyThis } = await import("../src/lib/bus-guide"); const { guideWords } = await import("../src/lib/bus"); assert.match(whyThis(pre.ways, 0, guideWords((x) => x)), /^Take North Road\. It is 7 minutes faster than South Road\. .*Your bus took this road on 5 of its last trips, usually in 7 minutes\./);
  } finally { delete process.env.MAPBOX_TOKEN; delete process.env.MAPBOX_TEST_URL; srv.close(); }
  for (let d = 12; d < 20; d++) await drive(d, 400); legs = await db.select().from(s.busLegs).where(eq(s.busLegs.schoolId, a.sid)); assert.equal(legs.length, 30, "the last ten of each part are kept");
});

test("the voice: turns, sentences said once, leaving the way, and why this way", async () => {
  const G = await import("../src/lib/bus-guide"); const { guideWords } = await import("../src/lib/bus"); const w = guideWords((x) => x);
  const g = G.readGuide([{ distance: 1000, name: "A", maneuver: { type: "depart", instruction: "Drive east." }, voiceInstructions: [{ distanceAlongGeometry: 1000, announcement: "Drive east." }, { distanceAlongGeometry: 400, announcement: "In 400 meters, turn left." }, { distanceAlongGeometry: 50, announcement: "Turn left." }] },
    { distance: 500, name: "B Road", maneuver: { type: "turn", modifier: "left", instruction: "Turn left onto B Road." }, voiceInstructions: [{ distanceAlongGeometry: 40, announcement: "You have arrived." }] }, { distance: 0, maneuver: { type: "arrive", instruction: "You have arrived." } }])!;
  assert.equal(g.long, 1500); assert.deepEqual(g.turns.map((t) => [t.at, t.side]), [[1000, "left"], [1500, ""]]); assert.deepEqual(g.say.map((x) => x[0]), [0, 600, 950, 1460]); assert.equal(G.readGuide([]), undefined); assert.equal(G.readGuide([{ distance: 5 }]), undefined, "a service without words");
  // About 1000 m east, then 500 m north.
  const k = 1 / (111_320 * Math.cos((15 * Math.PI) / 180)), line: [number, number][] = [[-15, 28], [-15, 28 + 1000 * k], [-15 + 500 / 110_574, 28 + 1000 * k]]; const way = { line, legs: [200], guide: g }; const p = (m: number, side = 0) => ({ lat: -15 + side / 110_574, lng: 28 + m * k });
  let r = G.guideNow(way, p(5), 0, -1); assert.equal(r.text, "Drive east."); assert.equal(r.turn?.text, "Turn left onto B Road."); assert.ok(Math.abs(r.to - 995) < 8, String(r.to)); assert.equal(r.off, false);
  r = G.guideNow(way, p(300), r.at, r.say); assert.equal(r.text, null, "said once"); r = G.guideNow(way, p(620), r.at, r.say); assert.equal(r.text, "In 400 meters, turn left."); assert.equal(G.guideNow(way, p(640), r.at, r.say).text, null);
  r = G.guideNow(way, p(960), r.at, r.say); assert.equal(r.text, "Turn left."); r = G.guideNow(way, { lat: -15 + 480 / 110_574, lng: 28 + 1000 * k }, 1300, r.say); assert.equal(r.text, "You have arrived.");
  r = G.guideNow(way, p(500, -200), 480, 0); assert.equal(r.off, true); assert.equal(r.text, null, "no turns from another road"); assert.equal(G.guideNow(way, p(940), 0, 0).text, null, "340 m late: that sentence is no use any more");
  const north = { line: line.map(([a, b]) => [a + 0.01, b] as [number, number]), legs: [150], via: "North Road" }; const same = { ...way, via: "A" };
  assert.ok(G.sameWay(line, line) === 1 && G.sameWay(line, north.line) < 0.3); assert.deepEqual(G.keepWay(same, [north, same], false), { pick: 1, changed: false }, "50 seconds isn't worth changing for");
  assert.deepEqual(G.keepWay(same, [{ ...north, legs: [60] }, same], false), { pick: 0, changed: true }); assert.deepEqual(G.keepWay(same, [{ ...north, legs: [60] }, same], true), { pick: 1, changed: false }, "the driver's own choice stays"); assert.deepEqual(G.keepWay(same, [north], false), { pick: 0, changed: true }, "the old way is gone");
  assert.equal(G.whyThis([{ ...north, legs: [600] }, { ...same, legs: [840], late: 240 }], 0, w), "Take North Road. It is 4 minutes faster than A. Traffic makes A 4 minutes slower than usual."); assert.equal(G.whyThis([{ ...same, late: 180 }], 0, w), "Take A. Traffic adds about 3 minutes on this way."); assert.equal(G.whyThis([north, { ...same, legs: [160] }], 0, w), "Take North Road. It takes about the same time as A.");
  assert.deepEqual([4, 87, 430, 1840].map(G.nice), ["10 m", "90 m", "450 m", "1.8 km"]);
});

test("the 3D map: places along a way, what is left of it, flyovers once each, and roads as wide as their kind", async () => {
  const M = await import("../src/lib/map3d"); type LL = [number, number]; const near = (a: number, b: number, by: number, say = "") => assert.ok(Math.abs(a - b) <= by, `${say} ${a} is not ${b}`);
  const k = 1 / (111_320 * Math.cos((15.4 * Math.PI) / 180)), at = (east: number, north = 0): LL => [-15.4 + north / 110_574, 28.3 + east * k]; const same = (a: LL, b: LL, by = 1.5) => near(M.far(a, b), 0, by, `${a} and ${b}:`);
  // 1000 m east, then 500 m north
  const line = [at(0), at(1000), at(1000, 500)], st = M.milestones(line); near(st[2], 1500, 1); same(M.along(line, 1200, st).at, at(1000, 200)); near(M.along(line, 1200, st).dir, 0, 0.5); near(M.along(line, 400, st).dir, 90, 0.5); same(M.along(line, -5, st).at, line[0], 0.01); same(M.along(line, 9999, st).at, line[2], 0.01);
  const n = M.nearest(line, at(600, 12), 0, st); near(n.m, 600, 1); near(n.off, 12, 0.5); near(M.nearest(line, at(600, 12), 1100, st).m, 1012, 1, "not further back"); assert.deepEqual([[350, 10], [10, 350], [90, 90]].map(([a, b]) => M.turnBy(a, b)), [20, -20, 0]);
  same(M.moved(at(0), 90, 100), at(100)); same(M.moved(at(0), 0, 10, 5), at(5, 10)); same(M.fork([at(0), at(500), at(500, 400)], line), at(500, 95), 3); same(M.fork([at(0), at(500), at(500, 400)], line, true), at(500, 225), 3); same(M.fork(line, line), at(750), 2);
  const way = { line, legs: [200], guide: { long: 1500 } }; assert.deepEqual(M.left(way, 1000, 400), { m: 900, s: 120 }); assert.deepEqual(M.left(way, 1500, 0), { m: 0, s: 0 }); assert.deepEqual(M.left({ line, legs: [200] }, 0, 0), { m: 0, s: 0 }); same(M.turnAt({ ...way, guide: { long: 1650 } }, 1100), at(1000), 2);
  // A bridge of 100 m between two roads, over a street: it stands 5.8 m high, the road climbs to it over 50 m on both sides
  const road = (line: LL[], bridge = false) => ({ line, bridge, w: 9 }); const before = road([at(-200), at(0)]), after = road([at(100), at(300)]), under = road([at(50, -100), at(50, 100)]);
  const check = (parts: ReturnType<typeof road>[], from = 50) => { const d = M.decks([before, after, under, ...parts]); assert.equal(d.length, 1); near(d[0].from, from, 1); near(d[0].to - d[0].from, 100, 1); assert.equal(d[0].top, 5.8); return d[0]; };
  const d = check([road([at(0), at(100)], true)]); near(M.bridgeHeight(d, 0), 0, 0.01); near(M.bridgeHeight(d, 25), 2.9, 0.1); near(M.bridgeHeight(d, 100), 5.8, 0.01); near(M.bridgeHeight(d, d.len), 0, 0.01);
  check([road([at(0), at(100)], true), road([at(100), at(0)], true), road([at(30), at(100)], true)]); check([road([at(0), at(60)], true), road([at(40), at(100)], true)]); check([road([at(0), at(100)], true), road([at(-20, 80), at(-20)])], 20); // a side street joins 20 m before the bridge: level there
  assert.deepEqual(M.decks([road([at(0), at(12)], true)]).map((x) => [x.top, x.from]), [[0, 0]], "a stream: level with the road"); near(M.onLine(d.line, d.stones, at(50, 2), 95)!, 100, 1, "on the bridge"); assert.equal(M.onLine(d.line, d.stones, at(50, 2), 0), null, "under it"); assert.equal(M.onLine(d.line, d.stones, at(50, 12), 90), null, "beside it");
  // Every kind of road has its own width, and the style only uses what it has
  assert.deepEqual([{ class: "primary" }, { class: "trunk", oneway: 1 }, { class: "tertiary", ramp: 1 }, { class: "secondary" }, { class: "minor" }, { class: "service", service: "parking_aisle" }, { class: "service" }].map(M.roadKind), ["main2", "main1", "ramp", "mid2", "minor", "yard", "service"]); assert.ok(M.roadWidth({ class: "primary" }) > M.roadWidth({ class: "minor" }));
  const look = M.style3d(-15.4) as any, all = [...look.layers, ...M.labels("fr")]; assert.equal(new Set(all.map((x: any) => x.id)).size, all.length); assert.ok(all.every((x: any) => x.type === "background" || look.sources[x.source])); assert.doesNotMatch(JSON.stringify(all), /null|NaN/); near(M.pxPerMetre(18, 0) * 40_075_016.686, 512 * 2 ** 18, 1);
});

test("bursaries and sibling discounts: what comes off which lines, and never more than the lines", async () => {
  const D = await import("../src/lib/discounts");
  const lines = [{ category: "fees", amount: 1000 }, { category: "boarding", amount: 500 }];
  const half = { id: "a1", name: "CDF bursary", kind: "percent" as const, value: 50, covers: "fees" as const, used: 0 };
  assert.deepEqual(D.discountsFor(lines, { awards: [half], sibling: null, together: false }), [{ kind: "bursary", name: "CDF bursary", awardId: "a1", percent: 50, amount: 500, byType: { fees: 500 } }], "a fees-only bursary leaves boarding alone");
  const sib = { percent: 10, place: 2, covers: "all" as const };
  assert.deepEqual(D.discountsFor(lines, { awards: [], sibling: sib, together: false }), [{ kind: "sibling", percent: 10, place: 2, amount: 150, byType: { fees: 100, boarding: 50 } }]);
  assert.deepEqual(D.discountsFor(lines, { awards: [half], sibling: sib, together: false }).map((d) => [d.kind, d.amount]), [["bursary", 500]], "only the larger of the two");
  assert.deepEqual(D.discountsFor(lines, { awards: [{ ...half, value: 5 }], sibling: sib, together: false }).map((d) => [d.kind, d.amount]), [["sibling", 150]]);
  assert.deepEqual(D.discountsFor(lines, { awards: [half], sibling: sib, together: true }).map((d) => [d.kind, d.amount]), [["bursary", 500], ["sibling", 100]], "together, the sibling discount is taken from what is left");
  const fixed = { id: "a2", name: "Staff child", kind: "amount" as const, value: 800, covers: "fees" as const, used: 0 };
  assert.equal(D.discountsFor(lines, { awards: [fixed], sibling: null, together: false })[0].amount, 800);
  assert.equal(D.discountsFor(lines, { awards: [{ ...fixed, used: 600 }], sibling: null, together: false })[0].amount, 200, "a fixed amount once a term");
  assert.deepEqual(D.discountsFor(lines, { awards: [{ ...fixed, used: 800 }], sibling: null, together: false }), [], "used up");
  assert.equal(D.discountsFor(lines, { awards: [{ ...fixed, value: 5000 }, { ...half, id: "a3" }], sibling: null, together: true }).reduce((n, d) => n + d.amount, 0), 1000, "never more than the fees");
  assert.deepEqual(D.discountsFor([{ category: "uniform", amount: 300 }], { awards: [half], sibling: null, together: false }), [], "nothing to take it from");
  const third = D.discountsFor([{ category: "fees", amount: 100 }, { category: "fees", amount: 33.33 }], { awards: [], sibling: { percent: 15, place: 3, covers: "fees" }, together: false })[0];
  assert.equal(third.amount, 20, "rounded to the cent: 15% of 133.33"); assert.equal(third.byType!.fees, 20);
  // Sibling rules and order
  const r = D.feeRules({ sibling: [10, 15, 20] }); assert.deepEqual([1, 2, 3, 4, 6].map((p) => D.siblingPercent(r, p)), [0, 10, 15, 20, 20]);
  assert.deepEqual(D.feeRules({ sibling: [150, -3, "x"] as any, siblingCovers: "odd" as any }), { sibling: [100, 0, 0], siblingCovers: "fees", together: false });
  assert.equal(D.siblingsOn(D.feeRules({})), false); assert.equal(D.siblingPercent(D.feeRules({ sibling: [10] }), 5), 10, "one rule covers every younger child");
  const kids = [{ id: "y", level: 1, birthDate: "2019-01-01", admissionNo: "3" }, { id: "o", level: 5, birthDate: "2015-01-01", admissionNo: "1" }, { id: "t2", level: 1, birthDate: "2018-06-01", admissionNo: "2" }];
  assert.deepEqual(D.familyOrder(kids).map((k) => k.id), ["o", "t2", "y"], "highest class first, then the older child");
  assert.ok(D.awardCovers({ fromDay: "2026-05-01", untilDay: null }, "2026-01-10", "2026-04-10") === false && D.awardCovers({ fromDay: "2026-03-01", untilDay: "2026-03-02" }, "2026-01-10", "2026-04-10"));
  // Commission is worked out on what was really charged
  const net = D.netLines(lines, [{ kind: "bursary", amount: 500, byType: { fees: 500 } }, { kind: "manual", amount: 30 }]);
  assert.deepEqual(net, { lines: [{ category: "fees", amount: 500 }, { category: "boarding", amount: 500 }], spread: 30 });
});

test("payment plans: parts, what is paid and missed, and when families are reminded", async () => {
  const D = await import("../src/lib/discounts");
  const parts = D.splitPlan(1000, 3, "2026-01-31");
  assert.deepEqual(parts, [{ n: 1, dueOn: "2026-01-31", amount: 333.33 }, { n: 2, dueOn: "2026-02-28", amount: 333.33 }, { n: 3, dueOn: "2026-03-31", amount: 333.34 }], "a month apart, the cents on the last part");
  assert.equal(D.checkPlan(parts, 1000, "2026-01-01"), null);
  assert.match(D.checkPlan(parts, 999, "2026-01-01")!, /add up/); assert.match(D.checkPlan([parts[0]], 333.33, "2026-01-01")!, /at least two/);
  assert.match(D.checkPlan([parts[1], parts[0]], 666.66, "2026-01-01")!, /after the one before/); assert.match(D.checkPlan(parts, 1000, "2026-02-01")!, /before the invoice/);
  const st = D.planState(parts, 400, "2026-03-01");
  assert.deepEqual(st.map((p) => [p.state, p.paid]), [["paid", 333.33], ["missed", 66.67], ["due", 0]]);
  assert.equal(D.behind(st, "2026-03-01"), 266.66);
  assert.deepEqual(D.planState(parts, 100, "2026-01-10").map((p) => p.state), ["part", "due", "due"]);
  assert.deepEqual(D.planState(parts, 5000, "2026-06-01").map((p) => p.state), ["paid", "paid", "paid"]);
  const told = (p: any, b: string | null = null, l: string | null = null) => ({ ...p, toldBefore: b, toldLate: l });
  const now = D.planState(parts, 333.33, "2026-02-26");
  assert.deepEqual(D.toRemind(now.map((p) => told(p)), "2026-02-26", "2026-03-01"), [{ n: 2, late: false }], "3 days before; the paid part is left alone; the far one waits");
  assert.deepEqual(D.toRemind(now.map((p) => told(p, "2026-02-26")), "2026-02-26", "2026-03-01"), [], "once");
  const late = D.planState(parts, 0, "2026-02-02");
  assert.deepEqual(D.toRemind(late.map((p) => told(p, "2026-01-28")), "2026-02-02", "2026-02-05"), [{ n: 1, late: true }], "a missed part, once more");
  assert.equal(D.addMonthsDay("2026-12-31", 2), "2027-02-28");
});

test("billing takes off bursaries and sibling discounts, and plan reminders go out once", async () => {
  const { db, s, eq, a, b } = await world("plana", "planb"); const { discountMaker, remindPlans } = await import("../src/lib/plans");
  const [c1] = await db.insert(s.classes).values({ schoolId: a.sid, name: "G1", level: 1 }).returning(); const [c5] = await db.insert(s.classes).values({ schoolId: a.sid, name: "G5", level: 5 }).returning();
  const [mum] = await db.insert(s.parents).values({ schoolId: a.sid, name: "Mum", phone: "+260971000001" }).returning();
  const kid = async (name: string, classId: string, born: string, status = "active", sid = a.sid, parentId: string | null = mum.id) => (await db.insert(s.students).values({ schoolId: sid, admissionNo: name, firstName: name, lastName: "B", classId, birthDate: born, parentId, status }).returning())[0];
  const big = await kid("Big", c5.id, "2015-01-01"), mid = await kid("Mid", c1.id, "2018-01-01"), small = await kid("Small", c1.id, "2019-01-01"); await kid("Gone", c5.id, "2012-01-01", "left");
  const [term] = await db.insert(s.terms).values({ schoolId: a.sid, yearId: (await db.select().from(s.years).where(eq(s.years.schoolId, a.sid)))[0]?.id ?? (await db.insert(s.years).values({ schoolId: a.sid, name: "2026", startsOn: "2026-01-01", endsOn: "2026-12-31" }).returning())[0].id, name: "T9", startsOn: "2026-05-01", endsOn: "2026-08-01" }).returning();
  const fees = [{ category: "fees", amount: 1000 }];
  let off = await discountMaker(db, { id: a.sid, feeRules: {} }, term, [big.id, mid.id, small.id], "2026-06-01");
  assert.deepEqual(off(mid.id, fees), [], "no rules, no discount");
  await db.insert(s.bursaries).values([{ schoolId: a.sid, studentId: small.id, name: "Staff child", kind: "amount", value: 600, covers: "fees", fromDay: "2026-01-01" }, { schoolId: a.sid, studentId: big.id, name: "Old", kind: "percent", value: 90, fromDay: "2025-01-01", untilDay: "2025-12-31" }]);
  off = await discountMaker(db, { id: a.sid, feeRules: { sibling: [10, 25] } }, term, [big.id, mid.id, small.id], "2026-06-01");
  assert.deepEqual(off(big.id, fees), [], "the eldest at school pays in full; the one who left doesn't count; an ended bursary is left out");
  assert.deepEqual(off(mid.id, fees).map((d) => [d.kind, d.place, d.amount]), [["sibling", 2, 100]]);
  assert.deepEqual(off(small.id, fees).map((d) => [d.kind, d.amount]), [["bursary", 600]], "the larger: K600 against 25%");
  assert.deepEqual(off(small.id, fees).map((d) => [d.kind, d.amount]), [["sibling", 250]], "a second invoice in the term: the bursary is used up, so the sibling discount is larger");
  const [inv] = await db.insert(s.invoices).values({ schoolId: a.sid, studentId: small.id, number: "INV-B1", title: "Fees", termId: term.id, issuedOn: "2026-05-02", dueOn: "2026-06-01", total: 400, discount: 600, discounts: [{ kind: "bursary", awardId: (await db.select().from(s.bursaries).where(eq(s.bursaries.studentId, small.id)))[0].id, amount: 600, byType: { fees: 600 } }] }).returning();
  off = await discountMaker(db, { id: a.sid, feeRules: {} }, term, [small.id], "2026-06-01"); assert.deepEqual(off(small.id, fees), [], "what earlier invoices of the term took is counted");
  await db.update(s.invoices).set({ cancelled: true }).where(eq(s.invoices.id, inv.id));
  off = await discountMaker(db, { id: a.sid, feeRules: {} }, term, [small.id], "2026-06-01"); assert.equal(off(small.id, fees)[0]?.amount, 600, "a cancelled invoice gives it back");
  off = await discountMaker(db, { id: a.sid, feeRules: {} }, null, [small.id], "2026-06-01"); assert.deepEqual(off(small.id, fees), [], "no term: only percentage bursaries");
  const other = await kid("Other", (await db.insert(s.classes).values({ schoolId: b.sid, name: "B1", level: 1 }).returning())[0].id, "2017-01-01", "active", b.sid, null);
  off = await discountMaker(db, { id: a.sid, feeRules: { sibling: [10] } }, term, [other.id], "2026-06-01"); assert.deepEqual(off(other.id, fees), [], "another school's student gets nothing here");

  // A plan whose first part is missed and second is near
  const today = (await import("../src/lib/format")).today("UTC"); const { addDays } = await import("../src/lib/format");
  const [i2] = await db.insert(s.invoices).values({ schoolId: a.sid, studentId: mid.id, number: "INV-B2", title: "Fees", termId: term.id, issuedOn: addDays(today, -40), dueOn: addDays(today, 30), total: 900, paid: 0 }).returning();
  const [plan] = await db.insert(s.paymentPlans).values({ schoolId: a.sid, invoiceId: i2.id, paidBefore: 0, dueBefore: addDays(today, -10) }).returning();
  await db.insert(s.planParts).values([{ schoolId: a.sid, planId: plan.id, n: 1, dueOn: addDays(today, -5), amount: 300 }, { schoolId: a.sid, planId: plan.id, n: 2, dueOn: addDays(today, 2), amount: 300 }, { schoolId: a.sid, planId: plan.id, n: 3, dueOn: addDays(today, 30), amount: 300 }]);
  const [pu] = await db.insert(s.users).values({ schoolId: a.sid, login: "mum@plan.test", name: "Mum", role: "parent", passwordHash: "x" }).returning(); await db.update(s.parents).set({ userId: pu.id }).where(eq(s.parents.id, mum.id));
  assert.equal(await remindPlans(db, a.sid), 2, "the missed part and the one due in 2 days");
  const parts = await db.select().from(s.planParts).where(eq(s.planParts.planId, plan.id)).orderBy(s.planParts.n);
  assert.deepEqual(parts.map((p) => [!!p.toldBefore, !!p.toldLate]), [[false, true], [true, false], [false, false]]);
  assert.equal(await remindPlans(db, a.sid), 0, "not again within the hour"); assert.equal(await remindPlans(db, a.sid, true), 0, "and nothing twice when forced");
  const told = await db.select().from(s.alerts).where(eq(s.alerts.userId, pu.id)); assert.equal(told.length, 2, "the parent is told in the app"); assert.ok(told.every((n) => n.href === `/app/invoices/${i2.id}`));
  assert.equal((await db.select().from(s.alerts).where(eq(s.alerts.userId, a.user.id))).filter((n) => n.kind === "plan").length, 1, "the school is told a part was missed");
  assert.equal(await remindPlans(db, b.sid, true), 0, "another school has none");
});

test("the AI: what a call costs, each school's allowance, and what each role's assistant may look up", async () => {
  const AI = await import("../src/lib/ai"); const T = await import("../src/lib/ai-tools");
  // Cost in US dollars: a million words in and out on the default model, then the cache's discount and surcharge
  assert.equal(AI.costOf("anthropic/claude-opus-5.6", { inputTokens: 1e6, outputTokens: 1e6 }), 24);
  assert.equal(AI.costOf("anthropic/claude-haiku-5.5", { inputTokens: 1e6, outputTokens: 0 }), 0.1);
  assert.ok(Math.abs(AI.costOf("anthropic/claude-opus-5.6", { inputTokens: 3e6, outputTokens: 0, inputTokenDetails: { noCacheTokens: 1e6, cacheReadTokens: 1e6, cacheWriteTokens: 1e6 } }) - (4 + 0.4 + 5)) < 1e-9);
  assert.equal(AI.costOf("anthropic/claude-opus-5.6", {}), 0);
  // Model and allowance: the school's own, else the platform's, else the default; a model no longer offered falls back
  assert.equal(AI.modelOf({ ai: {} }), AI.DEFAULT_MODEL); assert.equal(AI.modelOf({ ai: { model: "anthropic/claude-haiku-5.5" } }), "anthropic/claude-haiku-5.5"); assert.equal(AI.modelOf({ ai: { model: "gone/model" } }), AI.DEFAULT_MODEL);
  assert.equal(AI.limitOf({ aiLimit: null }, { ai: {} }), 5); assert.equal(AI.limitOf({ aiLimit: null }, { ai: { limit: 12 } }), 12); assert.equal(AI.limitOf({ aiLimit: 0 }, { ai: { limit: 12 } }), 0, "0 stops one school");

  const { db, s, eq, a, b } = await world("aione", "aitwo"); const platform = { ai: { limit: 1 } };
  const prev = process.env.AI_TEST_URL; delete process.env.AI_TEST_URL; delete process.env.AI_GATEWAY_API_KEY; const wasVercel = process.env.VERCEL; delete process.env.VERCEL;
  const who = (x: any, o: object = {}) => ({ ...x, platform, school: { ...x.school, aiLimit: null }, ...o });
  await assert.rejects(AI.readyFor(who(a)), /isn't available/); process.env.AI_TEST_URL = "http://127.0.0.1:9";
  assert.equal(await AI.readyFor(who(a)), AI.DEFAULT_MODEL);
  await AI.recordUse(who(a), "chat", "  How many pupils?  ", "anthropic/claude-opus-5.6", { inputTokens: 100_000, outputTokens: 20_000 }); // 0.40 + 0.40
  const [u] = await db.select().from(s.aiUses).where(eq(s.aiUses.schoolId, a.sid)); assert.equal(u.asked, "How many pupils?"); assert.equal(u.cost, 0.8); assert.equal(u.tokensIn, 100_000); assert.equal(u.userName, a.user.name);
  assert.deepEqual(await AI.monthUse(db, a.sid), { cost: 0.8, n: 1 }); assert.deepEqual(await AI.monthUse(db, b.sid), { cost: 0, n: 0 }, "each school counts its own");
  assert.deepEqual(await AI.monthUse(db, a.sid, new Date(Date.now() - 40 * 864e5)).then((r) => r.n >= 1), true); // older months are counted from their own 1st
  await AI.recordUse(who(a), "lesson", "x", "anthropic/claude-opus-5.6", { inputTokens: 50_000, outputTokens: 0 }); // 0.20: 1.00 in all
  await assert.rejects(AI.readyFor(who(a)), /used this month's AI allowance/, "the allowance is used up");
  assert.equal(await AI.readyFor(who(a, { school: { ...a.school, aiLimit: 3 } })), AI.DEFAULT_MODEL, "the owner gave this school more");
  assert.equal(await AI.readyFor(who(b)), AI.DEFAULT_MODEL, "another school is not stopped");
  delete process.env.AI_TEST_URL; process.env.GROQ_API_KEY = "gsk_test";
  assert.equal(AI.aiConnected("groq/openai/gpt-oss-120b"), true); assert.equal(AI.aiConnected("anthropic/claude-opus-5.6"), false, "a Groq key doesn't reach the gateway"); assert.equal(AI.aiConnected(), true);
  assert.equal(await AI.readyFor(who(b)), "groq/openai/gpt-oss-120b", "with nothing chosen, the model whose key is set"); await assert.rejects(AI.readyFor(who(b, { platform: { ai: { model: "anthropic/claude-opus-5.6" } } })), /isn't available/, "a chosen gateway model needs the gateway"); assert.equal(await AI.readyFor(who(b, { platform: { ai: { model: "groq/openai/gpt-oss-120b" } } })), "groq/openai/gpt-oss-120b");
  delete process.env.GROQ_API_KEY; assert.equal(AI.aiConnected("groq/openai/gpt-oss-120b"), false);
  assert.equal(AI.aiConnected("openai-direct/gpt-6.2-sol"), false); process.env.OPENAI_API_KEY = "sk-test"; assert.equal(AI.aiConnected("openai-direct/gpt-6.2-sol"), true, "the owner's own OpenAI key"); assert.equal(AI.modelOf({ ai: {} }), "openai-direct/gpt-6.2-sol", "the owner's own key comes first");
  assert.equal(AI.aiConnected("groq/openai/gpt-oss-120b"), false, "an OpenAI key doesn't reach Groq"); assert.equal(AI.keyFor("openai-direct/gpt-6-luna"), "OPENAI_API_KEY"); assert.equal(AI.keyFor("anthropic/claude-opus-5.6"), null);
  assert.ok(Math.abs(AI.costOf("openai-direct/gpt-6.2-sol", { inputTokens: 1e6, outputTokens: 1e6 }) - 12) < 1e-9); delete process.env.OPENAI_API_KEY;
  const { APICallError } = await import("ai"); const failSays = (status: number) => AI.aiFailure(new APICallError({ message: "x", url: "u", requestBodyValues: {}, statusCode: status }));
  assert.match(failSays(429), /reached its limit/); assert.match(failSays(413), /new conversation/); assert.match(failSays(401), /isn't available right now/); assert.match(AI.aiFailure(new APICallError({ message: "x", url: "u", requestBodyValues: {}, statusCode: 402 }), true), /key and credit/); assert.match(failSays(500), /didn't answer/); assert.match(AI.aiFailure(new Error("x")), /didn't answer/);
  process.env.AI_TEST_URL = prev ?? ""; if (!prev) delete process.env.AI_TEST_URL; if (wasVercel) process.env.VERCEL = wasVercel;

  // The tools each role gets, and that a teacher sees only their classes
  const [c1, c2] = await db.insert(s.classes).values([{ schoolId: a.sid, name: "Grade 1", level: 1 }, { schoolId: a.sid, name: "Grade 2", level: 2 }]).returning();
  await db.insert(s.students).values([{ schoolId: a.sid, firstName: "Ann", lastName: "One", admissionNo: "A1", classId: c1.id }, { schoolId: a.sid, firstName: "Ben", lastName: "Two", admissionNo: "A2", classId: c2.id }, { schoolId: b.sid, firstName: "Cara", lastName: "Other", admissionNo: "B1" }]);
  const tools = (role: string, o: object = {}) => T.staffTools({ db, sid: a.sid, role, today: "2026-06-01", tz: "UTC", has: () => true, classIds: null, ...o } as any);
  const names = (role: string, o: object = {}) => Object.keys(tools(role, o)).sort();
  const MONEY = ["expenses_summary", "fee_collection", "finance_alerts", "money_compare", "purchasing"];
  const MORE = { admin: ["behaviour", "find_parents", "homework", "hostel", "library", "notices", "online_exams", "receipts", "sms_summary", "timetable", "transport"], teacher: ["behaviour", "find_parents", "homework", "notices", "online_exams", "timetable"], accountant: ["find_parents", "notices", "receipts", "sms_summary", "timetable"], receptionist: ["find_parents", "notices", "sms_summary", "timetable", "transport"] };
  assert.deepEqual(names("admin"), ["admissions", "attendance", "calendar", "compare_classes", "day_summary", "exam_results", "expenses_summary", "fee_collection", "fees_owed", "finance_alerts", "find_students", "inventory", "money_compare", "money_totals", "pupils_at_risk", "purchasing", "school_overview", "staff_list", "staff_report", "student_record", "teaching_materials", "things_to_check", ...MORE.admin].sort());
  assert.deepEqual(names("teacher", { classIds: [c1.id] }), ["attendance", "calendar", "compare_classes", "exam_results", "find_students", "pupils_at_risk", "school_overview", "student_record", "teaching_materials", ...MORE.teacher].sort());
  assert.deepEqual(names("accountant"), ["calendar", ...MONEY, "fees_owed", "find_students", "inventory", "money_totals", "school_overview", "student_record", ...MORE.accountant].sort());
  assert.deepEqual(names("receptionist"), ["admissions", "calendar", "find_students", "inventory", "school_overview", "student_record", ...MORE.receptionist].sort());
  assert.deepEqual(names("proprietor"), [...MONEY, "money_totals", "school_overview"].sort(), "the proprietor sees money, not pupils");
  assert.deepEqual(names("admin", { has: (m?: string) => !m || m === "attendance" }), ["attendance", "calendar", "day_summary", "find_parents", "find_students", "notices", "pupils_at_risk", "school_overview", "sms_summary", "staff_list", "staff_report", "student_record", "teaching_materials", "things_to_check", "timetable"], "a part the plan lacks takes its tools away");
  const run = (t: any, input: object) => t.execute(input, { toolCallId: "1", messages: [] });
  const all = await run(tools("admin").find_students, {}); assert.deepEqual(all.pupils.map((p: any) => p.name), ["Ann One", "Ben Two"], "never another school's pupils");
  assert.equal(JSON.stringify(all).includes("phone"), false, "no phone numbers");
  const mine = await run(tools("teacher", { classIds: [c1.id] }).find_students, {}); assert.deepEqual(mine.pupils.map((p: any) => p.name), ["Ann One"]);
  assert.deepEqual((await run(tools("teacher", { classIds: [c1.id] }).find_students, { className: "Grade 2" })).pupils, [], "not by naming another class");
  assert.deepEqual((await run(tools("teacher", { classIds: [] }).find_students, {})).pupils, [], "a teacher with no class sees nobody");
  const o = await run(tools("admin").school_overview, {}); assert.equal(o.pupils, 2); assert.deepEqual(o.classes.map((c: any) => c.name), ["Grade 1", "Grade 2"]);
  const fees = await run(tools("admin").fees_owed, {}); assert.equal(fees.pupils, 0); assert.equal(fees.owed, 0);

  // The departments: a pupil's record, pupils at risk, money, results, staff, inventory and the day, each from the school's own records
  const [ann, ben] = await db.select().from(s.students).where(eq(s.students.schoolId, a.sid)).orderBy(s.students.firstName);
  const terms = await db.select().from(s.terms).where(eq(s.terms.schoolId, a.sid)); const t1 = terms.find((x) => x.name === "Term 1")!, t2 = terms.find((x) => x.name === "Term 2")!;
  await db.update(s.terms).set({ isCurrent: false }).where(eq(s.terms.schoolId, a.sid)); await db.update(s.terms).set({ isCurrent: true }).where(eq(s.terms.id, t2.id));
  const [maths] = await db.insert(s.subjects).values({ schoolId: a.sid, name: "Mathematics" }).returning();
  const [e1, e2] = await db.insert(s.exams).values([{ schoolId: a.sid, termId: t1.id, name: "End of term 1" }, { schoolId: a.sid, termId: t2.id, name: "Mid term 2" }]).returning();
  await db.insert(s.marks).values([[ann, c1, e1, 80], [ann, c1, e2, 40], [ben, c2, e1, 70], [ben, c2, e2, 72]].map(([p, c, e, score]: any) => ({ schoolId: a.sid, studentId: p.id, classId: c.id, examId: e.id, subjectId: maths.id, score, maxScore: 100 })));
  const days = ["2026-05-25", "2026-05-26", "2026-05-27", "2026-05-28", "2026-05-29", "2026-06-01"];
  await db.insert(s.attendance).values(days.flatMap((day, i) => [{ schoolId: a.sid, studentId: ann.id, classId: c1.id, day, status: i % 2 ? "absent" : "present" }, { schoolId: a.sid, studentId: ben.id, classId: c2.id, day, status: "present" }]));
  await db.insert(s.behaviour).values([{ schoolId: a.sid, studentId: ann.id, kind: "concern", title: "Late with homework", day: "2026-05-20" }, { schoolId: a.sid, studentId: ann.id, kind: "incident", title: "Fight at break", day: "2026-05-28" }]);
  const [inv] = await db.insert(s.invoices).values({ schoolId: a.sid, studentId: ann.id, number: "INV-1", title: "Term 2 fees", issuedOn: "2026-05-01", dueOn: "2026-05-15", total: 1000, paid: 400 }).returning();
  await db.insert(s.payments).values({ schoolId: a.sid, invoiceId: inv.id, studentId: ann.id, number: "R-1", amount: 400, method: "cash", paidOn: "2026-06-01" });
  await db.insert(s.healthVisits).values({ schoolId: a.sid, studentId: ann.id, day: "2026-06-01", complaint: "Malaria test", notes: "private note" });
  const [boss] = await db.select().from(s.staff).where(eq(s.staff.schoolId, a.sid));
  await db.insert(s.leaves).values({ schoolId: a.sid, staffId: boss.id, kind: "sick", fromDay: "2026-06-01", toDay: "2026-06-03", reason: "hospital visit", status: "approved" });
  await db.insert(s.assets).values([{ schoolId: a.sid, name: "Chalk boxes", category: "Stationery", quantity: 2, unitCost: 5 }, { schoolId: a.sid, name: "Desks", category: "Furniture", quantity: 40, unitCost: 50, condition: "repair" }, { schoolId: a.sid, name: "Old radio", quantity: 1, condition: "disposed" }]);
  await db.insert(s.applications).values({ schoolId: a.sid, firstName: "Cleo", lastName: "New", parentName: "Mum New", parentPhone: "0977000000", classId: c1.id });
  await db.insert(s.enquiries).values({ schoolId: a.sid, name: "Mr Ask", phone: "0966000000", message: "Do you have places in Grade 1?", followUpOn: "2026-05-20" });
  await db.insert(s.events).values({ schoolId: a.sid, title: "Sports day", startsOn: "2026-06-10" });
  const said = (v: unknown) => JSON.stringify(v);

  const rec = await run(tools("admin").student_record, { name: "ann" });
  assert.equal(rec.name, "Ann One"); assert.deepEqual(rec.attendance.thisTerm, { term: "Term 2", present: 3, absent: 3 }); assert.deepEqual(rec.results.byTerm.map((r: any) => r.averagePercent), [80, 40]);
  assert.deepEqual(rec.fees, { owesNow: 600, pastDue: 600, billedThisYear: 1000 }); assert.equal(rec.behaviour.length, 2);
  assert.ok(!/Malaria|private note|0977|0966/.test(said(rec)), "no health notes or phone numbers");
  assert.equal((await run(tools("teacher", { classIds: [c1.id] }).student_record, { name: "Ben" })).note, "No pupil matches.", "not a pupil in another teacher's class");
  const acc = await run(tools("accountant").student_record, { name: "A1" }); assert.ok(acc.fees && !acc.results && !acc.attendance && !acc.behaviour, "an accountant sees fees, not marks, attendance or behaviour");
  assert.ok(!(await run(tools("teacher", { classIds: [c1.id] }).student_record, { name: "Ann" })).fees, "a teacher doesn't see fees");
  assert.equal((await run(tools("admin").student_record, { name: "n" })).matches.length, 2, "several matches come back to choose from");

  const risk = await run(tools("admin").pupils_at_risk, {});
  assert.deepEqual(risk.list.map((p: any) => p.name), ["Ann One"], said(risk)); assert.equal(risk.list[0].reasons.length, 4, said(risk.list[0].reasons));
  assert.equal((await run(tools("teacher", { classIds: [c2.id] }).pupils_at_risk, {})).atRisk, 0, "a teacher only sees their own classes");

  const cmp = await run(tools("admin").compare_classes, {}); assert.deepEqual(cmp.classes.map((c: any) => [c.class, c.averagePercent, c.scored50OrMore]), [["Grade 1", 40, 0], ["Grade 2", 72, 1]]);
  assert.deepEqual((await run(tools("teacher", { classIds: [c1.id] }).compare_classes, { termName: "Term 1" })).classes.map((c: any) => c.class), ["Grade 1"]);

  const money = await run(tools("proprietor").money_compare, { first: { from: "2026-05-01", to: "2026-05-31" }, second: { from: "2026-06-01", to: "2026-06-30" } });
  assert.equal(money.first.fees, 0); assert.equal(money.second.fees, 400); assert.equal(money.change.fees.amount, 400);
  const fc = await run(tools("accountant").fee_collection, { from: "2026-05-01", to: "2026-06-30" }); assert.deepEqual(fc.total, { billed: 1000, paid: 400, owed: 600, percentCollected: 40 }); assert.equal(fc.byClass[0].class, "Grade 1");
  assert.ok(Array.isArray((await run(tools("admin").finance_alerts, {})).alerts)); assert.ok((await run(tools("admin").expenses_summary, { from: "2026-01-01", to: "2026-06-30" })).paid);
  assert.deepEqual(await run(tools("admin").purchasing, {}), { purchaseRequests: [], budgetsNow: [] });

  const today = await run(tools("admin").day_summary, {});
  assert.deepEqual(today.pupilAttendance, { classesWithPupils: 2, classesMarked: 2, present: 1, absent: 1 }); assert.deepEqual(today.feesReceived, { receipts: 1, amount: 400 });
  assert.equal(today.healthVisits, 1); assert.equal(today.staffOnLeave.length, 1); assert.equal(today.frontOffice.newApplications >= 0, true); assert.ok(!/Malaria|hospital/.test(said(today)), "how many health visits, never what for; no leave reasons");
  const check = await run(tools("admin").things_to_check, {}); assert.ok(check.items.some((i: any) => i.problem === "Enquiries past their follow-up date" && i.count === 1), said(check));
  assert.ok(!check.items.some((i: any) => /attendance/.test(i.problem)), "both classes took attendance today");
  const adm = await run(tools("receptionist").admissions, {}); assert.equal(adm.applications.new, 1); assert.equal(adm.waiting[0].classWanted, "Grade 1"); assert.equal(adm.followUpsDue.length, 1); assert.ok(!/0977|0966/.test(said(adm)), "no phone numbers");

  const staff = await run(tools("admin").staff_report, { from: "2026-06-01", to: "2026-06-30" }); assert.deepEqual(staff.leave.approvedDaysByKind, { sick: 3 }); assert.ok(!/hospital|salary/i.test(said(staff)), "no leave reasons or pay");
  const inv1 = await run(tools("receptionist").inventory, {}); assert.equal(inv1.items, 2, "disposed items are left out"); assert.equal(inv1.value, 2010); assert.equal(inv1.needRepair[0].name, "Desks"); assert.ok(inv1.note && !inv1.low, "no made-up reorder level");
  assert.deepEqual((await run(tools("receptionist").inventory, { atMost: 5 })).low.map((i: any) => i.name), ["Chalk boxes"]);
  const cal = await run(tools("teacher", { classIds: [c1.id] }).calendar, { from: "2026-06-01", to: "2026-06-30" }); assert.deepEqual(cal.events.map((e: any) => e.title), ["Sports day"]); assert.equal(cal.terms[0].name, "Term 2");
  assert.deepEqual(await run(tools("teacher", { classIds: [c1.id] }).teaching_materials, {}), { syllabus: [], studyMaterials: [] });
  // Another school's assistant finds none of it
  const other = (role: string) => T.staffTools({ db, sid: b.sid, role, today: "2026-06-01", tz: "UTC", has: () => true, classIds: null } as any);
  assert.equal((await run(other("admin").student_record, { name: "Ann" })).note, "No class matches."); assert.equal((await run(other("admin").inventory, {})).items, 0); assert.equal((await run(other("admin").fee_collection, { from: "2026-01-01", to: "2026-12-31" })).total.billed, 0);

  // The owner's assistant: schools as accounts, and the owner's own questions counted apart from any school
  const P = await import("../src/lib/ai-platform"); const owner = P.platformTools(db, { graceDays: 5, currency: "USD" }, "2026-06-01");
  const ov = await run(owner.platform_overview, {}); assert.ok(ov.schools >= 2 && ov.activePupils >= 3, said(ov));
  const look = await run(owner.school_lookup, { name: "aione" }); assert.equal(look.school, "aione"); assert.equal(look.activePupils, 2); assert.ok(!/Ann|Ben/.test(said(look)), "no pupils' names");
  assert.ok((await run(owner.system_health, {})).notKept); assert.ok(Array.isArray((await run(owner.rent_income, { from: "2026-01-01", to: "2026-12-31" })).byMonth)); assert.ok((await run(owner.commission_income, { from: "2026-01-01", to: "2026-12-31" })).byCurrency);
  const before = await AI.monthUse(db, a.sid); await AI.recordOwnerUse(db, { id: a.user.id, name: "Owner" }, "How are we doing?", "anthropic/claude-sonnet-5.6", { inputTokens: 1e6, outputTokens: 0 });
  assert.deepEqual(await AI.ownerMonthUse(db), { cost: 2, n: 1 }); assert.deepEqual(await AI.monthUse(db, a.sid), before, "the owner's questions are not on any school's allowance");
});

test("texts set for later through the AI: prepared, approved only by the one who set it, sent once at its time, and cancelled before", async () => {
  const R = await import("../src/lib/reminders"); const T = await import("../src/lib/ai-tools"); const P = await import("../src/lib/ai-platform"); const { and } = await import("drizzle-orm");
  const { db, s, eq, a, b } = await world("remone", "remtwo");
  // The clock: a time on the school's clock, and back
  assert.equal(R.clockToDate("2026-12-30T08:00", "Africa/Lusaka")!.toISOString(), "2026-12-30T06:00:00.000Z"); assert.equal(R.clockToDate("2026-12-30 08:00", "UTC")!.toISOString(), "2026-12-30T08:00:00.000Z");
  assert.equal(R.clockToDate("tomorrow", "UTC"), null); assert.equal(R.onClock(new Date("2026-12-30T06:00:00Z"), "Africa/Lusaka"), "Wednesday 2026-12-30 08:00");
  const ps = await db.insert(s.parents).values([{ schoolId: a.sid, name: "Mary Banda", phone: "+260971234567" }, { schoolId: a.sid, name: "Mary Phiri", phone: "0961234567" }, { schoolId: a.sid, name: "Nora None" }]).returning();
  await db.insert(s.students).values(ps.map((p, i) => ({ schoolId: a.sid, firstName: ["Abel", "Bwalya", "Chola"][i], lastName: "Kid", admissionNo: `R${i}`, parentId: p.id })));
  const tools = (role: string, o: object = {}) => T.staffTools({ db, sid: a.sid, role, today: "2026-06-01", tz: "UTC", has: () => true, classIds: null, userId: a.user.id, userName: "Grace", country: "Zambia", ...o } as any);
  const run = (x: any, input: object) => x.execute(input, { toolCallId: "1", messages: [] });
  for (const r of ["admin", "accountant", "receptionist", "proprietor"]) assert.ok(tools(r).remind_by_sms, r); for (const r of ["teacher", "librarian", "hostel_manager"]) assert.ok(!tools(r).remind_by_sms, `${r} can't text`);
  const later = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 16); const text = (name: string, sendAt = later) => run(tools("admin").remind_by_sms, { to: "parent", name, message: "remone: fees are due on Friday.", sendAt });
  assert.equal((await text("Mary")).choices.length, 2, "two Marys: the AI asks which"); assert.match((await text("Nora")).error, /no phone number/);
  assert.match((await text("Banda", "2020-01-01T08:00")).error, /already passed/); assert.match((await text("Banda", "next week")).error, /YYYY-MM-DD/);
  const one = await text("Abel"); assert.equal(one.prepared.to, "Mary Banda", "found by the child's name"); assert.equal(one.prepared.phoneEnds, "…567"); assert.ok(!JSON.stringify(one).includes("971234567"), "the AI never gets the number");
  const id = one.prepared.id; const me = { userId: a.user.id, schoolId: a.sid, role: "admin" };
  await db.update(s.smsReminders).set({ sendAt: new Date(Date.now() - 1000) }).where(eq(s.smsReminders.id, id)); assert.equal(await R.sendDueTexts(db), 0, "nothing goes before it is approved");
  assert.ok((await R.approveText(db, { ...me, userId: b.user.id }, id)).error, "only the one who set it approves it"); assert.ok((await R.approveText(db, { ...me, schoolId: b.sid }, id)).error, "not from another school");
  assert.ok((await R.approveText(db, { ...me, role: "teacher" }, id)).error, "nor once they can't use SMS"); assert.match((await R.approveText(db, me, id)).error!, /Not enough SMS/);
  await db.insert(s.designPurchases).values({ schoolId: a.sid, item: "sms-200", amount: 70, currency: "ZMW", method: "mobile", reference: "x", status: "approved", decidedAt: new Date() });
  assert.equal((await R.approveText(db, me, id)).status, "sent", "due already: it goes at once");
  const sent = await db.select().from(s.smsMessages).where(eq(s.smsMessages.ref, `text:${id}`)); assert.equal(sent.length, 1); assert.equal(sent[0].to, "+260971234567"); assert.equal(sent[0].kind, "later"); assert.equal(sent[0].userName, "Grace");
  assert.equal(await R.sendDueTexts(db), 0); assert.equal((await R.approveText(db, me, id)).status, "sent", "approving again sends nothing more");
  // One for later waits, can be cancelled, and then never goes
  const two = (await run(tools("accountant").remind_by_sms, { to: "parent", name: "Phiri", message: "remone: thank you.", sendAt: later })).prepared;
  const acc = { userId: a.user.id, schoolId: a.sid, role: "accountant" }; assert.equal((await R.approveText(db, acc, two.id)).status, "approved");
  assert.deepEqual((await R.waitingTexts(db, a.sid)).map((r) => r.toPhone), ["+260961234567"]); assert.equal((await R.waitingTexts(db, a.sid, b.user.id)).length, 0, "one person's list has only their own");
  const prop = (await run(tools("proprietor").remind_by_sms, { to: "staff", name: "nobody here", message: "x", sendAt: later })); assert.match(prop.error, /Nobody matches/, "the proprietor can text too"); assert.equal(await R.sendDueTexts(db), 0, "not yet");
  assert.ok((await R.cancelText(db, { userId: b.user.id, schoolId: a.sid, role: "accountant" }, two.id)).error, "someone else's, not an administrator");
  assert.equal((await R.cancelText(db, { userId: b.user.id, schoolId: a.sid, role: "admin" }, two.id)).status, "cancelled", "the administrator can");
  await db.update(s.smsReminders).set({ sendAt: new Date(Date.now() - 1000) }).where(eq(s.smsReminders.id, two.id)); assert.equal(await R.sendDueTexts(db), 0); assert.equal((await R.waitingTexts(db, a.sid)).length, 0);
  // The owner texts a school, from the owner's wallet
  await db.update(s.schools).set({ phone: "+260955555555" }).where(eq(s.schools.id, b.sid));
  const owner = P.platformTools(db, { graceDays: 5, currency: "USD" } as any, "2026-06-01", { id: a.user.id, name: "Owner" });
  const o = (await run(owner.remind_school_by_sms, { school: "remtwo", message: "Your rent is due.", sendAt: later })).prepared; assert.equal(o.to, "remtwo");
  const boss = { userId: a.user.id, schoolId: null, role: "owner" }; assert.equal((await R.approveText(db, boss, o.id)).status, "approved");
  assert.ok((await R.approveText(db, me, o.id)).error, "a school can't approve the owner's text");
  await db.update(s.smsReminders).set({ sendAt: new Date(Date.now() - 1000) }).where(eq(s.smsReminders.id, o.id)); assert.equal(await R.sendDueTexts(db), 1);
  const [om] = await db.select().from(s.smsMessages).where(and(eq(s.smsMessages.schoolId, b.sid), eq(s.smsMessages.kind, "owner"))); assert.equal(om.to, "+260955555555");
});

test("texts greet people by the name they gave, and never by a title alone", async () => {
  const { callName, fillSms } = await import("../src/lib/sms-count");
  for (const [typed, greeted] of [["Grace Mwale", "Grace"], ["Mr Banda", "Mr Banda"], ["Mr Joseph Banda", "Mr Banda"], ["MRS. Ruth Sakala", "MRS. Sakala"], ["Dr Phiri", "Dr Phiri"], ["Mr and Mrs Banda", "Mr and Mrs Banda"], ["Mr & Mrs Banda", "Mr & Mrs Banda"], ["Mama Chipo Banda", "Mama Chipo"], ["Bana Chipo", "Bana Chipo"], ["J. Banda", "J. Banda"], ["J Banda", "J Banda"], ["  Agnes   Mushi ", "Agnes"], ["Banda", "Banda"], ["Mr", "Mr"], ["Bridget Mrs", "Bridget"], ["", ""], [null, ""]] as const) assert.equal(callName(typed), greeted, String(typed));
  assert.equal(fillSms("Dear {parent}, places are still open.", { parent: callName("Mr Banda") }), "Dear Mr Banda, places are still open.");
});
test("a graduation reads pasted names, points out the ones to check and never invents a number", async () => {
  const { readNames, fixName, checkNames, gradVars, emptyWords } = await import("../src/lib/graduation");
  assert.deepEqual(readNames("Names\r\n1. Chanda Mwale\r\n2)Mutinta Hamoonga\n\n3 Natasha Ng'andu,\n- *Peter Zulu*\n\u2022 Ruth Phiri\n[12/30, 10:02] Teacher: Joseph Tembo\n(7) Mary-Jane O'Brien"), ["Chanda Mwale", "Mutinta Hamoonga", "Natasha Ng'andu", "Peter Zulu", "Ruth Phiri", "Joseph Tembo", "Mary-Jane O'Brien"]);
  assert.deepEqual(readNames("No\tFirst name\tSurname\n1\tChanda\tMwale\n2\tGrace\tBanda"), ["Chanda Mwale", "Grace Banda"], "columns copied from Excel"); assert.deepEqual(readNames(" \n\n"), []);
  for (const [typed, right] of [["CHANDA MWALE", "Chanda Mwale"], ["natasha ng'andu", "Natasha Ng'andu"], ["NG'ANDU Natasha", "Ng'andu Natasha"], ["MARY-JANE O'BRIEN", "Mary-Jane O'Brien"], ["Ian McDonald", "Ian McDonald"], ["T.J. banda", "T.J. Banda"], ["Mutale wa Mutale", "Mutale wa Mutale"], ["John Phiri III", "John Phiri III"], ["ÉLODIE nyembo", "Élodie Nyembo"]]) assert.equal(fixName(typed), right);
  const row = (key: string, name: string, on = true) => ({ key, name, on, cls: "Grade 12", no: "", born: "", joined: "", session: "2026" }); const list = [row("a", "Chanda Mwale"), row("b", "MWALE Chanda"), row("c", "Grace"), row("d", "Peter Zulu"), row("e", "Peter Zulu", false), row("f", "Ruth phiri")];
  assert.deepEqual([...checkNames(list)], [["a", ["twice"]], ["b", ["twice", "caps"]], ["c", ["odd"]], ["f", ["small"]]], "an unticked name is not a repeat");
  assert.equal(gradVars(list[0], "2026-12-05", "Demo School", "en").serial, ""); assert.equal(gradVars({ ...list[0], no: "0142" }, "2026-12-05", "Demo School", "en").serial, "2026/0142");
  assert.deepEqual(emptyWords("{name}, number {admission_no}, of {class}", [list[0], { ...list[3], no: "7" }]), [{ word: "admission_no", n: 1 }]);
});

test("places by name: found in the app's own list, also when spelled another way, nearest first; others are asked of Photon", async () => {
  const P = await import("../src/lib/places"); const M3 = await import("../src/lib/map3d"); const lusaka = { lat: -15.41, lng: 28.34 }; const real = globalThis.fetch; const asked: string[] = []; let busy = 0;
  assert.ok(P.zambia().length > 8000, "Zambia's places are in the app"); assert.ok(P.zambia().every((x) => P.inZambia(x) && x.name), "all in Zambia, all with a name");
  assert.equal(P.plain("  St. Mary's Sch, Cairo Rd "), "st marys school cairo road"); assert.equal(P.differs("mtendere", "mutendere", 2), 1); assert.equal(P.differs("kabwe", "kitwe", 1), 2, "more than the most is just more"); assert.equal(P.differs("helen", "heeln", 2), 1, "two letters the wrong way round");
  globalThis.fetch = (async (u: string | URL) => { asked.push(String(u)); if (busy-- > 0) return new Response("", { status: 503 }); return Response.json({ features: [{ geometry: { coordinates: [28.30, -15.42] }, properties: { name: "Zebra Corner Shop", osm_key: "shop", osm_value: "kiosk", district: "Kabwata", city: "Lusaka", state: "Lusaka Province" } }, { geometry: { coordinates: [200, 5] }, properties: { name: "Nowhere" } }, { properties: { name: "No point" } }] }); }) as typeof fetch;
  try {
    const names = async (q: string) => (await P.findPlaces(q, lusaka, true)).map((x) => x.name);
    assert.deepEqual((await names("Mtendere East")).slice(0, 2).sort(), ["Mtendere East Market", "Mtendere east clinic"]); assert.equal((await names("Hellen Kaunda"))[0], "Helen Kaunda"); assert.equal((await names("helen k"))[0], "Helen Kaunda", "still typing"); assert.equal((await names("UTH"))[0], "University Teaching Hospital", "by its short name");
    const near = await P.findPlaces("mtendere", lusaka, true); assert.equal(near[0].kind, "area"); assert.ok(near[0].m! < 5000, "the one in Lusaka, not the one in Chipata"); assert.equal((await P.findPlaces("mtendere", P.townOf("Chipata"), true))[0].area, "Chipata", "and in Chipata its own");
    asked.length = 0; await names("kalingalinga"); assert.equal(asked.length, 0, "found here: nobody else is asked"); busy = 1; const z = await P.findPlaces("zebra corner", lusaka, true); assert.equal(z[0].name, "Zebra Corner Shop"); assert.equal(z[0].area, "Kabwata, Lusaka"); assert.equal(z[0].kind, "market"); assert.equal(asked.length, 2, "asked again when it was busy");
    assert.match(asked[1], /q=zebra\+corner&limit=8&lang=en&lat=-15\.4&lon=28\.3&countrycode=ZM$/, "only the words, and about where"); await names("zebra corner"); assert.equal(asked.length, 2, "the same words aren't asked twice"); assert.equal((await P.findPlaces("zebra kopje", lusaka, true, async () => false)).some((x) => x.name === "Zebra Corner Shop"), false, "over the limit: only the app's own"); assert.deepEqual(await names("a"), []);
    assert.equal((await P.findPlaces("helen kaunda", null, false))[0].name, "Zebra Corner Shop", "a school in another country isn't sent to Zambia");
  } finally { globalThis.fetch = real; }
  assert.equal(P.atHome({ country: "Zambia", currency: "USD" }, null), true); assert.equal(P.atHome({ country: null, currency: "ZMW" }, null), true); assert.equal(P.atHome({ country: "Zimbabwe", currency: "USD" }, { lat: -17.83, lng: 31.05 }), false, "Harare"); assert.equal(P.atHome({ country: null, currency: "USD" }, lusaka), true); assert.equal(P.townOf("nowhere at all"), null);
  assert.equal(P.nameOf({ lat: -15.40409, lng: 28.34738 }), "Helen Kaunda Market, Helen Kaunda"); assert.equal(P.nameOf({ lat: 0.3, lng: 32.6 }), null);
  const ids = M3.labels().map((l) => l.id); assert.deepEqual(ids, ["poi", "ref", "street", "area"], "the 3D map names places, streets and areas"); const all = Object.values(M3.POI).flatMap((x) => x.of); assert.equal(new Set(all).size, all.length, "each kind once");
  const { PAGES } = await import("../src/lib/nav"); const B = await import("../src/lib/bus"); for (const r of PAGES["bus/go"].roles) assert.ok(B.FIND_ROLES.includes(r)); assert.ok(!B.FIND_ROLES.includes("student"));
});

test("every route by the names of its places: written pick-up points are found, never saved by themselves, and any child can be next", async () => {
  const P = await import("../src/lib/places"); const L = await import("../src/lib/bus-live"); const BP = await import("../src/lib/bus-plan"); const same = (x: string) => x; const school = { lat: -15.41, lng: 28.34 }; const kid = (id: string, stop: string | null, lat: number | null = null, lng: number | null = null, routeId = "r") => ({ id, stop, lat, lng, routeId });
  assert.equal(P.stopName(kid("a", " Mtendere East ", -15.4, 28.3), same), "Mtendere East", "what the school wrote comes first"); assert.equal(P.stopName(kid("a", null, -15.40409, 28.34738), same), "near Helen Kaunda Market, Helen Kaunda"); assert.equal(P.stopName(kid("a", null), same), "");
  const g = P.guessStops([kid("kal", "Kalingalinga"), kid("east", "Mtendere East"), kid("near", "near Helen Kaunda Market"), kid("who", "Mr Banda's house"), kid("none", null), kid("shop", "Market"), kid("set", "Kabulonga", -15.42, 28.35)], school, true);
  assert.equal(g.get("kal")?.name, "Kalingalinga"); assert.equal(g.get("kal")?.sure, true); assert.match(g.get("east")!.name, /^Mtendere east (market|clinic)$/i); assert.equal(g.get("east")!.sure, false, "a market and a clinic: a person looks"); assert.equal(g.get("near")?.name, "Helen Kaunda Market"); assert.ok(!g.get("who")?.sure && !g.get("shop")?.sure, "a house or just a market is never sure"); assert.ok(!g.has("none") && !g.has("set"));
  const friends = P.guessStops([kid("a", "Blue gate", -15.41, 28.33), kid("b", "blue gate"), kid("c", "Blue gate", -15.4101, 28.3301), kid("d", "Blue Gate", null, null, "other")], school, true); assert.deepEqual([friends.get("b")?.lat, friends.get("b")?.sure], [-15.41, true], "where the others with the same words wait"); assert.ok(!friends.get("d")?.sure, "not another route's"); assert.equal(P.guessStops([kid("a", "Kalingalinga")], null, false).size, 0, "another country: no guess from Zambia's list");
  const { db, s, eq, a } = await world("rho", "tau"); const [cls] = await db.insert(s.classes).values({ schoolId: a.sid, name: "C", level: 1 }).returning(); const [route] = await db.insert(s.routes).values({ schoolId: a.sid, name: "Names road" }).returning(); const at = [[-15.40, 28.33], [-15.41, 28.33], [-15.42, 28.33]]; const places: string[] = [];
  for (const [i, [lat, lng]] of at.entries()) { const [st] = await db.insert(s.students).values({ schoolId: a.sid, firstName: `Kid${i}`, lastName: "Named", admissionNo: `NAME-${i}`, classId: cls.id, status: "active", admittedOn: "2026-01-10" } as any).returning(); const [p] = await db.insert(s.transportAllocations).values({ schoolId: a.sid, studentId: st.id, routeId: route.id, stop: `Place ${i}`, fromDay: "2026-05-01", lat, lng }).returning(); places.push(p.id); }
  const [trip] = await db.insert(s.busTrips).values({ schoolId: a.sid, routeId: route.id, driverUserId: a.user.id, driverName: "Moses", kind: "pickup", lat: -15.39, lng: 28.33, at: new Date() }).returning(); const order = async (first?: string) => (await BP.planTrip(db, a.sid, a.today, trip.id, { lat: -15.39, lng: 28.33 }, !!first, first))!.stops.map((p) => places.indexOf(p.id));
  assert.deepEqual(await order(), [0, 1, 2], "the nearest first"); assert.deepEqual(await order(places[2]), [2, 1, 0], "the child the driver taps is next, then the others from there"); assert.deepEqual((await L.liveFor(a)).trips.find((x) => x.id === trip.id)?.plan?.stops.map((p) => p.name), ["Kid2 · Place 2", "Kid1 · Place 1", "Kid0 · Place 0"], "the school sees the names of the places"); await db.delete(s.busTrips).where(eq(s.busTrips.id, trip.id));
});

test("how the bus moves on the maps: along its road, its nose the way it goes, still while it stands", async () => {
  const V = await import("../src/lib/bus-move"); const M = await import("../src/lib/map3d"); type LL = [number, number]; type XY = [number, number];
  const O: LL = [-15.41, 28.32], KY = 110_574, KX = 111_320 * Math.cos((O[0] * Math.PI) / 180); const at = ([x, y]: XY): LL => [O[0] + y / KY, O[1] + x / KX], xy = ([lat, lng]: LL): XY => [(lng - O[1]) * KX, (lat - O[0]) * KY];
  const turn = (a: number, b: number) => Math.abs(M.turnBy(a, b)), way = (a: XY, b: XY) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1; // the same errors every time
  const long = (r: XY[]) => r.slice(1).reduce((n, c, i) => n + Math.hypot(c[0] - r[i][0], c[1] - r[i][1]), 0); const on = (r: XY[], m: number): XY => { for (let i = 1; i < r.length; i++) { const a = r[i - 1], c = r[i], d = Math.hypot(c[0] - a[0], c[1] - a[1]); if (m <= d) return [a[0] + ((c[0] - a[0]) * m) / d, a[1] + ((c[1] - a[1]) * m) / d]; m -= d; } return r.at(-1)!; };
  const beside = ([x, y]: XY, r: XY[]) => Math.min(...r.slice(1).map((c, i) => { const a = r[i], dx = c[0] - a[0], dy = c[1] - a[1], k = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(a[0] + k * dx - x, a[1] + k * dy - y); }));
  /** Drives road `r`, news every `every` seconds with places wrong by up to `err` metres, on a map that knows `lines`. What was seen, a picture every 1/30 second. */
  const film = (r: XY[], lines: (m: number) => XY[][], { every, err, speed = 10, stand = 0, halt = Infinity, own = false, quiet = false }: { every: number; err: number; speed?: number; /** so many news of standing, `halt` metres on */ stand?: number; halt?: number; own?: boolean; quiet?: boolean }) => {
    let car: import("../src/lib/bus-move").Car | null = null, heading: import("../src/lib/bus-move").Track | null = null, nose = 0, t = 0, last: XY | null = null; const seen: { p: XY; dir: number; moved: number; wrong: number; off: number; still: boolean }[] = []; const total = long(r), stop = Math.min(halt, total), until = Math.ceil(stop / speed / every), news = Math.ceil(total / speed / every) + 1 + stand;
    for (let k = 0; k < news; k++) {
      const parked = stand > 0 && k > until && k <= until + stand, m = parked ? stop : Math.min(k <= until ? stop : total, (k <= until ? k : k - stand) * every * speed), [x, y] = on(r, m), p = at([x + rnd() * err, y + rnd() * err]); const s = quiet ? undefined : parked ? 0 : speed;
      heading = V.track(heading, { lat: p[0], lng: p[1], accuracy: err, speed: s }); car = V.drive(car, { at: p, dir: heading.dir ?? undefined, still: heading.still, fix: k, own }, lines(m).map((l) => V.wayOf(l.map(at))), t); if (car.put) nose = car.nose;
      for (let f = 0; f < every * 30; f++) { t += 1000 / 30; const g = V.placeOf(car, t); nose = V.steer(nose, g.dir, 1000 / 30); const q = xy(g.at), d = last ? Math.hypot(q[0] - last[0], q[1] - last[1]) : 0; seen.push({ p: q, dir: nose, moved: d, wrong: last && d > 0.05 ? turn(way(last, q), nose) : 0, off: beside(q, r), still: parked }); last = q; }
    }
    return seen;
  };
  const share = (x: ReturnType<typeof film>, f: (s: (typeof x)[number]) => boolean) => x.filter(f).length / x.length, most = (x: ReturnType<typeof film>, f: (s: (typeof x)[number]) => number) => Math.max(...x.map(f));
  const town: XY[] = [[0, 0], [300, 0], [300, 400], [700, 400], [700, 150]], back: XY[] = [[0, 0], [500, 0], [500, 500], [500, 0], [0, 0]];
  for (const [name, r] of [["corners", town], ["there and back on the same road", back]] as const) for (const own of [false, true]) {
    const x = film(r, () => [r], { every: own ? 1 : 10, err: 8, stand: own ? 30 : 6, halt: r === back ? 1000 : 480, own }), say = `${name}, ${own ? "own phone" : "parents"}`; const go = x.filter((s) => !s.still), rest = x.filter((s) => s.still).slice(own ? 90 : 330);
    assert.ok(share(go, (s) => s.wrong > 30) < 0.02, `${say}: the nose points where it goes (${share(go, (s) => s.wrong > 30)})`); assert.ok(most(x, (s) => s.off) < 1, `${say}: on its road (${most(x, (s) => s.off)})`);
    assert.ok(share(go.slice(own ? 60 : 330), (s) => s.moved > 0.02) > (own ? 0.8 : 0.93), `${say}: it keeps driving (${share(go.slice(own ? 60 : 330), (s) => s.moved > 0.02)})`); assert.ok(rest.length > 100 && rest.reduce((n, s) => n + s.moved, 0) < 1 && most(rest, (s) => turn(s.dir, rest[0].dir)) < 2, `${say}: standing still`);
    const end = x.at(-1)!; assert.ok(Math.hypot(end.p[0] - r.at(-1)![0], end.p[1] - r.at(-1)![1]) < 22, `${say}: it gets there`);
  }
  // standing, though its place jumps 40 m and the direction worked out from that is nonsense
  for (const w of [[V.wayOf(town.map(at))], []]) { let c = V.drive(null, { at: at([150, 0]), dir: 90, fix: 1 }, w, 0); c = V.drive(c, { at: at([200, 0]), dir: 90, still: true, fix: 2 }, w, 5000); const q = V.placeOf(c, 20_000); [[165, -12, 200], [232, 14, 310], [168, 9, 20], [204, 38, 0]].forEach(([x, y, dir], i) => { c = V.drive(c, { at: at([x, y]), dir, still: true, fix: 3 + i }, w, 20_000 + i * 10_000); const g = V.placeOf(c, 29_000 + i * 10_000); assert.ok(turn(g.dir, 90) < 3 && M.far(g.at, q.at) < 40, `${w.length ? "on the road" : "no road"}: ${xy(g.at)} facing ${g.dir}`); }); }
  // standing at the end of a road it will come back along: along the road, not across it
  { const x = film(back, () => [back], { every: 10, err: 5, stand: 5, halt: 1000 }), q = x.filter((s) => s.still).slice(400); assert.ok(most(q, (s) => turn(s.dir, 0)) < 10, `it stops with its nose along the road (${most(q, (s) => turn(s.dir, 0))})`); }
  // a way that crosses itself, and a place nearer to the other road: it doesn't jump over
  { const eight: XY[] = [[0, 0], [600, 0], [600, 300], [300, 300], [300, -300]]; const w = V.wayOf(eight.map(at)); for (const [p, dir, m] of [[[290, 6], 90, 290], [[296, 9], 88, 296], [[306, 12], 180, 1488], [[294, -14], 180, 1514]] as const) { const c = V.drive(null, { at: at(p as unknown as XY), dir, fix: 1 }, [w], 0); assert.ok(Math.abs(c.m - m) < 8 && turn(c.nose, dir) < 5, `where the way crosses itself: ${p} going ${dir} is at ${c.m}`); } }
  // the way is asked again on the road, and then begins where the bus is: the bus on the map is still on its way there, and doesn't cut the corner
  const cut = (m: number): XY[][] => { const from = Math.floor(m / 200) * 200; let left = from; const out: XY[] = []; for (let i = 1; i < town.length; i++) { const d = Math.hypot(town[i][0] - town[i - 1][0], town[i][1] - town[i - 1][1]); if (left < d) { if (!out.length) out.push(on(town, from)); out.push(town[i]); } left -= d; if (left < 0) left = 0; } return out.length > 1 ? [out] : [town.slice(-2)]; };
  const again = film(town, cut, { every: 10, err: 6 }); assert.ok(share(again, (s) => s.off > 8) < 0.12, `a new way (${share(again, (s) => s.off > 8)})`); assert.ok(share(again, (s) => s.wrong > 30) < 0.03, `its nose (${share(again, (s) => s.wrong > 30)})`);
  // the driver takes the road the other way than planned: nose first, not backwards
  const against = film(town, () => [[...town].reverse()], { every: 1, err: 5, own: true }); assert.ok(share(against.slice(120), (s) => s.wrong > 30) < 0.03, `against the plan (${share(against.slice(120), (s) => s.wrong > 30)})`); assert.ok(most(against, (s) => s.off) < 1);
  // no road known, and a phone that never says how fast it is: bends, not sideways slides
  for (const every of [1, 10]) { const free = film([[0, 0], [400, 0], [800, 250]], () => [], { every, err: 5, own: every === 1, quiet: true }); assert.ok(share(free.slice(every * 60), (s) => s.wrong > 35) < 0.06, `no road, every ${every} s (${share(free.slice(every * 60), (s) => s.wrong > 35)})`); }
  // the rules one by one
  const line = V.wayOf(town.map(at)); const c0 = V.drive(null, { at: at([100, 12]), fix: 1 }, [line], 0); assert.ok(beside(xy(c0.goal), town) < 0.1 && turn(c0.nose, 90) < 1 && c0.put, "at first: put on its road, along it"); assert.equal(V.drive(c0, { at: at([160, 0]), fix: 1 }, [line], 1000).long, 0, "the same news twice moves nothing");
  const c1 = V.drive(c0, { at: at([200, 0]), fix: 2, dir: 90 }, [line], 10_000); assert.ok(Math.abs(c1.long - 100) < 1 && V.driving(c1, 12_000) && !V.driving(c1, 21_000)); assert.ok(Math.abs(xy(V.placeOf(c1, 10_000 + c1.ms / 2).at)[0] - 150) < 1, "half the time, half the way");
  const far = V.drive(c1, { at: at([9000, 0]), fix: 3 }, [line], 20_000); assert.ok(far.put && far.long === 0, "far away: put there, not driven through the town"); assert.ok(turn(V.drive(null, { at: at([400, 400]), dir: 270, fix: 1 }, [line], 0).nose, 270) < 1, "driving against the way");
  assert.deepEqual([[350, 10], [10, 350]].map(([a, b]) => Math.round(V.steer(a, b, 10_000))), [10, 350], "turns the short way");
  const T = (was: import("../src/lib/bus-move").Track | null, p: XY, more: object = {}) => V.track(was, { lat: at(p)[0], lng: at(p)[1], accuracy: 8, ...more }); let k = T(null, [0, 0]); assert.equal(k.dir, null); k = T(k, [5, 0]); assert.equal(k.dir, null, "5 m say nothing"); k = T(k, [20, 0]); assert.equal(k.dir, 90);
  k = T(k, [20, 25], { speed: 0 }); assert.deepEqual([k.dir, k.still], [90, true], "standing, its place 25 m off: the same direction"); k = T(k, [22, 30], { speed: 9, heading: 12 }); assert.equal(k.dir, 12, "the phone's own direction"); k = T(k, [22, 60], { speed: 9, heading: NaN }); assert.equal(k.dir, 0, "none: from its places"); k = T(k, [40, 60], { speed: 9, accuracy: 60 }); assert.equal(k.dir, 0, "a place that may be 60 m wrong turns nothing");
  const B = await import("../src/lib/bus"); const tr = [at([0, 0]), at([100, 0])]; assert.equal(B.addToTrail(tr, { lat: at([125, 0])[0], lng: at([125, 0])[1], speed: 0 }).length, 2, "drift is not a road"); assert.equal(B.addToTrail(tr, { lat: at([125, 0])[0], lng: at([125, 0])[1], speed: 8, accuracy: 8 }).length, 3); assert.equal(B.addToTrail(tr, { lat: at([140, 0])[0], lng: at([140, 0])[1], speed: 8, accuracy: 55 }).length, 2); assert.equal(B.facing([at([0, 0]), at([100, 0]), at([100, 16])]), 81, "16 m further say little: from the place before"); assert.deepEqual([B.stands(0), B.stands(5), B.stands(null)], [true, false, undefined]);
});

test("search engines: every public page is listed once, and nothing private", async () => {
  const { getDb, s } = await import("../src/db"); const S = await import("../src/lib/seo"); const { inArray } = await import("drizzle-orm"); const db = await getDb(); const day = (n: number) => new Date(Date.now() + n * 864e5); const iso = (n: number) => day(n).toISOString().slice(0, 10);
  const was = process.env.APP_URL; process.env.APP_URL = "https://school.test/"; const ids: string[] = [];
  try {
    const add = async (slug: string, more: object) => { const [x] = await db.insert(s.schools).values({ name: slug, slug, email: `${slug}@x.test`, trialEndsAt: day(20), ...more } as typeof s.schools.$inferInsert).returning(); ids.push(x.id); return x; };
    const told = await add("seo-told", { about: "We teach." }); await add("seo-empty", {}); const demo = await add(S.UNLISTED[0], { about: "Made up." }); const over = await add("seo-over", { about: "Gone.", trialEndsAt: day(-3) }); const stopped = await add("seo-stopped", { about: "Stopped.", suspendedAt: day(-1) });
    const note = async (schoolId: string, title: string, audience: string, on: string) => (await db.insert(s.notices).values({ schoolId, title, body: "x", audience, publishOn: on } as typeof s.notices.$inferInsert).returning())[0].id;
    const out = await note(told.id, "Open day", "public", iso(-1)), inside = await note(told.id, "Staff only", "staff", iso(-1)), later = await note(told.id, "Next month", "public", iso(30)), gone = await note(over.id, "Old", "public", iso(-9)), made = await note(demo.id, "Made up", "public", iso(-1)); void stopped;
    const list = await (await import("../src/app/sitemap")).default(), urls = list.map((x) => x.url); assert.equal(new Set(urls).size, urls.length, "each once"); assert.ok(urls.every((u) => u.startsWith("https://school.test")), "one address");
    for (const u of ["", "/fr", "/sw", "/zambia", "/signup", "/login", "/s/seo-told", `/s/seo-told/news/${out}`]) assert.ok(urls.includes("https://school.test" + u), `listed: ${u}`);
    for (const u of ["seo-empty", "seo-over", "seo-stopped", `/s/${demo.slug}`, inside, later, gone, made, "/app", "/platform"]) assert.ok(!urls.some((x) => x.includes(u)), `not listed: ${u}`);
    assert.deepEqual(list[0].alternates?.languages, { en: "https://school.test", fr: "https://school.test/fr", sw: "https://school.test/sw", "x-default": "https://school.test" });
    const shown = (p: string) => S.pageFor(p, "x", "x").robots === undefined; assert.deepEqual([`/s/${demo.slug}`, `/s/${demo.slug}/news`, `/s/${demo.slug}/news/1`, `/s/${demo.slug}-two`, "/s/seo-told", "/"].map(shown), [false, false, false, true, true, true], "the demo school's pages say they are not for search engines");
    const robots = await (await import("../src/app/robots")).default(); assert.equal(robots.sitemap, "https://school.test/sitemap.xml"); const no = [(robots.rules as { disallow: string[] }).disallow].flat(); assert.ok(["/app/", "/platform", "/momo/"].every((x) => no.includes(x)) && !no.some((x) => "/apple-icon.png".startsWith(x) || "/s/x".startsWith(x) || "/files/1".startsWith(x)), "the pictures and the schools' pages stay open");
    assert.ok(!S.factsOf({ name: "</script><script>alert(1)" }).dangerouslySetInnerHTML.__html.includes("<"), "a school's words can't leave the facts"); assert.deepEqual([{ about: " " }, { about: "x" }].map((x) => S.hasSite(x, { facilities: [], programmes: [] })), [false, true]);
    assert.equal(await S.webAddress(), "https://school.test", "without the last /"); assert.deepEqual(["SchoolDesk", "SchoolDesk Zambia", "Zambia Schools"].map(S.publicName), ["SchoolDesk Zambia", "SchoolDesk Zambia", "Zambia Schools"], "the country once");
  } finally { if (was === undefined) delete process.env.APP_URL; else process.env.APP_URL = was; if (ids.length) { await db.delete(s.notices).where(inArray(s.notices.schoolId, ids)); await db.delete(s.schools).where(inArray(s.schools.id, ids)); } }
});
test("a school's own website address: what is accepted, who a visitor's address belongs to, and where its pages are", async () => {
  const { mainHost, ownHost, ownRoute, readDomain } = await import("../src/lib/domain"); const app = "https://www.schooldesk.example/";
  for (const x of ["sunriseschool.com", " https://www.SunriseSchool.com/about?x=1 ", "http://sunriseschool.com:8080", "www.sunriseschool.com."]) assert.equal(readDomain(x, app), "sunriseschool.com", x);
  assert.equal(readDomain("sunrise.co.zm", app), "sunrise.co.zm"); assert.equal(readDomain("écoleavenir.com", app), "xn--coleavenir-96a.com");
  for (const x of ["", "sunrise", "head@sunrise.com", "sun rise.com", "127.0.0.1", "localhost", "schooldesk.example", "www.schooldesk.example", "x.vercel.app", "javascript:alert(1)", "-a.com", "a_b.com"]) assert.equal(readDomain(x, app), null, x);
  assert.equal(mainHost(app), "schooldesk.example"); assert.equal(mainHost(undefined), null); assert.equal(mainHost("nonsense"), null);
  assert.equal(ownHost("WWW.sunriseschool.com:443", app), "sunriseschool.com");
  for (const h of ["schooldesk.example", "www.schooldesk.example", "school-nine.vercel.app", "localhost:3000", "127.0.0.1:3000", "[::1]:3000", "", null]) assert.equal(ownHost(h, app), null, String(h));
  assert.equal(ownHost("sunriseschool.com", undefined), null, "nothing changes until APP_URL is set");
  for (const x of ["/", "/news", "/news/1", "/application", "/fr", "/sw.js"]) assert.equal(ownRoute(x), "site", x);
  for (const x of ["/files/1", "/_next/static/a.js", "/visit", "/site-check", "/robots.txt", "/sitemap.xml"]) assert.equal(ownRoute(x), "same", x);
  for (const x of ["/login", "/app", "/app/students", "/platform", "/auth/google", "/s/another-school", "/privacy", "/zambia"]) assert.equal(ownRoute(x), "main", x);
  const { GET } = await import("../src/app/site-main/route"); const before = process.env.APP_URL; process.env.APP_URL = app; const go = (to: string) => GET(new Request("https://sunriseschool.com/login", { headers: { "x-main-page": to } }));
  try {
    assert.equal(go("/login?back=/app/fees").headers.get("location"), "https://www.schooldesk.example/login?back=/app/fees"); assert.equal(go("/app").status, 307);
    for (const x of ["//evil.example/login", "https://evil.example/login", "/\\evil.example", "/news", ""]) { const r = go(x); assert.equal(r.status, 404, x); assert.equal(r.headers.get("location"), null); }
  } finally { if (before === undefined) delete process.env.APP_URL; else process.env.APP_URL = before; }
});
test("visits on a school's own address count for that school, and two schools can't have the same address", async () => {
  const { getDb, s } = await import("../src/db"); const { eq } = await import("drizzle-orm"); const { createSchool } = await import("../src/lib/setup"); const { recordVisit } = await import("../src/lib/visits"); const db = await getDb();
  const make = (name: string, email: string) => createSchool(db, { name, email, currency: "ZMW", timezone: "Africa/Lusaka", adminName: "Head", passwordHash: "x", trialDays: 30, today: "2026-06-01" } as any);
  const { school: a } = await make("Own Address School", "own-a@test.local"); const { school: b } = await make("Second School", "own-b@test.local");
  await db.update(s.schools).set({ domain: "ownaddress.test" }).where(eq(s.schools.id, a.id));
  await assert.rejects(async () => { await db.update(s.schools).set({ domain: "ownaddress.test" }).where(eq(s.schools.id, b.id)); });
  const before = process.env.APP_URL; process.env.APP_URL = "https://schooldesk.example";
  try {
    const seen = (path: string, host: string, ip: string) => recordVisit(db, { path, host, ip, ref: "", first: true, ua: "Mozilla/5.0 (Windows NT 10.0) Chrome/131", country: "ZM" });
    assert.equal(await seen("/", "www.ownaddress.test", "1.1.1.1"), true); assert.equal(await seen("/news", "ownaddress.test", "1.1.1.1"), true);
    assert.equal(await seen("/", "nobody.test", "1.1.1.1"), false, "an address of no school"); assert.equal(await seen("/news", "schooldesk.example", "1.1.1.1"), false, "the platform has no news page");
    const rows = await db.select().from(s.visits).where(eq(s.visits.schoolId, a.id)); assert.deepEqual(rows.map((r) => r.path).sort(), [`/s/${a.slug}`, `/s/${a.slug}/news`]);
  } finally { if (before === undefined) delete process.env.APP_URL; else process.env.APP_URL = before; }
});
