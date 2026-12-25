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
import { PROVIDERS, ownerAccounts, rentAccounts, type Provider } from "@/lib/momo";
import { PAY_METHODS, leftCents, statementView } from "@/lib/statements";
export const metadata = { title: "Platform statement" };
export default async function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool({ roles: ["admin", "accountant"], evenIfClosed: true }); const { t, db, platform } = ctx; const id = (await params).id; if (!isUuid(id)) notFound();
  const v = await statementView(db, id, ctx.sid); if (!v) notFound();
  const { st } = v; const left = fromCents(leftCents(st)); const open = st.status === "issued" && left > 0; const admin = ctx.role === "admin" && !ctx.supportBy;
  const accounts = open && admin ? await ownerAccounts(db) : []; const byPhone = rentAccounts(accounts, st.currency); const numbers = accounts.filter((a) => a.numbers);
  const service = (p: string) => t(PROVIDERS[p as Provider]?.label ?? p); const methods = Object.fromEntries(Object.entries(PAY_METHODS).map(([k, x]) => [k, t(x)]));
  const waiting = v.momo.some((m) => m.status === "waiting");
  return <><Head title={`${t("Statement")} ${st.number}`} back="/app/statements" backLabel={t("Platform statements")}><PrintButton>{t("Print")}</PrintButton></Head>
    <StatementPaper v={v} t={t} lang={ctx.lang} platform={platform} />
    {open && admin && <div className="grid-2 no-print">
      <section className="card stack" id="pay"><h2>{t("Pay now")}</h2>
        {byPhone.length > 0 ? <><p className="muted small">{t("A payment request for what is left comes to the phone. Enter your PIN, and the statement is marked paid as soon as the payment goes through.")}</p>
          {byPhone.some((a) => a.provider === "practice") && <p className="note">{t("Practice mode: no real money moves.")}</p>}
          {waiting ? <p className="note">{t("A payment request is waiting for its answer. Answer it on the phone.")}</p> :
            <ActionForm action={payStatementByPhone}><input type="hidden" name="statement" value={st.id} />{byPhone.length === 1 && <input type="hidden" name="network" value={byPhone[0].provider} />}<div className="fields">{byPhone.length > 1 && <Select label={t("Mobile money service")} name="network" options={byPhone.map((a) => ({ id: a.provider, label: service(a.provider) }))} defaultValue="" blank={t("Choose")} required />}<Input label={t("Mobile money number")} name="phone" type="tel" defaultValue={ctx.school.phone ?? ""} required autoComplete="tel" /></div><div><Submit>{`${t("Send the request to the phone")}: ${fmtMoney(left, st.currency)}`}</Submit></div></ActionForm>}</>
          : <p className="muted small">{t("Paying by phone is not offered for this statement. Use the payment details below.")}</p>}
        {numbers.length > 0 && <><h3>{t("Other ways to pay")}</h3><dl className="facts">{numbers.map((a) => <div key={a.id}><dt>{service(a.provider)}</dt><dd>{a.numbers}{a.settings.receiveName && <><br /><span className="muted small">{a.settings.receiveName}</span></>}</dd></div>)}</dl></>}
        {platform.paymentInstructions && <p className="pre small">{platform.paymentInstructions}</p>}
        <p className="muted small">{t("Use the statement number as the reference")}: <b>{st.number}</b></p></section>
      <section className="card stack" id="report"><h2>{t("Tell us about your payment")}</h2><p className="muted small">{t("Paid another way? Tell us, and the platform checks it against its account before it counts.")}</p>
        <ActionForm action={reportStatementPayment} resetOnOk><input type="hidden" name="statement" value={st.id} /><div className="fields"><Input label={`${t("Amount")} (${st.currency})`} name="amount" type="number" step="0.01" min="0.01" max={left} defaultValue={left} required /><Select label={t("Paid by")} name="method" options={methods} defaultValue="mobile" /><Input label={t("Date")} name="paidOn" type="date" defaultValue={ctx.today} max={ctx.today} required /><Input label={t("Payment reference")} name="reference" required hint={t("Transaction or slip number")} /></div><div><Submit>{t("Send")}</Submit></div></ActionForm></section></div>}
    {v.momo.length > 0 && <section className="card flush no-print"><h2>{t("Payment requests")}</h2><MomoTable rows={v.momo} t={t} tz={ctx.tz} lang={ctx.lang} follow={() => true} empty="" /></section>}
    <section className="card flush"><h2>{t("Payments")}</h2><PaymentTable v={v} t={t} tz={ctx.tz} lang={ctx.lang} /></section></>;
}
