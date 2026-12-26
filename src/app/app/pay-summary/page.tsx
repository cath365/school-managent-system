import Link from "next/link";
import { AutoForm, PrintButton } from "@/components/client";
import { Badge, Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtMoney, round2 } from "@/lib/format";
import { guard } from "@/lib/nav";
import { payYears, readYear, yearPay } from "@/lib/pay-summary";
export const metadata = { title: "Yearly pay summary" };

/** What the school paid its workers in a year, worker by worker: for the year-end books and the workers' tax papers. Printable and as CSV. */
export default async function PaySummary({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireSchool(guard("pay-summary")); const { t } = ctx; const year = readYear((await searchParams).year, ctx); const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const [years, { workers, total }] = await Promise.all([payYears(ctx), yearPay(ctx, year)]);
  const noNumber = workers.filter((w) => w.status === "active" && !w.momoNumber).length; const late = total.unpaidMonths > 0; // the last column only when something is unpaid
  const taxed = total.paye + total.napsa + total.nhima > 0;
  return <><Head title={t("Yearly pay summary")}><a className="btn no-print" href={`/app/pay-summary/export?year=${year}`} download>CSV</a><PrintButton>{t("Print")}</PrintButton></Head>
    <AutoForm><div><label htmlFor="year">{t("Year")}</label><select id="year" name="year" defaultValue={year}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select></div><noscript><button className="btn">{t("Show")}</button></noscript></AutoForm>
    <div className="tiles">
      <div className="tile green"><b>{money(total.net)}</b><span>{t("Paid to workers")}</span><small>{t("Take-home pay, January to December")} {year}</small></div>
      <div className="tile blue"><b>{money(total.gross)}</b><span>{t("Gross pay")}</span><small>{t("Basic salary and allowances")}</small></div>
      <div className="tile sky"><b>{money(round2(total.paye + total.napsa + total.nhima + total.deductions + total.loanRepayment))}</b><span>{t("Kept back from pay")}</span><small>{t(taxed ? "Taxes, deductions and loan repayments" : "Deductions and loan repayments")}</small></div>
      <div className={`tile ${total.unpaid ? "coral" : "neutral"}`}><b>{money(total.unpaid)}</b><span>{t("Not paid yet")}</span><small>{total.unpaidMonths} {t(total.unpaidMonths === 1 ? "payslip" : "payslips")}</small></div>
    </div>
    <p className="muted">{t("Each payslip counts in the year of the month it is for. Only payslips marked as paid are added up; ones prepared but not paid are under Not paid yet. Financial reports count salaries on the day they were paid, so a December payslip paid in January shows there in January.")}</p>
    {noNumber > 0 && <p className="small no-print">{noNumber} {t(noNumber === 1 ? "worker has no mobile money number on their staff record." : "workers have no mobile money number on their staff record.")} <Link href="/app/staff">{t("Staff")}</Link></p>}
    <section className="card flush"><Table head={[t("Staff member"), t("Staff number"), { num: t("Months paid") }, { num: t("Basic salary") }, { num: t("Allowances") }, { num: t("Gross pay") }, ...(taxed ? [{ num: "PAYE" }, { num: "NAPSA" }, { num: "NHIMA" }] : []), { num: t(taxed ? "Other deductions" : "Deductions") }, { num: t("Loan repayment") }, { num: t("Paid") }, ...(late ? [{ num: t("Not paid yet") }] : [])]}
      empty={t("No payslips in this year.")}
      rows={workers.map((w) => [<span key="n"><Link href={`/app/pay-summary/${w.id}?year=${year}`}><b>{w.name}</b></Link>{w.status === "left" && <> <Badge value="left">{t("Left")}</Badge></>}</span>, w.staffNo, w.months, money(w.basic), money(w.allowances), money(w.gross), ...(taxed ? [money(w.paye), money(w.napsa), money(w.nhima)] : []), money(w.deductions), money(w.loanRepayment), <b key="p">{money(w.net)}</b>, ...(late ? [w.unpaid ? money(w.unpaid) : ""] : [])])}
      foot={workers.length ? [t("Total"), "", total.months, money(total.basic), money(total.allowances), money(total.gross), ...(taxed ? [money(total.paye), money(total.napsa), money(total.nhima)] : []), money(total.deductions), money(total.loanRepayment), money(total.net), ...(late ? [money(total.unpaid)] : [])] : undefined} /></section>
  </>;
}
