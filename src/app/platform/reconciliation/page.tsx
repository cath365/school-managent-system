import Link from "next/link";
import { asc } from "drizzle-orm";
import { s } from "@/db";
import { checkAllPayments, ownerRecordMissed, ownerResolveIssue } from "@/app/actions/checks";
import { ActionForm, AutoForm, Submit } from "@/components/client";
import { IssueTable, RunTable } from "@/components/checks";
import { Head, Input, Select } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { addDays, fmtNum, isUuid, today } from "@/lib/format";
import { KINDS, MAX_ASK, issues, lastRuns, openCounts } from "@/lib/reconcile";
export const metadata = { title: "Payment checks" };
const ZONE = "Africa/Lusaka";
const en = (x: string) => x;
/* The owner's view of payment checks across every school, and of the platform's own rent and purchase payments. */
export default async function Reconciliation({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { db } = await requireOwner(); const q = await searchParams; const now = today(ZONE);
  const school = isUuid(q.school) ? q.school : null; const kind = q.kind && q.kind in KINDS ? q.kind : null;
  const [schools, open, done, runs, counts] = await Promise.all([db.select({ id: s.schools.id, name: s.schools.name }).from(s.schools).orderBy(asc(s.schools.name)),
    issues(db, { schoolId: school, kind, owner: true, limit: 300 }), issues(db, { schoolId: school, kind, owner: true, status: "resolved", limit: 30 }), lastRuns(db, school, 12), openCounts(db, { schoolId: school, owner: true })]);
  const links = (r: (typeof open)[number]) => <>{r.x.schoolId && <Link href={`/platform/schools/${r.x.schoolId}`}>{r.school}</Link>}{r.invoice && <><br />Invoice {r.invoice}</>}{r.receipt && <><br />Receipt {r.receipt}</>}{!r.x.schoolId && r.kind2 && <>{r.kind2 === "rent" ? "Plan payment" : r.kind2 === "statement" ? "Statement payment" : "Purchase"}</>}</>;
  const act = (r: (typeof open)[number]) => <div className="stack" style={{ gap: ".4rem" }}>
    {r.x.kind === "missed" && !r.x.schoolId && <ActionForm action={ownerRecordMissed} className="row" confirm="The payment service is asked again. If it still says paid, the payment is recorded. Go on?"><input type="hidden" name="id" value={r.x.id} /><Submit className="btn primary slim">Record the payment</Submit></ActionForm>}
    {r.x.kind === "missed" && r.x.schoolId && <span className="muted small">The school records this from its Payment checks page.</span>}
    <ActionForm action={ownerResolveIssue} className="row"><input type="hidden" name="id" value={r.x.id} /><input name="note" required placeholder="What was done" aria-label="What was done" style={{ width: 150 }} /><Submit className="btn slim">Close</Submit></ActionForm></div>;
  return <><Head title="Payment checks" />
    <section className="card stack"><p className="muted small">Asks Lenco, Bila, Flutterwave and Stripe about each online payment made in these days, read-only, and checks that receipts, invoices, refunds and commission records add up. At most {MAX_ASK} payments are asked about per check; practice and hand-confirmed payments are not asked about. It never moves money. The only changes it makes by itself are adding a missing commission record and noting a Lenco fee it learned.</p>
      <ActionForm action={checkAllPayments} className="row"><Select label="School" name="school" blank="Every school" defaultValue={school ?? ""} options={schools.map((x) => ({ id: x.id, label: x.name }))} /><Input label="From" name="from" type="date" defaultValue={addDays(now, -7)} max={now} required /><Input label="To" name="to" type="date" defaultValue={now} max={now} required /><div style={{ alignSelf: "end" }}><Submit className="btn primary">Check the payments</Submit></div></ActionForm></section>
    <AutoForm><div><label htmlFor="school">Show school</label><select id="school" name="school" defaultValue={school ?? ""}><option value="">Every school</option>{schools.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
      <div><label htmlFor="kind">Problem</label><select id="kind" name="kind" defaultValue={kind ?? ""}><option value="">Every kind</option>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div></AutoForm>
    {counts.length > 0 && <p className="small">{counts.map((c) => `${KINDS[c.kind]?.label ?? c.kind}: ${fmtNum(c.n)}`).join(" · ")}</p>}
    <section className="card flush" id="open"><h2>Problems to look at</h2><IssueTable rows={open} t={en} tz={ZONE} lang="en" school links={links} act={act} empty="Nothing to look at. Run a check to look again." /></section>
    <section className="card flush"><h2>Checks run</h2><RunTable rows={runs} t={en} tz={ZONE} lang="en" /></section>
    {done.length > 0 && <section className="card flush"><h2>Recently closed</h2><IssueTable rows={done} t={en} tz={ZONE} lang="en" school links={links} empty="" /></section>}</>;
}
