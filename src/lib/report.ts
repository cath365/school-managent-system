import "server-only";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import type { Ctx } from "./core";
import { rank, subjectPercents } from "./grades";

export const termList = (ctx: Ctx) => ctx.db.select({ id: s.terms.id, name: s.terms.name, year: s.years.name, isCurrent: s.terms.isCurrent, startsOn: s.terms.startsOn, endsOn: s.terms.endsOn }).from(s.terms).innerJoin(s.years, eq(s.years.id, s.terms.yearId)).where(eq(s.terms.schoolId, ctx.sid)).orderBy(desc(s.terms.startsOn));
export const scaleOf = (ctx: Ctx) => ctx.db.select().from(s.gradeScales).where(eq(s.gradeScales.schoolId, ctx.sid)).orderBy(desc(s.gradeScales.minPercent));

/** Results of one class for one term. Families only ever get published exams. */
export async function classTerm(ctx: Ctx, termId: string, classId: string, onlyExam?: string) {
  const exams = (await ctx.db.select().from(s.exams).where(and(eq(s.exams.schoolId, ctx.sid), eq(s.exams.termId, termId), ctx.isStaff ? undefined : eq(s.exams.published, true))).orderBy(asc(s.exams.createdAt))).filter((e) => !onlyExam || e.id === onlyExam);
  const marks = exams.length ? await ctx.db.select().from(s.marks).where(and(eq(s.marks.schoolId, ctx.sid), eq(s.marks.classId, classId), inArray(s.marks.examId, exams.map((e) => e.id)))) : [];
  const subjectIds = [...new Set(marks.map((m) => m.subjectId))];
  const subjects = subjectIds.length ? await ctx.db.select().from(s.subjects).where(and(eq(s.subjects.schoolId, ctx.sid), inArray(s.subjects.id, subjectIds))).orderBy(asc(s.subjects.name)) : [];
  const percents = subjectPercents(marks, Object.fromEntries(exams.map((e) => [e.id, e.weight])));
  return { exams, marks, subjects, percents, places: rank(percents) };
}
/** The class a student sat a term's exams in, which may differ from their class today. */
export async function classInTerm(ctx: Ctx, student: { id: string; classId: string | null }, termId: string) {
  const [m] = await ctx.db.select({ id: s.marks.classId, n: count() }).from(s.marks).innerJoin(s.exams, eq(s.exams.id, s.marks.examId)).where(and(eq(s.marks.schoolId, ctx.sid), eq(s.marks.studentId, student.id), eq(s.exams.termId, termId))).groupBy(s.marks.classId).orderBy(desc(count())).limit(1);
  return m?.id ?? student.classId;
}
