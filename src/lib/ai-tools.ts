import "server-only";
/* What the staff assistant can look up. Read only, and only what this person may already see in the app:
   a teacher sees their own classes, the proprietor sees money but no pupils, and each tool needs its part of the plan.
   Phone numbers, medical notes, leave reasons and pay are never sent.
   The tools come in the school's departments: administration, pupils, money, results, teaching, staff and inventory.
   Each one is there only when the person's role may open the same records in the app and the school's plan has that part.
   Money reports reuse lib/proprietor.ts, so the assistant gives the same numbers as the dashboards. */
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { s } from "@/db";
import type { Module } from "./access";
import type { Ctx } from "./core";
import { teacherClassIds } from "./core";
import { expenseOverview, feesByClass, feesByMethod, financeAlerts, moneyIn } from "./proprietor";
import { budgetUse } from "./approvals";
import { smsLeft } from "./sms";
import { REMIND_ROLES, proposeSchoolText } from "./reminders";

/** The least a tool needs from the person asking. */
export type ToolCtx = Pick<Ctx, "db" | "sid" | "role" | "today" | "tz"> & { has: (m?: Module | null) => boolean; classIds: string[] | null; userId?: string; userName?: string; country?: string | null };
export const toolCtx = async (ctx: Ctx): Promise<ToolCtx> => ({ db: ctx.db, sid: ctx.sid, role: ctx.role, today: ctx.today, tz: ctx.tz, has: ctx.has, classIds: await teacherClassIds(ctx), userId: ctx.user.id, userName: ctx.user.name, country: ctx.school.country });

const PUPILS = ["admin", "teacher", "receptionist", "accountant", "librarian", "hostel_manager"];
const STAFF = ["admin", "teacher", "accountant", "librarian", "receptionist", "hostel_manager"];
const MONEY_VIEW = ["admin", "accountant", "proprietor"]; // the same as the money pages
const clean = (v?: string) => v?.trim().replace(/[%_\\]/g, "") ?? "";
const pct = (a: number, b: number) => (b > 0 ? Math.round((a * 100) / b) : null);
/** Created on a day in the school's own time zone. */
const madeOn = (col: unknown, tz: string) => sql`(${col} at time zone ${tz})::date`;
/** The term a name points at (the latest one with that name), else the term now, else the last one that started. */
async function termNamed(x: ToolCtx, name?: string) {
  const terms = await x.db.select().from(s.terms).where(eq(s.terms.schoolId, x.sid)).orderBy(desc(s.terms.startsOn));
  const q = name?.trim().toLowerCase();
  const term = (q && terms.find((t) => t.name.toLowerCase().includes(q))) || terms.find((t) => t.isCurrent) || terms.find((t) => t.startsOn <= x.today) || null;
  return { term, before: term ? terms.find((t) => t.startsOn < term.startsOn) ?? null : null };
}
/** Average percent of each pupil's marks in one term's exams, for some classes. */
async function termAverages(x: ToolCtx, termId: string, classIds: string[]) {
  if (!classIds.length) return new Map<string, number>();
  const m = s.marks; const rows = await x.db.select({ id: m.studentId, pct: sql<number>`avg(${m.score} * 100.0 / nullif(${m.maxScore}, 0))::float8` }).from(m)
    .where(and(eq(m.schoolId, x.sid), inArray(m.classId, classIds), inArray(m.examId, x.db.select({ id: s.exams.id }).from(s.exams).where(and(eq(s.exams.schoolId, x.sid), eq(s.exams.termId, termId)))))).groupBy(m.studentId);
  return new Map(rows.filter((r) => r.pct !== null).map((r) => [r.id, r.pct]));
}
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("A date written YYYY-MM-DD");
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const round = (n: number) => Math.round(n * 100) / 100;

/** The classes a name points at, kept to those this person may see. An empty name means all of theirs. */
async function classesNamed(x: ToolCtx, name?: string) {
  const rows = await x.db.select({ id: s.classes.id, name: s.classes.name }).from(s.classes)
    .where(and(eq(s.classes.schoolId, x.sid), name?.trim() ? ilike(s.classes.name, `%${name.trim().replace(/[%_\\]/g, "")}%`) : undefined)).orderBy(asc(s.classes.level), asc(s.classes.name));
  return x.classIds ? rows.filter((c) => x.classIds!.includes(c.id)) : rows;
}
const mineOnly = (x: ToolCtx) => (x.classIds ? " Only the classes this teacher teaches are included." : "");

