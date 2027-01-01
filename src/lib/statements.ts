import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, nextNumber } from "@/lib/core";
import { fromCents, toCents } from "@/lib/cents";
import { CHANNEL } from "@/lib/commission";
import { fmtMoney, isDay, today } from "@/lib/format";
import { notifyOwners, notifyRoles } from "@/lib/alerts";

/* Monthly statements: once a month has ended, each school gets a statement of the commission it owes the platform for it, in each currency it was paid in.
   - A statement bills each commission record once: what it earns at that moment (the commission, less what was given back for refunds).
   - A record that changes later (a refund, a refund cancelled, a cancelled receipt) shows on the next statement as an adjustment, so an issued statement never changes.
   - Money paid beyond what a statement asked for, or a statement that comes to less than nothing, is credit taken to the next statement.
   - A statement is settled by payments: recorded by the owner, reported by the school and checked by the owner, or confirmed by the payment service.
     Nothing is settled on a page's word alone. Once paid in full, its records count as settled on the revenue page.
   - Commission Bila already kept for the platform as the parent paid (collected) is never billed again: only what is left of it is. When a refund gives some of it back, the school gets it as credit.
   - Test payments are never billed. A statement can be cancelled while nothing was paid on it and no later statement follows it; everything goes back as it was. */

export const ZONE = "Africa/Lusaka";
export const DUE_DAYS = 14; // the due date offered at first; the owner chooses it
export const PAY_METHODS: Record<string, string> = { mobile: "Mobile money", bank: "Bank transfer", cash: "Cash", card: "Card", cheque: "Cheque", other: "Other" };
export const STATES: Record<string, string> = { issued: "To pay", overdue: "Overdue", settled: "Paid", cancelled: "Cancelled" };
type Who = { id: string; name: string };
export type Statement = typeof s.commissionStatements.$inferSelect;
const C = s.platformCommissions, S = s.commissionStatements, L = s.statementLines, P = s.statementPayments;

