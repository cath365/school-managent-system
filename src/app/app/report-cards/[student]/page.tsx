import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { s } from "@/db";
import { saveComment } from "@/app/actions/academics";
import { ActionForm, AutoForm, PrintButton, Submit } from "@/components/client";
import { ReportCard } from "@/components/report-card";
import { Area, Empty, Head, Table } from "@/components/ui";
import { requireSchool, teacherClassIds } from "@/lib/core";
import { isUuid } from "@/lib/format";
import { guard } from "@/lib/nav";
import { StampAt } from "@/components/date-stamp";
import { stampDay } from "@/lib/stamp";
import { reportStyle } from "@/lib/papers";
import { classInTerm, paperSchool, reportCards, reportWords, schoolStamp, termList } from "@/lib/report";
export const metadata = { title: "Report card" };
export default async function Card({ params, searchParams }: { params: Promise<{ student: string }>; searchParams: Promise<{ term?: string }> }) {
  const ctx = await requireSchool(guard("report-cards")); const { t, db, sid } = ctx; const id = (await params).student; if (!isUuid(id)) notFound();
  const [st] = await db.select().from(s.students).where(and(eq(s.students.id, id), eq(s.students.schoolId, sid))); if (!st || (!ctx.isStaff && !ctx.children.some((c) => c.id === id))) notFound();
  const mine = await teacherClassIds(ctx); if (mine && !mine.includes(st.classId ?? "")) notFound();
  const terms = await termList(ctx); const want = (await searchParams).term; const term = terms.find((x) => x.id === want) ?? terms.find((x) => x.isCurrent) ?? terms[0]; if (!term) return <section className="card"><Empty>{t("Add a term first.")}</Empty></section>;
  const [{ d }] = await reportCards(ctx, term, terms, await classInTerm(ctx, st, term.id), [st]); const w = reportWords(ctx); const { parts } = reportStyle(ctx.school.reportStyle); const stamp = (await schoolStamp(ctx)).use;
  return <><Head title={t("Report card")} back={`/app/report-cards?term=${term.id}${st.classId && ctx.isStaff ? `&class=${st.classId}` : ""}`} backLabel={t("Report cards")}>{ctx.role === "admin" && <Link className="btn" href="/app/report-design">{t("Change the design")}</Link>}<PrintButton>{t("Print")}</PrintButton></Head>
    <div className="no-print"><AutoForm><div><label htmlFor="term">{t("Term")}</label><select id="term" name="term" defaultValue={term.id}>{terms.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.year}</option>)}</select></div></AutoForm></div>
    <section className="card stack on-phone"><h2>{d.student.name}, {d.student.cls}</h2>{d.rows.length ? <Table head={[w.subject, { num: w.result }, w.grade]} rows={d.rows.map((r) => [r.subject, `${Math.round(r.pct)}%`, `${r.grade} ${r.remark}`.trim()])} /> : <Empty>{w.none}</Empty>}
      <dl className="facts">{d.overall && <div><dt>{w.average}</dt><dd>{d.overall.average.toFixed(1)}% {d.overall.grade}</dd></div>}{d.overall && parts.place && <div><dt>{w.place}</dt><dd>{d.overall.place} / {d.overall.of}</dd></div>}{d.days && parts.attendance && <div><dt>{w.attendance}</dt><dd>{d.days.here} / {d.days.all} {w.days}</dd></div>}{d.teacher && <div className="wide"><dt>{w.teacher}</dt><dd>{d.teacher}</dd></div>}{d.head && <div className="wide"><dt>{w.head}</dt><dd>{d.head}</dd></div>}</dl><p className="small muted">{t("The full page is below, and is what prints.")}</p></section>
    <ReportCard look={ctx.school.reportStyle} school={paperSchool(ctx)} d={d} w={w} stamp={stamp.reports ? <StampAt s={stamp} day={stampDay(ctx.today, ctx.lang)} at={stamp.place.reports} /> : null} />
    {ctx.isStaff && <section className="card no-print"><h2>{t("Comments")}</h2><ActionForm key={term.id} action={saveComment}><input type="hidden" name="student" value={id} /><input type="hidden" name="term" value={term.id} /><Area label={t("Class teacher's comment")} name="teacherComment" defaultValue={d.teacher} />{ctx.role === "admin" && <Area label={t("Head of school's comment")} name="headComment" defaultValue={d.head} />}<div><Submit>{t("Save comments")}</Submit></div></ActionForm></section>}</>;
}
