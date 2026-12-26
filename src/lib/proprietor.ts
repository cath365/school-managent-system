import "server-only";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { s, type DB } from "@/db";
import type { Ctx } from "@/lib/core";
import { addDays } from "@/lib/format";
import { getSettings, type Settings } from "@/lib/approvals";
import { METHODS } from "@/lib/resources";
import { KINDS, lastRuns, openCounts } from "@/lib/reconcile";

/** How a receipt came in, for reconciliation: a payment service, a code a parent reported, or by hand with a way of paying. */
export const HOW: Record<string, string> = { reported: "Code reported by a parent", lenco: "Lenco", bila: "Bila", flutterwave: "Flutterwave", stripe: "Card (Stripe)", mtn: "MTN Mobile Money", airtel: "Airtel Money", mpesa: "M-Pesa" };
export const howLabel = (h: string, t: (x: string) => string) => h.startsWith("hand:") ? `${t("Recorded by hand")}: ${t(METHODS[h.slice(5)] ?? h.slice(5))}` : t(HOW[h] ?? h);

/* The school's money as its proprietor sees it: the dashboard, its alerts, the financial activity timeline and the financial reports.
   Everything is read from the records the school already keeps (receipts, online payments, invoices, expenses, other income, payslips)
   and from the money record history, every query limited to the signed-in person's own school. Nothing here changes anything.

   Money in: receipts that weren't cancelled, less refunds that weren't cancelled on the day they were paid back (school fees), and other income. Money out: paid expenses (reversals count against them) and
   paid salaries. Expenses that are only approved, or waiting, are shown apart and are never money out. */

type Q = Pick<Ctx, "db" | "sid" | "today" | "tz">;
export type Range = { from: string; to: string };
const rows = (r: any) => ((r?.rows ?? r) as any[]);
const n = (x: unknown) => Math.round(Number(x ?? 0) * 100) / 100;
const between = (col: any, r: Range) => sql`${col} between ${r.from} and ${r.to}`;
const P = s.payments, E = s.expenses, O = s.otherIncome, I = s.invoices, M = s.momoPayments, W = s.payslips, RF = s.refunds;
/** A receipt matched to a payment service's own record: paid online and confirmed by the service, not reported by a parent or typed in. */
const MATCHED = sql`exists (select 1 from ${M} where ${M.paymentId} = ${P.id} and ${M.status} = 'paid' and ${M.provider} not in ('manual', 'practice'))`;

/* ------------------------------------------------------------------------ periods */

/** The school's current term and year as the school set them, or the calendar month and year when it hasn't. */
export async function periods(q: Q) {
  const [term] = await q.db.select({ name: s.terms.name, from: s.terms.startsOn, to: s.terms.endsOn }).from(s.terms).where(and(eq(s.terms.schoolId, q.sid), eq(s.terms.isCurrent, true))).limit(1);
  const [year] = await q.db.select({ name: s.years.name, from: s.years.startsOn, to: s.years.endsOn }).from(s.years).where(and(eq(s.years.schoolId, q.sid), eq(s.years.isCurrent, true))).limit(1);
  const y = q.today.slice(0, 4);
  return {
    today: { from: q.today, to: q.today }, month: { from: `${q.today.slice(0, 7)}-01`, to: q.today },
    term: term ? { from: term.from, to: term.to < q.today ? term.to : q.today, name: term.name } : null,
    year: year ? { from: year.from, to: year.to < q.today ? year.to : q.today, name: year.name } : { from: `${y}-01-01`, to: q.today, name: y },
  };
}
/** Reads ?from=&to= from a page's address, inside sensible bounds. Defaults to the year so far. */
export function readRange(p: Record<string, string | undefined>, fallback: Range): Range {
  const ok = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
  let from = ok(p.from) ? p.from! : fallback.from, to = ok(p.to) ? p.to! : fallback.to;
  if (to < from) [from, to] = [to, from];
  return { from, to };
}

/* --------------------------------------------------------------------- the money */

