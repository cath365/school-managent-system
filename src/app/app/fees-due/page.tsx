import Link from "next/link";
import { and, desc, eq, sql } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm, PrintButton } from "@/components/client";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { refOptions } from "@/lib/engine";
import { fmtMoney, isUuid } from "@/lib/format";
import { guard } from "@/lib/nav";
export const metadata = { title: "Unpaid fees" };
export default async function Due({ searchParams }: { searchParams: Promise<{ class?: string }> }) {
  const ctx = await requireSchool(guard("fees-due")); const { t } = ctx; const cls = (await searchParams).class; const money = (n: number) => fmtMoney(n, ctx.school.currency); const i = s.invoices; const due = sql<number>`sum(${i.total} - ${i.paid})::float8`;
  const [rows, classes] = await Promise.all([
    ctx.db.select({ f: s.students.firstName, l: s.students.lastName, no: s.students.admissionNo, c: s.classes.name, parent: s.parents.name, phone: s.parents.phone, due, late: sql<number>`coalesce(sum(${i.total} - ${i.paid}) filter (where ${i.dueOn} < ${ctx.today}), 0)::float8` })
      .from(i).innerJoin(s.students, eq(s.students.id, i.studentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).leftJoin(s.parents, eq(s.parents.id, s.students.parentId))
      .where(and(eq(i.schoolId, ctx.sid), eq(i.cancelled, false), sql`${i.paid} < ${i.total}`, isUuid(cls) ? eq(s.students.classId, cls) : undefined)).groupBy(s.students.id, s.classes.name, s.parents.name, s.parents.phone).orderBy(desc(due)),
    refOptions(ctx, "classes")]);
  return <><Head title={t("Unpaid fees")}>{["admin", "accountant"].includes(ctx.role) && <Link className="btn" href="/app/sms?to=owing">{t("Remind by SMS")}</Link>}<PrintButton>{t("Print")}</PrintButton></Head><AutoForm><div><label htmlFor="class">{t("Class")}</label><select id="class" name="class" defaultValue={cls}><option value="">{t("All")}</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div></AutoForm>
    <section className="card flush"><Table head={[t("Student"), t("Class"), t("Parent"), t("Phone"), { num: t("Overdue") }, { num: t("Balance") }]} empty={t("Nobody owes fees.")} rows={rows.map((r) => [<Link key="a" href={`/app/invoices?status=open&q=${encodeURIComponent(r.no)}`}><b>{r.f} {r.l}</b></Link>, r.c, r.parent, r.phone && <a key="p" href={`tel:${r.phone}`}>{r.phone}</a>, r.late ? money(r.late) : "", <b key="d">{money(r.due)}</b>])} foot={[t("Total"), "", "", "", money(rows.reduce((n, r) => n + r.late, 0)), money(rows.reduce((n, r) => n + r.due, 0))]} /></section></>;
}
