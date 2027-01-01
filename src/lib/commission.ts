import "server-only";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError } from "@/lib/core";
import { CHARGE_KEYS, CHARGE_TYPES, chargeType } from "@/lib/charges";
import { fromCents, percentOf, shareOut, toCents } from "@/lib/cents";
import { addDays, fmtMoney, isDay, isUuid } from "@/lib/format";
import { netLines } from "@/lib/discounts";

/* The platform's commission on payments schools receive.
   The school's money goes straight to the school's own account. Each payment that earns a commission gets one record here, made in the
   same transaction as its receipt, saying what the school owes the platform for it under the agreement in force that day. */

export type Agreement = typeof s.commissionAgreements.$inferSelect;
export type Commission = typeof s.platformCommissions.$inferSelect;
type Payment = typeof s.payments.$inferSelect;
type MomoRow = typeof s.momoPayments.$inferSelect;
export type Rule = Pick<Agreement, "model" | "percent" | "fixed" | "minimum" | "maximum" | "currency" | "types" | "includeManual">;

export const MODELS: Record<string, string> = { percent: "A percentage", fixed: "A fixed amount", both: "A percentage plus a fixed amount" };
/** Payments that went through a payment service. Practice payments move no money, so they earn nothing. */
export const ONLINE = ["lenco", "bila", "mtn", "airtel", "mpesa", "stripe", "flutterwave"];
export const CHANNEL: Record<string, string> = { lenco: "Lenco", bila: "Bila", mtn: "MTN", airtel: "Airtel", mpesa: "M-Pesa", stripe: "Card (Stripe)", flutterwave: "Flutterwave", reported: "Code reported by a parent", cash: "Cash", bank: "Bank transfer", mobile: "Mobile money, by hand", card: "Card, by hand", cheque: "Cheque" };

/* ------------------------------------------------------------- the arithmetic */

/** Splits the part of a payment that went to the invoice over its lines, by kind of charge, in cents. Give the lines after their discounts (netLines):
    a bursary or sibling discount lowers the lines it covers, and an amount typed in lowers every line alike. */
export function allocate(items: { category: string; amount: number }[], cents: number) {
  const lines = items.length ? items : [{ category: "fees", amount: 1 }];
  const parts = shareOut(cents, lines.map((l) => Math.max(0, toCents(l.amount)))); const by = new Map<string, number>();
  lines.forEach((l, i) => by.set(chargeType(l.category), (by.get(chargeType(l.category)) ?? 0) + parts[i]));
  return [...by].map(([type, c]) => ({ type, cents: c }));
}

/** The commission on one payment. The percentage is taken of the kinds of charge the agreement covers; the fixed amount, smallest and largest are per payment.
    It is never more than the covered amount itself. Fixed amounts in another currency than the payment's are left out, and the record says so. */
export function calcCommission(rule: Rule | null, parts: { type: string; cents: number }[], currency: string) {
  const covered = (t: string) => !!rule && rule.types.includes(t);
  const base = parts.reduce((n, p) => n + (covered(p.type) ? p.cents : 0), 0); let c = 0; let note: string | null = null;
  if (rule && base > 0) {
    const same = rule.currency === currency;
    if (rule.model !== "fixed") c += percentOf(base, rule.percent);
    if (rule.model !== "percent" && same) c += toCents(rule.fixed);
    if (same && rule.minimum !== null) c = Math.max(c, toCents(rule.minimum));
    if (same && rule.maximum !== null) c = Math.min(c, toCents(rule.maximum));
    if (!same && (rule.model !== "percent" || rule.minimum !== null || rule.maximum !== null)) note = `The agreement's amounts are in ${rule.currency} and this payment is in ${currency}, so only its percentage was used.`;
    c = Math.min(c, base);
  }
  const shares = shareOut(c, parts.map((p) => (covered(p.type) ? p.cents : 0)));
  return { base, commission: c, note, categories: parts.map((p, i) => ({ type: p.type, amount: fromCents(p.cents), base: fromCents(covered(p.type) ? p.cents : 0), commission: fromCents(shares[i]) })) };
}

