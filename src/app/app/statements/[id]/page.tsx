import { notFound } from "next/navigation";
import { payStatementByPhone } from "@/app/actions/momo";
import { reportStatementPayment } from "@/app/actions/statements";
import { ActionForm, PrintButton, Submit } from "@/components/client";
import { MomoTable } from "@/components/momo";
import { PaymentTable, StatementPaper } from "@/components/statements";
import { Head, Input, Select } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtMoney, isUuid } from "@/lib/format";
import { fromCents } from "@/lib/cents";
import { PROVIDERS, ownerAccounts, type Provider } from "@/lib/momo";
import { PayNow } from "@/components/pay-now";
import { payNowFor, payNowWords } from "@/lib/purchases";
import { PAY_METHODS, leftCents, statementView } from "@/lib/statements";
export const metadata = { title: "Platform statement" };
export default async function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool({ roles: ["admin", "accountant"], evenIfClosed: true }); const { t, db, platform } = ctx; const id = (await params).id; if (!isUuid(id)) notFound();
  const v = await statementView(db, id, ctx.sid); if (!v) notFound();
  const { st } = v; const left = fromCents(leftCents(st)); const open = st.status === "issued" && left > 0; const admin = ctx.role === "admin" && !ctx.supportBy;
  const accounts = open && admin ? await ownerAccounts(db) : []; const now = open && admin ? await payNowFor(ctx, [st.id], "statement", st.currency) : null; const numbers = accounts.filter((a) => a.numbers);
  const service = (p: string) => t(PROVIDERS[p as Provider]?.label ?? p); const methods = Object.fromEntries(Object.entries(PAY_METHODS).map(([k, x]) => [k, t(x)]));
  return <><Head title={`${t("Statement")} ${st.number}`} back="/app/statements" backLabel={t("Platform statements")}><PrintButton>{t("Print")}</PrintButton></Head>
    <StatementPaper v={v} t={t} lang={ctx.lang} platform={platform} />
    {open && admin && <div className="grid-2 no-print">
      <section className="card stack" id="pay"><h2>{t("Pay now")}</h2>
        {now && now.networks.length > 0 ? <PayNow data={now} phone={payStatementByPhone} items={[{ id: st.id, label: `${t("Statement")} ${st.number}`, price: fmtMoney(left, st.currency), fields: { statement: st.id } }]} back={`/app/statements/${st.id}`} w={{ ...payNowWords(t), how: t("A payment request for what is left comes to the phone. Enter your PIN, and the statement is marked paid as soon as the payment goes through."), paid: t("Paid. Thank you.") }} />
          : <p className="muted small">{t("Paying by phone is not offered for this statement. Use the payment details below.")}</p>}
        {numbers.length > 0 && <><h3>{t("Other ways to pay")}</h3><dl className="facts">{numbers.map((a) => <div key={a.id}><dt>{service(a.provider)}</dt><dd>{a.numbers}{a.settings.receiveName && <><br /><span className="muted small">{a.settings.receiveName}</span></>}</dd></div>)}</dl></>}
        {platform.paymentInstructions && <p className="pre small">{platform.paymentInstructions}</p>}
        <p className="muted small">{t("Use the statement number as the reference")}: <b>{st.number}</b></p></section>
      <section className="card stack" id="report"><h2>{t("Tell us about your payment")}</h2><p className="muted small">{t("Paid another way? Tell us, and the platform checks it against its account before it counts.")}</p>
        <ActionForm action={reportStatementPayment} resetOnOk><input type="hidden" name="statement" value={st.id} /><div className="fields"><Input label={`${t("Amount")} (${st.currency})`} name="amount" type="number" step="0.01" min="0.01" max={left} defaultValue={left} required /><Select label={t("Paid by")} name="method" options={methods} defaultValue="mobile" /><Input label={t("Date")} name="paidOn" type="date" defaultValue={ctx.today} max={ctx.today} required /><Input label={t("Payment reference")} name="reference" required hint={t("Transaction or slip number")} /></div><div><Submit>{t("Send")}</Submit></div></ActionForm></section></div>}
    {v.momo.length > 0 && <section className="card flush no-print"><h2>{t("Payment requests")}</h2><MomoTable rows={v.momo} t={t} tz={ctx.tz} lang={ctx.lang} follow={() => true} empty="" /></section>}
    <section className="card flush"><h2>{t("Payments")}</h2><PaymentTable v={v} t={t} tz={ctx.tz} lang={ctx.lang} /></section></>;
}
