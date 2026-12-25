import Link from "next/link";
import { AutoForm } from "@/components/client";
import { Badge, Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney, isDay, round2 } from "@/lib/format";
import { guard } from "@/lib/nav";
import { REFUND_METHODS, schoolRefunds } from "@/lib/refunds";
export const metadata = { title: "Refunds" };
/* Money the school paid back to parents. A refund is recorded from the invoice it belongs to. */
export default async function Refunds({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("refunds")); const { t } = ctx; const q = await searchParams; const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const from = isDay(q.from) ? q.from : `${ctx.today.slice(0, 4)}-01-01`; const to = isDay(q.to) ? q.to : ctx.today;
  const rows = await schoolRefunds(ctx.db, ctx.sid, { from, to, limit: 500 }); const kept = rows.filter((x) => !x.r.voided);
  return <><Head title={t("Refunds")} />
    <p className="muted small">{t("To pay money back, open the invoice and use “Refund a payment”. The refund comes off what the invoice says was paid.")}</p>
    <AutoForm><div><label htmlFor="from">{t("From")}</label><input id="from" type="date" name="from" defaultValue={from} /></div><div><label htmlFor="to">{t("To")}</label><input id="to" type="date" name="to" defaultValue={to} /></div></AutoForm>
    <section className="card flush"><Table head={[t("Refund"), t("Date"), t("Student"), t("Invoice"), t("Receipt"), t("Paid back by"), t("Reason"), { num: t("Amount") }]} empty={t("No refunds in these dates.")}
      rows={rows.map(({ r, receipt, student, invoice }) => [<b key="n">{r.number}</b>, fmtDay(r.refundedOn, ctx.lang), student, <Link key="i" href={`/app/invoices/${r.invoiceId}#refunds`}>{invoice}</Link>, <Link key="p" href={`/app/receipts/${r.paymentId}`}>{receipt}</Link>,
        <span key="w">{t(REFUND_METHODS[r.method] ?? r.method)}{r.reference && <><br /><span className="muted small">{r.reference}</span></>}</span>,
        <span key="y">{r.reason}{r.voided && <><br /><Badge value="cancelled">{t("Cancelled")}: {r.voidReason}</Badge></>}</span>,
        <span key="a" style={r.voided ? { textDecoration: "line-through" } : undefined}>{money(r.amount)}</span>])}
      foot={[t("Total"), "", "", "", "", "", "", money(round2(kept.reduce((n, x) => n + x.r.amount, 0)))]} /></section></>;
}
