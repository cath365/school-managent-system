import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { s } from "@/db";
import { PrintButton } from "@/components/client";
import { Head, Letterhead } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney, isUuid } from "@/lib/format";
import { guard } from "@/lib/nav";
import { METHODS } from "@/lib/resources";
import { StampAt } from "@/components/date-stamp";
import { stampDay } from "@/lib/stamp";
import { schoolStamp } from "@/lib/report";
import { REFUND_METHODS, schoolRefunds } from "@/lib/refunds";
export const metadata = { title: "Receipt" };
export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool(guard("invoices")); const { t } = ctx; const id = (await params).id; if (!isUuid(id)) notFound(); const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const [r] = await ctx.db.select({ p: s.payments, i: s.invoices, st: s.students }).from(s.payments).innerJoin(s.invoices, eq(s.invoices.id, s.payments.invoiceId)).innerJoin(s.students, eq(s.students.id, s.payments.studentId)).where(and(eq(s.payments.id, id), eq(s.payments.schoolId, ctx.sid)));
  if (!r || (!ctx.isStaff && !ctx.children.some((c) => c.id === r.st.id))) notFound();
  const [stamp, refunds] = await Promise.all([schoolStamp(ctx).then((x) => x.use), schoolRefunds(ctx.db, ctx.sid, { paymentId: id }).then((l) => l.filter((x) => !x.r.voided))]);
  return <><Head title={`${t("Receipt")} ${r.p.number}`} back={`/app/invoices/${r.i.id}`} backLabel={`${t("Invoice")} ${r.i.number}`}><PrintButton>{t("Print")}</PrintButton></Head>
    <article className="paper"><Letterhead school={ctx.school}><b>{r.p.number}</b></Letterhead>{r.p.voided && <p className="note bad">{t("This payment was cancelled.")} {r.p.voidReason}</p>}{refunds.length > 0 && <div className="note"><b>{t("Refunded")}: {money(r.p.refunded)} {t("of")} {money(r.p.amount)}</b><ul>{refunds.map(({ r: x }) => <li key={x.id}>{x.number}, {fmtDay(x.refundedOn, ctx.lang)}: {money(x.amount)} ({t(REFUND_METHODS[x.method as keyof typeof REFUND_METHODS] ?? x.method)}{x.reference && `, ${x.reference}`})</li>)}</ul></div>}<h1 style={{ textAlign: "center" }}>{t("Payment receipt")}</h1>
      <dl className="facts"><div><dt>{t("Received for")}</dt><dd>{r.st.firstName} {r.st.lastName} ({r.st.admissionNo})</dd></div><div><dt>{t("Invoice")}</dt><dd>{r.i.title} ({r.i.number})</dd></div><div><dt>{t("Date")}</dt><dd>{fmtDay(r.p.paidOn, ctx.lang)}</dd></div><div><dt>{t("Paid by")}</dt><dd>{t(METHODS[r.p.method])}{r.p.reference && `, ${r.p.reference}`}</dd></div><div><dt>{t("Amount")}</dt><dd style={{ fontSize: "1.5rem", fontWeight: 700 }}>{money(r.p.amount)}</dd></div><div><dt>{t("Balance on this invoice today")}</dt><dd>{money(r.i.total - r.i.paid)}</dd></div></dl>
      <div className="sign"><div>{t("Received by")}: {r.p.receivedBy}</div>{!stamp.receipts && <div className="stamp-place">{t("Stamp")}</div>}</div>{stamp.receipts && <StampAt s={stamp} day={stampDay(r.p.paidOn, ctx.lang)} label={r.p.voided ? t("Cancelled") : t("PAID")} at={stamp.place.receipts} />}</article></>;
}
