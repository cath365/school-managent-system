import Link from "next/link";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { s } from "@/db";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney, fmtMonth } from "@/lib/format";
import { guard } from "@/lib/nav";
export const metadata = { title: "My payslips" };
export default async function Mine() {
  const ctx = await requireSchool(guard("my-payslips")); const { t } = ctx;
  const rows = ctx.staffId ? await ctx.db.select().from(s.payslips).where(and(eq(s.payslips.schoolId, ctx.sid), eq(s.payslips.staffId, ctx.staffId), isNotNull(s.payslips.paidOn))).orderBy(desc(s.payslips.month)) : [];
  const year = ctx.today.slice(0, 4);
  return <><Head title={t("My payslips")}>{ctx.staffId && <Link className="btn" href={`/app/pay-summary/${ctx.staffId}?year=${year}`}>{t("Yearly pay statement")}</Link>}</Head><section className="card flush"><Table head={[t("Month"), t("Paid on"), { num: t("Amount") }]} empty={t("No payslips yet.")} rows={rows.map((p) => [<Link key="a" href={`/app/payslips/${p.id}`}><b>{fmtMonth(p.month, ctx.lang)}</b></Link>, fmtDay(p.paidOn, ctx.lang), fmtMoney(p.net, ctx.school.currency)])} /></section></>;
}