/** Money in and out over some dates. */
export async function moneyIn(q: Q, r: Range) {
  const { db, sid } = q;
  const [[fees], [back], [other], [spent], [wages]] = await Promise.all([
    db.select({ sum: sql<number>`coalesce(sum(${P.amount}), 0)::float8`, count: sql<number>`count(*)::int` }).from(P).where(and(eq(P.schoolId, sid), eq(P.voided, false), between(P.paidOn, r))),
    db.select({ sum: sql<number>`coalesce(sum(${RF.amount}), 0)::float8`, count: sql<number>`count(*)::int` }).from(RF).where(and(eq(RF.schoolId, sid), eq(RF.voided, false), between(RF.refundedOn, r))),
    db.select({ sum: sql<number>`coalesce(sum(${O.amount}), 0)::float8` }).from(O).where(and(eq(O.schoolId, sid), between(O.receivedOn, r))),
    db.select({ sum: sql<number>`coalesce(sum(${E.amount}), 0)::float8`, count: sql<number>`count(*) filter (where ${E.reversalOf} is null)::int` }).from(E).where(and(eq(E.schoolId, sid), eq(E.status, "paid"), between(E.spentOn, r))),
    db.select({ sum: sql<number>`coalesce(sum(${W.net}), 0)::float8` }).from(W).where(and(eq(W.schoolId, sid), sql`${W.paidOn} is not null`, between(W.paidOn, r))),
  ]);
  const net = n(fees.sum - back.sum), income = n(net + other.sum), out = n(spent.sum + wages.sum);
  return { fees: net, received: n(fees.sum), refunds: n(back.sum), refundCount: back.count, receipts: fees.count, other: n(other.sum), income, expenses: n(spent.sum), expenseCount: spent.count, salaries: n(wages.sum), out, net: n(income - out) };
}

/** Fees still owed now, on invoices that weren't cancelled. */
export async function feesOwed(q: Q) {
  const [r] = await q.db.select({
    owed: sql<number>`coalesce(sum(${I.total} - ${I.paid}) filter (where ${I.paid} < ${I.total}), 0)::float8`,
    open: sql<number>`(count(*) filter (where ${I.paid} < ${I.total}))::int`,
    overdue: sql<number>`coalesce(sum(${I.total} - ${I.paid}) filter (where ${I.paid} < ${I.total} and ${I.dueOn} < ${q.today}), 0)::float8`,
    partCount: sql<number>`(count(*) filter (where ${I.paid} > 0 and ${I.paid} < ${I.total}))::int`,
    partPaid: sql<number>`coalesce(sum(${I.paid}) filter (where ${I.paid} > 0 and ${I.paid} < ${I.total}), 0)::float8`,
    partLeft: sql<number>`coalesce(sum(${I.total} - ${I.paid}) filter (where ${I.paid} > 0 and ${I.paid} < ${I.total}), 0)::float8`,
  }).from(I).where(and(eq(I.schoolId, q.sid), eq(I.cancelled, false)));
  return { owed: n(r.owed), open: r.open, overdue: n(r.overdue), partial: { count: r.partCount, paid: n(r.partPaid), left: n(r.partLeft) } };
}

/** How payments came in over some dates, and the online ones still open now. */
export async function paymentOverview(q: Q, r: Range) {
  const { db, sid } = q; const day = sql`(${M.createdAt} at time zone ${q.tz})::date`;
  const [[p], [m], methods, [rf]] = await Promise.all([
    db.select({
      okN: sql<number>`(count(*) filter (where not ${P.voided}))::int`, ok: sql<number>`coalesce(sum(${P.amount}) filter (where not ${P.voided}), 0)::float8`,
      voidN: sql<number>`(count(*) filter (where ${P.voided}))::int`, voided: sql<number>`coalesce(sum(${P.amount}) filter (where ${P.voided}), 0)::float8`,
      matchedN: sql<number>`(count(*) filter (where not ${P.voided} and ${MATCHED}))::int`, matched: sql<number>`coalesce(sum(${P.amount}) filter (where not ${P.voided} and ${MATCHED}), 0)::float8`,
      handN: sql<number>`(count(*) filter (where not ${P.voided} and not ${MATCHED}))::int`, hand: sql<number>`coalesce(sum(${P.amount}) filter (where not ${P.voided} and not ${MATCHED}), 0)::float8`,
      excessN: sql<number>`(count(*) filter (where not ${P.voided} and ${P.excess} > 0))::int`, excess: sql<number>`coalesce(sum(${P.excess}) filter (where not ${P.voided}), 0)::float8`,
    }).from(P).where(and(eq(P.schoolId, sid), between(P.paidOn, r))),
    db.select({
      waitN: sql<number>`(count(*) filter (where ${M.status} = 'waiting' and ${M.provider} <> 'manual'))::int`, wait: sql<number>`coalesce(sum(${M.amount}) filter (where ${M.status} = 'waiting' and ${M.provider} <> 'manual'), 0)::float8`,
      reportedN: sql<number>`(count(*) filter (where ${M.status} = 'waiting' and ${M.provider} = 'manual'))::int`, reported: sql<number>`coalesce(sum(${M.amount}) filter (where ${M.status} = 'waiting' and ${M.provider} = 'manual'), 0)::float8`,
      failedN: sql<number>`(count(*) filter (where ${M.status} = 'failed' and ${day} between ${r.from} and ${r.to}))::int`, failed: sql<number>`coalesce(sum(${M.amount}) filter (where ${M.status} = 'failed' and ${day} between ${r.from} and ${r.to}), 0)::float8`,
    }).from(M).where(and(eq(M.schoolId, sid), eq(M.kind, "fee"))),
    db.select({ method: P.method, count: sql<number>`count(*)::int`, sum: sql<number>`coalesce(sum(${P.amount}), 0)::float8` }).from(P).where(and(eq(P.schoolId, sid), eq(P.voided, false), between(P.paidOn, r))).groupBy(P.method),
    db.select({ count: sql<number>`count(*)::int`, sum: sql<number>`coalesce(sum(${RF.amount}), 0)::float8` }).from(RF).where(and(eq(RF.schoolId, sid), eq(RF.voided, false), between(RF.refundedOn, r))),
  ]);
  const by = (k: string) => { const x = methods.find((y) => y.method === k); return { count: x?.count ?? 0, sum: n(x?.sum) }; };
  return {
    successful: { count: p.okN, sum: n(p.ok) }, pending: { count: m.waitN, sum: n(m.wait) }, reported: { count: m.reportedN, sum: n(m.reported) }, failed: { count: m.failedN, sum: n(m.failed) },
    cash: by("cash"), mobile: by("mobile"), card: by("card"), bank: by("bank"), cheque: by("cheque"),
    matched: { count: p.matchedN, sum: n(p.matched) }, unmatched: { count: p.handN, sum: n(p.hand) }, cancelled: { count: p.voidN, sum: n(p.voided) }, excess: { count: p.excessN, sum: n(p.excess) },
    refunded: { count: rf.count, sum: n(rf.sum) },
  };
}

