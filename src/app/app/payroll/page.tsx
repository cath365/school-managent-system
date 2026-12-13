import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { payPayslips, runPayroll } from "@/app/actions/finance";
import { ActionForm, AutoForm, CheckAll, Submit } from "@/components/client";
import { Badge, Empty, Head, Input, Select } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney, fmtMonth } from "@/lib/format";
import { guard } from "@/lib/nav";
import { METHODS } from "@/lib/resources";
export const metadata = { title: "Payroll" };
export default async function Payroll({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const ctx = await requireSchool(guard("payroll")); const { t } = ctx; const m = (await searchParams).month; const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? "") ? m! : ctx.today.slice(0, 7); const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const rows = await ctx.db.select({ p: s.payslips, st: s.staff }).from(s.payslips).innerJoin(s.staff, eq(s.staff.id, s.payslips.staffId)).where(and(eq(s.payslips.schoolId, ctx.sid), eq(s.payslips.month, month))).orderBy(asc(s.staff.firstName));
  const open = rows.some((r) => !r.p.paidOn); const cols = [["basic", "Basic salary"], ["allowances", "Allowances"], ["deductions", "Deductions"], ["loanRepayment", "Loan repayment"], ["net", "To pay"]] as const;
  return <><Head title={t("Payroll")} /><div className="row" style={{ alignItems: "end" }}><AutoForm><div><label htmlFor="month">{t("Month")}</label><input id="month" type="month" name="month" defaultValue={month} /></div></AutoForm><ActionForm action={runPayroll} className="stack-s"><input type="hidden" name="month" value={month} /><div><Submit className={rows.length ? "btn" : "btn primary"}>{t(rows.length ? "Work out unpaid payslips again" : "Prepare payslips")}</Submit></div></ActionForm></div>
    <section className="card flush"><h2>{fmtMonth(month, ctx.lang)}</h2>{rows.length ? <ActionForm action={payPayslips} className="" confirm={t("Mark the ticked payslips as paid?")}>
      <div className="scroll"><table><thead><tr><th style={{ width: 1 }}>{open && <CheckAll label={t("Tick everyone")} />}</th><th>{t("Staff member")}</th>{cols.map(([k, l]) => <th key={k} className="num">{t(l)}</th>)}<th>{t("Status")}</th></tr></thead>
        <tbody>{rows.map(({ p, st }) => <tr key={p.id}><td>{!p.paidOn && <input type="checkbox" name="pick" value={p.id} aria-label={`${st.firstName} ${st.lastName}`} />}</td><td><Link href={`/app/payslips/${p.id}`}><b>{st.firstName} {st.lastName}</b></Link></td>{cols.map(([k]) => <td key={k} className="num">{money(p[k])}</td>)}<td>{p.paidOn ? <Badge value="paid">{t("Paid")} {fmtDay(p.paidOn, ctx.lang)}</Badge> : <Badge value="pending">{t("Not paid")}</Badge>}</td></tr>)}</tbody>
        <tfoot><tr><td /><td>{t("Total")}</td>{cols.map(([k]) => <td key={k} className="num">{money(rows.reduce((n, r) => n + r.p[k], 0))}</td>)}<td /></tr></tfoot></table></div>
      {open && <div className="card-head row" style={{ border: 0, borderTop: "1px solid var(--line)", alignItems: "end" }}><Select label={t("Paid by")} name="method" options={Object.fromEntries(Object.entries(METHODS).map(([k, v]) => [k, t(v)]))} defaultValue="bank" /><Input label={t("Date")} name="paidOn" type="date" defaultValue={ctx.today} required /><Submit>{t("Mark as paid")}</Submit></div>}</ActionForm> : <Empty>{t("No payslips for this month yet. Salaries come from each staff record.")}</Empty>}</section></>;
}
