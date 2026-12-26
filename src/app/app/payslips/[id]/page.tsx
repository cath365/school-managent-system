import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { s } from "@/db";
import { PrintButton } from "@/components/client";
import { Head, Letterhead } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney, fmtMonth, isUuid } from "@/lib/format";
import { guard } from "@/lib/nav";
import { ROLE_LABEL } from "@/lib/access";
import { METHODS } from "@/lib/resources";
export const metadata = { title: "Payslip" };
export default async function Payslip({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool(guard("my-payslips")); const { t } = ctx; const id = (await params).id; if (!isUuid(id)) notFound();
  const [r] = await ctx.db.select({ p: s.payslips, st: s.staff, job: s.positions.name, dep: s.departments.name }).from(s.payslips).innerJoin(s.staff, eq(s.staff.id, s.payslips.staffId)).leftJoin(s.positions, eq(s.positions.id, s.staff.positionId)).leftJoin(s.departments, eq(s.departments.id, s.staff.departmentId)).where(and(eq(s.payslips.id, id), eq(s.payslips.schoolId, ctx.sid)));
  const pays = ["admin", "accountant"].includes(ctx.role); if (!r || (!pays && (r.p.staffId !== ctx.staffId || !r.p.paidOn))) notFound();
  const { p, st } = r; const money = (n: number) => fmtMoney(n, ctx.school.currency); const taxed = p.paye + p.napsa + p.nhima > 0;
  const taxes = ([["PAYE", p.paye], ["NAPSA", p.napsa], ["NHIMA", p.nhima]] as const).filter(([, n]) => n > 0);
  const ids = ([["NRC number", st.nrc], ["TPIN", st.tpin], ["NAPSA number", st.napsaNo], ["NHIMA number", st.nhimaNo]] as const).filter(([, v]) => v);
  return <><Head title={`${t("Payslip")}: ${st.firstName} ${st.lastName}`} back={pays ? `/app/payroll?month=${p.month}` : "/app/my-payslips"} backLabel={t(pays ? "Payroll" : "My payslips")}><PrintButton>{t("Print")}</PrintButton></Head>
    <article className="paper"><Letterhead school={ctx.school} /><h1 style={{ textAlign: "center" }}>{t("Payslip")}: {fmtMonth(p.month, ctx.lang)}</h1>
      <dl className="facts"><div><dt>{t("Name")}</dt><dd>{st.firstName} {st.lastName}</dd></div><div><dt>{t("Staff number")}</dt><dd>{st.staffNo}</dd></div><div><dt>{t("Position")}</dt><dd>{r.job ?? t(ROLE_LABEL[st.role] ?? st.role)}</dd></div>{r.dep && <div><dt>{t("Department")}</dt><dd>{r.dep}</dd></div>}{st.momoNumber && <div><dt>{t("Mobile money number")}</dt><dd>{st.momoNumber}</dd></div>}{st.bankAccount && <div><dt>{t("Bank")}</dt><dd>{st.bankName} {st.bankAccount}</dd></div>}{taxed && ids.map(([k, v]) => <div key={k}><dt>{t(k)}</dt><dd>{v}</dd></div>)}</dl>
      <table><tbody><tr><td>{t("Basic salary")}</td><td className="num">{money(p.basic)}</td></tr><tr><td>{t("Allowances")}</td><td className="num">{money(p.allowances)}</td></tr>{taxed && <tr><td><b>{t("Gross pay")}</b></td><td className="num"><b>{money(p.basic + p.allowances)}</b></td></tr>}{taxes.map(([k, n]) => <tr key={k}><td>{k}</td><td className="num">-{money(n)}</td></tr>)}<tr><td>{t(taxed ? "Other deductions" : "Deductions")}</td><td className="num">-{money(p.deductions)}</td></tr><tr><td>{t("Loan repayment")}</td><td className="num">-{money(p.loanRepayment)}</td></tr></tbody><tfoot><tr><td>{t("To pay")}</td><td className="num">{money(p.net)}</td></tr></tfoot></table>
      {p.napsaEmployer + p.nhimaEmployer > 0 && <p className="muted small">{t("Paid by the school on top of this pay")}: {[p.napsaEmployer > 0 && `NAPSA ${money(p.napsaEmployer)}`, p.nhimaEmployer > 0 && `NHIMA ${money(p.nhimaEmployer)}`].filter(Boolean).join(", ")}</p>}
      <p>{p.paidOn ? `${t("Paid on")} ${fmtDay(p.paidOn, ctx.lang)}, ${t(METHODS[p.method ?? "bank"])}` : t("Not paid")}</p><div className="sign"><div>{t("Employer")}</div><div>{t("Employee")}</div></div></article></>;
}