/** Expenses by where they are, and what was paid over some dates by category and department. */
export async function expenseOverview(q: Q, r: Range) {
  const { db, sid } = q; const st = (x: string[]) => sql`${E.status} in (${sql.join(x.map((v) => sql`${v}`), sql`, `)})`;
  const [[x], cats, deps] = await Promise.all([
    db.select({
      waitN: sql<number>`(count(*) filter (where ${st(["submitted", "pending"])}))::int`, wait: sql<number>`coalesce(sum(${E.amount}) filter (where ${st(["submitted", "pending"])}), 0)::float8`,
      okN: sql<number>`(count(*) filter (where ${st(["approved", "payment_pending"])}))::int`, ok: sql<number>`coalesce(sum(${E.amount}) filter (where ${st(["approved", "payment_pending"])}), 0)::float8`,
      noN: sql<number>`(count(*) filter (where ${E.status} = 'rejected' and (${E.decidedAt} at time zone ${q.tz})::date between ${r.from} and ${r.to}))::int`,
      no: sql<number>`coalesce(sum(${E.amount}) filter (where ${E.status} = 'rejected' and (${E.decidedAt} at time zone ${q.tz})::date between ${r.from} and ${r.to}), 0)::float8`,
      paidN: sql<number>`(count(*) filter (where ${E.status} = 'paid' and ${E.reversalOf} is null and ${between(E.spentOn, r)}))::int`,
      paid: sql<number>`coalesce(sum(${E.amount}) filter (where ${E.status} = 'paid' and ${between(E.spentOn, r)}), 0)::float8`,
      draftN: sql<number>`(count(*) filter (where ${E.status} = 'draft'))::int`,
    }).from(E).where(eq(E.schoolId, sid)),
    db.select({ name: s.expenseCategories.name, sum: sql<number>`coalesce(sum(${E.amount}), 0)::float8` }).from(E).leftJoin(s.expenseCategories, eq(s.expenseCategories.id, E.categoryId)).where(and(eq(E.schoolId, sid), eq(E.status, "paid"), between(E.spentOn, r))).groupBy(s.expenseCategories.name).orderBy(sql`2 desc`),
    db.select({ name: s.departments.name, sum: sql<number>`coalesce(sum(${E.amount}), 0)::float8` }).from(E).leftJoin(s.departments, eq(s.departments.id, E.departmentId)).where(and(eq(E.schoolId, sid), eq(E.status, "paid"), between(E.spentOn, r))).groupBy(s.departments.name).orderBy(sql`2 desc`),
  ]);
  return {
    pending: { count: x.waitN, sum: n(x.wait) }, approved: { count: x.okN, sum: n(x.ok) }, rejected: { count: x.noN, sum: n(x.no) }, paid: { count: x.paidN, sum: n(x.paid) }, drafts: x.draftN,
    byCategory: cats.map((c) => ({ name: c.name, sum: n(c.sum) })), byDepartment: deps.map((d) => ({ name: d.name, sum: n(d.sum) })),
  };
}

