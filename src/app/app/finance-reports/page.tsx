import Link from "next/link";
import { AutoForm, PrintButton } from "@/components/client";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { fmtDay, fmtMoment, fmtMoney } from "@/lib/format";
import { METHODS } from "@/lib/resources";
import { GROUPS, howLabel, balances, byPeriod, cashFlow, expenseOverview, feesByClass, feesByMethod, moneyIn, periods, readRange, reconciliation, checkState, type Group } from "@/lib/proprietor";
export const metadata = { title: "Financial reports" };


/** The school's financial statements for chosen dates: income and expenditure by period, fees by class and by way of paying, who still owes,
    expenses by category and department, payment reconciliation and cash flow. Printable, and each part can be downloaded as CSV. */
export default async function FinanceReports({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("finance-reports")); const { t } = ctx; const q = await searchParams; const p = await periods(ctx);
  const r = readRange(q, p.year); const group = (q.group && q.group in GROUPS ? q.group : "month") as Group; const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const [sum, list, classes, methods, owe, exp, rec, flow, checks] = await Promise.all([moneyIn(ctx, r), byPeriod(ctx, r, group), feesByClass(ctx, r), feesByMethod(ctx, r), balances(ctx, 200), expenseOverview(ctx, r), reconciliation(ctx, r), cashFlow(ctx, r), checkState(ctx)]);
  const csv = (what: string) => `/app/finance-reports/export?what=${what}&from=${r.from}&to=${r.to}&group=${group}`;
  const Dl = ({ what }: { what: string }) => <a className="btn slim no-print" href={csv(what)} download>CSV</a>;
  const head = (title: string, what: string, id?: string) => <div className="card-head row between" id={id}><h2>{title}</h2><Dl what={what} /></div>;
  const quick: [string, string, string][] = [["This month", p.month.from, p.month.to], ...(p.term ? [["This term", p.term.from, p.term.to] as [string, string, string]] : []), ["This year", p.year.from, p.year.to]];
  return <><Head title={t("Financial reports")}><PrintButton>{t("Print")}</PrintButton></Head>
    <AutoForm><div><label htmlFor="from">{t("From")}</label><input id="from" type="date" name="from" defaultValue={r.from} /></div><div><label htmlFor="to">{t("To")}</label><input id="to" type="date" name="to" defaultValue={r.to} /></div>
      <div><label htmlFor="group">{t("Show")}</label><select id="group" name="group" defaultValue={group}>{Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div><button className="btn">{t("Show")}</button></AutoForm>
    <p className="row no-print small">{quick.map(([l, a, b]) => <Link key={l} href={`?from=${a}&to=${b}&group=${group}`}>{t(l)}</Link>)}</p>
    <p className="muted">{t("Statement for")} <b>{fmtDay(r.from, ctx.lang)} – {fmtDay(r.to, ctx.lang)}</b>. {t("Money in is receipts that weren't cancelled, less refunds, and other income. Money out is paid expenses and paid salaries. Approved expenses that aren't paid yet are not money out.")}</p>

    <section className="card flush">{head(t("Income and expenditure"), "summary")}<Table head={["", { num: t("Amount") }]} rows={[[t("School fees received"), money(sum.received)], [t("Paid back to the payer (refunds)"), money(-sum.refunds)], [t("School fees, less refunds"), money(sum.fees)], [t("Other income"), money(sum.other)], [<b key="a">{t("Total income")}</b>, <b key="b">{money(sum.income)}</b>], [t("Expenses"), money(sum.expenses)], [t("Salaries"), money(sum.salaries)], [<b key="a">{t("Total expenditure")}</b>, <b key="b">{money(sum.out)}</b>]]} foot={[t("Income less expenditure"), money(sum.net)]} /></section>
    <section className="card flush">{head(`${t(GROUPS[group])} ${t("income and expenses")}`, "periods")}<Table head={[t("Period"), { num: t("School fees") }, { num: t("Other income") }, { num: t("Total income") }, { num: t("Expenses") }, { num: t("Salaries") }, { num: t("Total expenditure") }, { num: t("Net") }]} empty={t("No money in or out in these dates.")}
      rows={list.map((x) => [x.label, money(x.fees), money(x.other), money(x.income), money(x.expenses), money(x.salaries), money(x.out), money(x.net)])} /></section>
    <div className="grid-2">
      <section className="card flush">{head(t("Fees by class"), "classes")}<p className="small muted" style={{ padding: "0 1rem" }}>{t("Invoices issued in these dates, by the student's class today.")}</p><Table head={[t("Class"), { num: t("Invoices") }, { num: t("Billed") }, { num: t("Paid") }, { num: t("Still owed") }]} empty={t("No invoices in these dates.")} rows={classes.map((c) => [c.name ?? t("No class"), c.invoices, money(c.billed), money(c.paid), money(c.owed)])} /></section>
      <section className="card flush">{head(t("Fees by way of paying"), "methods", "methods")}<Table head={[t("Paid by"), { num: t("Receipts") }, { num: t("Amount") }]} empty={t("No fees received in these dates.")} rows={methods.map((m) => [t(METHODS[m.method] ?? m.method), m.count, money(m.sum)])} /></section>
    </div>
    <div className="grid-2">
      <section className="card flush">{head(t("Expenses by category"), "categories")}<Table head={[t("Category"), { num: t("Paid") }]} empty={t("Nothing paid in these dates.")} rows={exp.byCategory.map((c) => [c.name ?? t("No category"), money(c.sum)])} /></section>
      <section className="card flush">{head(t("Spending by department"), "departments")}<Table head={[t("Department"), { num: t("Paid") }]} empty={t("Nothing paid in these dates.")} rows={exp.byDepartment.map((c) => [c.name ?? t("No department"), money(c.sum)])} /></section>
    </div>
    <section className="card flush">{head(t("Payment reconciliation"), "reconciliation", "reconciliation")}<p className="small muted" style={{ padding: "0 1rem" }}>{t("Receipts in these dates by how they can be checked. Only those matched to a payment service were confirmed by the service itself; check the others against bank and mobile money statements.")}</p>
      <Table head={[t("How it came in"), { num: t("Receipts") }, { num: t("Amount") }, { num: t("Cancelled") }, { num: t("Paid beyond what was owed") }]} empty={t("No receipts in these dates.")} rows={rec.map((x) => [howLabel(x.how, t), x.count, money(x.sum), x.cancelled, money(x.excess)])} />
      <h3 style={{ padding: "0 1rem" }}>{t("Payment checks")}</h3>
      <p className="small muted" style={{ padding: "0 1rem" }}>{checks.last ? <>{t("Last check")}: {fmtMoment(checks.last.createdAt, ctx.tz, ctx.lang)}, {fmtDay(checks.last.fromDay, ctx.lang)} – {fmtDay(checks.last.toDay, ctx.lang)} ({t(checks.last.status === "done" ? "finished" : checks.last.status === "failed" ? "failed" : "still running")}).</> : t("The online payments have not been checked against the payment services yet.")}{" "}
        {["admin", "accountant"].includes(ctx.role) && <Link href="/app/payment-checks">{t("Payment checks")}</Link>}</p>
      <Table head={[t("Problems still open"), { num: t("Number") }]} empty={t("No open problems.")} rows={checks.open.map((x) => [t(x.label), x.count])} /></section>
    <section className="card flush">{head(t("Cash flow"), "cashflow")}<p className="small muted" style={{ padding: "0 1rem" }}>{t("Balances are worked out from the records in this system, not read from a bank.")}</p>
      <Table head={[t("Paid by"), { num: t("Money in") }, { num: t("Money out") }, { num: t("Net") }]} rows={[[<b key="o">{t("Opening balance")}</b>, "", "", <b key="v">{money(flow.opening)}</b>], ...flow.lines.map((l) => [l.method ? t(METHODS[l.method] ?? l.method) : t("Not stated"), money(l.in), money(l.out), money(l.net)]), ...(flow.other ? [[t("Other income (way of paying not recorded)"), money(flow.other), "", money(flow.other)]] : [])]}
        foot={[t("Closing balance"), money(flow.in), money(flow.out), money(flow.closing)]} /></section>
    <section className="card flush">{head(t("Outstanding student balances"), "balances", "balances")}<Table head={[t("Student"), t("Admission number"), t("Class"), { num: t("Invoices") }, { num: t("Still owed") }, { num: t("Overdue") }]} empty={t("No student owes anything.")} rows={owe.map((b) => [b.name, b.number, b.cls ?? "", b.invoices, money(b.owed), money(b.overdue)])} />{owe.length === 200 && <p className="small muted" style={{ padding: "0 1rem 1rem" }}>{t("The 200 largest are shown. The CSV has everyone.")}</p>}</section>
  </>;
}
