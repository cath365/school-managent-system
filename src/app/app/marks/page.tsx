import Link from "next/link";
import { and, asc, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { saveMarks } from "@/app/actions/academics";
import { ActionForm, AutoForm, Submit } from "@/components/client";
import { Empty, Head, Input } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
export const metadata = { title: "Enter marks" };
export default async function Marks({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("marks")); const { t, db, sid } = ctx; const q = await searchParams;
  const [exams, pairs] = await Promise.all([
    db.select({ e: s.exams, term: s.terms.name, year: s.years.name }).from(s.exams).innerJoin(s.terms, eq(s.terms.id, s.exams.termId)).innerJoin(s.years, eq(s.years.id, s.terms.yearId)).where(eq(s.exams.schoolId, sid)).orderBy(desc(s.terms.isCurrent), desc(s.exams.createdAt)),
    db.select({ c: s.classes, sub: s.subjects }).from(s.classSubjects).innerJoin(s.classes, eq(s.classes.id, s.classSubjects.classId)).innerJoin(s.subjects, eq(s.subjects.id, s.classSubjects.subjectId))
      .where(and(eq(s.classSubjects.schoolId, sid), ctx.role === "teacher" ? eq(s.classSubjects.staffId, ctx.staffId ?? "00000000-0000-0000-0000-000000000000") : undefined)).orderBy(asc(s.classes.level), asc(s.subjects.name)),
  ]);
  const exam = exams.find((x) => x.e.id === q.exam) ?? exams[0]; const pair = pairs.find((p) => `${p.c.id}:${p.sub.id}` === q.pair) ?? pairs[0];
  if (!exam || !pair) return <><Head title={t("Enter marks")} /><section className="card"><Empty><p>{t(!exam ? "Create an exam first." : ctx.role === "teacher" ? "No subjects are assigned to you yet. Ask the administrator." : "Choose which subjects each class takes first.")}</p>{ctx.role === "admin" && <Link className="btn primary" href={!exam ? "/app/exams/new" : "/app/class-subjects/new"}>{t(!exam ? "Create an exam" : "Set class subjects")}</Link>}</Empty></section></>;
  const [students, marks] = await Promise.all([db.select().from(s.students).where(and(eq(s.students.schoolId, sid), eq(s.students.classId, pair.c.id), eq(s.students.status, "active"))).orderBy(asc(s.students.firstName)), db.select().from(s.marks).where(and(eq(s.marks.schoolId, sid), eq(s.marks.examId, exam.e.id), eq(s.marks.subjectId, pair.sub.id)))]);
  const by = new Map(marks.map((m) => [m.studentId, m])); const locked = exam.e.published && ctx.role === "teacher";
  return <><Head title={t("Enter marks")}><Link className="btn" href={`/app/results?exam=${exam.e.id}&class=${pair.c.id}`}>{t("Result sheet")}</Link></Head>
    <AutoForm><div className="grow"><label htmlFor="exam">{t("Exam")}</label><select id="exam" name="exam" defaultValue={exam.e.id}>{exams.map((x) => <option key={x.e.id} value={x.e.id}>{x.e.name}, {x.term} {x.year}</option>)}</select></div><div className="grow"><label htmlFor="pair">{t("Class and subject")}</label><select id="pair" name="pair" defaultValue={`${pair.c.id}:${pair.sub.id}`}>{pairs.map((p) => <option key={p.c.id + p.sub.id} value={`${p.c.id}:${p.sub.id}`}>{p.c.name}, {p.sub.name}</option>)}</select></div></AutoForm>
    {locked && <p className="note warn">{t("These results are published, so marks can't be changed.")}</p>}
    <section className="card flush">{students.length ? <ActionForm key={exam.e.id + pair.c.id + pair.sub.id} action={saveMarks} className=""><input type="hidden" name="exam" value={exam.e.id} /><input type="hidden" name="class" value={pair.c.id} /><input type="hidden" name="subject" value={pair.sub.id} />
      <div className="card-head row between" style={{ alignItems: "end" }}><div><h2>{pair.c.name}, {pair.sub.name}</h2><p className="small muted">{t("Leave a mark empty if the student did not sit the exam.")}</p></div><div style={{ width: 130 }}><Input label={t("Marks out of")} name="max" type="number" min={1} max={1000} defaultValue={marks[0]?.maxScore ?? 100} required /></div></div>
      <div className="scroll"><table><thead><tr><th>{t("Student")}</th><th>{t("Mark")}</th><th>{t("Remark")}</th></tr></thead><tbody>{students.map((x) => <tr key={x.id}><td><b>{x.firstName} {x.lastName}</b> <span className="small muted">{x.admissionNo}</span></td><td><input name={`m_${x.id}`} inputMode="decimal" defaultValue={by.get(x.id)?.score ?? ""} disabled={locked} aria-label={`${t("Mark")}: ${x.firstName} ${x.lastName}`} style={{ width: 90 }} /></td><td><input name={`r_${x.id}`} defaultValue={by.get(x.id)?.remark ?? ""} disabled={locked} aria-label={`${t("Remark")}: ${x.firstName} ${x.lastName}`} style={{ minWidth: 150 }} /></td></tr>)}</tbody></table></div>
      {!locked && <div className="card-head" style={{ border: 0, borderTop: "1px solid var(--line)" }}><Submit>{t("Save marks")}</Submit></div>}</ActionForm> : <Empty>{t("No active students in this class yet.")}</Empty>}</section></>;
}
