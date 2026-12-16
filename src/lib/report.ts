import "server-only";
import { and, asc, between, count, desc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import type { Ctx } from "./core";
import { gradeOf, rank, subjectPercents } from "./grades";
import { PREMIUM, isPremium } from "./papers";
import { stampOf, stampTime } from "./stamp";
import { fmtDay } from "./format";
import type { ReportData, ReportWords } from "@/components/report-card";
import type { CertWords, PaperSchool } from "@/components/certificate";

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

/* ------------------------------------------------------------- printed papers */

export const paperSchool = (ctx: Ctx): PaperSchool => ({ name: ctx.school.name, motto: ctx.school.motto, logo: ctx.school.logoId ? `/files/${ctx.school.logoId}` : null, line: [ctx.school.address, ctx.school.city, ctx.school.phone, ctx.school.email].filter(Boolean).join(" · ") });
export function certWords({ t }: Ctx): CertWords { return { date: t("Date"), stamp: t("School stamp"), whom: t("To whom it may concern"), student: t("Student"), number: t("Admission number"), cls: t("Class"), born: t("Date of birth"), joined: t("Date admitted"), session: t("Academic session"), serial: t("Certificate No.") }; }
/** What {name} and the other words stand for on one student's certificate. */
export const certVars = (ctx: Ctx, x: { firstName: string; lastName: string; admissionNo: string; birthDate: string | null; admittedOn: string | null }, cls: string | null, session: string, day: string): Record<string, string> => ({
  name: `${x.firstName} ${x.lastName}`, class: cls ?? "", admission_no: x.admissionNo, serial: `${day.slice(0, 4)}/${x.admissionNo}`, school: ctx.school.name, date: fmtDay(day, ctx.lang), session, born: x.birthDate ? fmtDay(x.birthDate, ctx.lang) : "", joined: x.admittedOn ? fmtDay(x.admittedOn, ctx.lang) : "" });
export function reportWords(ctx: Ctx): ReportWords {
  const { t } = ctx;
  return { title: t("Report card"), student: t("Student"), number: t("Admission number"), cls: t("Class"), term: t("Term"), year: t("Year"), born: t("Date of birth"), subject: t("Subject"), result: t("Result"), grade: t("Grade"), remark: t("Remark"), average: t("Average"), classAverage: t("Class average"), place: t("Place in class"), of: t("out of"), attendance: t("Attendance"), days: t("days"), late: t("Late"), absent: t("Absent"),
    teacher: t("Class teacher"), head: t("Head of school"), parent: t("Parent or guardian"), key: t("Grades"), next: t("Next term starts on"), printed: t("Printed on"), none: t(ctx.isStaff ? "No marks entered for this term yet." : "Results for this term aren't published yet."), teacherSays: t("Class teacher's comment"), headSays: t("Head of school's comment"), compare: t("Results by subject"), you: t("Student") };
}
type Term = Awaited<ReturnType<typeof termList>>[number]; type Student = typeof s.students.$inferSelect;
/** Everything on the report cards of these students, who sat the term's exams in this class. */
export async function reportCards(ctx: Ctx, term: Term, terms: Term[], classId: string | null, students: Student[]) {
  const { db, sid } = ctx; const ids = students.map((x) => x.id); if (!ids.length) return [];
  const [[cls], r, scale, att, notes] = await Promise.all([
    classId ? db.select().from(s.classes).where(and(eq(s.classes.id, classId), eq(s.classes.schoolId, sid))) : [], classId ? classTerm(ctx, term.id, classId) : null, scaleOf(ctx),
    db.select({ id: s.attendance.studentId, status: s.attendance.status, n: count() }).from(s.attendance).where(and(eq(s.attendance.schoolId, sid), inArray(s.attendance.studentId, ids), between(s.attendance.day, term.startsOn, term.endsOn))).groupBy(s.attendance.studentId, s.attendance.status),
    db.select().from(s.reportComments).where(and(eq(s.reportComments.schoolId, sid), inArray(s.reportComments.studentId, ids), eq(s.reportComments.termId, term.id))),
  ]);
  const averages = new Map((r?.subjects ?? []).map((x) => { const all = [...r!.percents.values()].flatMap((p) => p.get(x.id) ?? []); return [x.id, all.length ? all.reduce((a, b) => a + b, 0) / all.length : null]; }));
  const marks = new Map((r?.marks ?? []).map((m) => [m.studentId + m.examId + m.subjectId, m])); const next = terms.filter((x) => x.startsOn > term.endsOn).sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
  return students.map((st) => {
    const own = r?.percents.get(st.id); const place = r?.places.get(st.id); const total = place && gradeOf(place.average, scale); const note = notes.find((x) => x.studentId === st.id);
    const days = att.filter((x) => x.id === st.id); const day = (...k: string[]) => days.filter((x) => k.includes(x.status)).reduce((a, b) => a + b.n, 0); const all = days.reduce((a, b) => a + b.n, 0);
    const d: ReportData = {
      student: { name: `${st.firstName} ${st.lastName}`, number: st.admissionNo, photo: st.photoId ? `/files/${st.photoId}` : null, born: st.birthDate ? fmtDay(st.birthDate, ctx.lang) : "", cls: cls?.name ?? "" }, term: term.name, year: term.year, exams: (r?.exams ?? []).map((e) => e.name),
      rows: own ? r!.subjects.filter((x) => own.has(x.id)).map((x) => { const pct = own.get(x.id)!; const g = gradeOf(pct, scale); return { subject: x.name, marks: r!.exams.map((e) => { const m = marks.get(st.id + e.id + x.id); return m ? `${m.score}/${m.maxScore}` : ""; }), pct, grade: g?.name ?? "", remark: g?.remark ?? "", average: averages.get(x.id) ?? null }; }) : [],
      overall: place ? { average: place.average, place: place.place, of: place.of, grade: total?.name ?? "", remark: total?.remark ?? "" } : null, days: all ? { here: day("present", "late"), all, late: day("late"), absent: day("absent") } : null,
      teacher: note?.teacherComment ?? "", head: note?.headComment ?? "", scale: scale.map((g) => ({ name: g.name, from: g.minPercent, remark: g.remark ?? "" })), next: next ? fmtDay(next.startsOn, ctx.lang) : "", printed: fmtDay(ctx.today, ctx.lang),
    };
    return { id: st.id, d };
  });
}

/* -------------------------------------------------- a made-up student for examples */

export const sampleVars = (ctx: Ctx) => certVars(ctx, { firstName: "Chanda", lastName: "Mwale", admissionNo: "0142", birthDate: "2014-05-03", admittedOn: "2020-01-13" }, "Grade 7", ctx.today.slice(0, 4), ctx.today);
export function sampleReport(ctx: Ctx): ReportData {
  const { t } = ctx; const year = ctx.today.slice(0, 4); const scale = [["A", 80, t("Excellent")], ["B", 70, t("Very good")], ["C", 60, t("Good")], ["D", 50, t("Fair")], ["E", 40, t("Weak")], ["F", 0, t("Fail")]] as const;
  const rows = ([[t("English"), 86, 71], [t("Mathematics"), 74, 62], [t("Science"), 91, 70], [t("Social studies"), 67, 64], [t("Creative arts"), 79, 73], [t("Physical education"), 95, 80], [t("Computer studies"), 72, 66]] as const).map(([subject, pct, average]) => { const g = scale.find((x) => pct >= x[1])!; return { subject, marks: [`${pct - 4}/100`, `${pct + 2}/100`], pct, average, grade: g[0], remark: g[2] }; });
  return { student: { name: "Chanda Mwale", number: "0142", photo: null, born: fmtDay("2014-05-03", ctx.lang), cls: "Grade 7" }, term: t("Term 1"), year, exams: [t("Mid-term test"), t("End of term exam")], rows, overall: { average: 80.6, grade: "A", remark: t("Excellent"), place: 4, of: 38 }, days: { here: 61, all: 64, late: 2, absent: 3 },
    teacher: t("Works hard and helps others. Keep reading every day."), head: t("A very good term. Well done."), scale: scale.map(([name, from, remark]) => ({ name, from, remark })), next: fmtDay(`${year}-05-04`, ctx.lang), printed: fmtDay(ctx.today, ctx.lang) };
}

/* ------------------------------------------------------------- premium designs */

/** The premium designs this school may print without the SAMPLE mark. */
export async function ownedDesigns(ctx: Pick<Ctx, "db" | "sid">) {
  const rows = await ctx.db.select({ item: s.designPurchases.item }).from(s.designPurchases).where(and(eq(s.designPurchases.schoolId, ctx.sid), eq(s.designPurchases.status, "approved")));
  return new Set(rows.some((r) => r.item === "all") ? Object.keys(PREMIUM) : rows.map((r) => r.item));
}
/** The date stamp with how long it may be used, and the stamp documents should carry: none once its time has ended. */
export async function schoolStamp(ctx: Pick<Ctx, "db" | "sid" | "school" | "today">) {
  const s0 = stampOf(ctx.school.stamp, ctx.school); const paid = await ctx.db.select({ at: s.designPurchases.decidedAt }).from(s.designPurchases).where(and(eq(s.designPurchases.schoolId, ctx.sid), eq(s.designPurchases.item, "stamp"), eq(s.designPurchases.status, "approved")));
  const time = stampTime(s0.since, paid.flatMap((p) => (p.at ? [p.at.toISOString().slice(0, 10)] : [])), ctx.today); return { stamp: s0, time, use: time.active ? s0 : { ...s0, receipts: false, reports: false, certificates: false } };
}
/** True when a certificate may print cleanly. */
export const mayPrint = (template: string, owned: Set<string>) => !isPremium(template) || owned.has(template);
