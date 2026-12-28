import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { markWritten } from "@/app/actions/online-exams";
import { ActionForm, Submit } from "@/components/client";
import { Badge, Empty, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow } from "@/lib/engine";
import { RESOURCES } from "@/lib/resources";
import { fmtMoment, isUuid } from "@/lib/format";
import { minutesAway } from "@/lib/exam-rules";
import { AiMarks } from "@/components/ai-tools";
import { aiConnected } from "@/lib/ai";
export default async function Attempt({ params }: { params: Promise<{ id: string; attempt: string }> }) {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const { t } = ctx; const p = await params;
  const q = await getRow(ctx, RESOURCES["online-exams"], p.id); if (!q || !isUuid(p.attempt)) notFound();
  const [row] = await ctx.db.select({ a: s.quizAttempts, st: s.students }).from(s.quizAttempts).innerJoin(s.students, eq(s.students.id, s.quizAttempts.studentId)).where(and(eq(s.quizAttempts.id, p.attempt), eq(s.quizAttempts.quizId, q.id), eq(s.quizAttempts.schoolId, ctx.sid))); if (!row) notFound();
  const { a, st } = row;
  const [qs, photos] = await Promise.all([
    ctx.db.select().from(s.questions).where(eq(s.questions.quizId, q.id)).orderBy(asc(s.questions.createdAt)),
    ctx.db.select().from(s.examPhotos).where(and(eq(s.examPhotos.attemptId, a.id), eq(s.examPhotos.schoolId, ctx.sid))).orderBy(asc(s.examPhotos.takenAt)),
  ]);
  const when = (d: Date | string) => fmtMoment(new Date(d), ctx.tz, ctx.lang);
  const opened = a.events.filter((e) => e.kind === "opened").length; const written = qs.filter((x) => x.kind === "written");
  const said: Record<string, string> = { away: t("Left the exam page"), "camera-off": t("The camera went off"), "no-camera": t("The camera was blocked or missing"), opened: t("Opened the exam") };
  const events = a.events.filter((e, i) => e.kind !== "opened" || i > a.events.findIndex((x) => x.kind === "opened")); // the first opening is just the start
  return <><Head title={`${st.firstName} ${st.lastName}`} back={`/app/online-exams/${q.id}/questions`} backLabel={q.title} />
    <section className="card stack"><div className="row between"><h2>{q.title}</h2>{a.submittedAt ? a.markedAt ? <Badge value="good">{a.score} / {a.maxScore}</Badge> : <Badge value="pending">{t("To mark")}</Badge> : <Badge value="mute">{t("Still writing")}</Badge>}</div>
      <p className="small muted">{t("Started")}: {when(a.startedAt)}{a.submittedAt && <> · {t("Handed in")}: {when(a.submittedAt)}</>}</p>
      <p>{a.awayCount ? <b>{t("Left the exam page")} {a.awayCount}× · {minutesAway(a.awaySeconds)} {t("in all")}</b> : t("Stayed on the exam page the whole time.")}{opened > 1 && <> · {t("Opened the exam")} {opened}×</>}</p>
      {events.length > 0 && <details><summary>{t("What happened while writing")} ({events.length})</summary><ul className="small">{events.map((e, i) => <li key={i}>{when(e.at)}: {said[e.kind]}{e.seconds ? ` (${minutesAway(e.seconds)})` : ""}</li>)}</ul></details>}</section>
    {q.camera && <section className="card stack"><h2>{t("Camera photos")} ({photos.length})</h2>{photos.length ? <div className="exam-photos">{photos.map((x) => <figure key={x.id}><a href={`/files/${x.fileId}`} target="_blank" rel="noreferrer"><img src={`/files/${x.fileId}`} alt={`${st.firstName} ${when(x.takenAt)}`} loading="lazy" width={320} height={240} /></a><figcaption className="muted">{when(x.takenAt)}{x.reason === "back" && <> · <b>{t("after coming back")}</b></>}</figcaption></figure>)}</div> : <Empty>{t("No photos. The camera may have been blocked, or the photos were deleted.")}</Empty>}</section>}
    {a.submittedAt && written.length > 0 && ctx.has("ai") && aiConnected() && <section className="card"><AiMarks attemptId={a.id} w={{ suggest: t("Suggest marks with AI"), marking: t("Marking…"), done: t("Marks suggested from the marking guide. Check each one, change any, then save the marks.") }} /></section>}
    <ActionForm action={markWritten}><input type="hidden" name="attempt" value={a.id} />
      {qs.map((x, i) => { const mine = a.answers[x.id]; return <section key={x.id} className="card stack-s"><p className="pre"><b>{i + 1}. {x.prompt}</b> <span className="muted small">({x.points})</span></p>
        {x.kind === "written" ? <>{a.written[x.id] ? <p className="pre note">{a.written[x.id]}</p> : <p className="muted">{t("No answer")}</p>}{x.guide && <p className="small muted pre">{t("Marking guide")}: {x.guide}</p>}
          {a.submittedAt && <div style={{ maxWidth: 160 }}><label className="label" htmlFor={`m_${x.id}`}>{t("Mark")} (/{x.points})</label><input id={`m_${x.id}`} name={`m_${x.id}`} type="number" min={0} max={x.points} step={1} defaultValue={a.marks[x.id] ?? ""} /></div>}{a.submittedAt && <p className="ai-why" id={`why_${x.id}`} />}</>
          : <p>{mine === undefined ? <span className="muted">{t("No answer")}</span> : mine === x.answer ? <b>✓ {x.options[mine]}</b> : <>✗ {x.options[mine]} · <span className="muted">{t("Right answer")}: {x.options[x.answer]}</span></>}</p>}</section>; })}
      {a.submittedAt && written.length > 0 && <div><Submit>{t("Save marks")}</Submit></div>}</ActionForm></>;
}