/** The terms in words, such as "1.5% plus ZMW 2 a payment, at least ZMW 5". */
export function describeRule(r: Rule) {
  const m = (n: number) => fmtMoney(n, r.currency); const parts = [r.model !== "fixed" ? `${r.percent}%` : null, r.model !== "percent" ? `${r.model === "both" ? "plus " : ""}${m(r.fixed)} a payment` : null];
  return [parts.filter(Boolean).join(" "), r.minimum !== null ? `at least ${m(r.minimum)}` : null, r.maximum !== null ? `at most ${m(r.maximum)}` : null].filter(Boolean).join(", ");
}
/** The percentage Bila keeps for the platform as each parent pays. Bila can only take one percentage of the whole payment, at most 5%, so it is never more than the
    agreement asks: 0 when the agreement is a fixed amount, covers only some kinds of charge or has a largest commission. What is left comes on the monthly statement. */
export const percentAtOnce = (r: Rule | null) => (!r || r.model === "fixed" || r.maximum !== null || !CHARGE_KEYS.every((k) => r.types.includes(k)) ? 0 : Math.min(5, Math.floor(r.percent * 100 + 1e-6) / 100));
export const describeTypes = (types: string[]) => (CHARGE_KEYS.every((k) => types.includes(k)) ? "Every kind of charge" : types.map((k) => CHARGE_TYPES[k] ?? k).join(", "));

/* ------------------------------------------------------------------ agreements */

const A = s.commissionAgreements;
/** The agreement in force for a school on a day: its own, or else the one for every school. */
export async function agreementFor(db: DB, schoolId: string, day: string) {
  const inForce = and(lte(A.startsOn, day), or(isNull(A.endsOn), gte(A.endsOn, day)));
  const [own] = await db.select().from(A).where(and(eq(A.schoolId, schoolId), inForce)).orderBy(desc(A.startsOn)).limit(1); if (own) return own;
  const [all] = await db.select().from(A).where(and(isNull(A.schoolId), inForce)).orderBy(desc(A.startsOn)).limit(1); return all ?? null;
}

