import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { decidePayment } from "@/app/actions/platform";
import { ActionForm, Submit } from "@/components/client";
import { Badge, Empty, Head, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { CYCLES, type Cycle } from "@/lib/access";
import { fmtMoney, fmtMoment } from "@/lib/format";
import { METHODS } from "@/lib/resources";
export default async function Payments() {
  const { db } = await requireOwner(); const rows = await db.select({ p: s.rentPayments, school: s.schools.name }).from(s.rentPayments).innerJoin(s.schools, eq(s.schools.id, s.rentPayments.schoolId)).orderBy(desc(s.rentPayments.createdAt)).limit(300); const wait = rows.filter((r) => r.p.status === "pending"), done = rows.filter((r) => r.p.status !== "pending");
  return <><Head title="Payments" /><h2>To check</h2>{!wait.length && <section className="card"><Empty>No payments are waiting.</Empty></section>}
    {wait.map(({ p, school }) => <section className="card stack" key={p.id}><div className="row between"><h3><Link href={`/platform/schools/${p.schoolId}`}>{school}</Link></h3><b style={{ fontSize: "1.25rem" }}>{fmtMoney(p.amount, p.currency)}</b></div><dl className="facts"><div><dt>Plan</dt><dd>{p.planName}, {CYCLES[p.cycle as Cycle].label.toLowerCase()}</dd></div><div><dt>Paid by</dt><dd>{METHODS[p.method ?? ""] ?? "Not given"}</dd></div><div><dt>Reference</dt><dd>{p.reference}</dd></div><div><dt>Sent</dt><dd>{fmtMoment(p.createdAt)}</dd></div>{p.proofId && <div><dt>Receipt</dt><dd><a href={`/files/${p.proofId}`} target="_blank" rel="noreferrer">Open file</a></dd></div>}</dl>
      <div className="row" style={{ alignItems: "start" }}><ActionForm action={decidePayment} className="stack-s" confirm={`Confirm that ${fmtMoney(p.amount, p.currency)} reached you?`}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="approve" /><div><Submit>Confirm payment</Submit></div></ActionForm><ActionForm action={decidePayment} className="row"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="reject" /><input name="note" placeholder="Why it is rejected" aria-label="Why it is rejected" style={{ width: 230 }} /><Submit className="btn danger">Reject</Submit></ActionForm></div></section>)}
    <section className="card flush"><h2>History</h2><Table head={["Date", "School", "Plan", { num: "Amount" }, "Reference", "Status"]} empty="No payments yet." rows={done.map(({ p, school }) => [fmtMoment(p.decidedAt, "UTC", "en", false), <Link key="a" href={`/platform/schools/${p.schoolId}`}>{school}</Link>, `${p.planName}, ${CYCLES[p.cycle as Cycle].label.toLowerCase()}`, fmtMoney(p.amount, p.currency), p.reference, <Badge key="b" value={p.status}>{p.status === "approved" ? "Confirmed" : "Rejected"}</Badge>])} /></section></>;
}