/** Money in and out for each of the last few years, by calendar year. */
export async function years(q: Q, count = 5) {
  const first = Number(q.today.slice(0, 4)) - count + 1;
  const list = await Promise.all(Array.from({ length: count }, (_, i) => first + i).map(async (y) => ({ year: String(y), ...(await moneyIn(q, { from: `${y}-01-01`, to: `${y}-12-31` })) })));
  return list.reverse();
}

/* ------------------------------------------------------------------------- alerts */

export type Alert = { tone: "bad" | "warn" | "info"; title: string; detail: string; href: string };
/** What the proprietor should look at now. Each follows the school's own settings, and each says what it was worked out from. */
export async function financeAlerts(q: Q, x?: Settings): Promise<Alert[]> {
  const { db, sid, today } = q; x ??= await getSettings(db, sid); const out: Alert[] = [];
  if (!x.approvalsOn) out.push({ tone: "info", title: "Expense approvals are off", detail: "Expenses are recorded as paid as soon as they are added, without anyone approving them. Turn approvals on and set the limits.", href: "/app/finance-settings" });

  // Waiting for the proprietor, and large ones waiting for anyone
  const big = x.largeExpense;
  const [w] = await db.select({
    mineN: sql<number>`(count(*) filter (where ${E.level} = 3))::int`, mine: sql<number>`coalesce(sum(${E.amount}) filter (where ${E.level} = 3), 0)::float8`,
    bigN: big === null ? sql<number>`0` : sql<number>`(count(*) filter (where ${E.amount} >= ${big}))::int`, bigSum: big === null ? sql<number>`0` : sql<number>`coalesce(sum(${E.amount}) filter (where ${E.amount} >= ${big}), 0)::float8`,
  }).from(E).where(and(eq(E.schoolId, sid), sql`${E.status} in ('submitted', 'pending')`));
  const [wp] = await db.select({ n: sql<number>`count(*)::int` }).from(s.purchaseRequests).where(and(eq(s.purchaseRequests.schoolId, sid), sql`${s.purchaseRequests.status} in ('submitted', 'pending')`, eq(s.purchaseRequests.level, 3)));
  if (w.mineN + wp.n) out.push({ tone: "warn", title: "Waiting for the proprietor's approval", detail: `${w.mineN} expense(s) totalling ${fmt(w.mine)} and ${wp.n} purchase request(s) need the proprietor to decide.`, href: "/app/approvals" });
  if (big !== null && Number(w.bigN)) out.push({ tone: "warn", title: "Large expenses waiting", detail: `${w.bigN} expense(s) of ${fmt(big)} or more, totalling ${fmt(Number(w.bigSum))}, are waiting for approval.`, href: "/app/approvals" });

  // Unusually high: an expense of the last 30 days, this many times the average paid expense of its category over the year before it. Only with at least 5 to compare with.
  if (x.unusualTimes !== null) {
    const res = await db.execute(sql`select e.id, e.title, e.amount::float8 as amount, c.name as category, h.avg::float8 as avg, h.n::int as n from ${E} e join ${s.expenseCategories} c on c.id = e.category_id
      cross join lateral (select avg(p.amount) as avg, count(*) as n from ${E} p where p.school_id = e.school_id and p.category_id = e.category_id and p.status = 'paid' and p.amount > 0 and p.id <> e.id and p.reversal_of is null
        and p.spent_on between e.spent_on - 365 and e.spent_on - 1) h
      where e.school_id = ${sid} and e.amount > 0 and e.reversal_of is null and e.status in ('submitted', 'pending', 'approved', 'payment_pending', 'paid') and e.spent_on >= ${addDays(today, -30)}
        and h.n >= 5 and e.amount >= h.avg * ${x.unusualTimes} order by e.amount desc limit 5`);
    for (const r of rows(res)) out.push({ tone: "warn", title: "Unusually high expense", detail: `${r.title}: ${fmt(r.amount)}, about ${Math.round(r.amount / r.avg)} times the average ${r.category} expense of ${fmt(r.avg)} (from ${r.n} paid in the year before).`, href: `/app/expenses/${r.id}` });
  }

  // Payments not yet checked: online requests with no answer, and codes parents reported that nobody has looked at
  if (x.waitingDays !== null) {
    const [m] = await db.select({ online: sql<number>`(count(*) filter (where ${M.provider} <> 'manual'))::int`, reported: sql<number>`(count(*) filter (where ${M.provider} = 'manual'))::int`, sum: sql<number>`coalesce(sum(${M.amount}), 0)::float8` })
      .from(M).where(and(eq(M.schoolId, sid), eq(M.kind, "fee"), eq(M.status, "waiting"), sql`${M.createdAt} < now() - (${x.waitingDays} * interval '1 day')`));
    if (m.online + m.reported) out.push({ tone: "warn", title: "Payments not yet checked", detail: `${m.reported} payment code(s) reported by parents and ${m.online} online payment(s), totalling ${fmt(m.sum)}, have waited more than ${x.waitingDays} days for an answer.`, href: "/app/finance-reports#reconciliation" });
  }
  const [f] = await db.select({ n: sql<number>`count(*)::int`, sum: sql<number>`coalesce(sum(${M.amount}), 0)::float8` }).from(M).where(and(eq(M.schoolId, sid), eq(M.kind, "fee"), eq(M.status, "failed"), sql`${M.createdAt} >= now() - interval '7 days'`));
  if (f.n) out.push({ tone: "warn", title: "Payments that failed", detail: `${f.n} online payment(s) totalling ${fmt(f.sum)} failed or were turned down in the last 7 days.`, href: "/app/finance-reports#reconciliation" });

  // Significant unpaid fees: overdue against what was billed this year
  if (x.overduePercent !== null) {
    const y = today.slice(0, 4);
    const [b] = await db.select({ billed: sql<number>`coalesce(sum(${I.total}), 0)::float8`, overdue: sql<number>`coalesce(sum(${I.total} - ${I.paid}) filter (where ${I.paid} < ${I.total} and ${I.dueOn} < ${today}), 0)::float8` })
      .from(I).where(and(eq(I.schoolId, sid), eq(I.cancelled, false), between(I.issuedOn, { from: `${y}-01-01`, to: today })));
    const pct = b.billed > 0 ? (b.overdue / b.billed) * 100 : 0;
    if (b.billed > 0 && pct > x.overduePercent) out.push({ tone: "bad", title: "Significant unpaid fees", detail: `${fmt(b.overdue)} is overdue: ${Math.round(pct)}% of the ${fmt(b.billed)} billed this year, above the ${x.overduePercent}% you set.`, href: "/app/finance-reports#balances" });
  }

  // Changes to money already recorded, in the last 7 days
  const [c] = await db.select({ n: sql<number>`count(*)::int`, support: sql<number>`(count(*) filter (where ${s.financeChanges.role} = 'support'))::int` }).from(s.financeChanges)
    .where(and(eq(s.financeChanges.schoolId, sid), sql`${s.financeChanges.createdAt} >= now() - interval '7 days'`, sql`(${s.financeChanges.action} in ('removed', 'reversed') or (${s.financeChanges.action} = 'changed' and ${s.financeChanges.entity} in ('expense', 'income', 'settings', 'fee-structure')))`));
  const [v] = await db.select({ n: sql<number>`count(*)::int`, sum: sql<number>`coalesce(sum(${P.amount}), 0)::float8` }).from(P).innerJoin(s.auditLog, and(eq(s.auditLog.schoolId, P.schoolId), eq(s.auditLog.action, "Cancelled a payment"), sql`${s.auditLog.detail} like ${P.number} || ':%'`))
    .where(and(eq(P.schoolId, sid), eq(P.voided, true), sql`${s.auditLog.createdAt} >= now() - interval '7 days'`));
  // Problems the payment checks found and nobody has closed yet. The proprietor sees them; the administrator and accountants put them right.
  const open = await openCounts(db, { schoolId: sid }); const problems = open.reduce((a, b) => a + Number(b.n), 0);
  if (problems) out.push({ tone: "warn", title: "Payment problems not yet put right", detail: `The payment checks found ${problems} problem(s) still open: ${open.map((o) => `${o.n} × ${(KINDS[o.kind]?.label ?? o.kind).toLowerCase()}`).join(", ")}.`, href: "/app/finance-reports#reconciliation" });
  if (c.n || v.n) out.push({ tone: c.support ? "bad" : "info", title: "Changes to money records", detail: `In the last 7 days: ${[c.n ? `${c.n} change(s) or removal(s) of money records${c.support ? `, ${c.support} of them by platform support` : ""}` : "", v.n ? `${v.n} receipt(s) cancelled, totalling ${fmt(v.sum)}` : ""].filter(Boolean).join(", and ")}.`, href: "/app/finance-activity?view=history" });
  return out;
  function fmt(a: number) { return new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(a); }
}