const num = (f: FormData, k: string, what: string, optional = false, decimals = 2) => {
  const raw = String(f.get(k) ?? "").trim(); if (!raw) { if (optional) return null; throw new UserError(`${what}: enter an amount.`); }
  if (!new RegExp(`^\\d{1,11}(\\.\\d{1,${decimals}})?$`).test(raw)) throw new UserError(`${what}: enter a number such as 2 or 2.50${decimals > 2 ? ", with at most four decimals" : ""}.`); return Number(raw);
};
/** Starts a new agreement for one school or for every school. The agreement it replaces ends the day before, so nothing already recorded changes. */
export async function saveAgreement(db: DB, f: FormData, by: string) {
  const scope = String(f.get("school") ?? ""); let schoolId: string | null = null;
  if (scope) { const [x] = isUuid(scope) ? await db.select({ id: s.schools.id }).from(s.schools).where(eq(s.schools.id, scope)) : []; if (!x) throw new UserError("Choose a school."); schoolId = x.id; }
  const model = String(f.get("model") ?? ""); if (!(model in MODELS)) throw new UserError("Choose how the commission is worked out.");
  const percent = model === "fixed" ? 0 : num(f, "percent", "Percentage", false, 4)!; if (model !== "fixed" && (percent <= 0 || percent > 100)) throw new UserError("Percentage: enter a number above 0 and at most 100.");
  const fixed = model === "percent" ? 0 : num(f, "fixed", "Fixed amount")!; if (model !== "percent" && fixed <= 0) throw new UserError("Fixed amount: enter an amount above zero.");
  const minimum = num(f, "minimum", "Smallest commission", true), maximum = num(f, "maximum", "Largest commission", true);
  if (minimum !== null && maximum !== null && minimum > maximum) throw new UserError("The smallest commission is more than the largest.");
  const currency = String(f.get("currency") ?? "").trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(currency)) throw new UserError("Currency: use the three-letter code, such as ZMW.");
  const types = f.getAll("types").map(String).filter((k) => CHARGE_KEYS.includes(k)); if (!types.length) throw new UserError("Tick at least one kind of charge.");
  const startsOn = String(f.get("startsOn") ?? ""); if (!isDay(startsOn)) throw new UserError("Starts on: choose a valid date.");
  const note = String(f.get("note") ?? "").trim().slice(0, 300) || null;
  return db.transaction(async (tx) => {
    const t = tx as unknown as DB; const mine = schoolId ? eq(A.schoolId, schoolId) : isNull(A.schoolId);
    await t.execute(sql`select pg_advisory_xact_lock(727101)`); // one change to agreements at a time
    for (const x of await t.select().from(A).where(and(mine, or(isNull(A.endsOn), gte(A.endsOn, startsOn))))) {
      if (x.startsOn >= startsOn) {
        const [{ n }] = await t.select({ n: count() }).from(s.platformCommissions).where(eq(s.platformCommissions.agreementId, x.id));
        if (n) throw new UserError(`An agreement starting on ${x.startsOn} already has commission records. Choose a start date after ${x.startsOn}.`);
        await t.delete(A).where(eq(A.id, x.id)); // never used: replaced outright
      } else {
        // Payments already recorded under the agreement being replaced keep it: the new one may only start after the last of them.
        const [{ last }] = await t.select({ last: sql<string | null>`max(${s.platformCommissions.paidOn})::text` }).from(s.platformCommissions).where(and(eq(s.platformCommissions.agreementId, x.id), gte(s.platformCommissions.paidOn, startsOn)));
        if (last) throw new UserError(`Payments up to ${last} were already recorded under the agreement in force now. Start the new one after ${last}.`);
        await t.update(A).set({ endsOn: addDays(startsOn, -1) }).where(eq(A.id, x.id));
      }
    }
    const [a] = await t.insert(A).values({ schoolId, model, percent, fixed, minimum, maximum, currency, types, includeManual: f.get("includeManual") === "on", startsOn, note, createdBy: by }).returning(); return a;
  });
}
/** Ends an agreement after a day. A school then falls back to the agreement for every school. One that hasn't started yet and has no records is removed. */
export async function endAgreement(db: DB, id: string, lastDay: string) {
  if (!isUuid(id) || !isDay(lastDay)) throw new UserError("Choose the agreement and the last day.");
  const [x] = await db.select().from(A).where(eq(A.id, id)); if (!x) throw new UserError("This agreement no longer exists.");
  if (x.endsOn && x.endsOn <= lastDay) throw new UserError(`This agreement already ends on ${x.endsOn}.`);
  const [{ n }] = await db.select({ n: count() }).from(s.platformCommissions).where(and(eq(s.platformCommissions.agreementId, x.id), gt(s.platformCommissions.paidOn, lastDay)));
  if (n) throw new UserError(`Payments after ${lastDay} were already recorded under this agreement. Choose a later last day.`);
  if (x.startsOn > lastDay) { await db.delete(A).where(eq(A.id, x.id)); return null; }
  const [a] = await db.update(A).set({ endsOn: lastDay }).where(eq(A.id, x.id)).returning(); return a;
}

/* ------------------------------------------------------------------- recording */

/** Whether a payment used a test key or a sandbox, as the school's settings say now. Test payments are recorded but owe nothing. */
async function testPayment(db: DB, m: MomoRow) {
  const [a] = await db.select().from(s.momoAccounts).where(eq(s.momoAccounts.schoolId, m.schoolId)).limit(1);
  if (m.provider === "stripe") return /^(sk|rk)_test_/.test(a?.cardKey ?? "");
  // Fees through Bila come in on the owner's account, the one with no school.
  if (m.provider === "bila") return !(await db.select({ live: s.momoAccounts.live }).from(s.momoAccounts).where(and(isNull(s.momoAccounts.schoolId), eq(s.momoAccounts.provider, "bila"), eq(s.momoAccounts.live, true)))).length;
  return !(a && a.provider === m.provider && a.live);
}

