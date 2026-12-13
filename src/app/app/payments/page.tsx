import Link from "next/link";
import { and, between, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm } from "@/components/client";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney, isDay } from "@/lib/format";
import { guard } from "@/lib/nav";
import { METHODS } from "@/lib/resources";
export const metadata = { title: "Payments received" };
export default async function Payments({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("payments")); const { t } = ctx; const q = await searchParams; const from = isDay(q.from) ? q.from : `${ctx.today.slice(0, 7)}-01`; const to = isDay(q.to) ? q.to : ctx.today; const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const rows = await ctx.db.select({ p: s.payments, st: s.students }).from(s.payments).innerJoin(s.students, eq(s.students.id, s.payments.studentId)).where(and(eq(s.payments.schoolId, ctx.sid), eq(s.payments.voided, false), between(s.payments.paidOn, from, to), q.method && q.method in METHODS ? eq(s.payments.method, q.method) : undefined)).orderBy(desc(s.payments.paidOn), desc(s.payments.number));
  return <><Head title={t("Payments received")} /><AutoForm><div><label htmlFor="from">{t("From")}</label><input id="from" type="date" name="from" defaultValue={from} /></div><div><label htmlFor="to">{t("To")}</label><input id="to" type="date" name="to" defaultValue={to} /></div><div><label htmlFor="method">{t("Paid by")}</label><select id="method" name="method" defaultValue={q.method}><option value="">{t("All")}</option>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div></AutoForm>
    <section className="card flush"><Table head={[t("Receipt"), t("Date"), t("Student"), t("Paid by"), t("Reference"), { num: t("Amount") }]} empty={t("No payments in these dates.")} rows={rows.map(({ p, st }) => [<Link key="a" href={`/app/receipts/${p.id}`}><b>{p.number}</b></Link>, fmtDay(p.paidOn, ctx.lang), `${st.firstName} ${st.lastName}`, t(METHODS[p.method]), p.reference, money(p.amount)])} foot={[t("Total"), "", "", "", "", money(rows.reduce((n, r) => n + r.p.amount, 0))]} /></section></>;
}
