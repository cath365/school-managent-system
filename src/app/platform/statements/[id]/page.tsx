import Link from "next/link";
import { notFound } from "next/navigation";
import { answerStatementPayment, cancelStatementAction, recordStatementPayment, takeBackStatementPayment } from "@/app/actions/statements";
import { ActionForm, PrintButton, Submit } from "@/components/client";
import { MomoTable } from "@/components/momo";
import { PaymentTable, StatementPaper } from "@/components/statements";
import { Head, Input, Select } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { fmtMoney, isUuid, today } from "@/lib/format";
import { fromCents } from "@/lib/cents";
import { PAY_METHODS, ZONE, leftCents, statementView } from "@/lib/statements";
export const metadata = { title: "Statement" };
const en = (x: string) => x;
export default async function OwnerStatement({ params }: { params: Promise<{ id: string }> }) {
  const { db, platform } = await requireOwner(); const id = (await params).id; if (!isUuid(id)) notFound();
  const v = await statementView(db, id); if (!v) notFound(); const { st } = v; const now = today(ZONE); const left = fromCents(leftCents(st));
  const act = (p: (typeof v.pays)[number]) => p.status === "pending" ? <div className="row"><ActionForm action={answerStatementPayment} className="row" confirm="Confirm that this money reached your account?"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="approve" /><Submit className="btn primary slim">Confirm</Submit></ActionForm>
      <ActionForm action={answerStatementPayment} className="row"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="reject" /><input name="note" required placeholder="Why it is turned down" aria-label="Why it is turned down" style={{ width: 150 }} /><Submit className="btn danger slim">Turn down</Submit></ActionForm></div>
    : p.status === "approved" ? <ActionForm action={takeBackStatementPayment} className="row" confirm="Take this payment back?"><input type="hidden" name="id" value={p.id} /><input name="why" required placeholder="Why" aria-label="Why" style={{ width: 130 }} /><Submit className="btn danger slim">Take back</Submit></ActionForm> : null;
  return <><Head title={`Statement ${st.number}`} back="/platform/statements" backLabel="Statements"><a className="btn" href={`/platform/statements/export?what=lines&id=${st.id}`}>Download CSV</a><PrintButton>Print</PrintButton></Head>
    <p className="small no-print"><Link href={`/platform/schools/${st.schoolId}`}>{v.school.name}</Link> · issued by {st.issuedBy}{st.cancelledBy ? ` · cancelled by ${st.cancelledBy}` : ""}</p>
    <StatementPaper v={v} t={en} lang="en" platform={platform} />
    {st.status === "issued" && left > 0 && <section className="card stack no-print" id="record"><h2>Record a payment</h2><p className="muted small">Money that reached your account for this statement: a bank transfer, cash or a mobile money transfer. It can&apos;t be more than is left ({fmtMoney(left, st.currency)}).</p>
      <ActionForm action={recordStatementPayment} resetOnOk><input type="hidden" name="statement" value={st.id} /><div className="fields"><Input label={`Amount (${st.currency})`} name="amount" type="number" step="0.01" min="0.01" max={left} defaultValue={left} required /><Select label="Paid by" name="method" options={PAY_METHODS} defaultValue="bank" /><Input label="Date" name="paidOn" type="date" defaultValue={now} max={now} required /><Input label="Reference" name="reference" hint="Transaction or slip number" /></div><div><Submit>Record the payment</Submit></div></ActionForm></section>}
    {v.momo.length > 0 && <section className="card flush no-print"><h2>Payment requests</h2><MomoTable rows={v.momo} t={en} tz={ZONE} lang="en" follow={() => false} empty="" /></section>}
    <section className="card flush"><h2>Payments</h2><PaymentTable v={v} t={en} tz={ZONE} lang="en" act={act} /></section>
    {st.status !== "cancelled" && <section className="card stack no-print"><h2>Cancel this statement</h2><p className="muted small">Only while nothing was paid on it and no later statement follows it. Its payments go back to waiting for a statement, and can be billed again.</p>
      <ActionForm action={cancelStatementAction} className="row" confirm="Cancel this statement?"><input type="hidden" name="statement" value={st.id} /><input name="why" required placeholder="Why" aria-label="Why" style={{ width: 240 }} /><Submit className="btn danger">Cancel the statement</Submit></ActionForm></section>}</>;
}
