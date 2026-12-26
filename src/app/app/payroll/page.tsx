import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { payPayslips, runPayroll, savePayrollTax } from "@/app/actions/finance";
import { ActionForm, AutoForm, CheckAll, Submit } from "@/components/client";
import { Badge, Empty, Head, Input, Select } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney, fmtMonth } from "@/lib/format";
import { guard } from "@/lib/nav";
import { METHODS } from "@/lib/resources";
import { PAYROLL_TAX, bandRows, dueDays, remitTotals, rulesFor, taxOn } from "@/lib/paye";
export const metadata = { title: "Payroll" };
export default async function Payroll({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const ctx = await requireSchool(guard("payroll")); const { t } = ctx; const m = (await searchParams).month; const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? "") ? m! : ctx.today.slice(0, 7); const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const rows = await ctx.db.select({ p: s.payslips, st: s.staff }).from(s.payslips).innerJoin(s.staff, eq(s.staff.id, s.payslips.staffId)).where(and(eq(s.payslips.schoolId, ctx.sid), eq(s.payslips.month, month))).orderBy(asc(s.staff.firstName));
  const on = taxOn(ctx.school); const z = remitTotals(rows.map((r) => r.p)); const taxed = on || z.workers > 0; const { year, rules } = rulesFor(month, ctx.platform.payrollTax); const due = dueDays(month);
  const open = rows.some((r) => !r.p.paidOn);
  const cols = [["basic", "Basic salary"], ["allowances", "Allowances"], ...(taxed ? [["paye", "PAYE"], ["napsa", "NAPSA"], ["nhima", "NHIMA"]] as const : []), ["deductions", "Other deductions"], ["loanRepayment", "Loan repayment"], ["net", "To pay"]] as const;
  const remit = [["PAYE", "ZRA", z.paye, 0, due.paye], ["NAPSA", "NAPSA", z.napsa, z.napsaEmployer, due.napsa], ["NHIMA", "NHIMA", z.nhima, z.nhimaEmployer, due.nhima]] as const;
  return <><Head title={t("Payroll")} /><div className="row" style={{ alignItems: "end" }}><AutoForm><div><label htmlFor="month">{t("Month")}</label><input id="month" type="month" name="month" defaultValue={month} /></div></AutoForm><ActionForm action={runPayroll} className="stack-s"><input type="hidden" name="month" value={month} /><div><Submit className={rows.length ? "btn" : "btn primary"}>{t(rows.length ? "Work out unpaid payslips again" : "Prepare payslips")}</Submit></div></ActionForm></div>
    <section className="card flush"><h2>{fmtMonth(month, ctx.lang)}</h2>{rows.length ? <ActionForm action={payPayslips} className="" confirm={t("Mark the ticked payslips as paid?")}>
      <div className="scroll"><table><thead><tr><th style={{ width: 1 }}>{open && <CheckAll label={t("Tick everyone")} />}</th><th>{t("Staff member")}</th>{cols.map(([k, l]) => <th key={k} className="num">{t(l)}</th>)}<th>{t("Status")}</th></tr></thead>
        <tbody>{rows.map(({ p, st }) => <tr key={p.id}><td>{!p.paidOn && <input type="checkbox" name="pick" value={p.id} aria-label={`${st.firstName} ${st.lastName}`} />}</td><td><Link href={`/app/payslips/${p.id}`}><b>{st.firstName} {st.lastName}</b></Link></td>{cols.map(([k]) => <td key={k} className="num">{money(p[k])}</td>)}<td>{p.paidOn ? <Badge value="paid">{t("Paid")} {fmtDay(p.paidOn, ctx.lang)}</Badge> : <Badge value="pending">{t("Not paid")}</Badge>}</td></tr>)}</tbody>
        <tfoot><tr><td /><td>{t("Total")}</td>{cols.map(([k]) => <td key={k} className="num">{money(rows.reduce((n, r) => n + r.p[k], 0))}</td>)}<td /></tr></tfoot></table></div>
      {open && <div className="card-head row" style={{ border: 0, borderTop: "1px solid var(--line)", alignItems: "end" }}><Select label={t("Paid by")} name="method" options={Object.fromEntries(Object.entries(METHODS).map(([k, v]) => [k, t(v)]))} defaultValue="bank" /><Input label={t("Date")} name="paidOn" type="date" defaultValue={ctx.today} required /><Submit>{t("Mark as paid")}</Submit></div>}</ActionForm> : <Empty>{t("No payslips for this month yet. Salaries come from each staff record.")}</Empty>}</section>
    {rows.length > 0 && taxed && <section className="card" id="remit"><div className="card-head row"><h2>{t("To send")}: {fmtMonth(month, ctx.lang)}</h2><a className="btn" href={`/app/payroll/export?month=${month}`} download>{t("Download for the returns")}</a></div>
      <div className="scroll"><table><thead><tr><th>{t("Tax")}</th><th>{t("Send to")}</th><th className="num">{t("Taken from pay")}</th><th className="num">{t("School's share")}</th><th className="num">{t("Total")}</th><th>{t("Due by")}</th></tr></thead>
        <tbody>{remit.map(([k, to, worker, school, by]) => <tr key={k}><td><b>{k}</b></td><td>{to}</td><td className="num">{money(worker)}</td><td className="num">{money(school)}</td><td className="num"><b>{money(worker + school)}</b></td><td>{fmtDay(by, ctx.lang)}</td></tr>)}</tbody>
        <tfoot><tr><td>{t("Total")}</td><td /><td className="num">{money(z.paye + z.napsa + z.nhima)}</td><td className="num">{money(z.napsaEmployer + z.nhimaEmployer)}</td><td className="num">{money(z.paye + z.napsa + z.nhima + z.napsaEmployer + z.nhimaEmployer)}</td><td /></tr></tfoot></table></div>
      <p className="muted">{t("The school's share of NAPSA and NHIMA is paid on top of salaries. When you pay ZRA, NAPSA and NHIMA, record each payment as an expense.")}</p></section>}
    <section className="card" id="payroll-tax"><h2>{t("PAYE, NAPSA and NHIMA")}</h2>
      <ActionForm action={savePayrollTax} className="row" style={{ alignItems: "end" }}><Select label={t("Take them off payslips")} name="payrollTax" options={Object.fromEntries(Object.entries(PAYROLL_TAX).map(([k, v]) => [k, t(v)]))} defaultValue={ctx.school.payrollTax} /><div><Submit>{t("Save")}</Submit></div></ActionForm>
      <p>{on ? t("Payslips take these off. Untick them on a staff record for a worker who is exempt.") : t("Payslips do not take these off.")}{on && ctx.school.currency !== "ZMW" && <> {t("The rates are in Zambian kwacha.")}</>}</p>
      {on && rows.some((r) => r.p.deductions > 0) && <p className="note" id="double-tax">{t("If a worker's Deductions on their staff record already include PAYE, NAPSA or NHIMA, take those out, or they come off twice.")}</p>}
      <details><summary>{t("Rates for")} {year}</summary><table><thead><tr><th>{t("Monthly pay")}</th><th className="num">{t("Rate")}</th></tr></thead><tbody>{bandRows(rules.bands).map((b) => <tr key={b.from}><td>{b.upTo === null ? `${t("Above")} ${money(b.from)}` : `${money(b.from)} – ${money(b.upTo)}`}</td><td className="num">PAYE {b.percent}%</td></tr>)}
        <tr><td>{t("NAPSA, on gross pay up to")} {money(rules.ceiling)}</td><td className="num">{rules.napsa}% + {rules.napsa}%</td></tr><tr><td>{t("NHIMA, on basic salary")}</td><td className="num">{rules.nhima}% + {rules.nhima}%</td></tr></tbody></table>
        <p className="muted">{t("PAYE is worked out on basic salary plus allowances. The worker and the school each pay the NAPSA and NHIMA rate shown.")}</p></details></section></>;
}
