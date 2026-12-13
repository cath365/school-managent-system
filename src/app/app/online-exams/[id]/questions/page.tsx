import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { addQuestion, removeQuestion } from "@/app/actions/academics";
import { ActionForm, Submit } from "@/components/client";
import { Area, Empty, Head, Input, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow } from "@/lib/engine";
import { RESOURCES } from "@/lib/resources";
import { fmtMoment } from "@/lib/format";
export default async function Questions({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const { t } = ctx; const q = await getRow(ctx, RESOURCES["online-exams"], (await params).id); if (!q) notFound();
  const [qs, tries] = await Promise.all([ctx.db.select().from(s.questions).where(and(eq(s.questions.quizId, q.id), eq(s.questions.schoolId, ctx.sid))).orderBy(asc(s.questions.createdAt)), ctx.db.select({ a: s.quizAttempts, st: s.students }).from(s.quizAttempts).innerJoin(s.students, eq(s.students.id, s.quizAttempts.studentId)).where(and(eq(s.quizAttempts.quizId, q.id), eq(s.quizAttempts.schoolId, ctx.sid))).orderBy(desc(s.quizAttempts.score))]);
  return <><Head title={q.title} back={`/app/online-exams/${q.id}`} backLabel={t("Online exam")} />{!q.published && <p className="note warn">{t("Students can't see this exam yet. Edit it and tick “Visible to students” when it is ready.")}</p>}
    <section className="card flush"><h2>{t("Results")}</h2><Table head={[t("Student"), t("Handed in"), { num: t("Score") }]} empty={t("Nobody has taken this exam yet.")} rows={tries.map(({ a, st }) => [`${st.firstName} ${st.lastName}`, a.submittedAt ? fmtMoment(a.submittedAt, ctx.tz, ctx.lang) : t("Still writing"), a.submittedAt ? `${a.score} / ${a.maxScore}` : ""])} /></section>
    <section className="card flush"><h2>{t("Questions")} ({qs.length})</h2>{qs.length ? <div className="feed">{qs.map((x, i) => <div key={x.id}><p><b>{i + 1}. {x.prompt}</b> <span className="muted small">({x.points})</span></p><ul>{x.options.map((o, k) => <li key={k}>{k === x.answer ? <b>✓ {o}</b> : <span className="muted">{o}</span>}</li>)}</ul>{!tries.length && <ActionForm action={removeQuestion} confirm={t("Remove this question?")}><input type="hidden" name="quiz" value={q.id} /><input type="hidden" name="id" value={x.id} /><div><Submit className="link">{t("Remove")}</Submit></div></ActionForm>}</div>)}</div> : <Empty>{t("No questions yet. Add the first one below.")}</Empty>}</section>
    {!tries.length && <section className="card"><h2>{t("Add a question")}</h2><ActionForm action={addQuestion} resetOnOk><input type="hidden" name="quiz" value={q.id} /><Area label={t("Question")} name="prompt" required /><fieldset style={{ border: 0, padding: 0, margin: 0 }} className="stack-s"><legend className="label">{t("Answers. Select the right one.")}</legend>{[0, 1, 2, 3].map((i) => <div className="row" key={i} style={{ flexWrap: "nowrap" }}><input type="radio" name="answer" value={i} required aria-label={`${t("Right answer")}: ${i + 1}`} /><input name={`o${i}`} aria-label={`${t("Answer")} ${i + 1}`} placeholder={`${t("Answer")} ${i + 1}`} required={i < 2} /></div>)}</fieldset><div style={{ maxWidth: 140 }}><Input label={t("Points")} name="points" type="number" min={1} max={100} defaultValue={1} required /></div><div><Submit>{t("Add question")}</Submit></div></ActionForm></section>}</>;
}