/** Records what a new receipt earns the platform, once: a second call for the same receipt changes nothing.
    Run it in the transaction that made the receipt. Online payments always get a record (it may be 0, and says why); payments
    recorded by hand only when the school's agreement includes them. Returns the record, or null when there is none. */
export async function chargeCommission(db: DB, p: Payment, o: { momo?: MomoRow | null; source?: "live" | "backfill" } = {}) {
  const momo = o.momo ?? null; if (momo?.provider === "practice") return null;
  const online = !!momo && ONLINE.includes(momo.provider); const ag = await agreementFor(db, p.schoolId, p.paidOn);
  if (!online && !ag?.includeManual) return null;
  const [school] = await db.select({ currency: s.schools.currency }).from(s.schools).where(eq(s.schools.id, p.schoolId)); const currency = momo?.currency ?? school.currency;
  const items = await db.select({ category: s.invoiceItems.category, amount: s.invoiceItems.amount }).from(s.invoiceItems).where(eq(s.invoiceItems.invoiceId, p.invoiceId));
  const [inv] = await db.select({ discounts: s.invoices.discounts }).from(s.invoices).where(eq(s.invoices.id, p.invoiceId));
  const r = calcCommission(ag, allocate(netLines(items, inv?.discounts ?? []).lines, Math.max(0, toCents(p.amount) - toCents(p.excess))), currency);
  const fee = momo && online ? toCents(momo.fee) : 0; // Bila says its fee: the payer paid it on top, so the school still got the whole amount
  const test = online ? await testPayment(db, momo!) : false; const taken = momo && online ? toCents(momo.taken) : 0; // what Bila already kept for the platform
  const all = !test && taken > 0 && taken === r.commission; // nothing is left to bill
  const [row] = await db.insert(s.platformCommissions).values({
    schoolId: p.schoolId, paymentId: p.id, momoPaymentId: momo?.id ?? null, invoiceId: p.invoiceId, paidOn: p.paidOn, currency,
    online, channel: online ? momo!.provider : momo ? "reported" : p.method,
    gross: p.amount, excess: p.excess, providerFee: fromCents(fee), feePaidBy: fee > 0 ? "payer" : null,
    collected: fromCents(taken), ...(all && { status: "settled", settledAt: new Date() }),
    base: fromCents(r.base), commission: fromCents(r.commission), schoolNet: fromCents(toCents(p.amount) - r.commission),
    agreementId: ag?.id ?? null, rule: ag && { agreementId: ag.id, forSchool: !!ag.schoolId, model: ag.model, percent: ag.percent, fixed: ag.fixed, minimum: ag.minimum, maximum: ag.maximum, currency: ag.currency, types: ag.types, includeManual: ag.includeManual, startsOn: ag.startsOn },
    categories: r.categories, test, source: o.source ?? "live",
    note: ag ? r.note : "No commission agreement was in force on this day, so nothing is owed.",
  }).onConflictDoNothing({ target: s.platformCommissions.paymentId }).returning();
  return row ?? null;
}

/** A cancelled receipt owes nothing: its commission is reversed. The record stays, so the history shows what happened.
    One already settled on a statement is reversed too: the next statement gives it back as an adjustment. */
export async function reverseCommission(db: DB, paymentId: string, why: string) {
  const [r] = await db.update(s.platformCommissions).set({ status: "reversed", reversedAt: new Date(), reverseReason: why.slice(0, 300) })
    .where(and(eq(s.platformCommissions.paymentId, paymentId), inArray(s.platformCommissions.status, ["owed", "settled"]))).returning(); return r ?? null;
}