/* --------------------------------------------------------- financial activity */

export type Activity = { kind: "receipt" | "expense" | "income"; id: string; createdAt: Date; changedAt: Date; by: string | null; reference: string | null; title: string; amount: number; category: string | null; status: string; level: number | null; check: string; href: string | null };
export const ACTIVITY_KINDS = { receipt: "Payment received", expense: "Expense", income: "Other income" } as const;
/** Every money record, newest first: receipts, expenses and other income, with who made it, when it was made and last changed, and where it stands. */
export async function activity(q: Q & { role?: string }, f: { kind?: string; from?: string; to?: string; page?: number; per?: number }) {
  const per = f.per ?? 25, page = Math.max(1, f.page ?? 1); const FC = s.financeChanges;
  const day = (c: SQL) => f.from && f.to ? sql`and (${c} at time zone ${q.tz})::date between ${f.from} and ${f.to}` : sql``;
  const parts: SQL[] = []; // every part names its columns: a union takes the names of whichever comes first
  if (!f.kind || f.kind === "receipt") parts.push(sql`select 'receipt' as kind, p.id, p.created_at, coalesce(v.at, p.created_at) as changed_at, p.received_by as by_name, p.number as reference,
      st.first_name || ' ' || st.last_name || ', ' || i.number as title, p.amount::float8 as amount, p.method as category, case when p.voided then 'cancelled' else 'recorded' end as status, null::int as level,
      case when m.provider is not null then 'matched:' || m.provider when mm.provider = 'manual' then 'reported' else 'hand' end as chk
    from ${P} p join ${s.students} st on st.id = p.student_id join ${I} i on i.id = p.invoice_id
    left join lateral (select max(a.created_at) as at from ${s.auditLog} a where a.school_id = p.school_id and a.action = 'Cancelled a payment' and a.detail like p.number || ':%') v on true
    left join lateral (select x.provider from ${M} x where x.payment_id = p.id and x.status = 'paid' and x.provider not in ('manual', 'practice') limit 1) m on true
    left join lateral (select x.provider from ${M} x where x.payment_id = p.id limit 1) mm on true
    where p.school_id = ${q.sid} ${day(sql`p.created_at`)}`);
  if (!f.kind || f.kind === "expense") parts.push(sql`select 'expense' as kind, e.id, e.created_at, greatest(e.updated_at, coalesce(h.at, e.created_at)) as changed_at, coalesce(e.requested_name, h.first_by) as by_name, e.reference, e.title, e.amount::float8 as amount, c.name as category, e.status, e.level,
      case when e.status = 'paid' then coalesce('paid:' || e.method, 'paid:') else '' end as chk
    from ${E} e left join ${s.expenseCategories} c on c.id = e.category_id
    left join lateral (select max(x.created_at) as at, (array_agg(x.user_name order by x.created_at))[1] as first_by from ${FC} x where x.entity_id = e.id and x.school_id = e.school_id) h on true
    where e.school_id = ${q.sid} ${day(sql`e.created_at`)}`);
  if (!f.kind || f.kind === "income") parts.push(sql`select 'income' as kind, o.id, o.created_at, coalesce(h.at, o.created_at) as changed_at, h.first_by as by_name, o.reference, o.title, o.amount::float8 as amount, o.source as category, 'recorded' as status, null::int as level, 'hand' as chk
    from ${O} o left join lateral (select max(x.created_at) as at, (array_agg(x.user_name order by x.created_at))[1] as first_by from ${FC} x where x.entity_id = o.id and x.school_id = o.school_id) h on true
    where o.school_id = ${q.sid} ${day(sql`o.created_at`)}`);
  const all = sql.join(parts, sql` union all `);
  const [list, [count]] = await Promise.all([
    q.db.execute(sql`select * from (${all}) a order by created_at desc, id limit ${per} offset ${(page - 1) * per}`).then(rows),
    q.db.execute(sql`select count(*)::int as n from (${all}) a`).then(rows),
  ]);
  const at = (d: unknown) => (d instanceof Date ? d : new Date(String(d)));
  return {
    total: Number(count?.n ?? 0), page, per,
    rows: list.map((r): Activity => ({ kind: r.kind, id: r.id, createdAt: at(r.created_at), changedAt: at(r.changed_at), by: r.by_name, reference: r.reference, title: r.title, amount: n(r.amount), category: r.category, status: r.status, level: r.level, check: r.chk ?? "",
      href: r.kind === "receipt" ? (q.role === "proprietor" ? null : `/app/receipts/${r.id}`) /* receipts are opened from the fees pages, which the proprietor does not have */ : r.kind === "expense" ? `/app/expenses/${r.id}` : `/app/other-income/${r.id}` })),
  };
}

