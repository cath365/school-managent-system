import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm, PrintButton } from "@/components/client";
import { Badge, Empty, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { formOptions } from "@/lib/engine";
import { gradeOf } from "@/lib/grades";
import { guard } from "@/lib/nav";
import { classTerm, scaleOf } from "@/lib/report";
export const metadata = { title: "Result sheet" };
export default async function Results({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("results")); const { t, db, sid } = ctx; const q = await searchParams;
  const [exams, { classes }, scale] = await Promise.all([db.select({ e: s.exams, term: s.terms.name, year: s.years.name }).from(s.exams).innerJoin(s.terms, eq(s.terms.id, s.exams.termId)).innerJoin(s.years, eq(s.years.id, s.terms.yearId)).where(eq(s.exams.schoolId, sid)).orderBy(desc(s.terms.isCurrent), desc(s.exams.createdAt)), formOptions(ctx, [{ name: "c", label: "", type: "ref", ref: "classes" }]), scaleOf(ctx)]);
  const exam = exams.find((x) => x.e.id === q.exam) ?? exams[0]; const cls = classes.find((c) => c.id === q.class) ?? classes[0];
  if (!exam || !cls) return <><Head title={t("Result sheet")} /><section className="card"><Empty>{t(exam ? "Add a class first." : "Create an exam first.")}</Empty></section></>;
  const r = await classTerm(ctx, exam.e.termId, cls.id, exam.e.id); const ids = [...r.places.keys()];
  const names = new Map((ids.length ? await db.select().from(s.students).where(and(eq(s.students.schoolId, sid), inArray(s.students.id, ids))) : []).map((x) => [x.id, x])); const mark = new Map(r.marks.map((m) => [m.studentId + m.subjectId, m]));
  return <><Head title={t("Result sheet")}><PrintButton>{t("Print")}</PrintButton></Head>
    <AutoForm><div className="grow"><label htmlFor="exam">{t("Exam")}</label><select id="exam" name="exam" defaultValue={exam.e.id}>{exams.map((x) => <option key={x.e.id} value={x.e.id}>{x.e.name}, {x.term} {x.year}</option>)}</select></div><div><label htmlFor="class">{t("Class")}</label><select id="class" name="class" defaultValue={cls.id}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div></AutoForm>
    <section className="card flush"><div className="card-head row between"><h2>{cls.label}, {exam.e.name}</h2><Badge value={exam.e.published ? "active" : "pending"}>{t(exam.e.published ? "Published" : "Not published")}</Badge></div>
      {ids.length ? <div className="scroll"><table><thead><tr><th className="num">{t("Place")}</th><th>{t("Student")}</th>{r.subjects.map((x) => <th key={x.id} className="num">{x.code || x.name}</th>)}<th className="num">{t("Average")}</th><th>{t("Grade")}</th></tr></thead><tbody>{ids.map((id) => { const p = r.places.get(id)!; const st = names.get(id); return <tr key={id}><td className="num">{p.place}</td><td><Link href={`/app/report-cards/${id}?term=${exam.e.termId}`}>{st?.firstName} {st?.lastName}</Link></td>{r.subjects.map((x) => { const m = mark.get(id + x.id); return <td key={x.id} className="num">{m ? `${m.score}${m.maxScore !== 100 ? `/${m.maxScore}` : ""}` : ""}</td>; })}<td className="num"><b>{p.average.toFixed(1)}%</b></td><td>{gradeOf(p.average, scale)?.name}</td></tr>; })}</tbody></table></div> : <Empty><p>{t("No marks entered for this class yet.")}</p><Link className="btn primary" href={`/app/marks?exam=${exam.e.id}`}>{t("Enter marks")}</Link></Empty>}</section></>;
}