/** What a record earns now, in cents: nothing once reversed, otherwise the commission less what was given back for refunds. */
export const keptCents = (c: { status: string; commission: number; commissionRefunded: number }) => (c.status === "reversed" ? 0 : Math.max(0, toCents(c.commission) - toCents(c.commissionRefunded)));
const KEPT = sql`(case when ${C.status} = 'reversed' then 0 else greatest(${C.commission} - ${C.commissionRefunded}, 0) end)`;
/** What is left to bill of a record: what it earns, less what Bila already kept for the platform. Below 0, it is the school's. */
const dueCents = (c: Parameters<typeof keptCents>[0] & { collected: number }) => keptCents(c) - toCents(c.collected);
const DUE = sql`(${KEPT} - ${C.collected})`;
/** Records no statement has billed yet. One whose whole commission Bila kept has nothing to bill. A cancelled receipt counts only when Bila kept commission on it. */
const UNBILLED = and(isNull(C.statementId), or(and(ne(C.status, "reversed"), eq(C.collected, 0)), and(sql`${C.collected} > 0`, sql`round(${DUE} * 100) <> 0`)));
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const monthEnd = (m: string) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
export const lastMonth = (day: string) => { const [y, m] = day.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };
export const monthName = (m: string, lang = "en") => new Intl.DateTimeFormat(lang, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
/** What is still to pay on a statement. Below 0 it is credit. */
export const leftCents = (st: { total: number; paid: number }) => toCents(st.total) - toCents(st.paid);
export const stateOf = (st: { status: string; dueOn: string }, now = today(ZONE)) => (st.status === "issued" && st.dueOn < now ? "overdue" : st.status);
const log = (db: DB, schoolId: string, by: Who, action: string, detail: string) => db.insert(s.auditLog).values({ schoolId, userId: by.id, userName: by.name, action, detail: detail.slice(0, 500) });

/* ------------------------------------------------------------------ issuing */

/** Makes one school's statement for an ended month in one currency. Returns null when there is nothing to bill. */
export async function issueStatement(db: DB, o: { schoolId: string; month: string; currency: string; dueOn: string; by: Who }) {
  const now = today(ZONE);
  if (!isMonth(o.month)) throw new UserError("Choose a month.");
  if (o.month >= now.slice(0, 7)) throw new UserError("A month gets its statement once it has ended.");
  if (!isDay(o.dueOn) || o.dueOn < now) throw new UserError("Choose a due date from today on.");
  const to = monthEnd(o.month); const money = (c: number) => fmtMoney(fromCents(c), o.currency);
  const st = await db.transaction(async (tx) => {
    const t = tx as unknown as DB;
    const [school] = await t.select({ id: s.schools.id, name: s.schools.name }).from(s.schools).where(eq(s.schools.id, o.schoolId)).for("update"); // one statement at a time for a school
    if (!school) throw new UserError("This school no longer exists.");
    const [later] = await t.select({ month: S.month }).from(S).where(and(eq(S.schoolId, o.schoolId), eq(S.currency, o.currency), ne(S.status, "cancelled"), sql`${S.month} >= ${o.month}`)).orderBy(desc(S.month)).limit(1);
    if (later) throw new UserError(later.month === o.month ? `${school.name} already has a statement for ${o.month} in ${o.currency}.` : `${school.name} already has a statement for ${later.month}. Statements go month by month.`);
    const row = { c: C, receipt: s.payments.number };
    // New records up to the month's end (older ones missed before are caught up), records billed before that have changed since, and credit not yet used.
    const fresh = await t.select(row).from(C).innerJoin(s.payments, eq(s.payments.id, C.paymentId))
      .where(and(eq(C.schoolId, o.schoolId), eq(C.currency, o.currency), eq(C.test, false), UNBILLED, lte(C.paidOn, to))).orderBy(asc(C.paidOn), asc(s.payments.number)).for("update", { of: C });
    const changed = await t.select(row).from(C).innerJoin(s.payments, eq(s.payments.id, C.paymentId))
      .where(and(eq(C.schoolId, o.schoolId), eq(C.currency, o.currency), isNotNull(C.statementId), sql`round(${DUE} * 100) <> round(${C.billed} * 100)`)).orderBy(asc(C.paidOn), asc(s.payments.number)).for("update", { of: C });
    const credits = await t.select().from(S).where(and(eq(S.schoolId, o.schoolId), eq(S.currency, o.currency), ne(S.status, "cancelled"), isNull(S.carriedTo), sql`round((${S.total} - ${S.paid}) * 100) < 0`)).orderBy(asc(S.month)).for("update");
    if (!fresh.length && !changed.length && !credits.length) return null;
    const lines = [
      ...fresh.map(({ c, receipt }) => { const k = dueCents(c); return { kind: "charge", commissionId: c.id, amount: k, before: 0, paidOn: c.paidOn, detail: `${receipt}: ${fmtMoney(c.gross, c.currency)} through ${CHANNEL[c.channel] ?? c.channel}${c.status === "reversed" ? ", the receipt was cancelled" : toCents(c.commissionRefunded) > 0 ? `, ${fmtMoney(c.refunded, c.currency)} of it refunded` : ""}${toCents(c.collected) > 0 ? `, ${fmtMoney(c.collected, c.currency)} already kept by Bila` : ""}` }; }),
      ...changed.map(({ c, receipt }) => { const k = dueCents(c), b = toCents(c.billed); return { kind: "adjustment", commissionId: c.id, amount: k - b, before: b, paidOn: c.paidOn, detail: `${receipt}: ${c.status === "reversed" ? "the receipt was cancelled" : k < b ? `refunded, ${money(b - k)} of commission given back` : "a refund was cancelled"}` }; }),
      ...credits.map((x) => ({ kind: "credit", commissionId: null, amount: leftCents(x), before: 0, paidOn: null, detail: `Credit from ${x.number}` })),
    ];
    const sum = (k: string) => lines.filter((l) => l.kind === k).reduce((n, l) => n + l.amount, 0);
    const charges = sum("charge"), adjustments = sum("adjustment"), credit = sum("credit"), total = charges + adjustments + credit;
    const settled = total <= 0;
    const [st] = await t.insert(S).values({
      schoolId: o.schoolId, number: await nextNumber(t, o.schoolId, "statement", "STM-", 4), month: o.month, currency: o.currency, periodTo: to, issuedOn: now, dueOn: o.dueOn,
      charges: fromCents(charges), adjustments: fromCents(adjustments), credit: fromCents(credit), total: fromCents(total), payments: fresh.length, issuedBy: o.by.name,
      status: settled ? "settled" : "issued", settledAt: settled ? new Date() : null, note: total < 0 ? "Nothing to pay. The credit is taken to the next statement." : total === 0 ? "Nothing to pay." : null,
    }).returning();
    await t.insert(L).values(lines.map((l) => ({ ...l, statementId: st.id, amount: fromCents(l.amount), before: fromCents(l.before) })));
    if (fresh.length) await t.update(C).set({ statementId: st.id, billed: sql`${DUE}` }).where(inArray(C.id, fresh.map((x) => x.c.id)));
    if (changed.length) await t.update(C).set({ billed: sql`${DUE}` }).where(inArray(C.id, changed.map((x) => x.c.id)));
    if (credits.length) await t.update(S).set({ carriedTo: st.id }).where(inArray(S.id, credits.map((x) => x.id)));
    if (settled) await t.update(C).set({ status: "settled", settledAt: new Date() }).where(and(eq(C.statementId, st.id), eq(C.status, "owed")));
    await log(t, o.schoolId, o.by, "Issued a commission statement", `${st.number} for ${o.month}: ${money(total)} (${fresh.length} payment${fresh.length === 1 ? "" : "s"}${adjustments ? `, adjustments ${money(adjustments)}` : ""}${credit ? `, credit ${money(credit)}` : ""}), due ${o.dueOn}`);
    return st;
  });
  if (st) await notifyRoles(db, { schoolId: o.schoolId, kind: "statement", title: `${st.number}, ${monthName(st.month)}: ${fmtMoney(st.total, st.currency)}`, from: "" }, ["admin", "accountant"], `/app/statements/${st.id}`);
  return st;
}

/** Makes the statements of an ended month for every school with something to bill, or for one school. Each school is done on its own, so one problem doesn't stop the others. */
export async function issueMonth(db: DB, o: { month: string; schoolId: string | null; dueOn: string; by: Who }) {
  if (!isMonth(o.month)) throw new UserError("Choose a month.");
  const to = monthEnd(o.month); const mine = o.schoolId ? eq(C.schoolId, o.schoolId) : undefined;
  const pairs = await db.selectDistinct({ schoolId: C.schoolId, currency: C.currency }).from(C).where(and(mine, eq(C.test, false), or(and(UNBILLED, lte(C.paidOn, to)), and(isNotNull(C.statementId), sql`round(${DUE} * 100) <> round(${C.billed} * 100)`))));
  const owed = await db.selectDistinct({ schoolId: S.schoolId, currency: S.currency }).from(S).where(and(o.schoolId ? eq(S.schoolId, o.schoolId) : undefined, ne(S.status, "cancelled"), isNull(S.carriedTo), sql`round((${S.total} - ${S.paid}) * 100) < 0`));
  const todo = [...new Map([...pairs, ...owed].map((x) => [`${x.schoolId}|${x.currency}`, x])).values()];
  const made: Statement[] = [], skipped: { schoolId: string; currency: string; why: string }[] = [];
  for (const x of todo) {
    try { const st = await issueStatement(db, { ...x, month: o.month, dueOn: o.dueOn, by: o.by }); if (st) made.push(st); }
    catch (e) { if (!(e instanceof UserError)) throw e; skipped.push({ ...x, why: e.message }); }
  }
  return { made, skipped };
}

/* ------------------------------------------------------------------ paying */

async function lockStatement(t: DB, id: string, schoolId?: string | null) {
  const [st] = await t.select().from(S).where(and(eq(S.id, id), schoolId ? eq(S.schoolId, schoolId) : undefined)).for("update");
  if (!st) throw new UserError("This statement no longer exists."); return st;
}
/** Adds up the confirmed payments of a statement. Paid in full, it is settled and so are the records it billed; no longer in full, both are owed again. */
async function applyPaid(t: DB, id: string) {
  const [{ paid }] = await t.select({ paid: sql<number>`coalesce(sum(${P.amount}) filter (where ${P.status} = 'approved'), 0)::float8` }).from(P).where(eq(P.statementId, id));
  const [st] = await t.select().from(S).where(eq(S.id, id)); const full = toCents(paid) >= toCents(st.total);
  const status = st.status === "cancelled" ? "cancelled" : full ? "settled" : "issued";
  await t.update(S).set({ paid: fromCents(toCents(paid)), status, settledAt: status === "settled" ? st.settledAt ?? new Date() : null }).where(eq(S.id, id));
  if (status === "settled" && st.status !== "settled") await t.update(C).set({ status: "settled", settledAt: new Date() }).where(and(eq(C.statementId, id), eq(C.status, "owed")));
  if (status === "issued" && st.status === "settled") await t.update(C).set({ status: "owed", settledAt: null }).where(and(eq(C.statementId, id), eq(C.status, "settled")));
  return { ...st, paid: fromCents(toCents(paid)), status };
}
const checkPayment = (v: { amount: number; method: string; paidOn: string }) => {
  if (!(v.method in PAY_METHODS)) throw new UserError("Choose how it was paid.");
  if (!isDay(v.paidOn) || v.paidOn > today(ZONE)) throw new UserError("Choose the day it was paid, today or before.");
  if (!(toCents(v.amount) > 0)) throw new UserError("Enter an amount above zero.");
};

/** The owner records money received for a statement (a bank transfer, cash, a mobile money transfer). It can't be more than is still to pay. */
export async function recordPayment(db: DB, o: { statementId: string; amount: number; method: string; reference: string | null; paidOn: string; by: Who }) {
  checkPayment(o);
  const st = await db.transaction(async (tx) => {
    const t = tx as unknown as DB; const st = await lockStatement(t, o.statementId); const money = (c: number) => fmtMoney(fromCents(c), st.currency);
    if (st.status === "cancelled") throw new UserError("This statement was cancelled.");
    const left = leftCents(st); if (left <= 0) throw new UserError(`${st.number} is already paid.`);
    if (toCents(o.amount) > left) throw new UserError(`At most ${money(left)} is still to pay on ${st.number}.`);
    await t.insert(P).values({ schoolId: st.schoolId, statementId: st.id, amount: o.amount, currency: st.currency, method: o.method, reference: o.reference, paidOn: o.paidOn, source: "owner", status: "approved", userName: o.by.name, decidedBy: o.by.name, decidedAt: new Date() });
    const after = await applyPaid(t, st.id); await log(t, st.schoolId, o.by, "Recorded a statement payment", `${st.number}: ${money(toCents(o.amount))} by ${PAY_METHODS[o.method].toLowerCase()}${o.reference ? `, ${o.reference}` : ""}`); return after;
  });
  await notifyRoles(db, { schoolId: st.schoolId, kind: "payYes", title: `${st.number}: ${fmtMoney(o.amount, st.currency)}`, from: "" }, ["admin"], `/app/statements/${st.id}`); return st;
}

/** The school says it paid (outside the system). The owner checks it against the account before it counts. */
export async function reportPayment(db: DB, o: { schoolId: string; statementId: string; amount: number; method: string; reference: string; paidOn: string; by: Who }) {
  checkPayment(o); if (!o.reference.trim()) throw new UserError("Enter the transaction or slip number, so it can be found.");
  const p = await db.transaction(async (tx) => {
    const t = tx as unknown as DB; const st = await lockStatement(t, o.statementId, o.schoolId); const money = (c: number) => fmtMoney(fromCents(c), st.currency);
    if (st.status !== "issued") throw new UserError(st.status === "settled" ? `${st.number} is already paid.` : "This statement was cancelled.");
    if (toCents(o.amount) > leftCents(st)) throw new UserError(`At most ${money(leftCents(st))} is still to pay on ${st.number}.`);
    const [open] = await t.select({ n: sql<number>`count(*)::int` }).from(P).where(and(eq(P.statementId, st.id), eq(P.status, "pending"))); if (open.n >= 3) throw new UserError("Several payments are already waiting to be checked. Wait for the answer first.");
    const [p] = await t.insert(P).values({ schoolId: st.schoolId, statementId: st.id, amount: o.amount, currency: st.currency, method: o.method, reference: o.reference.trim(), paidOn: o.paidOn, source: "school", status: "pending", userName: o.by.name }).returning();
    await log(t, st.schoolId, o.by, "Reported a statement payment", `${st.number}: ${money(toCents(o.amount))}, ${o.reference.trim()}`); return { ...p, number: st.number };
  });
  const [school] = await db.select({ name: s.schools.name }).from(s.schools).where(eq(s.schools.id, o.schoolId));
  await notifyOwners(db, { schoolId: o.schoolId, kind: "pay", title: `${p.number}: ${fmtMoney(p.amount, p.currency)}, ${p.reference}`, from: school?.name ?? "" }, `/platform/statements/${o.statementId}`); return p;
}

/** The owner confirms or turns down a payment the school reported. Confirmed money counts even if it is more than was left: the rest is credit. */
export async function decidePayment(db: DB, o: { paymentId: string; approve: boolean; note: string; by: Who }) {
  if (!o.approve && !o.note.trim()) throw new UserError("Say why it is turned down, so the school knows what to do.");
  const r = await db.transaction(async (tx) => {
    const t = tx as unknown as DB; const [p0] = await t.select({ statementId: P.statementId }).from(P).where(eq(P.id, o.paymentId)); if (!p0) throw new UserError("This payment no longer exists.");
    const st = await lockStatement(t, p0.statementId); if (st.status === "cancelled") throw new UserError("This statement was cancelled.");
    const [p] = await t.update(P).set({ status: o.approve ? "approved" : "rejected", decidedBy: o.by.name, decidedAt: new Date(), note: o.note.trim().slice(0, 300) || null }).where(and(eq(P.id, o.paymentId), eq(P.status, "pending"))).returning();
    if (!p) throw new UserError("This payment was already answered.");
    const after = await applyPaid(t, st.id);
    await log(t, st.schoolId, o.by, o.approve ? "Confirmed a statement payment" : "Turned down a statement payment", `${st.number}: ${fmtMoney(p.amount, p.currency)}, ${p.reference ?? ""}${o.note.trim() ? `. ${o.note.trim()}` : ""}`);
    return { st: after, p };
  });
  await notifyRoles(db, { schoolId: r.st.schoolId, kind: o.approve ? "payYes" : "payNo", title: `${r.st.number}: ${fmtMoney(r.p.amount, r.p.currency)}${o.approve ? "" : `. ${o.note.trim()}`}`, from: "" }, ["admin"], `/app/statements/${r.st.id}`); return r;
}

/** The owner takes back a payment recorded by mistake. Not once its credit was taken to a later statement. */
export async function cancelPayment(db: DB, o: { paymentId: string; why: string; by: Who }) {
  if (!o.why.trim()) throw new UserError("Say why this payment is taken back.");
  return db.transaction(async (tx) => {
    const t = tx as unknown as DB; const [p0] = await t.select({ statementId: P.statementId }).from(P).where(eq(P.id, o.paymentId)); if (!p0) throw new UserError("This payment no longer exists.");
    const st = await lockStatement(t, p0.statementId);
    if (st.carriedTo) { const [n] = await t.select({ number: S.number }).from(S).where(eq(S.id, st.carriedTo)); throw new UserError(`The credit from ${st.number} was already taken to ${n?.number ?? "a later statement"}. Cancel that statement first.`); }
    const [p] = await t.update(P).set({ status: "cancelled", decidedBy: o.by.name, decidedAt: new Date(), note: o.why.trim().slice(0, 300) }).where(and(eq(P.id, o.paymentId), eq(P.status, "approved"))).returning();
    if (!p) throw new UserError("Only a confirmed payment can be taken back.");
    const after = await applyPaid(t, st.id); await log(t, st.schoolId, o.by, "Took back a statement payment", `${st.number}: ${fmtMoney(p.amount, p.currency)}. ${o.why.trim()}`); return after;
  });
}

/** A statement payment the payment service confirmed (asked from the server, never taken from the page). Called once, inside the transaction that records the mobile money payment. */
export async function recordOnline(t: DB, m: { id: string; statementId: string | null; amount: number; currency: string; userName: string | null }, v: { method: string; reference: string | null; by?: Who }) {
  if (!m.statementId) throw new Error("A statement payment without its statement");
  const st = await lockStatement(t, m.statementId);
  const [p] = await t.insert(P).values({ schoolId: st.schoolId, statementId: st.id, amount: m.amount, currency: m.currency, method: v.method, reference: v.reference, paidOn: today(ZONE), source: "online", status: "approved", momoPaymentId: m.id, userName: m.userName, decidedBy: v.by?.name ?? "Payment service", decidedAt: new Date(), note: st.status === "cancelled" ? "The statement was cancelled before the money came. Refund it or record it on the next statement." : null }).onConflictDoNothing().returning();
  if (p && st.status !== "cancelled") await applyPaid(t, st.id);
  return { st, p: p ?? null };
}

/* ------------------------------------------------------------------ cancelling */

/** Cancels a statement made by mistake. Only while nothing was paid on it and it is the latest for its school and currency; its records can be billed again. */
export async function cancelStatement(db: DB, o: { statementId: string; why: string; by: Who }) {
  if (!o.why.trim()) throw new UserError("Say why this statement is cancelled.");
  return db.transaction(async (tx) => {
    const t = tx as unknown as DB; const st = await lockStatement(t, o.statementId);
    if (st.status === "cancelled") throw new UserError("This statement was already cancelled.");
    const [paid] = await t.select({ n: sql<number>`count(*)::int` }).from(P).where(and(eq(P.statementId, st.id), notInArray(P.status, ["rejected", "cancelled"]))); if (paid.n) throw new UserError("Payments were recorded on this statement. Take them back or answer them first.");
    const [wait] = await t.select({ id: s.momoPayments.id }).from(s.momoPayments).where(and(eq(s.momoPayments.statementId, st.id), eq(s.momoPayments.status, "waiting"))).limit(1); if (wait) throw new UserError("A mobile money payment for this statement is still waiting for its answer. Try again later.");
    const [later] = await t.select({ number: S.number }).from(S).where(and(eq(S.schoolId, st.schoolId), eq(S.currency, st.currency), ne(S.status, "cancelled"), sql`${S.month} > ${st.month}`)).limit(1); if (later) throw new UserError(`${later.number} came after it. Cancel that one first.`);
    const lines = await t.select().from(L).where(eq(L.statementId, st.id));
    await t.update(C).set({ statementId: null, billed: 0, status: sql`case when ${C.status} = 'settled' then 'owed' else ${C.status} end`, settledAt: null }).where(eq(C.statementId, st.id));
    for (const l of lines.filter((x) => x.kind === "adjustment" && x.commissionId)) await t.update(C).set({ billed: l.before }).where(eq(C.id, l.commissionId!));
    await t.update(S).set({ carriedTo: null }).where(eq(S.carriedTo, st.id));
    const [r] = await t.update(S).set({ status: "cancelled", cancelledAt: new Date(), cancelledBy: o.by.name, cancelReason: o.why.trim().slice(0, 300), settledAt: null }).where(eq(S.id, st.id)).returning();
    await log(t, st.schoolId, o.by, "Cancelled a commission statement", `${st.number} for ${st.month}: ${o.why.trim()}`); return r;
  });
}

/* ------------------------------------------------------------------ reading */

export async function statementList(db: DB, o: { schoolId?: string | null; month?: string | null; status?: string | null; currency?: string | null; limit?: number } = {}) {
  const now = today(ZONE);
  const state = o.status === "overdue" ? and(eq(S.status, "issued"), lt(S.dueOn, now)) : o.status && o.status in STATES ? eq(S.status, o.status) : undefined;
  return db.select({ st: S, school: s.schools.name }).from(S).innerJoin(s.schools, eq(s.schools.id, S.schoolId))
    .where(and(o.schoolId ? eq(S.schoolId, o.schoolId) : undefined, o.month ? eq(S.month, o.month) : undefined, o.currency ? eq(S.currency, o.currency) : undefined, state))
    .orderBy(desc(S.month), asc(s.schools.name), asc(S.currency)).limit(o.limit ?? 500);
}
/** A statement with its lines and payments. With a school, only that school's own. */
export async function statementView(db: DB, id: string, schoolId?: string | null) {
  const [row] = await db.select({ st: S, school: s.schools }).from(S).innerJoin(s.schools, eq(s.schools.id, S.schoolId)).where(and(eq(S.id, id), schoolId ? eq(S.schoolId, schoolId) : undefined));
  if (!row) return null;
  const [lines, pays, waiting] = await Promise.all([
    db.select().from(L).where(eq(L.statementId, id)).orderBy(sql`case ${L.kind} when 'charge' then 0 when 'adjustment' then 1 else 2 end`, asc(L.paidOn), asc(L.detail)),
    db.select().from(P).where(eq(P.statementId, id)).orderBy(desc(P.createdAt)),
    db.select().from(s.momoPayments).where(and(eq(s.momoPayments.statementId, id))).orderBy(desc(s.momoPayments.createdAt)).limit(10),
  ]);
  return { ...row, lines, pays, momo: waiting };
}
/** What each currency still has to be paid across a school's statements, or every school's. */
export async function openBalances(db: DB, schoolId?: string | null) {
  return db.select({ currency: S.currency, left: sql<number>`coalesce(sum(${S.total} - ${S.paid}), 0)::float8`, n: sql<number>`count(*)::int`, overdue: sql<number>`(count(*) filter (where ${S.dueOn} < ${today(ZONE)}))::int` })
    .from(S).where(and(schoolId ? eq(S.schoolId, schoolId) : undefined, eq(S.status, "issued"))).groupBy(S.currency).orderBy(S.currency);
}
export async function pendingPayments(db: DB) {
  return db.select({ p: P, number: S.number, school: s.schools.name }).from(P).innerJoin(S, eq(S.id, P.statementId)).innerJoin(s.schools, eq(s.schools.id, P.schoolId)).where(eq(P.status, "pending")).orderBy(asc(P.createdAt)).limit(200);
}