export function staffTools(x: ToolCtx): ToolSet {
  const tools: ToolSet = {};
  const may = (roles: string[], m?: Module) => roles.includes(x.role) && x.has(m);

  tools.school_overview = tool({
    description: "The school year and term now, the classes with how many active pupils each, and how many staff by role.",
    inputSchema: z.object({}),
    execute: async () => {
      const [years, terms, classes, staff] = await Promise.all([
        x.db.select({ name: s.years.name, from: s.years.startsOn, to: s.years.endsOn }).from(s.years).where(and(eq(s.years.schoolId, x.sid), eq(s.years.isCurrent, true))),
        x.db.select({ name: s.terms.name, from: s.terms.startsOn, to: s.terms.endsOn, now: s.terms.isCurrent }).from(s.terms).where(eq(s.terms.schoolId, x.sid)).orderBy(asc(s.terms.startsOn)),
        x.db.select({ id: s.classes.id, name: s.classes.name, pupils: sql<number>`count(${s.students.id})::int` }).from(s.classes).leftJoin(s.students, and(eq(s.students.classId, s.classes.id), eq(s.students.status, "active"))).where(eq(s.classes.schoolId, x.sid)).groupBy(s.classes.id).orderBy(asc(s.classes.level), asc(s.classes.name)),
        x.db.select({ role: s.staff.role, n: sql<number>`count(*)::int` }).from(s.staff).where(and(eq(s.staff.schoolId, x.sid), eq(s.staff.status, "active"))).groupBy(s.staff.role),
      ]);
      return { today: x.today, year: years[0] ?? null, termNow: terms.find((t) => t.now) ?? null, terms: terms.map(({ now: _, ...t }) => t), classes: classes.map(({ id: _, ...c }) => c), pupils: classes.reduce((n, c) => n + c.pupils, 0), staff: Object.fromEntries(staff.map((r) => [r.role, r.n])) };
    },
  });

  if (may(PUPILS)) tools.find_students = tool({
    description: `Find pupils by part of their name or by class. Gives name, admission number, class, gender and parent's name.${mineOnly(x)}`,
    inputSchema: z.object({ name: z.string().optional().describe("Part of the pupil's first or last name"), className: z.string().optional().describe("Part of the class name, such as Grade 5") }),
    execute: async ({ name, className }) => {
      const classes = await classesNamed(x, className); if (!classes.length) return { pupils: [], note: "No class matches." };
      const q = name?.trim().replace(/[%_\\]/g, "");
      const rows = await x.db.select({ first: s.students.firstName, last: s.students.lastName, no: s.students.admissionNo, classId: s.students.classId, gender: s.students.gender, parent: s.parents.name })
        .from(s.students).leftJoin(s.parents, eq(s.parents.id, s.students.parentId))
        .where(and(eq(s.students.schoolId, x.sid), eq(s.students.status, "active"), inArray(s.students.classId, classes.map((c) => c.id)), q ? sql`(${s.students.firstName} || ' ' || ${s.students.lastName}) ilike ${`%${q}%`}` : undefined))
        .orderBy(asc(s.students.firstName)).limit(41);
      const cls = new Map(classes.map((c) => [c.id, c.name]));
      return { pupils: rows.slice(0, 40).map((r) => ({ name: `${r.first} ${r.last}`, admissionNo: r.no, class: cls.get(r.classId ?? "") ?? null, gender: r.gender, parent: r.parent })), more: rows.length > 40 };
    },
  });

  if (may(["admin", "teacher"], "attendance")) tools.attendance = tool({
    description: `Attendance between two dates: totals for each class, and the pupils absent or late most often.${mineOnly(x)}`,
    inputSchema: z.object({ from: day, to: day, className: z.string().optional() }),
    execute: async ({ from, to, className }) => {
      const classes = await classesNamed(x, className); if (!classes.length) return { note: "No class matches." };
      const a = s.attendance; const where = and(eq(a.schoolId, x.sid), gte(a.day, from), lte(a.day, to), inArray(a.classId, classes.map((c) => c.id)));
      const [byClass, pupils] = await Promise.all([
        x.db.select({ classId: a.classId, status: a.status, n: sql<number>`count(*)::int`, days: sql<number>`count(distinct ${a.day})::int` }).from(a).where(where).groupBy(a.classId, a.status),
        x.db.select({ first: s.students.firstName, last: s.students.lastName, classId: a.classId, absent: sql<number>`count(*) filter (where ${a.status} = 'absent')::int`, late: sql<number>`count(*) filter (where ${a.status} = 'late')::int` })
          .from(a).innerJoin(s.students, eq(s.students.id, a.studentId)).where(and(where, ne(a.status, "present"))).groupBy(s.students.id, a.classId)
          .orderBy(desc(sql`count(*) filter (where ${a.status} = 'absent')`), desc(sql`count(*) filter (where ${a.status} = 'late')`)).limit(25),
      ]);
      const cls = new Map(classes.map((c) => [c.id, c.name]));
      const totals = classes.map((c) => { const r = byClass.filter((b) => b.classId === c.id); return { class: c.name, daysMarked: Math.max(0, ...r.map((b) => b.days)), ...Object.fromEntries(r.map((b) => [b.status, b.n])) }; }).filter((c) => c.daysMarked);
      return { from, to, classes: totals, mostAway: pupils.filter((p) => p.absent || p.late).map((p) => ({ name: `${p.first} ${p.last}`, class: cls.get(p.classId), absent: p.absent, late: p.late })) };
    },
  });

  if (may(["admin", "accountant"], "finance")) tools.fees_owed = tool({
    description: "Pupils who still owe school fees, the most first, with how much is past its due date. Can be kept to one class or to balances above an amount.",
    inputSchema: z.object({ className: z.string().optional(), atLeast: z.number().optional().describe("Only balances of at least this amount") }),
    execute: async ({ className, atLeast }) => {
      const classes = className?.trim() ? await classesNamed(x, className) : null; if (classes && !classes.length) return { note: "No class matches." };
      const i = s.invoices; const due = sql<number>`sum(${i.total} - ${i.paid})::float8`;
      const rows = await x.db.select({ first: s.students.firstName, last: s.students.lastName, cls: s.classes.name, parent: s.parents.name, due, late: sql<number>`coalesce(sum(${i.total} - ${i.paid}) filter (where ${i.dueOn} < ${x.today}), 0)::float8` })
        .from(i).innerJoin(s.students, eq(s.students.id, i.studentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).leftJoin(s.parents, eq(s.parents.id, s.students.parentId))
        .where(and(eq(i.schoolId, x.sid), eq(i.cancelled, false), sql`${i.paid} < ${i.total}`, classes ? inArray(s.students.classId, classes.map((c) => c.id)) : undefined))
        .groupBy(s.students.id, s.classes.name, s.parents.name).having(atLeast ? sql`sum(${i.total} - ${i.paid}) >= ${atLeast}` : sql`true`).orderBy(desc(due));
      return { pupils: rows.length, owed: round(rows.reduce((n, r) => n + r.due, 0)), pastDue: round(rows.reduce((n, r) => n + r.late, 0)), list: rows.slice(0, 50).map((r) => ({ name: `${r.first} ${r.last}`, class: r.cls, parent: r.parent, owes: round(r.due), pastDue: round(r.late) })), more: Math.max(0, rows.length - 50) };
    },
  });

  if (may(["admin", "accountant", "proprietor"], "finance")) tools.money_totals = tool({
    description: "The school's money between two dates: fees billed, payments received, other income and expenses paid. Also what is still owed now.",
    inputSchema: z.object({ from: day, to: day }),
    execute: async ({ from, to }) => {
      const i = s.invoices, p = s.payments, e = s.expenses, o = s.otherIncome;
      const [[billed], [paid], [other], [spent], [owed]] = await Promise.all([
        x.db.select({ n: sql<number>`coalesce(sum(${i.total}), 0)::float8` }).from(i).where(and(eq(i.schoolId, x.sid), eq(i.cancelled, false), gte(i.issuedOn, from), lte(i.issuedOn, to))),
        x.db.select({ n: sql<number>`coalesce(sum(${p.amount}), 0)::float8`, count: sql<number>`count(*)::int` }).from(p).where(and(eq(p.schoolId, x.sid), eq(p.voided, false), gte(p.paidOn, from), lte(p.paidOn, to))),
        x.db.select({ n: sql<number>`coalesce(sum(${o.amount}), 0)::float8` }).from(o).where(and(eq(o.schoolId, x.sid), gte(o.receivedOn, from), lte(o.receivedOn, to))),
        x.db.select({ n: sql<number>`coalesce(sum(${e.amount}), 0)::float8` }).from(e).where(and(eq(e.schoolId, x.sid), eq(e.status, "paid"), gte(e.spentOn, from), lte(e.spentOn, to))),
        x.db.select({ n: sql<number>`coalesce(sum(${i.total} - ${i.paid}), 0)::float8` }).from(i).where(and(eq(i.schoolId, x.sid), eq(i.cancelled, false))),
      ]);
      return { from, to, feesBilled: round(billed.n), paymentsReceived: round(paid.n), payments: paid.count, otherIncome: round(other.n), expensesPaid: round(spent.n), owedNow: round(owed.n) };
    },
  });

  if (may(["admin", "teacher"], "exams")) tools.exam_results = tool({
    description: `Exam results for a class in a term: the average for each subject, and the pupils with the highest and lowest averages. Leave the term out for the term now.${mineOnly(x)}`,
    inputSchema: z.object({ className: z.string(), termName: z.string().optional() }),
    execute: async ({ className, termName }) => {
      const classes = await classesNamed(x, className); if (!classes.length) return { note: "No class matches." }; const c = classes[0];
      const terms = await x.db.select().from(s.terms).where(eq(s.terms.schoolId, x.sid)).orderBy(desc(s.terms.startsOn));
      const term = (termName?.trim() && terms.find((t) => t.name.toLowerCase().includes(termName.trim().toLowerCase()))) || terms.find((t) => t.isCurrent) || terms.find((t) => t.startsOn <= x.today);
      if (!term) return { note: "No term yet." };
      const m = s.marks; const pct = sql<number>`avg(${m.score} * 100.0 / nullif(${m.maxScore}, 0))::float8`;
      const where = and(eq(m.schoolId, x.sid), eq(m.classId, c.id), inArray(m.examId, x.db.select({ id: s.exams.id }).from(s.exams).where(and(eq(s.exams.schoolId, x.sid), eq(s.exams.termId, term.id)))));
      const [subjects, pupils] = await Promise.all([
        x.db.select({ subject: s.subjects.name, pct }).from(m).innerJoin(s.subjects, eq(s.subjects.id, m.subjectId)).where(where).groupBy(s.subjects.name).orderBy(desc(pct)),
        x.db.select({ first: s.students.firstName, last: s.students.lastName, pct }).from(m).innerJoin(s.students, eq(s.students.id, m.studentId)).where(where).groupBy(s.students.id).orderBy(desc(pct)),
      ]);
      const p = (r: { first: string; last: string; pct: number }) => ({ name: `${r.first} ${r.last}`, averagePercent: Math.round(r.pct) });
      return { class: c.name, term: term.name, pupils: pupils.length, subjects: subjects.map((r) => ({ subject: r.subject, averagePercent: Math.round(r.pct) })), highest: pupils.slice(0, 5).map(p), lowest: pupils.slice(-5).reverse().map(p) };
    },
  });

  if (may(["admin"])) tools.staff_list = tool({
    description: "The school's working staff: name, role, department and job title. No pay.",
    inputSchema: z.object({ role: z.string().optional().describe("Only this role, such as teacher") }),
    execute: async ({ role }) => {
      const rows = await x.db.select({ first: s.staff.firstName, last: s.staff.lastName, role: s.staff.role, dept: s.departments.name, job: s.positions.name }).from(s.staff)
        .leftJoin(s.departments, eq(s.departments.id, s.staff.departmentId)).leftJoin(s.positions, eq(s.positions.id, s.staff.positionId))
        .where(and(eq(s.staff.schoolId, x.sid), eq(s.staff.status, "active"), role?.trim() ? eq(s.staff.role, role.trim().toLowerCase()) : undefined)).orderBy(asc(s.staff.firstName)).limit(100);
      return { staff: rows.map((r) => ({ name: `${r.first} ${r.last}`, role: r.role, department: r.dept, job: r.job })) };
    },
  });

  const cnt = sql<number>`count(*)::int`;
  const Q = { db: x.db, sid: x.sid, today: x.today, tz: x.tz };

  /* ------------------------------------------------------------ administration */

  if (may(["admin"])) tools.day_summary = tool({
    description: "What happened at the school on one day, for a daily report: attendance taken, staff present, fees received, expenses waiting for approval, new applications and enquiries, visitors, complaints, staff on leave and behaviour records. Parts the school's plan doesn't have are left out. Leave the day out for today.",
    inputSchema: z.object({ day: day.optional() }),
    execute: async ({ day: d = x.today }) => {
      const out: Record<string, unknown> = { day: d };
      if (x.has("attendance")) {
        const a = s.attendance, sa = s.staffAttendance;
        const [[classes], byStatus, [marked], staffBy] = await Promise.all([
          x.db.select({ n: cnt }).from(s.classes).where(and(eq(s.classes.schoolId, x.sid), sql`exists (select 1 from ${s.students} st where st.class_id = ${s.classes.id} and st.status = 'active')`)),
          x.db.select({ status: a.status, n: cnt }).from(a).where(and(eq(a.schoolId, x.sid), eq(a.day, d))).groupBy(a.status),
          x.db.select({ n: sql<number>`count(distinct ${a.classId})::int` }).from(a).where(and(eq(a.schoolId, x.sid), eq(a.day, d))),
          x.db.select({ status: sa.status, n: cnt }).from(sa).where(and(eq(sa.schoolId, x.sid), eq(sa.day, d))).groupBy(sa.status),
        ]);
        out.pupilAttendance = { classesWithPupils: classes.n, classesMarked: marked.n, ...Object.fromEntries(byStatus.map((r) => [r.status, r.n])) };
        out.staffAttendance = Object.fromEntries(staffBy.map((r) => [r.status, r.n]));
      }
      if (x.has("finance")) {
        const [[paid], [waiting]] = await Promise.all([
          x.db.select({ n: cnt, sum: sql<number>`coalesce(sum(${s.payments.amount}), 0)::float8` }).from(s.payments).where(and(eq(s.payments.schoolId, x.sid), eq(s.payments.voided, false), eq(s.payments.paidOn, d))),
          x.db.select({ n: cnt, sum: sql<number>`coalesce(sum(${s.expenses.amount}), 0)::float8` }).from(s.expenses).where(and(eq(s.expenses.schoolId, x.sid), inArray(s.expenses.status, ["submitted", "pending"]))),
        ]);
        out.feesReceived = { receipts: paid.n, amount: round(paid.sum) }; out.expensesWaitingForApprovalNow = { count: waiting.n, amount: round(waiting.sum) };
      }
      if (x.has("frontoffice")) {
        const [[apps], [enq], [vis], [raised], [open]] = await Promise.all([
          x.db.select({ n: cnt }).from(s.applications).where(and(eq(s.applications.schoolId, x.sid), sql`${madeOn(s.applications.createdAt, x.tz)} = ${d}`)),
          x.db.select({ n: cnt }).from(s.enquiries).where(and(eq(s.enquiries.schoolId, x.sid), sql`${madeOn(s.enquiries.createdAt, x.tz)} = ${d}`)),
          x.db.select({ n: cnt }).from(s.visitors).where(and(eq(s.visitors.schoolId, x.sid), eq(s.visitors.day, d))),
          x.db.select({ n: cnt }).from(s.complaints).where(and(eq(s.complaints.schoolId, x.sid), eq(s.complaints.day, d))),
          x.db.select({ n: cnt }).from(s.complaints).where(and(eq(s.complaints.schoolId, x.sid), ne(s.complaints.status, "closed"))),
        ]);
        out.frontOffice = { newApplications: apps.n, newEnquiries: enq.n, visitors: vis.n, complaintsRaised: raised.n, complaintsStillOpen: open.n };
      }
      if (x.has("hr")) {
        const L = s.leaves;
        const [away, [waiting]] = await Promise.all([
          x.db.select({ first: s.staff.firstName, last: s.staff.lastName, kind: L.kind, to: L.toDay }).from(L).innerJoin(s.staff, eq(s.staff.id, L.staffId)).where(and(eq(L.schoolId, x.sid), eq(L.status, "approved"), lte(L.fromDay, d), gte(L.toDay, d))).orderBy(asc(s.staff.firstName)),
          x.db.select({ n: cnt }).from(L).where(and(eq(L.schoolId, x.sid), eq(L.status, "pending"))),
        ]);
        out.staffOnLeave = away.map((r) => ({ name: `${r.first} ${r.last}`, kind: r.kind, until: r.to })); out.leaveRequestsWaiting = waiting.n;
      }
      if (x.has("welfare")) {
        const [beh, [health]] = await Promise.all([
          x.db.select({ kind: s.behaviour.kind, n: cnt }).from(s.behaviour).where(and(eq(s.behaviour.schoolId, x.sid), eq(s.behaviour.day, d))).groupBy(s.behaviour.kind),
          x.db.select({ n: cnt }).from(s.healthVisits).where(and(eq(s.healthVisits.schoolId, x.sid), eq(s.healthVisits.day, d))),
        ]);
        out.behaviourRecords = Object.fromEntries(beh.map((r) => [r.kind, r.n])); out.healthVisits = health.n; // how many only, never what for
      }
      return out;
    },
  });

  if (may(["admin"])) tools.things_to_check = tool({
    description: "Problems at the school waiting for someone now: classes with no attendance taken today, leave requests waiting, complaints open more than 7 days, enquiries past their follow-up date, applications waiting more than 7 days, overdue library books and expenses waiting for approval. Each says which page to open. For money problems use finance_alerts.",
    inputSchema: z.object({}),
    execute: async () => {
      const items: { problem: string; count: number; examples?: string[]; page: string }[] = []; const weekAgo = addDays(x.today, -7);
      const add = (problem: string, count: number, page: string, examples?: string[]) => { if (count) items.push({ problem, count, page, ...(examples?.length && { examples: examples.slice(0, 10) }) }); };
      const weekday = ![0, 6].includes(new Date(`${x.today}T00:00:00Z`).getUTCDay());
      if (x.has("attendance") && weekday) {
        const { term } = await termNamed(x);
        if (term && term.startsOn <= x.today && term.endsOn >= x.today) {
          const unmarked = await x.db.select({ name: s.classes.name }).from(s.classes).where(and(eq(s.classes.schoolId, x.sid),
            sql`exists (select 1 from ${s.students} st where st.class_id = ${s.classes.id} and st.status = 'active')`,
            sql`not exists (select 1 from ${s.attendance} a where a.class_id = ${s.classes.id} and a.day = ${x.today})`)).orderBy(asc(s.classes.level), asc(s.classes.name));
          add("Classes with no attendance taken today", unmarked.length, "/app/attendance", unmarked.map((c) => c.name));
        }
      }
      if (x.has("hr")) {
        const rows = await x.db.select({ first: s.staff.firstName, last: s.staff.lastName, from: s.leaves.fromDay }).from(s.leaves).innerJoin(s.staff, eq(s.staff.id, s.leaves.staffId)).where(and(eq(s.leaves.schoolId, x.sid), eq(s.leaves.status, "pending"))).orderBy(asc(s.leaves.fromDay));
        add("Leave requests waiting for a decision", rows.length, "/app/leave", rows.map((r) => `${r.first} ${r.last}, from ${r.from}`));
      }
      if (x.has("frontoffice")) {
        const [old, late, apps] = await Promise.all([
          x.db.select({ title: s.complaints.title, day: s.complaints.day }).from(s.complaints).where(and(eq(s.complaints.schoolId, x.sid), ne(s.complaints.status, "closed"), lte(s.complaints.day, weekAgo))).orderBy(asc(s.complaints.day)),
          x.db.select({ name: s.enquiries.name, on: s.enquiries.followUpOn }).from(s.enquiries).where(and(eq(s.enquiries.schoolId, x.sid), ne(s.enquiries.status, "closed"), sql`${s.enquiries.followUpOn} < ${x.today}`)).orderBy(asc(s.enquiries.followUpOn)),
          x.db.select({ first: s.applications.firstName, last: s.applications.lastName }).from(s.applications).where(and(eq(s.applications.schoolId, x.sid), eq(s.applications.status, "new"), sql`${madeOn(s.applications.createdAt, x.tz)} <= ${weekAgo}`)),
        ]);
        add("Complaints open for more than 7 days", old.length, "/app/complaints", old.map((r) => `${r.title} (${r.day})`));
        add("Enquiries past their follow-up date", late.length, "/app/enquiries", late.map((r) => `${r.name} (${r.on})`));
        add("Admission applications waiting more than 7 days", apps.length, "/app/applications", apps.map((r) => `${r.first} ${r.last}`));
      }
      if (x.has("library")) {
        const [r] = await x.db.select({ n: cnt }).from(s.bookLoans).where(and(eq(s.bookLoans.schoolId, x.sid), isNull(s.bookLoans.returnedOn), sql`${s.bookLoans.dueOn} < ${x.today}`));
        add("Library books overdue", r.n, "/app/book-loans");
      }
      if (x.has("finance")) {
        const [r] = await x.db.select({ n: cnt }).from(s.expenses).where(and(eq(s.expenses.schoolId, x.sid), inArray(s.expenses.status, ["submitted", "pending"])));
        add("Expenses waiting for approval", r.n, "/app/approvals");
      }
      return { today: x.today, items, ...(!items.length && { note: "Nothing is waiting." }) };
    },
  });

  /* ------------------------------------------------------------------- pupils */

  if (may(PUPILS)) tools.student_record = tool({
    description: `One pupil's history in one place: class, parent, attendance this term and this year, exam average for each term and by subject, fees owed, behaviour records and library books, each only as far as this person may see it. Give part of the name or the admission number; if several pupils match, the list comes back to choose from.${mineOnly(x)}`,
    inputSchema: z.object({ name: z.string().describe("Part of the pupil's name, or their admission number"), className: z.string().optional() }),
    execute: async ({ name, className }) => {
      const classes = await classesNamed(x, className); if (!classes.length) return { note: "No class matches." };
      const q = clean(name); if (!q) return { note: "Give part of the pupil's name." };
      const st = s.students; const cls = new Map(classes.map((c) => [c.id, c.name]));
      const found = await x.db.select({ id: st.id, first: st.firstName, last: st.lastName, no: st.admissionNo, classId: st.classId, gender: st.gender, born: st.birthDate, joined: st.createdAt, parent: s.parents.name })
        .from(st).leftJoin(s.parents, eq(s.parents.id, st.parentId))
        .where(and(eq(st.schoolId, x.sid), eq(st.status, "active"), inArray(st.classId, classes.map((c) => c.id)), sql`((${st.firstName} || ' ' || ${st.lastName}) ilike ${`%${q}%`} or lower(${st.admissionNo}) = lower(${q}))`))
        .orderBy(asc(st.firstName), asc(st.lastName)).limit(21);
      if (!found.length) return { note: "No pupil matches." };
      if (found.length > 1) return { note: "More than one pupil matches. Ask which one is meant.", matches: found.slice(0, 20).map((p) => ({ name: `${p.first} ${p.last}`, admissionNo: p.no, class: cls.get(p.classId ?? "") ?? null })) };
      const p = found[0];
      const out: Record<string, unknown> = { name: `${p.first} ${p.last}`, admissionNo: p.no, class: cls.get(p.classId ?? "") ?? null, gender: p.gender, born: p.born, onRollSince: p.joined.toISOString().slice(0, 10), parent: p.parent };
      const { term } = await termNamed(x);
      const [year] = await x.db.select({ from: s.years.startsOn }).from(s.years).where(and(eq(s.years.schoolId, x.sid), eq(s.years.isCurrent, true))).limit(1);
      if (["admin", "teacher"].includes(x.role) && x.has("attendance")) {
        const a = s.attendance;
        const days = async (from: string) => Object.fromEntries((await x.db.select({ status: a.status, n: cnt }).from(a).where(and(eq(a.schoolId, x.sid), eq(a.studentId, p.id), gte(a.day, from), lte(a.day, x.today))).groupBy(a.status)).map((r) => [r.status, r.n]));
        out.attendance = { ...(term && { thisTerm: { term: term.name, ...(await days(term.startsOn)) } }), ...(year && { thisYear: await days(year.from) }) };
      }
      if (["admin", "teacher"].includes(x.role) && x.has("exams")) {
        const m = s.marks; const avg = sql<number>`avg(${m.score} * 100.0 / nullif(${m.maxScore}, 0))::float8`;
        const terms = await x.db.select({ id: s.terms.id, term: s.terms.name, starts: s.terms.startsOn, pct: avg }).from(m).innerJoin(s.exams, eq(s.exams.id, m.examId)).innerJoin(s.terms, eq(s.terms.id, s.exams.termId))
          .where(and(eq(m.schoolId, x.sid), eq(m.studentId, p.id))).groupBy(s.terms.id).orderBy(asc(s.terms.startsOn));
        const last = terms.at(-1);
        const subjects = last ? await x.db.select({ subject: s.subjects.name, pct: avg }).from(m).innerJoin(s.subjects, eq(s.subjects.id, m.subjectId)).innerJoin(s.exams, eq(s.exams.id, m.examId))
          .where(and(eq(m.schoolId, x.sid), eq(m.studentId, p.id), eq(s.exams.termId, last.id))).groupBy(s.subjects.name).orderBy(desc(avg)) : [];
        out.results = { byTerm: terms.map((r) => ({ term: r.term, starts: r.starts, averagePercent: Math.round(r.pct) })), ...(last && { latestTermBySubject: { term: last.term, subjects: subjects.map((r) => ({ subject: r.subject, averagePercent: Math.round(r.pct) })) } }) };
      }
      if (["admin", "accountant"].includes(x.role) && x.has("finance")) {
        const i = s.invoices;
        const [f] = await x.db.select({ owed: sql<number>`coalesce(sum(${i.total} - ${i.paid}) filter (where ${i.paid} < ${i.total}), 0)::float8`, late: sql<number>`coalesce(sum(${i.total} - ${i.paid}) filter (where ${i.paid} < ${i.total} and ${i.dueOn} < ${x.today}), 0)::float8`, billed: sql<number>`coalesce(sum(${i.total}) filter (where ${i.issuedOn} >= ${year?.from ?? `${x.today.slice(0, 4)}-01-01`}), 0)::float8` })
          .from(i).where(and(eq(i.schoolId, x.sid), eq(i.studentId, p.id), eq(i.cancelled, false)));
        out.fees = { owesNow: round(f.owed), pastDue: round(f.late), billedThisYear: round(f.billed) };
      }
      if (["admin", "teacher"].includes(x.role) && x.has("welfare")) {
        const b = s.behaviour; const rows = await x.db.select({ day: b.day, kind: b.kind, title: b.title, action: b.action }).from(b).where(and(eq(b.schoolId, x.sid), eq(b.studentId, p.id))).orderBy(desc(b.day)).limit(10);
        out.behaviour = rows;
      }
      if (["admin", "librarian"].includes(x.role) && x.has("library")) {
        const l = s.bookLoans; const rows = await x.db.select({ title: s.books.title, due: l.dueOn }).from(l).innerJoin(s.books, eq(s.books.id, l.bookId)).where(and(eq(l.schoolId, x.sid), eq(l.studentId, p.id), isNull(l.returnedOn)));
        out.libraryBooksOut = rows.map((r) => ({ title: r.title, due: r.due, overdue: r.due < x.today }));
      }
      return out;
    },
  });

  if (may(["admin", "teacher"]) && (x.has("attendance") || x.has("exams"))) tools.pupils_at_risk = tool({
    description: `Pupils who may be falling behind, each with the reasons: present less than 85% of the days marked in the last 30 days (at least 5 days marked), an average below 50% this term, an average 10 points or more below last term, or two or more behaviour concerns or incidents in the last 90 days.${mineOnly(x)}`,
    inputSchema: z.object({ className: z.string().optional() }),
    execute: async ({ className }) => {
      const classes = await classesNamed(x, className); if (!classes.length) return { note: "No class matches." };
      const ids = classes.map((c) => c.id); const cls = new Map(classes.map((c) => [c.id, c.name]));
      const pupils = await x.db.select({ id: s.students.id, first: s.students.firstName, last: s.students.lastName, classId: s.students.classId }).from(s.students).where(and(eq(s.students.schoolId, x.sid), eq(s.students.status, "active"), inArray(s.students.classId, ids)));
      const why = new Map<string, string[]>(); const flag = (id: string, r: string) => why.set(id, [...(why.get(id) ?? []), r]);
      const from = addDays(x.today, -29);
      if (x.has("attendance")) {
        const a = s.attendance;
        const rows = await x.db.select({ id: a.studentId, days: cnt, here: sql<number>`count(*) filter (where ${a.status} in ('present', 'late'))::int` }).from(a).where(and(eq(a.schoolId, x.sid), inArray(a.classId, ids), gte(a.day, from), lte(a.day, x.today))).groupBy(a.studentId);
        for (const r of rows) if (r.days >= 5 && r.here / r.days < 0.85) flag(r.id, `present ${r.here} of ${r.days} days marked since ${from} (${pct(r.here, r.days)}%)`);
      }
      let terms: { now: string | null; before: string | null } = { now: null, before: null };
      if (x.has("exams")) {
        const { term, before } = await termNamed(x); terms = { now: term?.name ?? null, before: before?.name ?? null };
        const [now, then] = await Promise.all([term ? termAverages(x, term.id, ids) : new Map<string, number>(), before ? termAverages(x, before.id, ids) : new Map<string, number>()]);
        for (const [id, v] of now) {
          if (v < 50) flag(id, `average ${Math.round(v)}% in ${term!.name}`);
          const was = then.get(id); if (was !== undefined && was - v >= 10) flag(id, `average fell from ${Math.round(was)}% in ${before!.name} to ${Math.round(v)}% in ${term!.name}`);
        }
      }
      if (x.has("welfare")) {
        const b = s.behaviour;
        const rows = await x.db.select({ id: b.studentId, n: cnt }).from(b).where(and(eq(b.schoolId, x.sid), inArray(b.kind, ["concern", "incident"]), gte(b.day, addDays(x.today, -89)), inArray(b.studentId, pupils.map((p) => p.id).concat("00000000-0000-0000-0000-000000000000")))).groupBy(b.studentId);
        for (const r of rows) if (r.n >= 2) flag(r.id, `${r.n} behaviour concerns or incidents in the last 90 days`);
      }
      const list = pupils.filter((p) => why.has(p.id)).map((p) => ({ name: `${p.first} ${p.last}`, class: cls.get(p.classId ?? "") ?? null, reasons: why.get(p.id)! })).sort((a, b) => b.reasons.length - a.reasons.length || a.name.localeCompare(b.name));
      return { pupilsLookedAt: pupils.length, termNow: terms.now, termBefore: terms.before, atRisk: list.length, list: list.slice(0, 40), more: Math.max(0, list.length - 40) };
    },
  });

  if (may(["admin", "receptionist"], "frontoffice")) tools.admissions = tool({
    description: "Admissions: applications by where they stand (new, interview, admitted, rejected) and the ones still waiting with the class wanted; enquiries by where they stand, and those whose follow-up date has come. No phone numbers.",
    inputSchema: z.object({}),
    execute: async () => {
      const A = s.applications, E = s.enquiries;
      const [apps, waiting, enq, due] = await Promise.all([
        x.db.select({ status: A.status, n: cnt }).from(A).where(eq(A.schoolId, x.sid)).groupBy(A.status),
        x.db.select({ first: A.firstName, last: A.lastName, cls: s.classes.name, from: A.previousSchool, status: A.status, on: madeOn(A.createdAt, x.tz) }).from(A).leftJoin(s.classes, eq(s.classes.id, A.classId))
          .where(and(eq(A.schoolId, x.sid), inArray(A.status, ["new", "interview"]))).orderBy(asc(A.createdAt)).limit(31),
        x.db.select({ status: E.status, n: cnt }).from(E).where(eq(E.schoolId, x.sid)).groupBy(E.status),
        x.db.select({ name: E.name, about: E.message, on: E.followUpOn }).from(E).where(and(eq(E.schoolId, x.sid), ne(E.status, "closed"), lte(E.followUpOn, x.today))).orderBy(asc(E.followUpOn)).limit(20),
      ]);
      return {
        applications: Object.fromEntries(apps.map((r) => [r.status, r.n])),
        waiting: waiting.slice(0, 30).map((r) => ({ name: `${r.first} ${r.last}`, classWanted: r.cls, previousSchool: r.from, status: r.status, applied: String(r.on) })), moreWaiting: waiting.length > 30,
        enquiries: Object.fromEntries(enq.map((r) => [r.status, r.n])),
        followUpsDue: due.map((r) => ({ name: r.name, about: r.about.slice(0, 160), followUpOn: r.on })),
      };
    },
  });

  /* -------------------------------------------------------------------- money */

  if (may(MONEY_VIEW, "finance")) {
    const period = z.object({ from: day, to: day });
    tools.money_compare = tool({
      description: "Compares the school's money in two periods, such as this term and last term or this month and the same month last year: fees received, refunds, other income, expenses paid, salaries paid and what was left, with the change between them.",
      inputSchema: z.object({ first: period.describe("The earlier period"), second: period.describe("The later period") }),
      execute: async ({ first, second }) => {
        const [a, b] = await Promise.all([moneyIn(Q, first), moneyIn(Q, second)]);
        const keys = ["fees", "refunds", "other", "income", "expenses", "salaries", "out", "net"] as const;
        return { first: { ...first, ...a }, second: { ...second, ...b }, change: Object.fromEntries(keys.map((k) => [k, { amount: round(b[k] - a[k]), percent: a[k] ? Math.round(((b[k] - a[k]) * 100) / Math.abs(a[k])) : null }])),
          meaning: "fees: received less refunds. income: fees and other income. out: expenses and salaries paid. net: income less out." };
      },
    });
    tools.fee_collection = tool({
      description: "How well fees were collected on the invoices issued between two dates, class by class: billed, paid so far, still owed and the percent collected; and how the money was paid (cash, mobile money, bank and so on) between the same dates.",
      inputSchema: period,
      execute: async (r) => {
        const [byClass, byMethod] = await Promise.all([feesByClass(Q, r), feesByMethod(Q, r)]);
        const all = byClass.reduce((t, c) => ({ billed: t.billed + c.billed, paid: t.paid + c.paid, owed: t.owed + c.owed }), { billed: 0, paid: 0, owed: 0 });
        return { ...r, total: { billed: round(all.billed), paid: round(all.paid), owed: round(all.owed), percentCollected: pct(all.paid, all.billed) },
          byClass: byClass.map((c) => ({ class: c.name ?? "No class", invoices: c.invoices, billed: round(c.billed), paid: round(c.paid), owed: round(c.owed), percentCollected: pct(c.paid, c.billed) })),
          paidBy: byMethod.map((m) => ({ method: m.method, receipts: m.count, amount: round(m.sum) })) };
      },
    });
    tools.expenses_summary = tool({
      description: "The school's expenses: paid between two dates by category and by department, and those waiting for approval, approved but not paid, rejected, or saved as drafts.",
      inputSchema: period,
      execute: async (r) => ({ ...r, ...(await expenseOverview(Q, r)) }),
    });
    tools.finance_alerts = tool({
      description: "Money matters to look at now, worked out from the school's own approval settings: expenses unusually high for their category, large expenses and purchases waiting for approval, payments not checked or that failed, receipts cancelled and money records changed in the last 7 days, payment problems still open, and overdue fees above the school's limit.",
      inputSchema: z.object({}),
      execute: async () => {
        const list = await financeAlerts(Q);
        return { alerts: list.map((a) => ({ level: a.tone === "bad" ? "serious" : a.tone === "warn" ? "look at this" : "for information", title: a.title, detail: a.detail, page: a.href })), ...(!list.length && { note: "Nothing unusual." }) };
      },
    });
    tools.purchasing = tool({
      description: "What the school plans to buy: purchase requests still open, with their estimate and where they stand, and each budget running now with how much is spent, held for approved expenses and left.",
      inputSchema: z.object({}),
      execute: async () => {
        const P = s.purchaseRequests, B = s.budgets;
        const [open, budgets] = await Promise.all([
          x.db.select({ no: P.number, title: P.title, estimate: P.estimate, status: P.status, neededBy: P.neededBy }).from(P).where(and(eq(P.schoolId, x.sid), inArray(P.status, ["draft", "submitted", "pending", "approved"]))).orderBy(asc(P.neededBy)).limit(40),
          x.db.select().from(B).where(and(eq(B.schoolId, x.sid), lte(B.startsOn, x.today), gte(B.endsOn, x.today))).orderBy(asc(B.name)),
        ]);
        const used = await Promise.all(budgets.map((b) => budgetUse(x.db, x.sid, b)));
        return { purchaseRequests: open.map((r) => ({ number: r.no, title: r.title, estimate: round(r.estimate), status: r.status, neededBy: r.neededBy })),
          budgetsNow: budgets.map((b, i) => ({ name: b.name, from: b.startsOn, to: b.endsOn, amount: round(b.amount), spent: round(used[i].spent), held: round(used[i].held), left: used[i].left })) };
      },
    });
  }

  /* --------------------------------------------------------- results and teaching */

  if (may(["admin", "teacher"], "exams")) tools.compare_classes = tool({
    description: `Compares classes' exam results in a term: each class's average, how many pupils scored 50% or more, and each subject's average, so the classes and subjects needing help stand out. Can be kept to one subject. Leave the term out for the term now.${mineOnly(x)}`,
    inputSchema: z.object({ termName: z.string().optional(), subject: z.string().optional() }),
    execute: async ({ termName, subject }) => {
      const classes = await classesNamed(x); if (!classes.length) return { note: "No classes." };
      const { term } = await termNamed(x, termName); if (!term) return { note: "No term yet." };
      const m = s.marks; const avg = sql<number>`avg(${m.score} * 100.0 / nullif(${m.maxScore}, 0))::float8`; const subj = clean(subject);
      const where = and(eq(m.schoolId, x.sid), inArray(m.classId, classes.map((c) => c.id)), inArray(m.examId, x.db.select({ id: s.exams.id }).from(s.exams).where(and(eq(s.exams.schoolId, x.sid), eq(s.exams.termId, term.id)))), subj ? ilike(s.subjects.name, `%${subj}%`) : undefined);
      const [pupils, bySubject] = await Promise.all([
        x.db.select({ classId: m.classId, id: m.studentId, pct: avg }).from(m).innerJoin(s.subjects, eq(s.subjects.id, m.subjectId)).where(where).groupBy(m.classId, m.studentId),
        x.db.select({ classId: m.classId, subject: s.subjects.name, pct: avg }).from(m).innerJoin(s.subjects, eq(s.subjects.id, m.subjectId)).where(where).groupBy(m.classId, s.subjects.name),
      ]);
      const rows = classes.map((c) => { const p = pupils.filter((r) => r.classId === c.id && r.pct !== null); if (!p.length) return null;
        return { class: c.name, pupils: p.length, averagePercent: Math.round(p.reduce((t, r) => t + r.pct, 0) / p.length), scored50OrMore: p.filter((r) => r.pct >= 50).length,
          subjects: bySubject.filter((r) => r.classId === c.id && r.pct !== null).sort((a, b) => a.pct - b.pct).map((r) => ({ subject: r.subject, averagePercent: Math.round(r.pct) })) }; }).filter(Boolean);
      return { term: term.name, ...(subj && { subject }), classes: rows, ...(!rows.length && { note: "No marks entered for this term yet." }) };
    },
  });

  if (may(["admin", "teacher"])) tools.teaching_materials = tool({
    description: `What the school already has for teaching a class: its syllabus documents and the study materials teachers added, by subject. Use it before suggesting resources, so the teacher hears about what the school has first.${mineOnly(x)}`,
    inputSchema: z.object({ className: z.string().optional(), subject: z.string().optional() }),
    execute: async ({ className, subject }) => {
      const classes = await classesNamed(x, className); if (!classes.length) return { note: "No class matches." };
      const ids = classes.map((c) => c.id); const cls = new Map(classes.map((c) => [c.id, c.name])); const subj = clean(subject);
      const Y = s.syllabi, M = s.materials; const bySubject = subj ? ilike(s.subjects.name, `%${subj}%`) : undefined;
      const [syl, mat] = await Promise.all([
        x.db.select({ classId: Y.classId, subject: s.subjects.name, title: Y.title }).from(Y).leftJoin(s.subjects, eq(s.subjects.id, Y.subjectId)).where(and(eq(Y.schoolId, x.sid), inArray(Y.classId, ids), bySubject)).orderBy(desc(Y.createdAt)).limit(40),
        x.has("learning") ? x.db.select({ classId: M.classId, subject: s.subjects.name, title: M.title, about: M.description, link: M.url }).from(M).leftJoin(s.subjects, eq(s.subjects.id, M.subjectId)).where(and(eq(M.schoolId, x.sid), inArray(M.classId, ids), bySubject)).orderBy(desc(M.createdAt)).limit(40) : Promise.resolve([]),
      ]);
      return { syllabus: syl.map((r) => ({ class: cls.get(r.classId), subject: r.subject, title: r.title })),
        studyMaterials: mat.map((r) => ({ class: cls.get(r.classId), subject: r.subject, title: r.title, ...(r.about && { about: r.about.slice(0, 200) }), ...(r.link && { link: r.link }) })) };
    },
  });

  if (may(STAFF)) tools.calendar = tool({
    description: "The school calendar between two dates, for planning and for answering families' questions: terms, events and holidays, exam days by class, and notices put up.",
    inputSchema: z.object({ from: day, to: day }),
    execute: async ({ from, to }) => {
      const E = s.events, N = s.notices;
      const [terms, events, exams, notices] = await Promise.all([
        x.db.select({ name: s.terms.name, from: s.terms.startsOn, to: s.terms.endsOn }).from(s.terms).where(and(eq(s.terms.schoolId, x.sid), lte(s.terms.startsOn, to), gte(s.terms.endsOn, from))).orderBy(asc(s.terms.startsOn)),
        x.db.select({ title: E.title, kind: E.kind, from: E.startsOn, to: E.endsOn, where: E.location }).from(E).where(and(eq(E.schoolId, x.sid), lte(E.startsOn, to), sql`coalesce(${E.endsOn}, ${E.startsOn}) >= ${from}`)).orderBy(asc(E.startsOn)).limit(60),
        x.has("exams") ? x.db.select({ exam: s.exams.name, cls: s.classes.name, first: sql<string>`min(${s.examSchedule.day})::text`, last: sql<string>`max(${s.examSchedule.day})::text` }).from(s.examSchedule)
          .innerJoin(s.exams, eq(s.exams.id, s.examSchedule.examId)).innerJoin(s.classes, eq(s.classes.id, s.examSchedule.classId))
          .where(and(eq(s.examSchedule.schoolId, x.sid), gte(s.examSchedule.day, from), lte(s.examSchedule.day, to), x.classIds ? inArray(s.examSchedule.classId, x.classIds.concat("00000000-0000-0000-0000-000000000000")) : undefined)).groupBy(s.exams.name, s.classes.name, s.classes.level).orderBy(sql`3`, asc(s.classes.level)) : Promise.resolve([]),
        x.db.select({ title: N.title, body: N.body, on: N.publishOn, audience: N.audience }).from(N).where(and(eq(N.schoolId, x.sid), gte(N.publishOn, from), lte(N.publishOn, to), x.role === "admin" ? undefined : ne(N.audience, "department"))).orderBy(asc(N.publishOn)).limit(30),
      ]);
      return { from, to, terms, events, exams: exams.map((e) => ({ exam: e.exam, class: e.cls, from: e.first, to: e.last })), notices: notices.map((n) => ({ title: n.title, on: n.on, for: n.audience, text: n.body.slice(0, 300) })) };
    },
  });

  /* ---------------------------------------------------------------------- staff */

  if (may(["admin"]) && (x.has("hr") || x.has("attendance"))) tools.staff_report = tool({
    description: "A staff report between two dates: staff by role and department, leave taken or planned (who, what kind, which days) and requests waiting, and staff attendance with who was absent or late most. No pay, no leave reasons, no phone numbers.",
    inputSchema: z.object({ from: day, to: day }),
    execute: async ({ from, to }) => {
      const st = s.staff; const active = and(eq(st.schoolId, x.sid), eq(st.status, "active"));
      const byRole = await x.db.select({ role: st.role, dept: s.departments.name, n: cnt }).from(st).leftJoin(s.departments, eq(s.departments.id, st.departmentId)).where(active).groupBy(st.role, s.departments.name).orderBy(asc(st.role));
      const out: Record<string, unknown> = { from, to, staff: byRole.map((r) => ({ role: r.role, department: r.dept, count: r.n })) };
      if (x.has("hr")) {
        const L = s.leaves; const days = sql<number>`(least(${L.toDay}, ${to}::date) - greatest(${L.fromDay}, ${from}::date) + 1)::int`;
        const rows = await x.db.select({ first: st.firstName, last: st.lastName, kind: L.kind, from: L.fromDay, to: L.toDay, status: L.status, days }).from(L).innerJoin(st, eq(st.id, L.staffId))
          .where(and(eq(L.schoolId, x.sid), lte(L.fromDay, to), gte(L.toDay, from), ne(L.status, "rejected"))).orderBy(asc(L.fromDay));
        const kinds: Record<string, number> = {}; for (const r of rows) if (r.status === "approved") kinds[r.kind] = (kinds[r.kind] ?? 0) + r.days;
        out.leave = { approvedDaysByKind: kinds, approved: rows.filter((r) => r.status === "approved").map((r) => ({ name: `${r.first} ${r.last}`, kind: r.kind, from: r.from, to: r.to, daysInPeriod: r.days })),
          waiting: rows.filter((r) => r.status === "pending").map((r) => ({ name: `${r.first} ${r.last}`, kind: r.kind, from: r.from, to: r.to })) };
      }
      if (x.has("attendance")) {
        const sa = s.staffAttendance;
        const [byStatus, most] = await Promise.all([
          x.db.select({ status: sa.status, n: cnt }).from(sa).where(and(eq(sa.schoolId, x.sid), gte(sa.day, from), lte(sa.day, to))).groupBy(sa.status),
          x.db.select({ first: st.firstName, last: st.lastName, absent: sql<number>`count(*) filter (where ${sa.status} = 'absent')::int`, late: sql<number>`count(*) filter (where ${sa.status} = 'late')::int` }).from(sa).innerJoin(st, eq(st.id, sa.staffId))
            .where(and(eq(sa.schoolId, x.sid), gte(sa.day, from), lte(sa.day, to), inArray(sa.status, ["absent", "late"]))).groupBy(st.id).orderBy(desc(sql`count(*)`)).limit(10),
        ]);
        out.attendance = { daysMarked: Object.fromEntries(byStatus.map((r) => [r.status, r.n])), absentOrLateMost: most.map((r) => ({ name: `${r.first} ${r.last}`, absent: r.absent, late: r.late })) };
      }
      return out;
    },
  });

  /* ------------------------------------------------------------------ inventory */

  if (may(["admin", "accountant", "receptionist"], "inventory")) tools.inventory = tool({
    description: "The school's inventory: items by category with quantity, condition, place and value, and items that need repair. The inventory keeps no reorder levels, so to find items running low give atMost, the quantity at or below which an item counts as low; never guess one.",
    inputSchema: z.object({ category: z.string().optional(), atMost: z.number().int().min(0).optional().describe("Items with this quantity or fewer count as low") }),
    execute: async ({ category, atMost }) => {
      const A = s.assets; const c = clean(category);
      const items = await x.db.select({ name: A.name, category: A.category, qty: A.quantity, cost: A.unitCost, where: A.location, condition: A.condition }).from(A)
        .where(and(eq(A.schoolId, x.sid), ne(A.condition, "disposed"), c ? ilike(A.category, `%${c}%`) : undefined)).orderBy(asc(A.category), asc(A.name)).limit(500);
      const cats = new Map<string, { items: number; quantity: number; value: number }>();
      for (const i of items) { const k = i.category ?? "No category"; const v = cats.get(k) ?? { items: 0, quantity: 0, value: 0 }; v.items++; v.quantity += i.qty; v.value += i.qty * (i.cost ?? 0); cats.set(k, v); }
      const shape = (i: (typeof items)[number]) => ({ name: i.name, category: i.category, quantity: i.qty, condition: i.condition, location: i.where });
      return { items: items.length, value: round(items.reduce((t, i) => t + i.qty * (i.cost ?? 0), 0)), byCategory: [...cats].map(([k, v]) => ({ category: k, ...v, value: round(v.value) })),
        needRepair: items.filter((i) => i.condition === "repair").map(shape),
        ...(atMost !== undefined ? { low: items.filter((i) => i.qty <= atMost).map(shape), lowMeans: `${atMost} or fewer` } : { note: "No reorder levels are kept. Ask what quantity counts as low before naming items as running low." }),
        list: items.slice(0, 80).map(shape), more: Math.max(0, items.length - 80) };
    },
  });

  /* ------------------------------------------------ library, hostel, bus, learning, welfare, notices */
  const nameOf = (r: { first: string | null; last: string | null }) => [r.first, r.last].filter(Boolean).join(" ");
  const NONE = "00000000-0000-0000-0000-000000000000";
  const mine = (col: unknown) => (x.classIds ? inArray(col as typeof s.students.classId, x.classIds.concat(NONE)) : undefined);

  if (may(["admin", "librarian"], "library")) tools.library = tool({
    description: "The library: how many books and copies, books out now, and overdue loans with who has them. Can search a title or author.",
    inputSchema: z.object({ search: z.string().optional().describe("Part of a title or author") }),
    execute: async ({ search }) => {
      const B = s.books, L = s.bookLoans; const q = clean(search);
      const [[tot], out, found] = await Promise.all([
        x.db.select({ titles: sql<number>`count(*)::int`, copies: sql<number>`coalesce(sum(${B.copies}), 0)::int` }).from(B).where(eq(B.schoolId, x.sid)),
        x.db.select({ title: B.title, due: L.dueOn, first: sql<string | null>`coalesce(${s.students.firstName}, ${s.staff.firstName})`, last: sql<string | null>`coalesce(${s.students.lastName}, ${s.staff.lastName})`, staff: sql<boolean>`${L.staffId} is not null` })
          .from(L).innerJoin(B, eq(B.id, L.bookId)).leftJoin(s.students, eq(s.students.id, L.studentId)).leftJoin(s.staff, eq(s.staff.id, L.staffId))
          .where(and(eq(L.schoolId, x.sid), isNull(L.returnedOn))).orderBy(asc(L.dueOn)).limit(300),
        q ? x.db.select({ id: B.id, title: B.title, author: B.author, shelf: B.shelf, copies: B.copies }).from(B).where(and(eq(B.schoolId, x.sid), sql`(${B.title} || ' ' || coalesce(${B.author}, '')) ilike ${`%${q}%`}`)).limit(20) : Promise.resolve([]),
      ]);
      const late = out.filter((r) => r.due < x.today);
      return { titles: tot.titles, copies: tot.copies, outNow: out.length, overdue: late.length,
        overdueList: late.slice(0, 40).map((r) => ({ book: r.title, borrower: nameOf(r), isStaff: r.staff, due: r.due })),
        ...(q && { found: found.map((b) => ({ title: b.title, author: b.author, shelf: b.shelf, copies: b.copies, out: out.filter((o) => o.title === b.title).length })) }) };
    },
  });

  if (may(["admin", "hostel_manager"], "hostel")) tools.hostel = tool({
    description: "Boarding: each hostel's rooms, beds, beds taken and free, and who sleeps in a room. Can find which room a pupil is in.",
    inputSchema: z.object({ pupil: z.string().optional().describe("Part of a boarder's name") }),
    execute: async ({ pupil }) => {
      const H = s.hostels, R = s.hostelRooms, A = s.hostelAllocations; const live = and(eq(A.schoolId, x.sid), lte(A.fromDay, x.today), sql`(${A.toDay} is null or ${A.toDay} >= ${x.today})`);
      const [rooms, boarders] = await Promise.all([
        x.db.select({ hostel: H.name, kind: H.kind, room: R.name, beds: R.beds, id: R.id }).from(R).innerJoin(H, eq(H.id, R.hostelId)).where(eq(R.schoolId, x.sid)).orderBy(asc(H.name), asc(R.name)),
        x.db.select({ roomId: A.roomId, first: s.students.firstName, last: s.students.lastName, cls: s.classes.name }).from(A).innerJoin(s.students, eq(s.students.id, A.studentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).where(live),
      ]);
      const hostels = new Map<string, { kind: string; rooms: number; beds: number; taken: number }>();
      for (const r of rooms) { const h = hostels.get(r.hostel) ?? { kind: r.kind, rooms: 0, beds: 0, taken: 0 }; h.rooms++; h.beds += r.beds; h.taken += boarders.filter((b) => b.roomId === r.id).length; hostels.set(r.hostel, h); }
      const where = new Map(rooms.map((r) => [r.id, `${r.hostel}, ${r.room}`])); const q = clean(pupil).toLowerCase();
      return { boarders: boarders.length, hostels: [...hostels].map(([name, h]) => ({ name, ...h, free: h.beds - h.taken })),
        rooms: rooms.slice(0, 60).map((r) => { const n = boarders.filter((b) => b.roomId === r.id); return { hostel: r.hostel, room: r.room, beds: r.beds, taken: n.length, who: n.map(nameOf) }; }),
        ...(q && { found: boarders.filter((b) => nameOf(b).toLowerCase().includes(q)).map((b) => ({ name: nameOf(b), class: b.cls, room: where.get(b.roomId) })) }) };
    },
  });

  if (may(["admin", "receptionist"], "transport")) tools.transport = tool({
    description: "School buses: each route with its bus, driver, fare and how many pupils ride, buses on the road now, and which route a pupil rides. No phone numbers.",
    inputSchema: z.object({ pupil: z.string().optional().describe("Part of a rider's name") }),
    execute: async ({ pupil }) => {
      const R = s.routes, V = s.vehicles, T = s.transportAllocations; const live = and(eq(T.schoolId, x.sid), lte(T.fromDay, x.today), sql`(${T.toDay} is null or ${T.toDay} >= ${x.today})`);
      const [routes, riders, trips] = await Promise.all([
        x.db.select({ id: R.id, name: R.name, fare: R.fare, stops: R.stops, bus: V.plate, seats: V.seats, driver: V.driverName }).from(R).leftJoin(V, eq(V.id, R.vehicleId)).where(eq(R.schoolId, x.sid)).orderBy(asc(R.name)),
        x.db.select({ routeId: T.routeId, stop: T.stop, first: s.students.firstName, last: s.students.lastName }).from(T).innerJoin(s.students, eq(s.students.id, T.studentId)).where(live),
        x.db.select({ route: R.name, kind: s.busTrips.kind, driver: s.busTrips.driverName, at: s.busTrips.at }).from(s.busTrips).innerJoin(R, eq(R.id, s.busTrips.routeId)).where(and(eq(s.busTrips.schoolId, x.sid), isNull(s.busTrips.endedAt))),
      ]);
      const q = clean(pupil).toLowerCase(); const rn = new Map(routes.map((r) => [r.id, r.name]));
      return { routes: routes.map((r) => ({ route: r.name, bus: r.bus, seats: r.seats, driver: r.driver, fare: r.fare, stops: r.stops?.slice(0, 200), riders: riders.filter((p) => p.routeId === r.id).length })),
        onTheRoadNow: trips.map((t) => ({ route: t.route, trip: t.kind === "dropoff" ? "taking pupils home" : "bringing pupils to school", driver: t.driver, lastSeen: t.at })),
        ...(q && { found: riders.filter((p) => nameOf(p).toLowerCase().includes(q)).map((p) => ({ name: nameOf(p), route: rn.get(p.routeId), stop: p.stop })) }) };
    },
  });

  if (may(["admin", "teacher"], "learning")) tools.homework = tool({
    description: `Homework set between two dates (by due date): class, subject, due date, how many pupils handed it in and how many are still to be marked.${mineOnly(x)}`,
    inputSchema: z.object({ from: day, to: day, className: z.string().optional() }),
    execute: async ({ from, to, className }) => {
      const classes = await classesNamed(x, className); if (!classes.length) return { note: "No class matches." };
      const H = s.assignments, S = s.submissions; const ids = classes.map((c) => c.id);
      const [rows, sizes] = await Promise.all([
        x.db.select({ id: H.id, title: H.title, classId: H.classId, subject: s.subjects.name, due: H.dueOn, handedIn: sql<number>`count(${S.id})::int`, unmarked: sql<number>`count(${S.id}) filter (where ${S.marks} is null)::int` })
          .from(H).leftJoin(S, eq(S.assignmentId, H.id)).leftJoin(s.subjects, eq(s.subjects.id, H.subjectId))
          .where(and(eq(H.schoolId, x.sid), gte(H.dueOn, from), lte(H.dueOn, to), inArray(H.classId, ids))).groupBy(H.id, s.subjects.name).orderBy(asc(H.dueOn)).limit(60),
        x.db.select({ classId: s.students.classId, n: sql<number>`count(*)::int` }).from(s.students).where(and(eq(s.students.schoolId, x.sid), eq(s.students.status, "active"), inArray(s.students.classId, ids))).groupBy(s.students.classId),
      ]);
      const cls = new Map(classes.map((c) => [c.id, c.name])); const size = new Map(sizes.map((r) => [r.classId, r.n]));
      return { from, to, homework: rows.map((r) => ({ title: r.title, class: cls.get(r.classId), subject: r.subject, due: r.due, pupils: size.get(r.classId) ?? 0, handedIn: r.handedIn, notHandedIn: Math.max(0, (size.get(r.classId) ?? 0) - r.handedIn), toMark: r.unmarked })) };
    },
  });

  if (may(STAFF, "attendance")) tools.timetable = tool({
    description: `The class timetable: lessons with times, subject, teacher and room, for a class or a teacher, on one weekday or the whole week.${mineOnly(x)}`,
    inputSchema: z.object({ className: z.string().optional(), teacher: z.string().optional().describe("Part of a teacher's name"), weekday: z.number().int().min(1).max(7).optional().describe("1 Monday … 7 Sunday; leave out for the whole week") }),
    execute: async ({ className, teacher, weekday }) => {
      const classes = await classesNamed(x, className); if (!classes.length) return { note: "No class matches." };
      const T = s.timetable; const tq = clean(teacher);
      const rows = await x.db.select({ classId: T.classId, day: T.day, from: T.startsAt, to: T.endsAt, subject: s.subjects.name, first: s.staff.firstName, last: s.staff.lastName, room: T.room })
        .from(T).innerJoin(s.subjects, eq(s.subjects.id, T.subjectId)).leftJoin(s.staff, eq(s.staff.id, T.staffId))
        .where(and(eq(T.schoolId, x.sid), inArray(T.classId, classes.map((c) => c.id)), weekday ? eq(T.day, weekday) : undefined, tq ? sql`(${s.staff.firstName} || ' ' || ${s.staff.lastName}) ilike ${`%${tq}%`}` : undefined))
        .orderBy(asc(T.day), asc(T.startsAt)).limit(200);
      const cls = new Map(classes.map((c) => [c.id, c.name])); const days = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
      return { lessons: rows.map((r) => ({ class: cls.get(r.classId), day: days[r.day], from: r.from.slice(0, 5), to: r.to.slice(0, 5), subject: r.subject, teacher: r.first ? nameOf(r) : null, room: r.room })) };
    },
  });

  if (may(["admin", "teacher"], "exams")) tools.online_exams = tool({
    description: `Online exams: which are open, coming or closed, how many pupils wrote each, the average score, and how many written answers still need marking.${mineOnly(x)}`,
    inputSchema: z.object({ className: z.string().optional() }),
    execute: async ({ className }) => {
      const classes = await classesNamed(x, className); if (!classes.length) return { note: "No class matches." };
      const Q = s.quizzes, A = s.quizAttempts;
      const rows = await x.db.select({ title: Q.title, classId: Q.classId, subject: s.subjects.name, opens: Q.opensOn, closes: Q.closesOn, published: Q.published,
        wrote: sql<number>`count(${A.id}) filter (where ${A.submittedAt} is not null)::int`, avg: sql<number | null>`avg(${A.score} * 100.0 / nullif(${A.maxScore}, 0)) filter (where ${A.markedAt} is not null)::float8`,
        toMark: sql<number>`count(${A.id}) filter (where ${A.submittedAt} is not null and ${A.markedAt} is null)::int` })
        .from(Q).leftJoin(A, eq(A.quizId, Q.id)).leftJoin(s.subjects, eq(s.subjects.id, Q.subjectId))
        .where(and(eq(Q.schoolId, x.sid), inArray(Q.classId, classes.map((c) => c.id)))).groupBy(Q.id, s.subjects.name).orderBy(desc(Q.opensOn)).limit(40);
      const cls = new Map(classes.map((c) => [c.id, c.name]));
      const state = (r: (typeof rows)[number]) => (!r.published ? "not published" : r.opens > x.today ? "coming" : r.closes < x.today ? "closed" : "open now");
      return { exams: rows.map((r) => ({ title: r.title, class: cls.get(r.classId), subject: r.subject, opens: r.opens, closes: r.closes, state: state(r), wrote: r.wrote, averagePercent: r.avg === null ? null : Math.round(r.avg), attemptsToMark: r.toMark })) };
    },
  });

  if (may(["admin", "accountant"], "finance")) tools.receipts = tool({
    description: "Fee payments received between two dates, newest first: receipt number, pupil, amount, how it was paid and who took it. Can be kept to one pupil. Voided receipts are left out.",
    inputSchema: z.object({ from: day, to: day, pupil: z.string().optional().describe("Part of the pupil's name") }),
    execute: async ({ from, to, pupil }) => {
      const P = s.payments; const q = clean(pupil);
      const rows = await x.db.select({ no: P.number, amount: P.amount, method: P.method, on: P.paidOn, by: P.receivedBy, first: s.students.firstName, last: s.students.lastName })
        .from(P).innerJoin(s.students, eq(s.students.id, P.studentId))
        .where(and(eq(P.schoolId, x.sid), eq(P.voided, false), gte(P.paidOn, from), lte(P.paidOn, to), q ? sql`(${s.students.firstName} || ' ' || ${s.students.lastName}) ilike ${`%${q}%`}` : undefined))
        .orderBy(desc(P.paidOn), desc(P.number)).limit(101);
      return { from, to, count: rows.length > 100 ? "more than 100" : rows.length, total: round(rows.slice(0, 100).reduce((n, r) => n + r.amount, 0)), receipts: rows.slice(0, 100).map((r) => ({ receipt: r.no, pupil: nameOf(r), amount: r.amount, method: r.method, on: r.on, takenBy: r.by })) };
    },
  });

  if (may(["admin", "teacher"], "welfare")) tools.behaviour = tool({
    description: `Behaviour records between two dates: merits and concerns, with the pupil, what happened in a few words and what was done. Can be kept to one pupil.${mineOnly(x)}`,
    inputSchema: z.object({ from: day, to: day, pupil: z.string().optional() }),
    execute: async ({ from, to, pupil }) => {
      const B = s.behaviour; const q = clean(pupil);
      const rows = await x.db.select({ kind: B.kind, title: B.title, on: B.day, action: B.action, first: s.students.firstName, last: s.students.lastName, cls: s.classes.name })
        .from(B).innerJoin(s.students, eq(s.students.id, B.studentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId))
        .where(and(eq(B.schoolId, x.sid), gte(B.day, from), lte(B.day, to), mine(s.students.classId), q ? sql`(${s.students.firstName} || ' ' || ${s.students.lastName}) ilike ${`%${q}%`}` : undefined))
        .orderBy(desc(B.day)).limit(60);
      const kinds: Record<string, number> = {}; for (const r of rows) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
      return { from, to, byKind: kinds, records: rows.map((r) => ({ pupil: nameOf(r), class: r.cls, kind: r.kind, what: r.title, on: r.on, action: r.action })) };
    },
  });

  if (may(["admin", "receptionist", "accountant", "teacher"])) tools.find_parents = tool({
    description: `Find parents by part of their name or their child's name: the parent, their children and classes, and whether a phone number is saved (the number itself is never given).${mineOnly(x)}`,
    inputSchema: z.object({ name: z.string().describe("Part of the parent's or the child's name") }),
    execute: async ({ name }) => {
      const q = clean(name); if (!q) return { note: "Give part of a name." };
      const rows = await x.db.select({ id: s.parents.id, parent: s.parents.name, relation: s.parents.relation, phone: s.parents.phone, first: s.students.firstName, last: s.students.lastName, cls: s.classes.name })
        .from(s.parents).innerJoin(s.students, and(eq(s.students.parentId, s.parents.id), eq(s.students.status, "active"))).leftJoin(s.classes, eq(s.classes.id, s.students.classId))
        .where(and(eq(s.parents.schoolId, x.sid), mine(s.students.classId), sql`(${s.parents.name} || ' ' || ${s.students.firstName} || ' ' || ${s.students.lastName}) ilike ${`%${q}%`}`)).limit(60);
      const out = new Map<string, { parent: string; relation: string; hasPhone: boolean; children: string[] }>();
      for (const r of rows) { const p = out.get(r.id) ?? out.set(r.id, { parent: r.parent, relation: r.relation, hasPhone: !!r.phone?.trim(), children: [] }).get(r.id)!; p.children.push(`${nameOf(r)}${r.cls ? ` (${r.cls})` : ""}`); }
      return { parents: [...out.values()].slice(0, 20) };
    },
  });

  if (may(STAFF)) tools.notices = tool({
    description: "Notices on the school noticeboard, newest first, with who each is for. Can search the words.",
    inputSchema: z.object({ search: z.string().optional() }),
    execute: async ({ search }) => {
      const N = s.notices; const q = clean(search);
      const rows = await x.db.select({ title: N.title, body: N.body, on: N.publishOn, audience: N.audience }).from(N)
        .where(and(eq(N.schoolId, x.sid), lte(N.publishOn, x.today), x.role === "admin" ? undefined : ne(N.audience, "department"), q ? sql`(${N.title} || ' ' || ${N.body}) ilike ${`%${q}%`}` : undefined)).orderBy(desc(N.publishOn)).limit(15);
      return { notices: rows.map((n) => ({ title: n.title, on: n.on, for: n.audience, text: n.body.slice(0, 400) })) };
    },
  });

  if (may(["admin", "accountant", "receptionist"])) tools.sms_summary = tool({
    description: "Text messages (SMS): how many the school has left, how many went out and failed this month, and texts set for later that are waiting.",
    inputSchema: z.object({}),
    execute: async () => {
      const M = s.smsMessages; const month = `${x.today.slice(0, 8)}01`;
      const [left, byStatus, waiting] = await Promise.all([smsLeft(x.db, x.sid),
        x.db.select({ status: M.status, n: sql<number>`coalesce(sum(${M.parts}), 0)::int` }).from(M).where(and(eq(M.schoolId, x.sid), ne(M.kind, "owner"), sql`(${M.createdAt} at time zone ${x.tz})::date >= ${month}`)).groupBy(M.status),
        x.db.select({ to: s.smsReminders.toName, at: s.smsReminders.sendAt, status: s.smsReminders.status }).from(s.smsReminders).where(and(eq(s.smsReminders.schoolId, x.sid), inArray(s.smsReminders.status, ["approved", "proposed"]))).orderBy(asc(s.smsReminders.sendAt)).limit(20)]);
      return { smsLeft: left, thisMonthParts: Object.fromEntries(byStatus.map((r) => [r.status, r.n])), setForLater: waiting.map((w) => ({ to: w.to, at: w.at, approved: w.status === "approved" })) };
    },
  });

  /* -------------------------------------------------- texts, only once the person approves */
  if (may(REMIND_ROLES) && x.userId) tools.remind_by_sms = tool({
    description: "Prepare one text message (SMS) to one parent or member of staff, to go now or at a set time. It is NOT sent: the person sees a card and must tap Approve, and can cancel it until it goes.",
    inputSchema: z.object({ to: z.enum(["parent", "staff"]), name: z.string().describe("The person's name; for a parent, the parent's or the child's name"),
      message: z.string().describe("The text itself, starting with the school's name, under 160 characters when possible"), sendAt: z.string().describe("When, on the school's clock, written YYYY-MM-DDTHH:MM; or now") }),
    execute: (i) => proposeSchoolText(x.db, { sid: x.sid, userId: x.userId!, byName: x.userName ?? "AI assistant", role: x.role, tz: x.tz, country: x.country ?? null }, i),
  });
  return tools;
}

/** Dates the assistant can use without asking: this week and this month so far. */
export const dateHints = (today: string) => ({ weekAgo: addDays(today, -6), monthStart: `${today.slice(0, 8)}01` });
