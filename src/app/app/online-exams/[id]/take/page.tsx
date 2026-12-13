import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { startQuiz, submitQuiz } from "@/app/actions/academics";
import { ActionForm, Countdown, Submit } from "@/components/client";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow } from "@/lib/engine";
import { RESOURCES } from "@/lib/resources";
import { fmtDay } from "@/lib/format";
export default async function Take({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ late?: string }> }) {
  const ctx = await requireSchool({ roles: ["student"], module: "learning" }); const { t } = ctx; const q = await getRow(ctx, RESOURCES["online-exams"], (await params).id); const me = ctx.children[0]; if (!q || !me) notFound();
  const [a] = await ctx.db.select().from(s.quizAttempts).where(and(eq(s.quizAttempts.quizId, q.id), eq(s.quizAttempts.studentId, me.id))); const open = ctx.today >= q.opensOn && ctx.today <= q.closesOn; const head = <Head title={q.title} back="/app/online-exams" backLabel={t("Online exams")} />;
  if (a?.submittedAt) return <>{head}<section className="card stack"><h2>{t("Handed in")}</h2><p style={{ fontSize: "2rem", fontWeight: 700 }}>{a.score} / {a.maxScore}</p>{(await searchParams).late && <p className="note bad">{t("The time had run out, so these answers were not counted.")}</p>}</section></>;
  if (!a) return <>{head}<section className="card stack"><p>{t("You have")} <b>{q.minutes} {t("minutes")}</b> {t("once you start. The timer keeps running if you close the page, and you can take the exam once.")}</p>{open ? <ActionForm action={startQuiz}><input type="hidden" name="quiz" value={q.id} /><div><Submit className="btn primary big">{t("Start the exam")}</Submit></div></ActionForm> : <p className="note warn">{t("This exam is open from")} {fmtDay(q.opensOn, ctx.lang)} {t("to")} {fmtDay(q.closesOn, ctx.lang)}.</p>}</section></>;
  // The right answers stay on the server
  const qs = await ctx.db.select({ id: s.questions.id, prompt: s.questions.prompt, options: s.questions.options, points: s.questions.points }).from(s.questions).where(eq(s.questions.quizId, q.id)).orderBy(asc(s.questions.createdAt));
  return <>{head}<ActionForm action={submitQuiz}><input type="hidden" name="quiz" value={q.id} /><Countdown until={a.startedAt.getTime() + q.minutes * 60_000} label={t("Time left")} />{qs.map((x, i) => <fieldset key={x.id} className="card" style={{ margin: 0 }}><legend className="sr">{i + 1}</legend><p style={{ fontWeight: 600 }}>{i + 1}. {x.prompt} <span className="muted small">({x.points})</span></p>{x.options.map((o, k) => <label className="check" key={k}><input type="radio" name={`q_${x.id}`} value={k} /> {o}</label>)}</fieldset>)}<div><Submit className="btn primary big">{t("Hand in my answers")}</Submit></div></ActionForm></>;
}