/** The money record history, newest first. */
export async function history(q: Q, f: { entityId?: string; page?: number; per?: number }) {
  const per = f.per ?? 50, page = Math.max(1, f.page ?? 1); const FC = s.financeChanges; const where = and(eq(FC.schoolId, q.sid), f.entityId ? eq(FC.entityId, f.entityId) : undefined);
  const [list, [{ total }]] = await Promise.all([q.db.select().from(FC).where(where).orderBy(desc(FC.createdAt)).limit(per).offset((page - 1) * per), q.db.select({ total: sql<number>`count(*)::int` }).from(FC).where(where)]);
  return { rows: list, total, page, per };
}

/* ------------------------------------------------------------------------ reports */

export const GROUPS = { day: "Daily", month: "Monthly", term: "Termly", year: "Annual" } as const;
export type Group = keyof typeof GROUPS;
/** Money in and out for each day, month, term or year in the dates. Terms are the school's own. */
export async function byPeriod(q: Q, r: Range, group: Group) {
  if (group === "term") {
    const terms = await q.db.select({ name: s.terms.name, year: s.years.name, from: s.terms.startsOn, to: s.terms.endsOn }).from(s.terms).innerJoin(s.years, eq(s.years.id, s.terms.yearId))
      .where(and(eq(s.terms.schoolId, q.sid), sql`${s.terms.endsOn} >= ${r.from} and ${s.terms.startsOn} <= ${r.to}`)).orderBy(asc(s.terms.startsOn));
    return Promise.all(terms.map(async (t) => { const x = { from: t.from > r.from ? t.from : r.from, to: t.to < r.to ? t.to : r.to }; return { label: `${t.year}, ${t.name}`, ...x, ...(await moneyIn(q, x)) }; }));
  }
  const unit = group === "day" ? "day" : group === "month" ? "month" : "year"; const b = (c: any) => sql`date_trunc(${unit}, ${c})::date`;
  const { db, sid } = q;
  const [paid, back, other, spent, wages] = await Promise.all([
    db.select({ at: b(P.paidOn), sum: sql<number>`sum(${P.amount})::float8` }).from(P).where(and(eq(P.schoolId, sid), eq(P.voided, false), between(P.paidOn, r))).groupBy(sql`1`),
    db.select({ at: b(RF.refundedOn), sum: sql<number>`sum(-${RF.amount})::float8` }).from(RF).where(and(eq(RF.schoolId, sid), eq(RF.voided, false), between(RF.refundedOn, r))).groupBy(sql`1`),
    db.select({ at: b(O.receivedOn), sum: sql<number>`sum(${O.amount})::float8` }).from(O).where(and(eq(O.schoolId, sid), between(O.receivedOn, r))).groupBy(sql`1`),
    db.select({ at: b(E.spentOn), sum: sql<number>`sum(${E.amount})::float8` }).from(E).where(and(eq(E.schoolId, sid), eq(E.status, "paid"), between(E.spentOn, r))).groupBy(sql`1`),
    db.select({ at: b(W.paidOn), sum: sql<number>`sum(${W.net})::float8` }).from(W).where(and(eq(W.schoolId, sid), sql`${W.paidOn} is not null`, between(W.paidOn, r))).groupBy(sql`1`),
  ]);
  const key = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
  const fees = [...paid, ...back].reduce<{ at: string; sum: number }[]>((l, x) => { const k = key(x.at); const y = l.find((z) => z.at === k); if (y) y.sum += Number(x.sum); else l.push({ at: k, sum: Number(x.sum) }); return l; }, []); // fees less refunds
  const keys = [...new Set([fees, other, spent, wages].flatMap((l) => l.map((x) => key(x.at))))].sort();
  const get = (l: { at: unknown; sum: number }[], k: string) => n(l.find((x) => key(x.at) === k)?.sum);
  return keys.map((k) => { const f = get(fees, k), o = get(other, k), e = get(spent, k), w = get(wages, k); return { label: group === "day" ? k : group === "month" ? k.slice(0, 7) : k.slice(0, 4), from: k, to: k, fees: f, other: o, income: n(f + o), expenses: e, salaries: w, out: n(e + w), net: n(f + o - e - w), receipts: 0, expenseCount: 0 }; });
}

