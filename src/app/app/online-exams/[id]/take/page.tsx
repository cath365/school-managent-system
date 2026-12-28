import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { examEvent, examPhoto, startQuiz, submitQuiz } from "@/app/actions/online-exams";
import { ActionForm, Countdown, Submit } from "@/components/client";
import { CameraCheck, ExamWatch } from "@/components/exam-watch";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow } from "@/lib/engine";
import { RESOURCES } from "@/lib/resources";
import { fmtDay } from "@/lib/format";
import { photoEvery } from "@/lib/exam-rules";
export default async function Take({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ late?: string }> }) {
  const ctx = await requireSchool({ roles: ["student"], module: "learning" }); const { t } = ctx; const q = await getRow(ctx, RESOURCES["online-exams"], (await params).id); const me = ctx.children[0]; if (!q || !me) notFound();
  const [a] = await ctx.db.select().from(s.quizAttempts).where(and(eq(s.quizAttempts.quizId, q.id), eq(s.quizAttempts.studentId, me.id))); const open = ctx.today >= q.opensOn && ctx.today <= q.closesOn; const head = <Head title={q.title} back="/app/online-exams" backLabel={t("Online exams")} />;
  if (a?.submittedAt) return <>{head}<section className="card stack"><h2>{t("Handed in")}</h2>
    {a.markedAt ? <p style={{ fontSize: "2rem", fontWeight: 700 }}>{a.score} / {a.maxScore}</p> : <><p className="note warn">{t("Your teacher will mark your written answers. The result shows here when they are marked.")}</p><p>{t("Multiple choice so far")}: <b>{a.choiceScore ?? a.score} / {a.maxScore}</b></p></>}
    {(await searchParams).late && <p className="note bad">{t("The time had run out, so these answers were not counted.")}</p>}</section></>;
  if (!a) return <>{head}<section className="card stack"><p>{t("You have")} <b>{q.minutes} {t("minutes")}</b> {t("once you start. The timer keeps running if you close the page, and you can take the exam once.")}</p>
    <p className="muted">{t("Your teacher sees if you leave the exam page, for example to open another app, and for how long.")}</p>
    {q.camera && <div className="note warn stack-s"><p><b>{t("This exam uses your camera.")}</b> {t("When you start, allow SchoolDesk to use the camera and keep your face in view. A photo is taken every minute or two, and your teacher sees the photos. The questions stay hidden while the camera is off.")}</p><CameraCheck label={t("Check my camera")} works={t("The camera works. You are ready.")} fails={t("The camera didn't start. Allow the camera for this site in your browser settings, or use another phone or computer.")} /></div>}
    {open ? <ActionForm action={startQuiz}><input type="hidden" name="quiz" value={q.id} /><div><Submit className="btn primary big">{t("Start the exam")}</Submit></div></ActionForm> : <p className="note warn">{t("This exam is open from")} {fmtDay(q.opensOn, ctx.lang)} {t("to")} {fmtDay(q.closesOn, ctx.lang)}.</p>}</section></>;
  // The right answers and the marking guide stay on the server
  const qs = await ctx.db.select({ id: s.questions.id, kind: s.questions.kind, prompt: s.questions.prompt, options: s.questions.options, points: s.questions.points }).from(s.questions).where(eq(s.questions.quizId, q.id)).orderBy(asc(s.questions.createdAt));
  const words = { cameraNeeded: t("Allow the camera to see the questions."), cameraBlocked: t("The camera is blocked. Allow the camera for this site in your browser settings, then press Try again. The timer is still running."), cameraOff: t("The camera went off. Turn it back on to carry on. The timer is still running."), tryAgain: t("Try again"), cameraOn: t("Camera on"), noCameraHere: t("This browser can't use a camera. Open the exam on a phone or computer with a camera.") };
  return <>{head}<ExamWatch quiz={q.id} draftKey={a.id} camera={q.camera} every={photoEvery(q.minutes)} words={words} photo={examPhoto} event={examEvent}>
    <ActionForm action={submitQuiz}><input type="hidden" name="quiz" value={q.id} /><Countdown until={a.startedAt.getTime() + q.minutes * 60_000} label={t("Time left")} />
      {qs.map((x, i) => <fieldset key={x.id} className="card" style={{ margin: 0 }}><legend className="sr">{i + 1}</legend><p className="pre" style={{ fontWeight: 600 }}>{i + 1}. {x.prompt} <span className="muted small">({x.points})</span></p>
        {x.kind === "written" ? <textarea name={`w_${x.id}`} rows={6} maxLength={10000} aria-label={`${t("Your answer")} ${i + 1}`} placeholder={t("Write your answer here")} style={{ width: "100%" }} /> : x.options.map((o, k) => <label className="check" key={k}><input type="radio" name={`q_${x.id}`} value={k} /> {o}</label>)}</fieldset>)}
      <div><Submit className="btn primary big">{t("Hand in my answers")}</Submit></div></ActionForm></ExamWatch></>;
}
