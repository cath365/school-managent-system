import Link from "next/link";
import { asc } from "drizzle-orm";
import { s } from "@/db";
import { answerStatementPayment, issueStatements } from "@/app/actions/statements";
import { ActionForm, AutoForm, Submit } from "@/components/client";
import { StateBadge } from "@/components/statements";
import { Head, Input, Select, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { addDays, fmtDay, fmtMoney, isUuid, today } from "@/lib/format";
import { fromCents } from "@/lib/cents";
import { DUE_DAYS, PAY_METHODS, STATES, ZONE, isMonth, lastMonth, leftCents, monthName, openBalances, pendingPayments, statementList } from "@/lib/statements";
export const metadata = { title: "Statements" };
/* The owner's monthly statements: made once a month has ended, then settled by the schools' payments. */
export default async function Statements({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { db } = await requireOwner(); const q = await searchParams; const now = today(ZONE); const en = (x: string) => x;
  const school = isUuid(q.school) ? q.school : null; const month = isMonth(q.month) ? q.month : null; const status = q.status && (q.status in STATES) ? q.status : null;
  const months: string[] = []; for (let m = lastMonth(now), i = 0; i < 18; i++, m = lastMonth(`${m}-01`)) months.push(m);
  const [schools, rows, open, pending] = await Promise.all([db.select({ id: s.schools.id, name: s.schools.name }).from(s.schools).orderBy(asc(s.schools.name)), statementList(db, { schoolId: school, month, status }), openBalances(db), pendingPayments(db)]);
  const query = new URLSearchParams(Object.entries({ school, month, status }).filter(([, v]) => v) as [string, string][]).toString();
  return <><Head title="Statements"><a className="btn" href={`/platform/statements/export?what=list${query ? `&${query}` : ""}`}>Download CSV</a></Head>
    <p className="muted small">Each school gets a statement of the commission it owes for a month once the month has ended, in each currency it was paid in. A statement bills each payment once. Refunds and cancelled receipts after that show on the next statement as adjustments, and anything paid beyond what was asked is credit for the next one. Test payments are never billed.</p>
    {open.length > 0 && <div className="tiles">{open.map((o) => <div key={o.currency} className={`tile ${o.overdue ? "coral" : "blue"}`}><b>{fmtMoney(o.left, o.currency)}</b><span>To be paid by schools</span><small>{o.n} statement{o.n === 1 ? "" : "s"} open{o.overdue ? `, ${o.overdue} overdue` : ""}</small></div>)}</div>}
    <section className="card stack" id="issue"><h2>Make statements</h2>
      <ActionForm action={issueStatements} className="row" confirm="Make the statements for this month? Each school is told it has a new statement."><Select label="Month" name="month" options={months.map((m) => ({ id: m, label: monthName(m) }))} defaultValue={months[0]} />
        <Select label="School" name="school" blank="Every school with commission to bill" defaultValue="" options={schools.map((x) => ({ id: x.id, label: x.name }))} /><Input label="Due on" name="dueOn" type="date" defaultValue={addDays(now, DUE_DAYS)} min={now} required /><div style={{ alignSelf: "end" }}><Submit className="btn primary">Make statements</Submit></div></ActionForm>
      <p className="muted small">Making them again for the same month does nothing for schools that already have one. Months go in order: a school's statement for a month can't be made after a later month's.</p></section>
    {pending.length > 0 && <section className="card flush" id="pending"><h2>Payments schools reported</h2><Table head={["School", "Statement", "Paid on", "Paid by", "Reference", { num: "Amount" }, ""]}
      rows={pending.map(({ p, number, school: name }) => [name, <Link key="n" href={`/platform/statements/${p.statementId}`}>{number}</Link>, fmtDay(p.paidOn), PAY_METHODS[p.method] ?? p.method, p.reference, fmtMoney(p.amount, p.currency),
        <div key="a" className="row"><ActionForm action={answerStatementPayment} className="row" confirm="Confirm that this money reached your account?"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="approve" /><Submit className="btn primary slim">Confirm</Submit></ActionForm>
          <ActionForm action={answerStatementPayment} className="row"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="reject" /><input name="note" required placeholder="Why it is turned down" aria-label="Why it is turned down" style={{ width: 160 }} /><Submit className="btn danger slim">Turn down</Submit></ActionForm></div>])} /></section>}
    <AutoForm><div><label htmlFor="month">Month</label><select id="month" name="month" defaultValue={month ?? ""}><option value="">Every month</option>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select></div>
      <div><label htmlFor="school">School</label><select id="school" name="school" defaultValue={school ?? ""}><option value="">Every school</option>{schools.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
      <div><label htmlFor="status">Status</label><select id="status" name="status" defaultValue={status ?? ""}><option value="">Any</option>{Object.entries(STATES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div></AutoForm>
    <section className="card flush"><Table head={["Statement", "School", "Month", "Due on", { num: "Payments" }, { num: "Total" }, { num: "Paid" }, { num: "Left to pay" }, "Status"]} empty="No statements yet. Make them once a month has ended."
      rows={rows.map(({ st, school: name }) => { const money = (n: number) => fmtMoney(n, st.currency); return [<Link key="n" href={`/platform/statements/${st.id}`}><b>{st.number}</b></Link>, name, monthName(st.month), fmtDay(st.dueOn), st.payments, money(st.total), money(st.paid), st.status === "cancelled" ? "" : money(fromCents(leftCents(st))), <StateBadge key="s" st={st} t={en} />]; })} /></section>
    </>;
}
