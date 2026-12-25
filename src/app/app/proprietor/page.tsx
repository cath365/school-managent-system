import Link from "next/link";
import { Columns, PrintButton } from "@/components/client";
import { Badge, Empty, Head, Table } from "@/components/ui";
import { Status, Tiles } from "@/components/oversight";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { fmtMoment, fmtMoney } from "@/lib/format";
import { METHODS } from "@/lib/resources";
import { ACTIVITY_KINDS, activity, expenseOverview, feesOwed, financeAlerts, moneyIn, paymentOverview, periods, years } from "@/lib/proprietor";
import { getSettings } from "@/lib/approvals";
import { monthNames, ledger } from "@/lib/ledger";
export const metadata = { title: "Proprietor dashboard" };

const RANGES = { year: "This year", term: "This term", month: "This month", today: "Today" } as const;

/** The school's whole financial position for its proprietor: money in and out, payments, expenses, alerts and what the accountants did, as it happens. */
export default async function Proprietor({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const ctx = await requireSchool(guard("proprietor")); const { t } = ctx; const money = (n: number) => fmtMoney(n, ctx.school.currency); const q = await searchParams;
  const p = await periods(ctx); const key = (q.range && q.range in RANGES ? q.range : "year") as keyof typeof RANGES; const r = (key === "term" ? p.term : p[key]) ?? p.year;
  const x = await getSettings(ctx.db, ctx.sid);
  const [m, all, owed, pay, exp, alerts, latest, day, month, term, year, book, past] = await Promise.all([
    moneyIn(ctx, r), moneyIn(ctx, { from: "1900-01-01", to: ctx.today }), feesOwed(ctx), paymentOverview(ctx, r), expenseOverview(ctx, r), financeAlerts(ctx, x), activity(ctx, { per: 12 }),
    moneyIn(ctx, p.today), moneyIn(ctx, p.month), p.term ? moneyIn(ctx, p.term) : null, moneyIn(ctx, p.year), ledger(ctx, ctx.today.slice(0, 4)), years(ctx, 4)]);
  const c = (o: { count: number; sum: number }) => `${o.count} · ${money(o.sum)}`;
  const label = key === "term" && p.term ? `${t("This term")} (${p.term.name})` : t(RANGES[key]);
  return <><Head title={t("Proprietor dashboard")}><PrintButton>{t("Print")}</PrintButton><Link className="btn" href="/app/finance-reports">{t("Financial reports")}</Link></Head>
    <p className="muted">{t("Everything here is read from the school's own records as they are entered: receipts, online payments, invoices, expenses, other income and paid salaries. Nobody needs to send you a report.")}</p>
    <nav className="row no-print" aria-label={t("Period")}>{(Object.keys(RANGES) as (keyof typeof RANGES)[]).filter((k) => k !== "term" || p.term).map((k) => <Link key={k} className={`btn slim ${k === key ? "primary" : ""}`} href={`?range=${k}`} aria-current={k === key ? "page" : undefined}>{t(RANGES[k])}</Link>)}</nav>

    {alerts.length > 0 && <section className="card stack" id="alerts"><h2>{t("Financial alerts")}</h2>{alerts.map((a) => <p key={a.title + a.detail} className={`note ${a.tone === "info" ? "" : a.tone}`}><b>{t(a.title)}.</b> {a.detail} <Link href={a.href}>{t("Open")}</Link></p>)}</section>}
    {!alerts.length && <p className="note good">{t("No financial alerts right now.")}</p>}

    <h2>{t("Financial overview")}, {label}</h2>
    <Tiles list={[
      { n: money(m.fees), label: t("School fees collected"), sub: `${m.receipts} ${t("receipts")}${m.refunds ? `, ${money(m.refunds)} ${t("refunded")}` : ""}`, href: "/app/finance-reports#methods", tone: "green" },
      { n: money(owed.owed), label: t("Outstanding fees"), sub: `${owed.open} ${t("open invoices")}, ${money(owed.overdue)} ${t("overdue")}`, href: "/app/finance-reports#balances", tone: "coral" },
      { n: money(owed.partial.paid), label: t("Partly paid invoices"), sub: `${owed.partial.count} ${t("invoices")}, ${money(owed.partial.left)} ${t("still to pay")}`, href: "/app/finance-reports#balances", tone: "sky" },
      { n: money(m.income), label: t("Total income"), sub: `${t("Fees")} ${money(m.fees)} + ${t("other income")} ${money(m.other)}` },
      { n: money(m.out), label: t("Total expenditure"), sub: `${t("Expenses")} ${money(m.expenses)} + ${t("salaries")} ${money(m.salaries)}`, href: "/app/expenses?status=paid" },
      { n: money(m.net), label: t("Income less expenditure"), sub: label, tone: m.net < 0 ? "coral" : "blue" },
      { n: money(all.net), label: t("Current financial position"), sub: t("All money in less all money out recorded here. Not a bank balance."), tone: all.net < 0 ? "coral" : "blue" },
    ]} />
    <section className="card flush"><h2>{t("Collections")}</h2><Table head={["", { num: t("Fees") }, { num: t("Total income") }, { num: t("Total expenditure") }, { num: t("Net") }]} rows={[
        [t("Today"), money(day.fees), money(day.income), money(day.out), money(day.net)], [t("This month"), money(month.fees), money(month.income), money(month.out), money(month.net)],
        ...(term && p.term ? [[`${t("This term")} (${p.term.name})`, money(term.fees), money(term.income), money(term.out), money(term.net)]] : []), [`${t("This year")} (${p.year.name})`, money(year.fees), money(year.income), money(year.out), money(year.net)]]} /></section>
    <section className="card flush"><h2>{t("Annual summary")}</h2><Table head={[t("Year"), { num: t("Total income") }, { num: t("Total expenditure") }, { num: t("Net") }]} rows={past.map((y) => [y.year, money(y.income), money(y.out), money(y.net)])} /></section>
    <section className="card"><h2>{t("Money in and out")}, {ctx.today.slice(0, 4)}</h2><Columns caption={t("Money in and out")} tableLabel={t("Show as a table")} labels={monthNames(ctx.lang)} format={{ currency: ctx.school.currency }} series={[{ name: t("Money in"), color: "#0e8a55", values: book.income }, { name: t("Money out"), color: "#1f6fb2", values: book.out }]} /></section>

    <div className="grid-2">
      <section className="card flush"><h2>{t("Payments")}, {label}</h2><Table head={["", { num: t("Number · amount") }]} rows={[
        [t("Successful payments"), c(pay.successful)], [t("Online payments waiting for an answer"), c(pay.pending)], [t("Payment codes reported by parents, not yet checked"), c(pay.reported)], [t("Failed online payments"), c(pay.failed)],
        [t(METHODS.cash), c(pay.cash)], [t(METHODS.mobile), c(pay.mobile)], [t(METHODS.card), c(pay.card)], [t(METHODS.bank), c(pay.bank)], [t(METHODS.cheque), c(pay.cheque)],
        [t("Matched to a payment service"), c(pay.matched)], [<span key="u">{t("Not matched to a payment service")}<br /><span className="small muted">{t("Recorded by hand or reported by a parent. Check them against bank and mobile money statements.")}</span></span>, c(pay.unmatched)],
        [t("Cancelled receipts (reversed)"), c(pay.cancelled)], [t("Paid beyond what was owed, to refund or keep as credit"), c(pay.excess)], [t("Paid back to the payer (refunds)"), c(pay.refunded)]]} /></section>
      <section className="card flush"><h2>{t("Expenses")}</h2><Table head={["", { num: t("Number · amount") }]} rows={[
        [<Link key="p" href="/app/approvals">{t("Waiting for approval")}</Link>, c(exp.pending)], [<Link key="a" href="/app/expenses?status=approved">{t("Approved, not yet paid")}</Link>, c(exp.approved)],
        [`${t("Rejected")}, ${label}`, c(exp.rejected)], [`${t("Paid")}, ${label}`, c(exp.paid)], [t("Drafts not sent yet"), String(exp.drafts)]]} />
        <div className="grid-2" style={{ padding: "0 1rem 1rem" }}>
          <div><h3>{t("By category")}</h3><Table head={[t("Category"), { num: t("Paid") }]} empty={t("Nothing paid in this period.")} rows={exp.byCategory.map((x) => [x.name ?? t("No category"), money(x.sum)])} /></div>
          <div><h3>{t("By department")}</h3><Table head={[t("Department"), { num: t("Paid") }]} empty={t("Nothing paid in this period.")} rows={exp.byDepartment.map((x) => [x.name ?? t("No department"), money(x.sum)])} /></div>
        </div></section>
    </div>

    <section className="card flush"><div className="card-head row between"><h2>{t("Latest financial activity")}</h2><Link className="btn slim" href="/app/finance-activity">{t("See all")}</Link></div>
      {latest.rows.length ? <Table head={[t("Made"), t("By"), t("What"), t("Reference"), t("Category"), { num: t("Amount") }, t("Status")]} rows={latest.rows.map((a) => [
        fmtMoment(a.createdAt, ctx.tz, ctx.lang), a.by ?? "—", a.href ? <Link key="l" href={a.href}>{t(ACTIVITY_KINDS[a.kind])}: {a.title}</Link> : `${t(ACTIVITY_KINDS[a.kind])}: ${a.title}`, a.reference ?? "", a.kind === "receipt" ? t(METHODS[a.category ?? ""] ?? a.category ?? "") : a.category ?? "", money(a.amount),
        a.kind === "expense" ? <Status key="s" value={a.status} t={t} /> : <Badge key="s" value={a.status === "cancelled" ? "cancelled" : "paid"}>{t(a.status === "cancelled" ? "Cancelled" : "Recorded")}</Badge>])} /> : <Empty>{t("No money recorded yet.")}</Empty>}</section>
  </>;
}
