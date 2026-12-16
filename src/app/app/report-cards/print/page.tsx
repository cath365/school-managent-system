import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { PrintButton } from "@/components/client";
import { ReportCard } from "@/components/report-card";
import { Empty, Head } from "@/components/ui";
import { requireSchool, teacherClassIds } from "@/lib/core";
import { StampAt } from "@/components/date-stamp";
import { stampDay } from "@/lib/stamp";
import { isUuid } from "@/lib/format";
import { guard } from "@/lib/nav";
import { classTerm, paperSchool, reportCards, reportWords, schoolStamp, termList } from "@/lib/report";
export const metadata = { title: "Report cards" };
/** The report cards of a whole class, one after the other, for one print job. */
export default async function PrintAll({ searchParams }: { searchParams: Promise<{ term?: string; class?: string }> }) {
  const ctx = await requireSchool(guard("report-cards")); const { t, db, sid } = ctx; const q = await searchParams; if (!ctx.isStaff || !isUuid(q.class)) notFound(); const mine = await teacherClassIds(ctx); if (mine && !mine.includes(q.class)) notFound();
  const terms = await termList(ctx); const term = terms.find((x) => x.id === q.term); const [cls] = await db.select().from(s.classes).where(and(eq(s.classes.id, q.class), eq(s.classes.schoolId, sid))); if (!term || !cls) notFound();
  const ids = [...(await classTerm(ctx, term.id, cls.id)).percents.keys()]; const students = ids.length ? await db.select().from(s.students).where(and(eq(s.students.schoolId, sid), inArray(s.students.id, ids))).orderBy(asc(s.students.firstName), asc(s.students.lastName)) : [];
  const cards = await reportCards(ctx, term, terms, cls.id, students); const school = paperSchool(ctx), w = reportWords(ctx); const st = (await schoolStamp(ctx)).use; const stamp = st.reports ? <StampAt s={st} day={stampDay(ctx.today, ctx.lang)} at={st.place.reports} /> : null;
  return <><Head title={`${t("Report cards")}: ${cls.name}, ${term.name} ${term.year}`} back={`/app/report-cards?term=${term.id}&class=${cls.id}`} backLabel={t("Report cards")}>{ctx.role === "admin" && <Link className="btn" href="/app/report-design">{t("Change the design")}</Link>}{cards.length > 0 && <PrintButton>{t("Print")} ({cards.length})</PrintButton>}</Head>
    {cards.length ? <><p className="hint no-print">{t("For the best result, choose A4 paper and turn on background graphics in the print window.")}</p><div className="sheets">{cards.map((c) => <ReportCard key={c.id} look={ctx.school.reportStyle} school={school} d={c.d} w={w} stamp={stamp} />)}</div></> : <section className="card"><Empty>{t("No marks entered for this term yet.")}</Empty></section>}</>;
}
