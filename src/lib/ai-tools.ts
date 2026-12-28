import "server-only";
/* What the staff assistant can look up. Read only, and only what this person may already see in the app:
   a teacher sees their own classes, the proprietor sees money but no pupils, and each tool needs its part of the plan.
   Phone numbers, medical notes and pay are never sent. */
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { and, asc, desc, eq, gte, ilike, inArray, lte, ne, sql } from "drizzle-orm";
import { s } from "@/db";
import type { Module } from "./access";
import type { Ctx } from "./core";
import { teacherClassIds } from "./core";

/** The least a tool needs from the person asking. */
export type ToolCtx = Pick<Ctx, "db" | "sid" | "role" | "today"> & { has: (m?: Module | null) => boolean; classIds: string[] | null };
export const toolCtx = async (ctx: Ctx): Promise<ToolCtx> => ({ db: ctx.db, sid: ctx.sid, role: ctx.role, today: ctx.today, has: ctx.has, classIds: await teacherClassIds(ctx) });

const PUPILS = ["admin", "teacher", "receptionist", "accountant", "librarian", "hostel_manager"];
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
  return tools;
}

/** Dates the assistant can use without asking: this week and this month so far. */
export const dateHints = (today: string) => ({ weekAgo: addDays(today, -6), monthStart: `${today.slice(0, 8)}01` });
