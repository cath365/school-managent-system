import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { s } from "@/db";
import { addQuestion, removeExamPhotos, removeQuestion } from "@/app/actions/online-exams";
import { ActionForm, Submit } from "@/components/client";
import { Area, Badge, Empty, Head, Input, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow } from "@/lib/engine";
import { RESOURCES } from "@/lib/resources";
import { fmtDay, fmtMoment } from "@/lib/format";
import { ShareBox } from "@/components/share";
import { siteUrl } from "@/lib/social";
import { PHOTO_DAYS, minutesAway } from "@/lib/exam-rules";
export default async function Questions({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const { t } = ctx; const q = await getRow(ctx, RESOURCES["online-exams"], (await params).id); if (!q) notFound();
  const [qs, tries] = await Promise.all([
    ctx.db.select().from(s.questions).where(and(eq(s.questions.quizId, q.id), eq(s.questions.schoolId, ctx.sid))).orderBy(asc(s.questions.createdAt)),
    ctx.db.select({ a: s.quizAttempts, st: s.students, photos: sql<number>`(select count(*)::int from ${s.examPhotos} where ${s.examPhotos.attemptId} = ${s.quizAttempts.id})` }).from(s.quizAttempts).innerJoin(s.students, eq(s.students.id, s.quizAttempts.studentId)).where(and(eq(s.quizAttempts.quizId, q.id), eq(s.quizAttempts.schoolId, ctx.sid))).orderBy(desc(s.quizAttempts.score)),
  ]);
  const [subject] = q.subjectId ? await ctx.db.select({ name: s.subjects.name }).from(s.subjects).where(and(eq(s.subjects.id, q.subjectId), eq(s.subjects.schoolId, ctx.sid))) : [];
  const message = [`${q.title}${subject ? ` (${subject.name})` : ""}`, `${t("Open from")} ${fmtDay(q.opensOn, ctx.lang)} ${t("to")} ${fmtDay(q.closesOn, ctx.lang)}. ${t("You have")} ${q.minutes} ${t("minutes once you start, and you can take it once.")}`, q.camera ? t("Your camera must be on while you write.") : "", t("Open it here and sign in with your student login:"), `${await siteUrl()}/app/online-exams/${q.id}/take`].filter(Boolean).join("\n");
  const toMark = tries.filter(({ a }) => a.submittedAt && !a.markedAt).length; const photos = tries.reduce((n, x) => n + x.photos, 0);
  const result = (a: (typeof tries)[number]["a"]) => !a.submittedAt ? t("Still writing") : a.markedAt ? `${a.score} / ${a.maxScore}` : <Badge value="pending">{t("To mark")}</Badge>;
  const watch = (a: (typeof tries)[number]["a"], n: number) => { const off = a.events.some((e) => e.kind === "no-camera" || e.kind === "camera-off"); const bits = [a.awayCount ? `${t("Left")} ${a.awayCount}× (${minutesAway(a.awaySeconds)})` : "", off ? t("Camera off") : "", q.camera ? `${n} ${t("photos")}` : ""].filter(Boolean); return a.awayCount || off ? <Badge value="pending">{bits.join(" · ")}</Badge> : bits.join(" · "); };
  return <><Head title={q.title} back={`/app/online-exams/${q.id}`} backLabel={t("Online exam")} />{!q.published && <p className="note warn">{t("Students can't see this exam yet. Edit it and tick “Visible to students” when it is ready.")}</p>}
    {q.camera && <p className="note">{t("The camera is on for this exam. Photos are deleted after")} {PHOTO_DAYS} {t("days")}.</p>}
    <section className="card stack" id="share"><h2>{t("Share with students")}</h2>{!q.published && <p className="note warn">{t("Tick “Visible to students” first, or the link won't open the exam for them.")}</p>}<p className="muted small">{t("Students who aren't signed in on their phone sign in first, then the exam opens.")}</p><ShareBox text={message} label={t("Message for students")} words={{ whatsapp: t("Send on WhatsApp"), share: t("Share"), copy: t("Copy"), copied: t("Copied."), failed: t("Couldn't copy. Select the message and copy it.") }} /></section>
    <section className="card flush"><h2>{t("Results")}{toMark > 0 && <> · <span className="muted">{toMark} {t("to mark")}</span></>}</h2><Table head={[t("Student"), t("Handed in"), { num: t("Score") }, t("While writing")]} empty={t("Nobody has taken this exam yet.")} rows={tries.map(({ a, st, photos: n }) => [<Link key="n" href={`/app/online-exams/${q.id}/attempts/${a.id}`}>{st.firstName} {st.lastName}</Link>, a.submittedAt ? fmtMoment(a.submittedAt, ctx.tz, ctx.lang) : t("Still writing"), result(a), watch(a, n)])} /></section>
    {photos > 0 && <section className="card"><ActionForm action={removeExamPhotos} confirm={t("Delete all the photos of this exam? This can't be undone.")}><input type="hidden" name="quiz" value={q.id} /><p className="muted">{photos} {t("photos are kept for this exam.")}</p><div><Submit className="btn">{t("Delete the photos now")}</Submit></div></ActionForm></section>}
    <section className="card flush"><h2>{t("Questions")} ({qs.length})</h2>{qs.length ? <div className="feed">{qs.map((x, i) => <div key={x.id}><p className="pre"><b>{i + 1}. {x.prompt}</b> <span className="muted small">({x.points}{x.kind === "written" ? ` · ${t("Written answer")}` : ""})</span></p>
      {x.kind === "written" ? x.guide && <p className="small muted pre">{t("Marking guide")}: {x.guide}</p> : <ul>{x.options.map((o, k) => <li key={k}>{k === x.answer ? <b>✓ {o}</b> : <span className="muted">{o}</span>}</li>)}</ul>}
      {!tries.length && <ActionForm action={removeQuestion} confirm={t("Remove this question?")}><input type="hidden" name="quiz" value={q.id} /><input type="hidden" name="id" value={x.id} /><div><Submit className="link">{t("Remove")}</Submit></div></ActionForm>}</div>)}</div> : <Empty>{t("No questions yet. Add the first one below.")}</Empty>}</section>
    {!tries.length && <>
      <section className="card"><h2>{t("Add a multiple-choice question")}</h2><ActionForm action={addQuestion} resetOnOk><input type="hidden" name="quiz" value={q.id} /><input type="hidden" name="kind" value="choice" /><Area label={t("Question")} name="prompt" required /><fieldset style={{ border: 0, padding: 0, margin: 0 }} className="stack-s"><legend className="label">{t("Answers. Select the right one.")}</legend>{[0, 1, 2, 3].map((i) => <div className="row" key={i} style={{ flexWrap: "nowrap" }}><input type="radio" name="answer" value={i} required aria-label={`${t("Right answer")}: ${i + 1}`} /><input name={`o${i}`} aria-label={`${t("Answer")} ${i + 1}`} placeholder={`${t("Answer")} ${i + 1}`} required={i < 2} /></div>)}</fieldset><div style={{ maxWidth: 140 }}><Input label={t("Points")} name="points" type="number" min={1} max={100} defaultValue={1} required /></div><div><Submit>{t("Add question")}</Submit></div></ActionForm></section>
      <section className="card"><h2>{t("Add a written question")}</h2><p className="muted">{t("Students type their answer, and you mark it after they hand in.")}</p><ActionForm action={addQuestion} resetOnOk><input type="hidden" name="quiz" value={q.id} /><input type="hidden" name="kind" value="written" /><Area label={t("Question")} name="prompt" required /><Area label={t("Marking guide")} name="guide" hint={t("What a good answer says. Only teachers see it.")} /><div style={{ maxWidth: 140 }}><Input label={t("Points")} name="points" type="number" min={1} max={100} defaultValue={5} required /></div><div><Submit>{t("Add question")}</Submit></div></ActionForm></section>
    </>}</>;
}
