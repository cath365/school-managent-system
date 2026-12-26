import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm, PrintButton } from "@/components/client";
import { Head, Letterhead } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/access";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney, fmtMonth, isUuid } from "@/lib/format";
import { PAGES } from "@/lib/nav";
import { payYears, readYear, workerYear } from "@/lib/pay-summary";
import { METHODS } from "@/lib/resources";
export const metadata = { title: "Yearly pay statement" };

/** One worker's pay for a year, month by month, on the school's letterhead. Those who run payroll see anyone's, with payslips not paid yet;
    a worker sees only their own, and only what was paid. */
export default async function PayStatement({ params, searchParams }: { params: Promise<{ staffId: string }>; searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireSchool({ module: "hr" }); const { t } = ctx; const id = (await params).staffId; if (!isUuid(id)) notFound();
  const manager = PAGES["pay-summary"].roles.includes(ctx.role); if (!manager && id !== ctx.staffId) notFound();
  const year = readYear((await searchParams).year, ctx); const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const [r] = await ctx.db.select({ st: s.staff, job: s.positions.name, dep: s.departments.name }).from(s.staff).leftJoin(s.positions, eq(s.positions.id, s.staff.positionId)).leftJoin(s.departments, eq(s.departments.id, s.staff.departmentId)).where(and(eq(s.staff.id, id), eq(s.staff.schoolId, ctx.sid)));
  if (!r) notFound();
  const [years, all] = await Promise.all([payYears(ctx), workerYear(ctx, id, year)]);
  const slips = manager ? all.slips : all.slips.filter((p) => p.paidOn); const { total } = all; const { st } = r;
  const taxed = all.slips.some((p) => p.paye + p.napsa + p.nhima > 0);
  const cols = ["basic", "allowances", ...(taxed ? ["paye", "napsa", "nhima"] as const : []), "deductions", "loanRepayment", "net"] as const;
  return <><Head title={`${t("Yearly pay statement")}: ${st.firstName} ${st.lastName}`} back={manager ? `/app/pay-summary?year=${year}` : "/app/my-payslips"} backLabel={t(manager ? "Yearly pay summary" : "My payslips")}><PrintButton>{t("Print")}</PrintButton></Head>
    <AutoForm className="filters no-print"><div><label htmlFor="year">{t("Year")}</label><select id="year" name="year" defaultValue={year}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select></div></AutoForm>
    <article className="paper"><Letterhead school={ctx.school} /><h1 style={{ textAlign: "center" }}>{t("Yearly pay statement")}: {year}</h1>
      <dl className="facts"><div><dt>{t("Name")}</dt><dd>{st.firstName} {st.lastName}</dd></div><div><dt>{t("Staff number")}</dt><dd>{st.staffNo}</dd></div><div><dt>{t("Position")}</dt><dd>{r.job ?? t(ROLE_LABEL[st.role] ?? st.role)}</dd></div>{r.dep && <div><dt>{t("Department")}</dt><dd>{r.dep}</dd></div>}
        {st.momoNumber && <div><dt>{t("Mobile money number")}</dt><dd>{st.momoNumber}</dd></div>}{st.bankAccount && <div><dt>{t("Bank")}</dt><dd>{st.bankName} {st.bankAccount}</dd></div>}{taxed && st.tpin && <div><dt>TPIN</dt><dd>{st.tpin}</dd></div>}{taxed && st.napsaNo && <div><dt>{t("NAPSA number")}</dt><dd>{st.napsaNo}</dd></div>}</dl>
      {slips.length ? <div className="scroll"><table><thead><tr><th>{t("Month")}</th><th className="num">{t("Basic salary")}</th><th className="num">{t("Allowances")}</th>{taxed && <><th className="num">PAYE</th><th className="num">NAPSA</th><th className="num">NHIMA</th></>}<th className="num">{t(taxed ? "Other deductions" : "Deductions")}</th><th className="num">{t("Loan repayment")}</th><th className="num">{t("Paid")}</th><th>{t("Paid on")}</th></tr></thead>
        <tbody>{slips.map((p) => <tr key={p.id}><td>{manager ? <Link href={`/app/payslips/${p.id}`}>{fmtMonth(p.month, ctx.lang)}</Link> : fmtMonth(p.month, ctx.lang)}</td>{cols.map((k) => <td key={k} className="num">{money(p[k])}</td>)}<td>{p.paidOn ? `${fmtDay(p.paidOn, ctx.lang)}, ${t(METHODS[p.method ?? "bank"] ?? p.method ?? "")}` : <i>{t("Not paid yet")}</i>}</td></tr>)}</tbody>
        <tfoot><tr><td>{t("Total paid")}</td><td className="num">{money(total.basic)}</td><td className="num">{money(total.allowances)}</td>{taxed && <><td className="num">{money(total.paye)}</td><td className="num">{money(total.napsa)}</td><td className="num">{money(total.nhima)}</td></>}<td className="num">{money(total.deductions)}</td><td className="num">{money(total.loanRepayment)}</td><td className="num">{money(total.net)}</td><td>{total.months} {t(total.months === 1 ? "month" : "months")}</td></tr></tfoot></table></div>
        : <p>{t("No pay was recorded for this year.")}</p>}
      <p>{t("Gross pay")}: <b>{money(total.gross)}</b>. {t("Take-home pay")}: <b>{money(total.net)}</b>.{manager && total.unpaid > 0 && <> {t("Not paid yet")}: <b>{money(total.unpaid)}</b>, {t("not in the totals")}.</>}</p>
      <div className="sign"><div>{t("Employer")}</div><div>{t("Employee")}</div></div></article></>;
}
