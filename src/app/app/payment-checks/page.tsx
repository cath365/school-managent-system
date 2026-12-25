import Link from "next/link";
import { checkSchoolPayments, recordMissedPayment, recountInvoicePaid, resolveSchoolIssue } from "@/app/actions/checks";
import { ActionForm, Submit } from "@/components/client";
import { IssueTable, RunTable } from "@/components/checks";
import { Head, Input } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { addDays, fmtNum } from "@/lib/format";
import { guard } from "@/lib/nav";
import { KINDS, issues, lastRuns, openCounts } from "@/lib/reconcile";
export const metadata = { title: "Payment checks" };
/* Compares the school's online payments with what the payment service says, and its receipts, invoices and refunds with each other. */
export default async function PaymentChecks() {
  const ctx = await requireSchool(guard("payment-checks")); const { t, db, sid } = ctx; const admin = ctx.role === "admin";
  const [open, done, runs, counts] = await Promise.all([issues(db, { schoolId: sid }), issues(db, { schoolId: sid, status: "resolved", limit: 20 }), lastRuns(db, sid), openCounts(db, { schoolId: sid })]);
  const links = (r: (typeof open)[number]) => <>{r.invoice && <Link href={`/app/invoices/${r.x.invoiceId}`}>{t("Invoice")} {r.invoice}</Link>}{r.receipt && <>{r.invoice && <br />}<Link href={`/app/receipts/${r.x.paymentId}`}>{t("Receipt")} {r.receipt}</Link></>}</>;
  const act = (r: (typeof open)[number]) => <div className="stack" style={{ gap: ".4rem" }}>
    {r.x.kind === "missed" && <ActionForm action={recordMissedPayment} className="row" confirm={t("The payment service is asked again. If it still says paid, a receipt is made. Go on?")}><input type="hidden" name="id" value={r.x.id} /><Submit className="btn primary slim">{t("Record the payment")}</Submit></ActionForm>}
    {r.x.kind === "invoice_total" && admin && <ActionForm action={recountInvoicePaid} className="row" confirm={t("Set what the invoice says was paid to what its receipts add up to?")}><input type="hidden" name="id" value={r.x.id} /><Submit className="btn primary slim">{t("Correct it")}</Submit></ActionForm>}
    {r.x.kind === "overpaid" && r.x.invoiceId && admin && <Link className="btn slim" href={`/app/invoices/${r.x.invoiceId}#refund`}>{t("Refund the extra")}</Link>}
    <ActionForm action={resolveSchoolIssue} className="row"><input type="hidden" name="id" value={r.x.id} /><input name="note" required placeholder={t("What was done")} aria-label={t("What was done")} style={{ width: 150 }} /><Submit className="btn slim">{t("Close")}</Submit></ActionForm></div>;
  return <><Head title={t("Payment checks")} />
    <section className="card stack"><p className="muted small">{t("This asks the payment service about each online payment made in these days, and checks that receipts, invoices and refunds add up. It changes nothing by itself except small safe fixes, and it never moves money.")}</p>
      <ActionForm action={checkSchoolPayments} className="row"><Input label={t("From")} name="from" type="date" defaultValue={addDays(ctx.today, -7)} max={ctx.today} required /><Input label={t("To")} name="to" type="date" defaultValue={ctx.today} max={ctx.today} required /><div style={{ alignSelf: "end" }}><Submit className="btn primary">{t("Check the payments")}</Submit></div></ActionForm>
      {counts.length > 0 && <p className="small">{counts.map((c) => `${t(KINDS[c.kind]?.label ?? c.kind)}: ${fmtNum(c.n)}`).join(" · ")}</p>}</section>
    <section className="card flush" id="open"><h2>{t("Problems to look at")}</h2><IssueTable rows={open} t={t} tz={ctx.tz} lang={ctx.lang} links={links} act={act} empty={t("Nothing to look at. Run a check to look again.")} /></section>
    <section className="card flush"><h2>{t("Checks run")}</h2><RunTable rows={runs} t={t} tz={ctx.tz} lang={ctx.lang} /></section>
    {done.length > 0 && <section className="card flush"><h2>{t("Recently closed")}</h2><IssueTable rows={done} t={t} tz={ctx.tz} lang={ctx.lang} links={links} empty="" /></section>}</>;
}
