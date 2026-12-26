import Link from "next/link";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm, PrintButton } from "@/components/client";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { refOptions } from "@/lib/engine";
import { fmtMoney, isUuid } from "@/lib/format";
import { guard } from "@/lib/nav";
import { behind, planState } from "@/lib/discounts";
import { partsOf } from "@/lib/plans";
export const metadata = { title: "Unpaid fees" };
export default async function Due({ searchParams }: { searchParams: Promise<{ class?: string }> }) {
  const ctx = await requireSchool(guard("fees-due")); const { t } = ctx; const cls = (await searchParams).class; const money = (n: number) => fmtMoney(n, ctx.school.currency); const i = s.invoices; const due = sql<number>`sum(${i.total} - ${i.paid})::float8`;
  const [rows, classes] = await Promise.all([
    ctx.db.select({ id: s.students.id, f: s.students.firstName, l: s.students.lastName, no: s.students.admissionNo, c: s.classes.name, parent: s.parents.name, phone: s.parents.phone, due, late: sql<number>`coalesce(sum(${i.total} - ${i.paid}) filter (where ${i.dueOn} < ${ctx.today} and not exists (select 1 from payment_plans pp where pp.invoice_id = ${i.id})), 0)::float8` })
      .from(i).innerJoin(s.students, eq(s.students.id, i.studentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).leftJoin(s.parents, eq(s.parents.id, s.students.parentId))
      .where(and(eq(i.schoolId, ctx.sid), eq(i.cancelled, false), sql`${i.paid} < ${i.total}`, isUuid(cls) ? eq(s.students.classId, cls) : undefined)).groupBy(s.students.id, s.classes.name, s.parents.name, s.parents.phone).orderBy(desc(due)),
    refOptions(ctx, "classes")]);
  // An invoice paid in parts is late only by the parts missed
  const plans = await ctx.db.select({ plan: s.paymentPlans, inv: s.invoices }).from(s.paymentPlans).innerJoin(i, eq(i.id, s.paymentPlans.invoiceId)).where(and(eq(s.paymentPlans.schoolId, ctx.sid), eq(i.cancelled, false), sql`${i.paid} < ${i.total}`));
  if (plans.length) {
    const parts = await ctx.db.select().from(s.planParts).where(and(eq(s.planParts.schoolId, ctx.sid), inArray(s.planParts.planId, plans.map((p) => p.plan.id)))).orderBy(asc(s.planParts.n));
    for (const p of plans) { const r = rows.find((x) => x.id === p.inv.studentId); if (r) r.late += behind(planState(partsOf(parts.filter((x) => x.planId === p.plan.id)), p.inv.paid - p.plan.paidBefore, ctx.today), ctx.today); }
  }
  return <><Head title={t("Unpaid fees")}>{["admin", "accountant"].includes(ctx.role) && <Link className="btn" href="/app/sms?to=owing">{t("Remind by SMS")}</Link>}<PrintButton>{t("Print")}</PrintButton></Head><AutoForm><div><label htmlFor="class">{t("Class")}</label><select id="class" name="class" defaultValue={cls}><option value="">{t("All")}</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div></AutoForm>
    <section className="card flush"><Table head={[t("Student"), t("Class"), t("Parent"), t("Phone"), { num: t("Overdue") }, { num: t("Balance") }]} empty={t("Nobody owes fees.")} rows={rows.map((r) => [<Link key="a" href={`/app/invoices?status=open&q=${encodeURIComponent(r.no)}`}><b>{r.f} {r.l}</b></Link>, r.c, r.parent, r.phone && <a key="p" href={`tel:${r.phone}`}>{r.phone}</a>, r.late ? money(r.late) : "", <b key="d">{money(r.due)}</b>])} foot={[t("Total"), "", "", "", money(rows.reduce((n, r) => n + r.late, 0)), money(rows.reduce((n, r) => n + r.due, 0))]} /></section></>;
}
