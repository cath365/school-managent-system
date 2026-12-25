import Link from "next/link";
import { asc } from "drizzle-orm";
import { s } from "@/db";
import { backfillCommission, endCommissionAgreement, saveCommissionAgreement } from "@/app/actions/commission";
import { ActionForm, Submit } from "@/components/client";
import { Badge, Head, Input, Select, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { CHANNEL, MODELS, allAgreements, commissionRecords, commissionTotals, describeRule, describeTypes } from "@/lib/commission";
import { CHARGE_TYPES } from "@/lib/charges";
import { fmtMoney, isUuid, today } from "@/lib/format";
export const metadata = { title: "Commission" };

export default async function Commission({ searchParams }: { searchParams: Promise<{ school?: string }> }) {
  const { db, platform } = await requireOwner(); const q = await searchParams; const only = isUuid(q.school) ? q.school : undefined; const day = today("UTC");
  const [schools, agreements, totals, records] = await Promise.all([db.select({ id: s.schools.id, name: s.schools.name, currency: s.schools.currency }).from(s.schools).orderBy(asc(s.schools.name)), allAgreements(db), commissionTotals(db, only), commissionRecords(db, { schoolId: only })]);
  const current = agreements.filter(({ a }) => !a.endsOn || a.endsOn >= day), past = agreements.filter(({ a }) => a.endsOn && a.endsOn < day);
  const sum = (status: string, test: boolean) => totals.filter((x) => x.status === status && x.test === test).map((x) => fmtMoney(x.commission, x.currency)).join(" + ") || fmtMoney(0, platform.currency);
  const school = only && schools.find((x) => x.id === only); const kept = school ? school.currency : platform.currency;
  const terms = (a: (typeof agreements)[number]["a"]) => <>{describeRule(a)}<br /><span className="muted small">{describeTypes(a.types)}{a.includeManual ? ". Also payments recorded by hand" : ". Online payments only"}</span></>;
  const until = (a: (typeof agreements)[number]["a"]) => (a.startsOn <= "2000-01-01" ? "From the start" : a.startsOn) + (a.endsOn ? ` to ${a.endsOn}` : "");
  return <><Head title={school ? `Commission: ${school.name}` : "Commission"} {...(school && { back: "/platform/commission", backLabel: "Every school" })} />
    <p className="muted">Parents pay school fees into each school's own account, so the money is never held here. For every payment that earns you a commission, one record says what the school owes you for it, under the agreement in force that day.</p>
    <div className="tiles"><div className="tile green"><b>{sum("owed", false)}</b><span>Owed to you</span><small>Real payments, not reversed</small></div><div className="tile sky"><b>{sum("reversed", false)}</b><span>Reversed</span><small>Their receipt was cancelled</small></div><div className="tile coral"><b>{sum("owed", true)}</b><span>Test payments</span><small>Test keys or a sandbox: nothing is owed</small></div></div>

    <section className="card flush"><h2>Agreements in force</h2><Table head={["For", "Terms", "Dates", ""]} empty="No agreement: online payments are recorded, but no commission is owed." rows={current.map(({ a, school: n }) => [a.schoolId ? <Link key="s" href={`/platform/commission?school=${a.schoolId}`}><b>{n}</b></Link> : <b key="s">Every other school</b>, terms(a), until(a),
      <ActionForm key="e" action={endCommissionAgreement} className="row" confirm={a.schoolId ? "End this school's own agreement? The school then follows the agreement for every school." : "End the agreement for every school? Schools without their own then owe no commission."}><input type="hidden" name="id" value={a.id} /><input type="date" name="lastDay" defaultValue={day} aria-label="Last day" style={{ width: 150 }} /><Submit className="btn">End</Submit></ActionForm>])} /></section>

    <section className="card" id="new"><h2>New agreement</h2><p className="muted small" style={{ marginBottom: "1rem" }}>A new agreement ends the one it replaces the day before it starts. Commission already recorded keeps the terms it was made with. The fixed, smallest and largest amounts count per payment, so a parent who pays in three parts makes three payments.</p>
      <ActionForm action={saveCommissionAgreement}><div className="fields">
        <Select label="For" name="school" options={[{ id: "", label: "Every school without its own agreement" }, ...schools.map((x) => ({ id: x.id, label: `${x.name} (${x.currency})` }))]} defaultValue={only ?? ""} />
        <Select label="How it is worked out" name="model" options={MODELS} defaultValue="percent" />
        <Input label="Percentage" name="percent" type="number" step="0.0001" min={0} max={100} hint="Such as 1.5 for 1.5%. Not used for a fixed amount only." />
        <Input label="Fixed amount per payment" name="fixed" type="number" step="0.01" min={0} hint="Not used for a percentage only." />
        <Input label="Smallest commission per payment" name="minimum" type="number" step="0.01" min={0} hint="Optional" />
        <Input label="Largest commission per payment" name="maximum" type="number" step="0.01" min={0} hint="Optional" />
        <Input label="Currency of these amounts" name="currency" defaultValue={kept} required maxLength={3} hint="Payments in another currency use only the percentage" />
        <Input label="Starts on" name="startsOn" type="date" defaultValue={day} required />
        <Input label="Note" name="note" wide hint="Optional, such as what was agreed with the school and when" />
      </div>
        <fieldset className="stack-s" style={{ border: 0, padding: 0, margin: "1rem 0" }}><legend><b>Kinds of charge it covers</b></legend><div className="row" style={{ flexWrap: "wrap" }}>{Object.entries(CHARGE_TYPES).map(([k, v]) => <label className="check" key={k}><input type="checkbox" name="types" value={k} defaultChecked /> {v}</label>)}</div></fieldset>
        <label className="check" style={{ marginBottom: "1rem" }}><input type="checkbox" name="includeManual" /> Also payments the school records by hand: cash, bank transfers and codes parents report</label>
        <div><Submit>Save agreement</Submit></div></ActionForm></section>

    <section className="card"><h2>Past payments</h2><p className="muted small" style={{ marginBottom: "1rem" }}>Works out the commission on receipts made before commission was recorded, each under the agreement that was in force on its day. Receipts that already have a record are left alone, so running it twice adds nothing twice. Cancelled receipts get a reversed record.</p>
      <ActionForm action={backfillCommission} confirm="Work out commission on every past payment that has no record yet?"><div><Submit className="btn">Work out commission on past payments</Submit></div></ActionForm></section>

    <section className="card flush"><h2>Commission records{school ? `: ${school.name}` : ""}</h2><p className="muted small" style={{ padding: "0 1.15rem" }}>The latest 200. <a href={`/platform/revenue${only ? `?school=${only}` : ""}`}>Revenue</a> has them all, with filters, totals and exports.</p><Table head={["Day", "School", "Receipt", "How paid", { num: "Paid" }, { num: "Service fee" }, { num: "Covered" }, { num: "Commission" }, { num: "School keeps" }, "Status"]} empty="No commission recorded yet."
      rows={records.map(({ c, school: n, receipt }) => { const m = (x: number) => fmtMoney(x, c.currency); return [c.paidOn, <Link key="s" href={`/platform/commission?school=${c.schoolId}`}>{n}</Link>, receipt, CHANNEL[c.channel] ?? c.channel,
        <span key="g">{m(c.gross)}{c.excess > 0 && <><br /><span className="muted small">{m(c.excess)} more than owed</span></>}</span>, c.providerFee > 0 ? <span key="f">{m(c.providerFee)}<br /><span className="muted small">paid by the payer</span></span> : <span key="f" className="muted small">Not known</span>,
        m(c.base), <b key="c">{m(c.commission)}</b>, m(c.schoolNet),
        <span key="st"><Badge value={c.status === "owed" && !c.test ? "approved" : c.status === "reversed" ? "cancelled" : "pending"}>{c.status === "reversed" ? "Reversed" : c.test ? "Test, not owed" : "Owed"}</Badge>{c.source === "backfill" && <><br /><span className="muted small">Worked out later</span></>}{(c.note || c.reverseReason) && <><br /><span className="muted small">{c.reverseReason ?? c.note}</span></>}</span>]; })} /></section>
    {past.length > 0 && <section className="card flush"><h2>Past agreements</h2><Table head={["For", "Terms", "Dates"]} rows={past.map(({ a, school: n }) => [a.schoolId ? n : "Every other school", terms(a), until(a)])} /></section>}</>;
}