/** Billed, paid and still owed per class, on invoices issued in the dates. The class is the student's class today. */
export const feesByClass = (q: Q, r: Range) => q.db.select({
  name: s.classes.name, invoices: sql<number>`count(*)::int`, billed: sql<number>`coalesce(sum(${I.total}), 0)::float8`, paid: sql<number>`coalesce(sum(${I.paid}), 0)::float8`, owed: sql<number>`coalesce(sum(greatest(${I.total} - ${I.paid}, 0)), 0)::float8`,
}).from(I).innerJoin(s.students, eq(s.students.id, I.studentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId))
  .where(and(eq(I.schoolId, q.sid), eq(I.cancelled, false), between(I.issuedOn, r))).groupBy(s.classes.name, s.classes.level).orderBy(asc(s.classes.level), asc(s.classes.name));

export const feesByMethod = (q: Q, r: Range) => q.db.select({ method: P.method, count: sql<number>`count(*)::int`, sum: sql<number>`coalesce(sum(${P.amount}), 0)::float8` })
  .from(P).where(and(eq(P.schoolId, q.sid), eq(P.voided, false), between(P.paidOn, r))).groupBy(P.method).orderBy(sql`3 desc`);

/** Every student who still owes, most first. */
export const balances = (q: Q, limit = 500) => q.db.select({
  id: s.students.id, name: sql<string>`${s.students.firstName} || ' ' || ${s.students.lastName}`, number: s.students.admissionNo, cls: s.classes.name, invoices: sql<number>`count(*)::int`,
  owed: sql<number>`sum(${I.total} - ${I.paid})::float8`, overdue: sql<number>`coalesce(sum(${I.total} - ${I.paid}) filter (where ${I.dueOn} < ${q.today}), 0)::float8`,
}).from(I).innerJoin(s.students, eq(s.students.id, I.studentId)).leftJoin(s.classes, eq(s.classes.id, s.students.classId))
  .where(and(eq(I.schoolId, q.sid), eq(I.cancelled, false), sql`${I.paid} < ${I.total}`)).groupBy(s.students.id, s.students.firstName, s.students.lastName, s.students.admissionNo, s.classes.name).orderBy(sql`6 desc`).limit(limit);

