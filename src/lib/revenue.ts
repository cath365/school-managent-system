import "server-only";
import { and, asc, desc, eq, gte, ilike, lte, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { s, type DB } from "@/db";
import { CHANNEL } from "@/lib/commission";
import { CHARGE_KEYS, CHARGE_TYPES } from "@/lib/charges";
import { fromCents } from "@/lib/cents";
import { addDays, isDay, isUuid, today } from "@/lib/format";

/* What the platform earns from school payments, read from the commission ledger (platform_commissions) only.
   Nothing here works commission out again: every amount is a sum of what the ledger recorded, in whole cents.

   The rules, the same everywhere on the page and in the exports:
   - Failed and practice payments have no record, so they never count.
   - Test payments (test keys and sandboxes) are shown apart and never count as revenue.
   - A receipt has one record at most, so nothing is counted twice.
   - A reversed record (its receipt was cancelled) counts in the gross commission, and again in "reversed", so the net is what is left.
   - A refund gives back part of a record's commission (commission_refunded): earned = recorded - reversed - given back for refunds.
   - Commission Bila kept for the platform as the parent paid (collected) is settled from the start; only the rest of a record can be owed.
   - Payment volume is the money schools received on payments that earn a commission. It is school money, not platform revenue.
   - Days are the school's own day of payment, as the ledger has it. "Today" for the owner is the day in Zambia. */

export const ZONE = "Africa/Lusaka";
export const GROUPS = { day: "Daily", week: "Weekly", month: "Monthly", term: "Termly", year: "Annual" } as const;
export type Group = keyof typeof GROUPS;
/** How many periods the chart shows when no dates are chosen. */
const SPAN: Record<Group, number> = { day: 30, week: 12, month: 12, term: 6, year: 5 };
export const MAX_BARS = 60;
export const STATUSES: Record<string, string> = { owed: "Owed", settled: "Settled", reversed: "Reversed", test: "Test, not counted" };
export const PAY_STATUSES: Record<string, string> = { paid: "Paid", cancelled: "Receipt cancelled" };
export const PER_PAGE = 50;

export type Filters = { school: string | null; provider: string | null; type: string | null; from: string | null; to: string | null; status: string | null; pay: string | null; q: string; currency: string | null; group: Group; page: number; spage: number };
type Params = Record<string, string | string[] | undefined>;

/** Reads the filters from the address. Anything not recognised is ignored, never passed to the database as it is. */
export function readFilters(p: Params): Filters {
  const one = (k: string) => { const v = p[k]; return (Array.isArray(v) ? v[0] : v ?? "").trim(); };
  const pick = (k: string, ok: (v: string) => boolean) => { const v = one(k); return v && ok(v) ? v : null; };
  const page = (k: string) => Math.min(100_000, Math.max(1, Math.floor(Number(one(k))) || 1));
  let from = pick("from", isDay), to = pick("to", isDay); if (from && to && from > to) [from, to] = [to, from];
  return {
    school: pick("school", isUuid), provider: pick("provider", (v) => v in CHANNEL), type: pick("type", (v) => CHARGE_KEYS.includes(v)), from, to,
    status: pick("status", (v) => v in STATUSES), pay: pick("pay", (v) => v in PAY_STATUSES), q: one("q").slice(0, 60), currency: pick("currency", (v) => /^[A-Z]{3}$/.test(v)),
    group: (pick("group", (v) => v in GROUPS) ?? "month") as Group, page: page("page"), spage: page("spage"),
  };
}
/** The address for the same filters with some changed. Empty values are left out. */
export function filterQuery(f: Filters, change: Partial<Record<keyof Filters, string | number | null>> = {}) {
  const all: Record<string, unknown> = { ...f, ...change }; const q = new URLSearchParams();
  for (const k of ["currency", "school", "provider", "type", "from", "to", "status", "pay", "q", "group", "page", "spage"]) { const v = all[k]; if (v !== null && v !== undefined && v !== "" && !((k === "page" || k === "spage") && v === 1) && !(k === "group" && v === "month")) q.set(k, String(v)); }
  const t = q.toString(); return t ? `?${t}` : "";
}

const C = s.platformCommissions, P = s.payments;
const centsOf = (x: AnyColumn | SQL, cond: SQL) => sql<string>`coalesce(round(sum(${x}) filter (where ${cond}) * 100), 0)::bigint`;
const REAL = sql`not ${C.test}`, LIVE = sql`not ${C.test} and ${C.status} <> 'reversed'`;
const KEPT = sql`(${C.commission} - ${C.commissionRefunded})`; // the commission left once refunds gave some back
/** The sums every table uses. Amounts come back in cents, counts as numbers. */
const MEASURES = {
  volume: centsOf(C.gross, LIVE), excess: centsOf(C.excess, LIVE), base: centsOf(C.base, LIVE),
  gross: centsOf(C.commission, REAL), reversed: centsOf(C.commission, sql`not ${C.test} and ${C.status} = 'reversed'`), net: centsOf(KEPT, LIVE),
  owed: centsOf(sql`(${KEPT} - ${C.collected})`, sql`not ${C.test} and ${C.status} = 'owed'`), settled: centsOf(sql`(case when ${C.status} = 'settled' then ${KEPT} else ${C.collected} end)`, sql`not ${C.test} and ${C.status} in ('owed', 'settled')`),
  refundedVolume: centsOf(C.refunded, LIVE), refundedCommission: centsOf(C.commissionRefunded, LIVE), refunds: sql<number>`(count(*) filter (where ${LIVE} and ${C.refunded} > 0))::int`,
  fees: centsOf(C.providerFee, sql`${LIVE} and ${C.feePaidBy} is not null`),
  payments: sql<number>`(count(*) filter (where ${LIVE}))::int`, reversals: sql<number>`(count(*) filter (where not ${C.test} and ${C.status} = 'reversed'))::int`,
  feeUnknown: sql<number>`(count(*) filter (where ${LIVE} and ${C.online} and ${C.feePaidBy} is null))::int`,
  tests: sql<number>`(count(*) filter (where ${C.test}))::int`, testVolume: centsOf(C.gross, sql`${C.test}`),
  last: sql<string | null>`(max(${C.paidOn}) filter (where ${LIVE}))::text`,
};
type Raw = { [K in keyof typeof MEASURES]: unknown };
export type Totals = { volume: number; excess: number; base: number; gross: number; reversed: number; net: number; owed: number; settled: number; refundedVolume: number; refundedCommission: number; refunds: number; fees: number; payments: number; reversals: number; feeUnknown: number; tests: number; testVolume: number; last: string | null; average: number };
/** Turns a row of sums into amounts. Cents become money only here, after adding up. */
function totals(r: Raw): Totals {
  const c = (k: keyof Raw) => Number(r[k] ?? 0); const n = (k: keyof Raw) => Number(r[k] ?? 0);
  const t = { volume: fromCents(c("volume")), excess: fromCents(c("excess")), base: fromCents(c("base")), gross: fromCents(c("gross")), reversed: fromCents(c("reversed")), net: fromCents(c("net")), owed: fromCents(c("owed")), settled: fromCents(c("settled")),
    refundedVolume: fromCents(c("refundedVolume")), refundedCommission: fromCents(c("refundedCommission")), refunds: n("refunds"),
    fees: fromCents(c("fees")), payments: n("payments"), reversals: n("reversals"), feeUnknown: n("feeUnknown"), tests: n("tests"), testVolume: fromCents(c("testVolume")), last: (r.last as string | null) ?? null };
  return { ...t, average: t.payments ? fromCents(Math.round(c("net") / t.payments)) : 0 };
}

/** The conditions for the chosen filters. The search only narrows the lists that have it (schools, payments). */
function where(f: Filters, o: { search?: "schools" | "payments" } = {}) {
  const w: (SQL | undefined)[] = [f.currency ? eq(C.currency, f.currency) : undefined, f.school ? eq(C.schoolId, f.school) : undefined, f.provider ? eq(C.channel, f.provider) : undefined,
    f.type ? sql`${C.categories} @> ${JSON.stringify([{ type: f.type }])}::jsonb` : undefined, f.from ? gte(C.paidOn, f.from) : undefined, f.to ? lte(C.paidOn, f.to) : undefined,
    f.status === "test" ? eq(C.test, true) : f.status ? and(eq(C.test, false), eq(C.status, f.status)) : undefined,
    f.pay ? eq(P.voided, f.pay === "cancelled") : undefined];
  const q = f.q && o.search ? `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
  if (q && o.search === "schools") w.push(ilike(s.schools.name, q));
  if (q && o.search === "payments") w.push(or(ilike(s.schools.name, q), ilike(P.number, q), ilike(s.invoices.number, q), ilike(P.reference, q), ilike(s.momoPayments.outsideId, q), ilike(s.momoPayments.receipt, q), sql`(${s.students.firstName} || ' ' || ${s.students.lastName}) ilike ${q}`));
  return and(...w);
}
/** The ledger with the receipt it belongs to. Every query reads through this, so a filter on the receipt works everywhere. */
const ledger = (db: DB, cols: Record<string, unknown>) => db.select(cols as any).from(C).innerJoin(P, eq(P.id, C.paymentId)).innerJoin(s.schools, eq(s.schools.id, C.schoolId));

/** The currencies in the ledger, the most used first. Amounts in different currencies are never added together. */
export async function currencies(db: DB) {
  const rows = await db.select({ currency: C.currency, n: sql<number>`count(*)::int` }).from(C).groupBy(C.currency).orderBy(desc(sql`count(*)`), asc(C.currency));
  return rows.map((r) => r.currency);
}
export async function summary(db: DB, f: Filters): Promise<Totals & { schools: number }> {
  const [r] = await ledger(db, { ...MEASURES, schools: sql<number>`(count(distinct ${C.schoolId}) filter (where ${LIVE}))::int` }).where(where(f)) as any[];
  return { ...totals(r ?? {}), schools: Number(r?.schools ?? 0) };
}

/* ---------------------------------------------------------------- periods */

const BUCKET: Record<Group, SQL<string>> = {
  day: sql<string>`${C.paidOn}::text`, week: sql<string>`date_trunc('week', ${C.paidOn})::date::text`, month: sql<string>`to_char(${C.paidOn}, 'YYYY-MM')`,
  term: sql<string>`to_char(${C.paidOn}, 'YYYY') || '-T' || ((extract(month from ${C.paidOn})::int + 3) / 4)`, year: sql<string>`to_char(${C.paidOn}, 'YYYY')`,
};
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (k: string) => new Date(`${k}T00:00:00Z`);
/** The first day of the period a day falls in. Weeks start on Monday. Terms follow Zambia's school year: January to April, May to August, September to December. */
export function periodStart(g: Group, d: string) {
  const [y, m] = [Number(d.slice(0, 4)), Number(d.slice(5, 7))];
  if (g === "day") return d; if (g === "year") return `${y}-01-01`; if (g === "month") return `${d.slice(0, 7)}-01`;
  if (g === "term") return `${y}-${String(((Math.ceil(m / 4) - 1) * 4) + 1).padStart(2, "0")}-01`;
  return addDays(d, -((day(d).getUTCDay() + 6) % 7));
}
const keyOf = (g: Group, start: string) => (g === "day" || g === "week" ? start : g === "month" ? start.slice(0, 7) : g === "year" ? start.slice(0, 4) : `${start.slice(0, 4)}-T${Math.ceil(Number(start.slice(5, 7)) / 4)}`);
function nextStart(g: Group, start: string) {
  if (g === "day") return addDays(start, 1); if (g === "week") return addDays(start, 7);
  const d = day(start); d.setUTCMonth(d.getUTCMonth() + (g === "month" ? 1 : g === "term" ? 4 : 12)); return ymd(d);
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A short name for a period, such as "Mar 2026", "Term 2, 2026" or "w/c 2 Mar". */
export function periodLabel(g: Group, start: string, short = false) {
  const [y, m, dd] = [start.slice(0, 4), Number(start.slice(5, 7)), Number(start.slice(8, 10))];
  if (g === "day") return `${dd} ${MON[m - 1]}${short ? "" : ` ${y}`}`; if (g === "week") return `${short ? "" : "Week of "}${dd} ${MON[m - 1]}${short ? "" : ` ${y}`}`;
  if (g === "month") return `${MON[m - 1]} ${short ? y.slice(2) : y}`; if (g === "year") return y;
  return short ? `T${Math.ceil(m / 4)} ${y.slice(2)}` : `Term ${Math.ceil(m / 4)}, ${y} (${MON[m - 1]}–${MON[m + 2]})`;
}
/** The periods to show: those of the chosen dates, or the last few up to today in Zambia. */
export function periods(f: Filters, now = today(ZONE)) {
  const end = periodStart(f.group, f.to ?? now); let start = f.from ? periodStart(f.group, f.from) : end;
  if (!f.from) for (let i = 1; i < SPAN[f.group]; i++) { let p = start; p = periodStart(f.group, addDays(p, -1)); start = p; }
  const list: string[] = []; for (let p = start; p <= end && list.length < 5000; p = nextStart(f.group, p)) list.push(p);
  return { list, first: start, last: f.to ?? addDays(nextStart(f.group, end), -1) };
}
/** Revenue per period, every period present (an empty one is zero). */
export async function series(db: DB, f: Filters, now?: string) {
  const ps = periods(f, now); const b = BUCKET[f.group];
  const rows = await ledger(db, { at: b, ...MEASURES }).where(and(where(f), gte(C.paidOn, ps.first), lte(C.paidOn, ps.last))).groupBy(b) as any[];
  const by = new Map(rows.map((r) => [r.at as string, totals(r)])); const zero = totals({} as Raw);
  return ps.list.map((start) => ({ start, key: keyOf(f.group, start), label: periodLabel(f.group, start), short: periodLabel(f.group, start, true), ...(by.get(keyOf(f.group, start)) ?? zero) }));
}

/* ---------------------------------------------------------------- breakdowns */

/** Per school, the largest earners first. One query for the page, with the number of schools for paging. */
export async function bySchool(db: DB, f: Filters, o: { limit?: number; offset?: number } = {}) {
  const rows = await ledger(db, { id: C.schoolId, name: s.schools.name, ...MEASURES, all: sql<number>`(count(*) over ())::int` }).where(where(f, { search: "schools" }))
    .groupBy(C.schoolId, s.schools.name).orderBy(desc(MEASURES.net), desc(MEASURES.volume), asc(s.schools.name)).limit(o.limit ?? PER_PAGE).offset(o.offset ?? 0) as any[];
  return { total: Number(rows[0]?.all ?? 0), rows: rows.map((r) => ({ id: r.id as string, name: r.name as string, ...totals(r) })) };
}
/** Per payment service (or way of paying, for payments recorded by hand). */
export async function byProvider(db: DB, f: Filters) {
  const rows = await ledger(db, { channel: C.channel, online: C.online, ...MEASURES }).where(where(f)).groupBy(C.channel, C.online).orderBy(desc(MEASURES.net), asc(C.channel)) as any[];
  return rows.map((r) => ({ channel: r.channel as string, name: CHANNEL[r.channel] ?? r.channel, online: !!r.online, ...totals(r) }));
}
/** Per kind of charge, from the split each record keeps (its lines). A payment over two kinds counts in both, each with its own part. */
export async function byType(db: DB, f: Filters) {
  const amount = (k: "amount" | "base" | "commission") => sql`(e.x ->> ${sql.raw(`'${k}'`)})::numeric`; const line = (k: "amount" | "base" | "commission", cond: SQL) => sql`coalesce(round(sum(${amount(k)}) filter (where ${cond}) * 100), 0)::bigint`;
  const res: any = await db.execute(sql`select e.x ->> 'type' as type, ${line("amount", LIVE)} as volume, ${line("base", LIVE)} as base, ${line("commission", REAL)} as gross,
      ${line("commission", sql`not ${C.test} and ${C.status} = 'reversed'`)} as reversed, coalesce(round(sum((e.x ->> 'commission')::numeric - coalesce((e.x ->> 'refunded')::numeric, 0)) filter (where ${LIVE}) * 100), 0)::bigint as net, (count(*) filter (where ${LIVE} and ${amount("amount")} > 0))::int as payments
    from ${C} inner join ${P} on ${P.id} = ${C.paymentId} inner join ${s.schools} on ${s.schools.id} = ${C.schoolId} cross join lateral jsonb_array_elements(${C.categories}) as e(x)
    where ${where(f) ?? sql`true`}${f.type ? sql` and e.x ->> 'type' = ${f.type}` : sql``} group by 1 order by 6 desc, 1`);
  return ((res.rows ?? res) as any[]).map((r) => ({ type: r.type as string, name: CHARGE_TYPES[r.type] ?? r.type, volume: fromCents(Number(r.volume)), base: fromCents(Number(r.base)), gross: fromCents(Number(r.gross)), reversed: fromCents(Number(r.reversed)), net: fromCents(Number(r.net)), payments: Number(r.payments) }));
}
/** Per school and month, for the monthly commission report. */
export async function monthly(db: DB, f: Filters) {
  const month = BUCKET.month;
  const rows = await ledger(db, { month, id: C.schoolId, name: s.schools.name, ...MEASURES }).where(where(f)).groupBy(month, C.schoolId, s.schools.name).orderBy(desc(month), asc(s.schools.name)).limit(100_000) as any[];
  return rows.map((r) => ({ month: r.month as string, id: r.id as string, name: r.name as string, ...totals(r) }));
}

/* ---------------------------------------------------------------- payments */

const ROW = {
  id: C.id, paidOn: C.paidOn, school: s.schools.name, schoolId: C.schoolId, student: sql<string | null>`${s.students.firstName} || ' ' || ${s.students.lastName}`, invoice: s.invoices.number, invoiceId: C.invoiceId,
  receipt: P.number, reference: sql<string | null>`coalesce(${s.momoPayments.receipt}, ${s.momoPayments.outsideId}, ${P.reference})`, channel: C.channel, online: C.online, currency: C.currency,
  gross: C.gross, excess: C.excess, base: C.base, commission: C.commission, schoolNet: C.schoolNet, refunded: C.refunded, commissionRefunded: C.commissionRefunded, providerFee: C.providerFee, feePaidBy: C.feePaidBy,
  status: C.status, test: C.test, voided: P.voided, categories: C.categories, rule: C.rule, source: C.source, note: C.note, reverseReason: C.reverseReason,
};
const paymentsQuery = (db: DB, f: Filters, cols: Record<string, unknown>) => ledger(db, cols).leftJoin(s.invoices, eq(s.invoices.id, C.invoiceId)).leftJoin(s.students, eq(s.students.id, P.studentId))
  .leftJoin(s.momoPayments, eq(s.momoPayments.id, C.momoPaymentId)).where(where(f, { search: "payments" }));
export type PaymentRow = { [K in keyof typeof ROW]: any };
/** One page of payments, newest first, with the number that match. */
export async function paymentPage(db: DB, f: Filters, o: { limit?: number; offset?: number } = {}) {
  const limit = o.limit ?? PER_PAGE, offset = o.offset ?? (f.page - 1) * PER_PAGE;
  const rows = await paymentsQuery(db, f, { ...ROW, all: sql<number>`(count(*) over ())::int` }).orderBy(desc(C.paidOn), desc(C.createdAt), desc(C.id)).limit(limit).offset(offset) as any[];
  let total = Number(rows[0]?.all ?? 0);
  if (!rows.length && offset > 0) { const [c] = await paymentsQuery(db, f, { n: sql<number>`count(*)::int` }) as any[]; total = Number(c?.n ?? 0); }
  return { total, rows: rows as PaymentRow[] };
}
/** Every payment that matches, a batch at a time, for an export. */
export async function* allPayments(db: DB, f: Filters, batch = 2000) {
  for (let offset = 0; ; offset += batch) { const { rows } = await paymentPage(db, f, { limit: batch, offset }); if (rows.length) yield rows; if (rows.length < batch) return; }
}
/** What the commission status of a record is, in words. */
export const statusOf = (r: { status: string; test: boolean }) => (r.test ? "test" : r.status);
/** The provider's fee, or why it isn't known. A payment taken by hand has none. */
export const feeText = (r: { online: boolean; feePaidBy: string | null; providerFee: number }, money: (n: number) => string) =>
  !r.online ? "None" : r.feePaidBy ? `${money(r.providerFee)}, paid by the payer` : "Not known yet (to be matched with the provider)";
