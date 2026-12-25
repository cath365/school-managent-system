import Link from "next/link";
import { asc } from "drizzle-orm";
import { BadgeCheck, Building2, CircleDollarSign, Clock, Download, Receipt, RotateCcw, Wallet } from "lucide-react";
import { s } from "@/db";
import { Columns } from "@/components/client";
import { Badge, Empty, Head, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { CHANNEL } from "@/lib/commission";
import { CHARGE_TYPES } from "@/lib/charges";
import { fmtDay, fmtMoney, fmtNum, today } from "@/lib/format";
import { GROUPS, MAX_BARS, PAY_STATUSES, PER_PAGE, STATUSES, ZONE, byProvider, bySchool, byType, currencies, filterQuery, paymentPage, readFilters, series, statusOf, summary, type Group } from "@/lib/revenue";
export const metadata = { title: "Revenue" };

const TONE: Record<string, string> = { owed: "pending", settled: "settled", reversed: "cancelled", test: "trial" };
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const monthEnd = (d: string) => { const x = new Date(`${monthStart(d)}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return x.toISOString().slice(0, 10); };

/** What the platform earns from school payments, from the commission ledger. School money is shown beside it, never added to it. */
export default async function Revenue({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { db, platform } = await requireOwner(); const f = readFilters(await searchParams);
  const [money, schools] = await Promise.all([currencies(db), db.select({ id: s.schools.id, name: s.schools.name }).from(s.schools).orderBy(asc(s.schools.name))]);
  if (!money.length) return <><Head title="Revenue" /><section className="card"><Empty>No school has received a payment that earns a commission yet. When parents pay fees online, what each payment earns you shows up here.</Empty></section></>;
  f.currency = f.currency && money.includes(f.currency) ? f.currency : money.includes(platform.currency) ? platform.currency : money[0];
  const [t, trend, providers, types, school, pays] = await Promise.all([summary(db, f), series(db, f), byProvider(db, f), byType(db, f), bySchool(db, f, { offset: (f.spage - 1) * PER_PAGE }), paymentPage(db, f)]);
  const m = (n: number) => fmtMoney(n, f.currency!); const go = (c: Parameters<typeof filterQuery>[1] = {}) => `/platform/revenue${filterQuery(f, { page: null, spage: null, ...c })}`;
  const out = (what: string, c: Parameters<typeof filterQuery>[1] = {}) => { const q = filterQuery({ ...f, page: 1, spage: 1 }, c); return `/platform/revenue/export${q ? `${q}&` : "?"}what=${what}`; };
  const now = today(ZONE), y = now.slice(0, 4), lastMonth = monthStart(new Date(Date.parse(`${monthStart(now)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));
  const ranges: [string, string | null, string | null][] = [["All time", null, null], ["This month", monthStart(now), now], ["Last month", lastMonth, monthEnd(lastMonth)], ["This year", `${y}-01-01`, now], [`Last year`, `${Number(y) - 1}-01-01`, `${Number(y) - 1}-12-31`]];
  const shown = trend.slice(-MAX_BARS); const narrowed = !!(f.school || f.provider || f.type || f.status || f.pay);
  const onlySchool = f.school && schools.find((x) => x.id === f.school);
  const pages = (n: number, at: number, key: "page" | "spage") => n > PER_PAGE && <div className="row between small"><span className="muted">{fmtNum(n)} in total</span><span className="row">{at > 1 && <Link className="btn slim" href={go({ [key]: at - 1 })}>Previous</Link>}Page {at} / {Math.ceil(n / PER_PAGE)}{at * PER_PAGE < n && <Link className="btn slim" href={go({ [key]: at + 1 })}>Next</Link>}</span></div>;
  const opt = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => <option key={k} value={k}>{v}</option>);

  return <><Head title={onlySchool ? `Revenue: ${onlySchool.name}` : "Revenue"} {...(onlySchool && { back: go({ school: null }), backLabel: "Every school" })}>
      <details className="menu" id="export"><summary className="btn"><Download size={16} /> Export</summary><div className="stack-s">
        <a href={out("overview")} download>Platform revenue, {GROUPS[f.group].toLowerCase()} (CSV)</a><a href={out("schools")} download>Revenue by school (CSV)</a>
        <a href={out("transactions")} download>{onlySchool ? `${onlySchool.name}: payments` : "Payments"} (CSV)</a><a href={out("monthly")} download>Monthly commission report (CSV)</a></div></details>
    </Head>
    <p className="muted">Parents pay fees straight into each school&apos;s own account. <b>Payment volume</b> is that school money: it is shown so you can see what your commission was earned on, and it is never your revenue. <b>Commission</b> is what schools owe you, as each payment&apos;s record says, under the agreement in force that day. Days are the school&apos;s day of payment; today in Zambia is {fmtDay(now)}.</p>

    {money.length > 1 && <nav className="tabs" aria-label="Currency">{money.map((c) => <Link key={c} href={`/platform/revenue${filterQuery({ ...f, currency: c, page: 1, spage: 1 })}`} aria-current={c === f.currency ? "page" : undefined}>{c}</Link>)}</nav>}
    <section className="card stack-s" aria-label="Filters">
      <div className="row small">{ranges.map(([l, a, b]) => { const on = f.from === a && f.to === b; return <Link key={l} className={`btn slim${on ? " primary" : ""}`} aria-current={on ? "true" : undefined} href={go({ from: a, to: b })}>{l}</Link>; })}</div>
      <form method="get" action="/platform/revenue" className="filters" id="filters">
        <input type="hidden" name="currency" value={f.currency} /><input type="hidden" name="group" value={f.group} />
        <div><label htmlFor="f-school">School</label><select id="f-school" name="school" defaultValue={f.school ?? ""}><option value="">Every school</option>{schools.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div><label htmlFor="f-provider">Paid through</label><select id="f-provider" name="provider" defaultValue={f.provider ?? ""}><option value="">Any way</option>{opt(CHANNEL)}</select></div>
        <div><label htmlFor="f-type">Kind of charge</label><select id="f-type" name="type" defaultValue={f.type ?? ""}><option value="">Any kind</option>{opt(CHARGE_TYPES)}</select></div>
        <div><label htmlFor="f-from">From</label><input id="f-from" type="date" name="from" defaultValue={f.from ?? ""} /></div>
        <div><label htmlFor="f-to">To</label><input id="f-to" type="date" name="to" defaultValue={f.to ?? ""} /></div>
        <div><label htmlFor="f-status">Commission</label><select id="f-status" name="status" defaultValue={f.status ?? ""}><option value="">Any status</option>{opt(STATUSES)}</select></div>
        <div><label htmlFor="f-pay">Receipt</label><select id="f-pay" name="pay" defaultValue={f.pay ?? ""}><option value="">Any</option>{opt(PAY_STATUSES)}</select></div>
        <div className="grow"><label htmlFor="f-q">Search</label><input id="f-q" type="search" name="q" defaultValue={f.q} placeholder="School, student, receipt, invoice or reference" /></div>
        <div className="row"><button className="btn primary">Show</button>{(narrowed || f.q || f.from || f.to) && <Link className="btn" href={`/platform/revenue${filterQuery({ ...f, school: null, provider: null, type: null, from: null, to: null, status: null, pay: null, q: "", page: 1, spage: 1 })}`}>Clear</Link>}</div>
      </form>
      {(f.from || f.to) && <p className="small muted">From {f.from ? fmtDay(f.from) : "the start"} to {f.to ? fmtDay(f.to) : "today"}.{f.type ? " Payments that include this kind of charge; the table by kind of charge shows its own part." : ""}</p>}
    </section>

    <h2 className="small muted" style={{ margin: "0 0 -.4rem" }}>Your revenue</h2>
    <div className="tiles" id="revenue">
      <div className="tile green"><b>{m(t.net)}</b><span>Commission earned</span><small>{m(t.gross)} recorded, less {m(t.reversed)} reversed{t.refundedCommission > 0 ? ` and ${m(t.refundedCommission)} given back for refunds` : ""}</small><Wallet size={92} strokeWidth={1.6} aria-hidden /></div>
      <div className="tile coral"><b>{m(t.owed)}</b><span>Owed to you now</span><small>Not yet settled by the schools</small><Clock size={92} strokeWidth={1.6} aria-hidden /></div>
      <div className="tile blue"><b>{m(t.settled)}</b><span>Settled</span><small>Paid to you by the schools</small><BadgeCheck size={92} strokeWidth={1.6} aria-hidden /></div>
      <div className="tile sky"><b>{m(t.reversed + t.refundedCommission)}</b><span>Reversed or refunded</span><small>{fmtNum(t.reversals)} receipt{t.reversals === 1 ? "" : "s"} cancelled{t.refunds > 0 ? `, ${fmtNum(t.refunds)} refunded` : ""}</small><RotateCcw size={92} strokeWidth={1.6} aria-hidden /></div>
    </div>
    <h2 className="small muted" style={{ margin: "0 0 -.4rem" }}>School payments it was earned on (school money, not yours)</h2>
    <div className="tiles" id="volume">
      <div className="tile neutral"><b>{m(t.volume)}</b><span>Payment volume</span><small>{m(t.base)} of it earns commission{t.excess > 0 ? `; ${m(t.excess)} was paid beyond what was owed` : ""}{t.refundedVolume > 0 ? `; ${m(t.refundedVolume)} was paid back` : ""}</small><CircleDollarSign size={92} strokeWidth={1.6} aria-hidden /></div>
      <div className="tile neutral"><b>{fmtNum(t.payments)}</b><span>Successful payments</span><small>Not counting cancelled receipts</small><Receipt size={92} strokeWidth={1.6} aria-hidden /></div>
      <div className="tile neutral"><b>{fmtNum(t.schools)}</b><span>Schools taking part</span><small>With at least one such payment</small><Building2 size={92} strokeWidth={1.6} aria-hidden /></div>
      <div className="tile neutral"><b>{m(t.average)}</b><span>Average commission</span><small>Per successful payment</small><Wallet size={92} strokeWidth={1.6} aria-hidden /></div>
    </div>
    {(t.tests > 0 || t.feeUnknown > 0) && <p className="small muted" id="left-out">{t.tests > 0 && <>{fmtNum(t.tests)} test payment{t.tests === 1 ? "" : "s"} ({m(t.testVolume)}, made with test keys or a sandbox) {t.tests === 1 ? "is" : "are"} left out of every amount. </>}{t.feeUnknown > 0 && <>The provider&apos;s fee is not known yet for {fmtNum(t.feeUnknown)} online payment{t.feeUnknown === 1 ? "" : "s"}; it is shown as not known rather than guessed.</>}</p>}

    <section className="card stack-s" id="trend">
      <div className="row between"><h2 style={{ margin: 0 }}>Commission earned, {GROUPS[f.group].toLowerCase()}</h2><nav className="row" aria-label="Period">{(Object.keys(GROUPS) as Group[]).map((g) => <Link key={g} className={`btn slim${g === f.group ? " primary" : ""}`} aria-current={g === f.group ? "page" : undefined} href={go({ group: g })}>{GROUPS[g]}</Link>)}</nav></div>
      {trend.length > shown.length && <p className="small muted">The last {MAX_BARS} of {trend.length} periods. The export has them all.</p>}
      {f.group === "term" && <p className="small muted">Terms follow Zambia&apos;s school year: January to April, May to August, September to December.</p>}
      {shown.every((x) => x.gross === 0 && x.volume === 0) ? <Empty>Nothing was earned in these periods.</Empty> : <>
        <Columns caption={`Commission earned, ${GROUPS[f.group].toLowerCase()}`} tableLabel="Show as a table" labels={shown.map((x) => x.short)} format={{ currency: f.currency }} series={[{ name: "Commission earned", color: "#0e8a55", values: shown.map((x) => x.net) }]} />
        <h3 className="small">Payment volume it was earned on (school money)</h3>
        <Columns caption={`Payment volume, ${GROUPS[f.group].toLowerCase()}`} tableLabel="Show as a table" labels={shown.map((x) => x.short)} format={{ currency: f.currency }} series={[{ name: "Payment volume", color: "#2f6fd6", values: shown.map((x) => x.volume) }]} />
      </>}
      <details id="periods"><summary className="muted small" style={{ cursor: "pointer" }}>Every period, with what was reversed</summary>
        <Table head={["Period", { num: "Payments" }, { num: "Payment volume" }, { num: "Commission recorded" }, { num: "Reversed" }, { num: "Commission earned" }]} rows={[...trend].reverse().map((x) => [x.label, fmtNum(x.payments), m(x.volume), m(x.gross), m(x.reversed), <b key="n">{m(x.net)}</b>])} /></details>
    </section>

    <div className="grid-2">
      <section className="card flush" id="providers"><h2>By way of paying</h2><Table empty="Nothing in these filters." head={["Paid through", { num: "Payments" }, { num: "Payment volume" }, { num: "Commission earned" }]} rows={providers.map((x) => [<Link key="p" href={go({ provider: x.channel })}>{x.name}</Link>, fmtNum(x.payments), m(x.volume), <b key="n">{m(x.net)}</b>])} /></section>
      <section className="card flush" id="types"><h2>By kind of charge</h2><Table empty="Nothing in these filters." head={["Kind of charge", { num: "Payments" }, { num: "Paid towards it" }, { num: "Commission earned" }]} rows={types.map((x) => [<Link key="t" href={go({ type: x.type })}>{x.name}</Link>, fmtNum(x.payments), m(x.volume), <b key="n">{m(x.net)}</b>])} /></section>
    </div>

    <section className="card flush" id="schools"><h2>Schools</h2>
      <Table empty={f.q ? `No school matches “${f.q}”.` : "No school in these filters."} head={["School", { num: "Payments" }, { num: "Payment volume" }, { num: "Commission earned" }, { num: "Owed" }, { num: "Settled" }, { num: "Reversed" }, "Latest payment", ""]}
        rows={school.rows.map((x) => [<span key="n"><Link href={go({ school: x.id })}><b>{x.name}</b></Link>{x.tests > 0 && <><br /><span className="muted small">{fmtNum(x.tests)} test payment{x.tests === 1 ? "" : "s"}, not counted</span></>}</span>, fmtNum(x.payments), m(x.volume), <b key="e">{m(x.net)}</b>, m(x.owed), m(x.settled), m(x.reversed), x.last ? fmtDay(x.last) : "—",
          <span key="a" className="row small"><Link href={go({ school: x.id })}>Payments</Link><a href={out("transactions", { school: x.id })} download>CSV</a></span>])} />
      {pages(school.total, f.spage, "spage")}</section>

    <section className="card flush" id="payments"><h2>Payments{onlySchool ? ` at ${onlySchool.name}` : ""}</h2>
      <Table empty="No payment matches these filters." head={["Day", "School", "Student and invoice", "Receipt", "Paid through", { num: "Paid" }, { num: "Commission on" }, { num: "Commission" }, "Provider's fee", "Status"]}
        rows={pays.rows.map((r) => [<span key="d" style={{ whiteSpace: "nowrap" }}>{fmtDay(r.paidOn)}</span>, <Link key="s" href={go({ school: r.schoolId })}>{r.school}</Link>,
          <span key="i">{r.student ?? "—"}<br /><span className="muted small">{r.invoice ?? "—"}{(r.categories as { type: string; amount: number }[]).filter((c) => c.amount > 0).length ? ` · ${(r.categories as { type: string; amount: number }[]).filter((c) => c.amount > 0).map((c) => CHARGE_TYPES[c.type] ?? c.type).join(", ")}` : ""}</span></span>,
          <span key="r" style={{ whiteSpace: "nowrap" }}>{r.receipt}{r.reference && <><br /><span className="muted small">{r.reference}</span></>}</span>, CHANNEL[r.channel] ?? r.channel,
          <span key="g">{m(r.gross)}{r.excess > 0 && <><br /><span className="muted small">{m(r.excess)} beyond what was owed</span></>}{r.refunded > 0 && <><br /><span className="muted small">{m(r.refunded)} paid back</span></>}</span>, m(r.base),
          <span key="c"><b>{m(r.commission - r.commissionRefunded)}</b>{r.commissionRefunded > 0 && <><br /><span className="muted small">of {m(r.commission)}; {m(r.commissionRefunded)} given back</span></>}</span>, <span key="f" className="small">{r.online && r.feePaidBy ? <>{m(r.providerFee)}<br /><span className="muted">paid by the payer</span></> : r.online ? <span className="muted">Not known yet</span> : <span className="muted">None</span>}</span>,
          <span key="st"><Badge value={TONE[statusOf(r)]}>{STATUSES[statusOf(r)]}</Badge><br /><span className="muted small">{r.voided ? "Receipt cancelled" : "Paid"}{r.source === "backfill" ? ", worked out later" : ""}</span></span>])} />
      {pages(pays.total, f.page, "page")}</section>
  </>;
}
