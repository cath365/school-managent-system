/* npm test. Uses an empty database in memory, so your own data is never touched. */
process.env.PGLITE_DIR = "memory"; delete process.env.DATABASE_URL;
import test from "node:test";
import assert from "node:assert/strict";
import { ALL_MODULES, addMonths, modulesFor, nextPeriod, rentState } from "../src/lib/access";
import { gradeOf, rank, subjectPercents } from "../src/lib/grades";
import { invoiceState, payslipFor } from "../src/lib/money";
import { parseCsv, toCsv } from "../src/lib/csv";
import { translateMessage, translator } from "../src/lib/i18n";

const at = (d: string) => new Date(`${d}T00:00:00Z`);
const school = (o: object = {}) => ({ trialEndsAt: at("2026-03-31"), paidUntil: null as Date | null, suspendedAt: null as Date | null, ...o });

test("a trial opens everything, then locks with no grace days", () => {
  const on = rentState(school(), 5, at("2026-03-10")); assert.equal(on.state, "trial"); assert.equal(on.open, true); assert.equal(on.daysLeft, 21);
  assert.deepEqual(modulesFor("trial", []), ALL_MODULES);
  const off = rentState(school(), 5, at("2026-04-01")); assert.equal(off.state, "expired"); assert.equal(off.open, false);
});
test("a paying school gets its plan, then grace days, then locks", () => {
  const x = school({ paidUntil: at("2026-06-30") });
  assert.equal(rentState(x, 5, at("2026-05-01")).state, "active"); assert.equal(rentState(x, 5, at("2026-07-03")).state, "grace"); assert.equal(rentState(x, 5, at("2026-07-06")).state, "expired");
  assert.deepEqual(modulesFor("active", ["exams"]), ["exams"]);
  assert.equal(rentState({ ...x, suspendedAt: at("2026-05-01") }, 5, at("2026-05-02")).open, false);
});
test("paying early never loses days", () => {
  const p = nextPeriod(school(), "monthly", at("2026-03-10")); assert.equal(p.start.toISOString().slice(0, 10), "2026-03-31"); assert.equal(p.end.toISOString().slice(0, 10), "2026-04-30");
  const late = nextPeriod(school({ paidUntil: at("2026-06-30") }), "yearly", at("2026-08-15")); assert.equal(late.start.toISOString().slice(0, 10), "2026-08-15"); assert.equal(late.end.toISOString().slice(0, 10), "2027-08-15");
  assert.equal(addMonths(at("2026-01-31"), 1).toISOString().slice(0, 10), "2026-02-28");
});
test("grades, weights and shared places", () => {
  const scale = [{ name: "A", minPercent: 80, points: 1, remark: null }, { name: "F", minPercent: 0, points: 9, remark: null }, { name: "B", minPercent: 60, points: 2, remark: null }];
  assert.equal(gradeOf(80, scale)?.name, "A"); assert.equal(gradeOf(79.4, scale)?.name, "B"); assert.equal(gradeOf(10, scale)?.name, "F");
  const m = (studentId: string, examId: string, score: number, maxScore = 100) => ({ studentId, subjectId: "maths", examId, score, maxScore });
  const p = subjectPercents([m("a", "mid", 25, 50), m("a", "end", 100), m("b", "end", 80), m("c", "end", 40)], { mid: 40, end: 60 });
  assert.equal(Math.round(p.get("a")!.get("maths")!), 80); assert.equal(Math.round(p.get("b")!.get("maths")!), 80);
  const r = rank(p); assert.equal(r.get("a")!.place, 1); assert.equal(r.get("b")!.place, 1); assert.equal(r.get("c")!.place, 3);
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