/** Receipts in the dates by how far they can be checked: matched to a payment service, reported by a parent, or recorded by hand. */
/** What the payment checks (lib/reconcile.ts) say about this school: the problems still open, by kind, and the last check run. */
export async function checkState(q: Q) {
  const [open, [last]] = await Promise.all([openCounts(q.db, { schoolId: q.sid }), lastRuns(q.db, q.sid, 1)]);
  return { open: open.map((o) => ({ kind: o.kind, label: KINDS[o.kind]?.label ?? o.kind, count: Number(o.n) })), last: last ?? null };
}
export async function reconciliation(q: Q, r: Range) {
  const res = await q.db.execute(sql`select case when m.provider is not null then m.provider when mm.provider = 'manual' then 'reported' else 'hand:' || p.method end as how,
      count(*) filter (where not p.voided)::int as count, coalesce(sum(p.amount) filter (where not p.voided), 0)::float8 as sum,
      count(*) filter (where p.voided)::int as cancelled, coalesce(sum(p.excess) filter (where not p.voided), 0)::float8 as excess
    from ${P} p left join lateral (select x.provider from ${M} x where x.payment_id = p.id and x.status = 'paid' and x.provider not in ('manual', 'practice') limit 1) m on true
    left join lateral (select x.provider from ${M} x where x.payment_id = p.id limit 1) mm on true
    where p.school_id = ${q.sid} and p.paid_on between ${r.from} and ${r.to} group by 1 order by 3 desc`);
  return rows(res).map((x) => ({ how: String(x.how), count: Number(x.count), sum: n(x.sum), cancelled: Number(x.cancelled), excess: n(x.excess) }));
}

/** Money in and out by way of paying, with the balance from the records before and after the dates. Not a bank balance: only what was recorded here. */
export async function cashFlow(q: Q, r: Range) {
  const before = await moneyIn(q, { from: "1900-01-01", to: addDays(r.from, -1) }); const during = await moneyIn(q, r);
  const { db, sid } = q;
  const [paid, back, out, wages] = await Promise.all([
    db.select({ method: P.method, sum: sql<number>`coalesce(sum(${P.amount}), 0)::float8` }).from(P).where(and(eq(P.schoolId, sid), eq(P.voided, false), between(P.paidOn, r))).groupBy(P.method),
    db.select({ method: RF.method, sum: sql<number>`coalesce(sum(-${RF.amount}), 0)::float8` }).from(RF).where(and(eq(RF.schoolId, sid), eq(RF.voided, false), between(RF.refundedOn, r))).groupBy(RF.method),
    db.select({ method: E.method, sum: sql<number>`coalesce(sum(${E.amount}), 0)::float8` }).from(E).where(and(eq(E.schoolId, sid), eq(E.status, "paid"), between(E.spentOn, r))).groupBy(E.method),
    db.select({ method: W.method, sum: sql<number>`coalesce(sum(${W.net}), 0)::float8` }).from(W).where(and(eq(W.schoolId, sid), sql`${W.paidOn} is not null`, between(W.paidOn, r))).groupBy(W.method),
  ]);
  const inn = [...paid, ...back]; // fees in less refunds paid back, by the way the money moved
  const methods = [...new Set([...inn, ...out, ...wages].map((x) => x.method ?? ""))].sort();
  const pick = (l: { method: string | null; sum: number }[], m: string) => n(l.filter((x) => (x.method ?? "") === m).reduce((a, b) => a + b.sum, 0));
  const lines = methods.map((m) => ({ method: m, in: pick(inn, m), out: n(pick(out, m) + pick(wages, m)) })).map((l) => ({ ...l, net: n(l.in - l.out) }));
  return { opening: before.net, in: during.income, out: during.out, closing: n(before.net + during.net), other: during.other, lines };
}