/** Works out the commission on older receipts that have no record yet, under the agreement that was in force on each one's day.
    Safe to run again: a receipt that already has a record is skipped, and the database refuses a second one. */
export async function backfillCommissions(db: DB) {
  const C = s.platformCommissions; let after: { at: Date; id: string } | null = null; let looked = 0, made = 0, reversed = 0;
  for (;;) {
    const rows = await db.select({ p: s.payments, m: s.momoPayments }).from(s.payments)
      .leftJoin(s.momoPayments, and(eq(s.momoPayments.paymentId, s.payments.id), eq(s.momoPayments.kind, "fee"))).leftJoin(C, eq(C.paymentId, s.payments.id))
      .where(and(isNull(C.id), after ? or(gt(s.payments.createdAt, after.at), and(eq(s.payments.createdAt, after.at), gt(s.payments.id, after.id))) : undefined))
      .orderBy(asc(s.payments.createdAt), asc(s.payments.id)).limit(500);
    if (!rows.length) break; looked += rows.length; const last: Payment = rows.at(-1)!.p; after = { at: last.createdAt, id: last.id };
    for (const { p, m } of rows) await db.transaction(async (tx) => {
      const t = tx as unknown as DB; const r = await chargeCommission(t, p, { momo: m, source: "backfill" }); if (!r) return; made++;
      if (p.voided && await reverseCommission(t, p.id, `The receipt was cancelled before commission was recorded${p.voidReason ? `: ${p.voidReason}` : ""}`)) reversed++;
    });
  }
  return { looked, made, reversed };
}

/* ---------------------------------------------------------------------- reading */

const C = s.platformCommissions;
/** Online school fees and their commission, per school and month. Reversed records are left out; test payments are shown apart and owe nothing. */
export async function feeShare(db: DB) {
  const month = sql<string>`to_char(${C.paidOn}, 'YYYY-MM')`;
  const rows = await db.select({ schoolId: C.schoolId, school: s.schools.name, month, currency: C.currency, test: C.test, total: sql<number>`sum(${C.gross} - ${C.excess})::float8`, share: sql<number>`sum(${C.commission})::float8`, n: sql<number>`count(*)::int` })
    .from(C).innerJoin(s.schools, eq(s.schools.id, C.schoolId)).where(and(eq(C.online, true), eq(C.status, "owed")))
    .groupBy(C.schoolId, s.schools.name, month, C.currency, C.test).orderBy(desc(month), s.schools.name, C.test).limit(200);
  return rows.map((r) => ({ ...r, total: fromCents(toCents(r.total)), share: fromCents(toCents(r.share)) }));
}
/** Totals for the owner: what is owed, what was reversed, and test payments, per currency. */
export async function commissionTotals(db: DB, schoolId?: string) {
  return db.select({ currency: C.currency, status: C.status, test: C.test, n: sql<number>`count(*)::int`, gross: sql<number>`sum(${C.gross})::float8`, commission: sql<number>`sum(${C.commission})::float8` })
    .from(C).where(schoolId ? eq(C.schoolId, schoolId) : undefined).groupBy(C.currency, C.status, C.test);
}
export async function commissionRecords(db: DB, o: { schoolId?: string; limit?: number } = {}) {
  return db.select({ c: C, school: s.schools.name, receipt: s.payments.number }).from(C).innerJoin(s.schools, eq(s.schools.id, C.schoolId)).innerJoin(s.payments, eq(s.payments.id, C.paymentId))
    .where(o.schoolId ? eq(C.schoolId, o.schoolId) : undefined).orderBy(desc(C.paidOn), desc(C.createdAt)).limit(o.limit ?? 200);
}
export async function allAgreements(db: DB) {
  return db.select({ a: A, school: s.schools.name }).from(A).leftJoin(s.schools, eq(s.schools.id, A.schoolId)).orderBy(sql`${A.schoolId} is not null`, s.schools.name, desc(A.startsOn));
}
