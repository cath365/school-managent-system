import { notFound } from "next/navigation";
import { and, between, count, eq } from "drizzle-orm";
import { s } from "@/db";
import { saveComment } from "@/app/actions/academics";
import { ActionForm, AutoForm, PrintButton, Submit } from "@/components/client";
import { Area, Empty, Head, Letterhead } from "@/components/ui";
import { requireSchool, teacherClassIds } from "@/lib/core";
import { gradeOf } from "@/lib/grades";
import { fmtDay, isUuid } from "@/lib/format";
import { guard } from "@/lib/nav";
import { classInTerm, classTerm, scaleOf, termList } from "@/lib/report";
export const metadata = { title: "Report card" };
export default async function Card({ params, searchParams }: { params: Promise<{ student: string }>; searchParams: Promise<{ term?: string }> }) {
  const ctx = await requireSchool(guard("report-cards")); const { t, db, sid } = ctx; const id = (await params).student; if (!isUuid(id)) notFound();
  const [st] = await db.select().from(s.students).where(and(eq(s.students.id, id), eq(s.students.schoolId, sid))); if (!st || (!ctx.isStaff && !ctx.children.some((c) => c.id === id))) notFound();
  const mine = await teacherClassIds(ctx); if (mine && !mine.includes(st.classId ?? "")) notFound();
  const terms = await termList(ctx); const want = (await searchParams).term; const term = terms.find((x) => x.id === want) ?? terms.find((x) => x.isCurrent) ?? terms[0]; if (!term) return <section className="card"><Empty>{t("Add a term first.")}</Empty></section>;
  const classId = await classInTerm(ctx, st, term.id); const [[cls], r, scale, att, [note]] = await Promise.all([
    classId ? db.select().from(s.classes).where(and(eq(s.classes.id, classId), eq(s.classes.schoolId, sid))) : [], classId ? classTerm(ctx, term.id, classId) : null, scaleOf(ctx),
    db.select({ status: s.attendance.status, n: count() }).from(s.attendance).where(and(eq(s.attendance.schoolId, sid), eq(s.attendance.studentId, id), between(s.attendance.day, term.startsOn, term.endsOn))).groupBy(s.attendance.status),
    db.select().from(s.reportComments).where(and(eq(s.reportComments.schoolId, sid), eq(s.reportComments.studentId, id), eq(s.reportComments.termId, term.id))),
  ]);
  const own = r?.percents.get(id); const place = r?.places.get(id); const marks = new Map(r?.marks.filter((m) => m.studentId === id).map((m) => [m.examId + m.subjectId, m])); const days = att.reduce((a, b) => a + b.n, 0); const here = att.filter((a) => a.status === "present" || a.status === "late").reduce((a, b) => a + b.n, 0); const overall = place && gradeOf(place.average, scale);
  return <><Head title={t("Report card")} back={`/app/report-cards?term=${term.id}${st.classId && ctx.isStaff ? `&class=${st.classId}` : ""}`} backLabel={t("Report cards")}><PrintButton>{t("Print")}</PrintButton></Head>
    <div className="no-print"><AutoForm><div><label htmlFor="term">{t("Term")}</label><select id="term" name="term" defaultValue={term.id}>{terms.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.year}</option>)}</select></div></AutoForm></div>
    <article className="paper"><Letterhead school={ctx.school}>{st.photoId && <img src={`/files/${st.photoId}`} alt="" style={{ objectFit: "cover" }} />}</Letterhead>
      <h1 style={{ textAlign: "center", fontSize: "1.25rem" }}>{t("Report card")}: {term.name}, {term.year}</h1>
      <dl className="facts"><div><dt>{t("Student")}</dt><dd>{st.firstName} {st.lastName}</dd></div><div><dt>{t("Admission number")}</dt><dd>{st.admissionNo}</dd></div><div><dt>{t("Class")}</dt><dd>{cls?.name}</dd></div></dl>
      {r && own ? <div className="scroll"><table><thead><tr><th>{t("Subject")}</th>{r.exams.map((e) => <th key={e.id} className="num">{e.name}</th>)}<th className="num">{t("Result")}</th><th>{t("Grade")}</th><th>{t("Remark")}</th></tr></thead><tbody>{r.subjects.filter((x) => own.has(x.id)).map((x) => { const p = own.get(x.id)!; const g = gradeOf(p, scale); return <tr key={x.id}><td>{x.name}</td>{r.exams.map((e) => { const m = marks.get(e.id + x.id); return <td key={e.id} className="num">{m ? `${m.score}/${m.maxScore}` : ""}</td>; })}<td className="num"><b>{Math.round(p)}%</b></td><td>{g?.name}</td><td>{g?.remark}</td></tr>; })}</tbody></table></div> : <Empty>{t(ctx.isStaff ? "No marks entered for this term yet." : "Results for this term aren't published yet.")}</Empty>}
      <dl className="facts">{place && <><div><dt>{t("Average")}</dt><dd>{place.average.toFixed(1)}% {overall && `(${overall.name}, ${overall.remark ?? ""})`}</dd></div><div><dt>{t("Place in class")}</dt><dd>{place.place} / {place.of}</dd></div></>}{days > 0 && <div><dt>{t("Attendance")}</dt><dd>{here} / {days} {t("days")}</dd></div>}</dl>
      {(note?.teacherComment || note?.headComment) && <div className="stack-s">{note.teacherComment && <p><b>{t("Class teacher")}:</b> {note.teacherComment}</p>}{note.headComment && <p><b>{t("Head of school")}:</b> {note.headComment}</p>}</div>}
      <div className="sign"><div>{t("Class teacher")}</div><div>{t("Head of school")}</div><div>{t("Parent or guardian")}</div></div><p className="small muted">{t("Printed on")} {fmtDay(ctx.today, ctx.lang)}</p></article>
    {ctx.isStaff && <section className="card no-print"><h2>{t("Comments")}</h2><ActionForm key={term.id} action={saveComment}><input type="hidden" name="student" value={id} /><input type="hidden" name="term" value={term.id} /><Area label={t("Class teacher's comment")} name="teacherComment" defaultValue={note?.teacherComment ?? ""} />{ctx.role === "admin" && <Area label={t("Head of school's comment")} name="headComment" defaultValue={note?.headComment ?? ""} />}<div><Submit>{t("Save comments")}</Submit></div></ActionForm></section>}</>;
}
