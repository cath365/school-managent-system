import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { cancelInvoice, receivePayment, voidPayment } from "@/app/actions/finance";
import { payFeeByCard, payFeeByFlutterwave, payFeeByPhone, reportFeePayment } from "@/app/actions/momo";
import { MomoTable } from "@/components/momo";
import { isFlwTestKey, isTestKey, momoAccount, ready, wholeOnly } from "@/lib/momo";
import { ActionForm, PrintButton, Submit } from "@/components/client";
import { Badge, Head, Input, Letterhead, Select, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtMoney, isUuid, round2 } from "@/lib/format";
import { invoiceState } from "@/lib/money";
import { guard } from "@/lib/nav";
import { METHODS } from "@/lib/resources";
export const metadata = { title: "Invoice" };
export default async function Invoice({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool(guard("invoices")); const { t, db, sid } = ctx; const id = (await params).id; if (!isUuid(id)) notFound();
  const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const [row] = await db.select({ i: s.invoices, st: s.students, c: s.classes.name }).from(s.invoices).innerJoin(s.students, eq(s.students.id, s.invoices.studentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).where(and(eq(s.invoices.id, id), eq(s.invoices.schoolId, sid)));
  if (!row || (!ctx.isStaff && !ctx.children.some((c) => c.id === row.st.id))) notFound();
  const [items, pays, account, momo, [parent]] = await Promise.all([db.select().from(s.invoiceItems).where(eq(s.invoiceItems.invoiceId, id)), db.select().from(s.payments).where(and(eq(s.payments.invoiceId, id), eq(s.payments.schoolId, sid))).orderBy(s.payments.createdAt),
    momoAccount(db, sid), db.select().from(s.momoPayments).where(and(eq(s.momoPayments.invoiceId, id), eq(s.momoPayments.schoolId, sid))).orderBy(desc(s.momoPayments.createdAt)).limit(20),
    row.st.parentId ? db.select({ phone: s.parents.phone }).from(s.parents).where(eq(s.parents.id, row.st.parentId)) : Promise.resolve([])]);
  const { i, st } = row; const x = invoiceState(i, ctx.today); const left = i.cancelled ? 0 : round2(i.total - i.paid); const methods = Object.fromEntries(Object.entries(METHODS).map(([k, v]) => [k, t(v)]));
  return <><Head title={`${t("Invoice")} ${i.number}`} back="/app/invoices" backLabel={t(ctx.isStaff ? "Invoices" : "School fees")}><PrintButton>{t("Print")}</PrintButton></Head>
    <article className="paper"><Letterhead school={ctx.school}><div style={{ textAlign: "right" }}><b>{i.number}</b><br /><Badge value={x.key}>{t(x.label)}</Badge></div></Letterhead>
      <dl className="facts"><div><dt>{t("Student")}</dt><dd>{st.firstName} {st.lastName} ({st.admissionNo})</dd></div><div><dt>{t("Class")}</dt><dd>{row.c}</dd></div><div><dt>{t("Title")}</dt><dd>{i.title}</dd></div><div><dt>{t("Issued on")}</dt><dd>{fmtDay(i.issuedOn, ctx.lang)}</dd></div><div><dt>{t("Due date")}</dt><dd>{fmtDay(i.dueOn, ctx.lang)}</dd></div></dl>
      <table><thead><tr><th>{t("Description")}</th><th className="num">{t("Amount")}</th></tr></thead><tbody>{items.map((l) => <tr key={l.id}><td>{l.label}</td><td className="num">{money(l.amount)}</td></tr>)}{i.discount > 0 && <tr><td>{t("Discount")}</td><td className="num">-{money(i.discount)}</td></tr>}</tbody>
        <tfoot><tr><td>{t("Total")}</td><td className="num">{money(i.total)}</td></tr><tr><td>{t("Paid")}</td><td className="num">{money(i.paid)}</td></tr><tr><td>{t("Balance")}</td><td className="num">{money(left)}</td></tr></tfoot></table></article>
    {ctx.isStaff && left > 0 && <section className="card no-print"><h2>{t("Receive a payment")}</h2><ActionForm action={receivePayment}><input type="hidden" name="invoice" value={id} /><div className="fields"><Input label={`${t("Amount")} (${ctx.school.currency})`} name="amount" type="number" step="0.01" min="0.01" max={left} defaultValue={left} required /><Select label={t("Paid by")} name="method" options={methods} /><Input label={t("Date")} name="paidOn" type="date" defaultValue={ctx.today} max={ctx.today} required /><Input label={t("Reference")} name="reference" hint={t("Transaction or slip number")} /></div><div><Submit>{t("Save payment and print receipt")}</Submit></div></ActionForm></section>}
    {left > 0 && account?.flwKey && <section className="card no-print stack" id="pay-online"><h2>{t("Pay with MTN, Airtel, Zamtel or a card")}</h2><p className="muted small">{t("You go to Flutterwave's secure page, choose how to pay, then come back here. The receipt is made by itself. Flutterwave's small fee is added on top: you see the total before you pay.")}</p>
      {isFlwTestKey(account.flwKey) && <p className="note">{t("Test mode: no real money moves.")}</p>}
      <ActionForm action={payFeeByFlutterwave}><input type="hidden" name="invoice" value={id} /><div className="fields"><Input label={`${t("Amount")} (${ctx.school.currency})`} name="amount" type="number" step="0.01" min="1" max={left} defaultValue={left} required /></div><div><Submit>{t("Pay now")}</Submit></div></ActionForm></section>}
    {left > 0 && ready(account) && <section className="card no-print stack"><h2>{t("Pay with mobile money")}</h2><p className="muted small">{t(ctx.isStaff ? "A payment request goes to the parent's phone. They enter their PIN, and the receipt is made by itself." : "Type the number to pay from. A request comes to that phone: enter your PIN to pay. The receipt is made by itself.")}</p>
      {account.provider === "practice" && <p className="note">{t("Practice mode: no real money moves.")}</p>}
      <ActionForm action={payFeeByPhone}><input type="hidden" name="invoice" value={id} /><div className="fields"><Input label={t("Mobile money number")} name="phone" type="tel" defaultValue={parent?.phone ?? ""} required autoComplete="tel" /><Input label={`${t("Amount")} (${ctx.school.currency})`} name="amount" type="number" step={account.provider === "mpesa" ? "1" : "0.01"} min={account.provider === "mpesa" ? 1 : 0.01} max={left} defaultValue={account.provider === "mpesa" ? Math.floor(left) : left} required /></div><div><Submit>{t("Send the request to the phone")}</Submit></div></ActionForm></section>}
    {left > 0 && account?.cardKey && <section className="card no-print stack"><h2>{t("Pay by card")}</h2><p className="muted small">{t("Visa, Mastercard and other cards. You type the card on Stripe's secure page, then come back here. The receipt is made by itself.")}</p>
      {isTestKey(account.cardKey) && <p className="note">{t("Test mode: use Stripe's test card 4242 4242 4242 4242. No real money moves.")}</p>}
      <ActionForm action={payFeeByCard}><input type="hidden" name="invoice" value={id} /><div className="fields"><Input label={`${t("Amount")} (${ctx.school.currency})`} name="amount" type="number" step={wholeOnly(ctx.school.currency) ? "1" : "0.01"} min="0.01" max={left} defaultValue={wholeOnly(ctx.school.currency) ? Math.floor(left) : left} required /></div><div><Submit>{t("Pay by card")}</Submit></div></ActionForm></section>}
    {left > 0 && !ctx.isStaff && account?.numbers && <section className="card no-print stack"><h2>{t("Sent the money yourself?")}</h2><p className="pre">{account.numbers}</p><p className="small">{t("Reference")}: <b>{i.number}</b></p>
      <ActionForm action={reportFeePayment} resetOnOk><input type="hidden" name="invoice" value={id} /><div className="fields"><Input label={t("Transaction code")} name="code" required hint={t("From the mobile money message you received")} /><Input label={t("Sent from number")} name="phone" type="tel" defaultValue={parent?.phone ?? ""} required /><Input label={`${t("Amount")} (${ctx.school.currency})`} name="amount" type="number" step="0.01" min="0.01" max={left} defaultValue={left} required /></div><div><Submit className="btn">{t("Send the transaction code")}</Submit></div></ActionForm></section>}
    {momo.length > 0 && <section className="card flush no-print"><h2>{t("Online payments")}</h2><MomoTable rows={momo} t={t} tz={ctx.tz} lang={ctx.lang} follow={() => true} empty="" /></section>}
    <section className="card flush no-print"><h2>{t("Payments")}</h2><Table head={[t("Receipt"), t("Date"), t("Paid by"), { num: t("Amount") }, ""]} empty={t("No payments yet.")} rows={pays.map((p) => [<Link key="a" href={`/app/receipts/${p.id}`}>{p.number}</Link>, fmtDay(p.paidOn, ctx.lang), methods[p.method], <span key="m" style={p.voided ? { textDecoration: "line-through" } : undefined}>{money(p.amount)}</span>,
      p.voided ? <Badge key="v" value="cancelled">{t("Cancelled")}: {p.voidReason}</Badge> : ctx.role === "admin" ? <ActionForm key="f" action={voidPayment} className="row" confirm={t("Cancel this payment?")}><input type="hidden" name="id" value={p.id} /><input name="reason" required placeholder={t("Reason")} aria-label={t("Reason")} style={{ width: 150 }} /><Submit className="btn danger slim">{t("Cancel payment")}</Submit></ActionForm> : null])} /></section>
    {ctx.isStaff && !i.cancelled && i.paid === 0 && <ActionForm action={cancelInvoice} className="no-print" confirm={t("Cancel this invoice?")}><input type="hidden" name="id" value={id} /><Submit className="btn danger slim">{t("Cancel invoice")}</Submit></ActionForm>}</>;
}
