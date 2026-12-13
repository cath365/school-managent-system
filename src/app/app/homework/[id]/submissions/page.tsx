import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { gradeHomework, handIn } from "@/app/actions/academics";
import { ActionForm, Submit } from "@/components/client";
import { Area, Badge, Empty, Field, Head, Input } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow } from "@/lib/engine";
import { RESOURCES } from "@/lib/resources";
import { fmtDay, fmtMoment } from "@/lib/format";
export default async function Submissions({ params }: { params: Promise<{ id: string }> }) {
  const res = RESOURCES.homework; const ctx = await requireSchool({ roles: res.read, module: "learning" }); const { t } = ctx; const a = await getRow(ctx, res, (await params).id); if (!a) notFound();
  const subs = await ctx.db.select().from(s.submissions).where(and(eq(s.submissions.schoolId, ctx.sid), eq(s.submissions.assignmentId, a.id))); const by = new Map(subs.map((x) => [x.studentId, x]));
  const students = ctx.isStaff ? await ctx.db.select().from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, a.classId), eq(s.students.status, "active"))).orderBy(asc(s.students.firstName)) : ctx.children.filter((c) => c.classId === a.classId);
  const isLate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: ctx.tz }).format(d) > a.dueOn;
  return <><Head title={a.title} back={`/app/homework/${a.id}`} backLabel={t("Homework")} /><section className="card stack"><p>{t("Due on")} <b>{fmtDay(a.dueOn, ctx.lang)}</b>. {t("Marks out of")} {a.maxMarks}. {ctx.isStaff && `${t("Handed in")}: ${subs.length} / ${students.length}`}</p>{a.instructions && <p className="pre">{a.instructions}</p>}{a.fileId && <p><a href={`/files/${a.fileId}`} target="_blank" rel="noreferrer">{t("Open file")}</a></p>}</section>
    {!students.length && <section className="card"><Empty>{t("No active students in this class yet.")}</Empty></section>}
    {students.map((x) => { const sub = by.get(x.id); return <section className="card stack" key={x.id}><div className="row between"><h2>{x.firstName} {x.lastName}</h2><Badge value={sub ? (sub.marks != null ? "good" : "pending") : "mute"}>{sub ? sub.marks != null ? `${sub.marks} / ${a.maxMarks}` : t("Handed in") : t("Not handed in")}</Badge></div>
      {sub && <><p className="small muted">{fmtMoment(sub.submittedAt, ctx.tz, ctx.lang)}{isLate(sub.submittedAt) && ` · ${t("After the due date")}`}</p>{sub.body && <p className="pre">{sub.body}</p>}{sub.fileId && (ctx.isStaff || ctx.role === "student") && <p><a href={`/files/${sub.fileId}`} target="_blank" rel="noreferrer">{t("Open file")}</a></p>}{!ctx.isStaff && sub.feedback && <p className="note">{sub.feedback}</p>}</>}
      {ctx.isStaff && sub && <ActionForm action={gradeHomework}><input type="hidden" name="id" value={sub.id} /><div className="fields"><Input label={`${t("Marks")} (/${a.maxMarks})`} name="marks" type="number" min={0} max={a.maxMarks} step="0.5" defaultValue={sub.marks ?? ""} /><Input label={t("Feedback")} name="feedback" defaultValue={sub.feedback ?? ""} /></div><div><Submit>{t("Save")}</Submit></div></ActionForm>}
      {ctx.role === "student" && sub?.marks == null && <ActionForm action={handIn}><input type="hidden" name="id" value={a.id} /><Area label={t("Your answer")} name="body" defaultValue={sub?.body ?? ""} /><Field label={t("File")} hint={t("Up to 4 MB")} id="file"><input type="file" id="file" name="file" /></Field><div><Submit>{t(sub ? "Hand in again" : "Hand in")}</Submit></div></ActionForm>}</section>; })}</>;
}
