import Link from "next/link";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { s } from "@/db";
import { PrintButton } from "@/components/client";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { addDays, fmtMoney } from "@/lib/format";
import { guard } from "@/lib/nav";
export const metadata = { title: "Reports" };
export default async function Reports() {
  const ctx = await requireSchool(guard("reports")); const { t, db, sid } = ctx; const from = addDays(ctx.today, -30); const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const [classes, pupils, att, fees] = await Promise.all([db.select().from(s.classes).where(eq(s.classes.schoolId, sid)).orderBy(asc(s.classes.level), asc(s.classes.name)),
    db.select({ c: s.students.classId, girls: sql<number>`count(*) filter (where ${s.students.gender} = 'female')::int`, boys: sql<number>`count(*) filter (where ${s.students.gender} = 'male')::int`, all: sql<number>`count(*)::int` }).from(s.students).where(and(eq(s.students.schoolId, sid), eq(s.students.status, "active"))).groupBy(s.students.classId),
    db.select({ c: s.attendance.classId, p: sql<number>`(100.0 * count(*) filter (where ${s.attendance.status} in ('present','late')) / count(*))::float8` }).from(s.attendance).where(and(eq(s.attendance.schoolId, sid), gte(s.attendance.day, from))).groupBy(s.attendance.classId),
    db.select({ c: s.students.classId, total: sql<number>`sum(${s.invoices.total})::float8`, paid: sql<number>`sum(${s.invoices.paid})::float8` }).from(s.invoices).innerJoin(s.students, eq(s.students.id, s.invoices.studentId)).where(and(eq(s.invoices.schoolId, sid), eq(s.invoices.cancelled, false))).groupBy(s.students.classId)]);
  const p = new Map(pupils.map((x) => [x.c, x])), a = new Map(att.map((x) => [x.c, x.p])), f = new Map(fees.map((x) => [x.c, x])); const sum = (k: "girls" | "boys" | "all") => pupils.reduce((n, x) => n + x[k], 0);
  const links = ([["attendance", "Attendance report", "attendance-report"], ["exams", "Result sheet", "results"], ["exams", "Report cards", "report-cards"], ["finance", "Unpaid fees", "fees-due"], ["finance", "Payments received", "payments"], ["finance", "Income and expenses", "accounts"]] as const).filter(([m]) => ctx.has(m));
  return <><Head title={t("Reports")}><PrintButton>{t("Print")}</PrintButton></Head><div className="row no-print">{links.map(([, l, h]) => <Link key={h} className="btn" href={`/app/${h}`}>{t(l)}</Link>)}</div>
    <section className="card flush"><h2>{t("Students by class")}</h2><Table head={[t("Class"), { num: t("Girls") }, { num: t("Boys") }, { num: t("Total") }, ...(ctx.has("attendance") ? [{ num: t("Attendance, 30 days") }] : [])]} empty={t("Add a class first.")} rows={classes.map((c) => [c.name, p.get(c.id)?.girls ?? 0, p.get(c.id)?.boys ?? 0, p.get(c.id)?.all ?? 0, ...(ctx.has("attendance") ? [a.has(c.id) ? `${Math.round(a.get(c.id)!)}%` : ""] : [])])} foot={[t("Total"), sum("girls"), sum("boys"), sum("all"), ...(ctx.has("attendance") ? [""] : [])]} /></section>
    {ctx.has("finance") && <section className="card flush"><h2>{t("Fees by class")}</h2><Table head={[t("Class"), { num: t("Billed") }, { num: t("Paid") }, { num: t("Still to pay") }]} rows={classes.map((c) => { const x = f.get(c.id); return [c.name, money(x?.total ?? 0), money(x?.paid ?? 0), money((x?.total ?? 0) - (x?.paid ?? 0))]; })} empty={t("Add a class first.")} foot={[t("Total"), money(fees.reduce((n, x) => n + x.total, 0)), money(fees.reduce((n, x) => n + x.paid, 0)), money(fees.reduce((n, x) => n + x.total - x.paid, 0))]} /></section>}</>;
}
