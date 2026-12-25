import "server-only";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, audit, nextNumber } from "@/lib/core";
import { fmtMoney, isDay } from "@/lib/format";
import { fromCents, shareOut, toCents } from "@/lib/cents";

/* Refunds: money a school pays back to a payer, against one receipt.
   The school's money is in its own account, so the school pays it back itself (mobile money, bank, cash...). No payment service is asked to move
   money from here: Lenco has no refund in its API, and a refund through Flutterwave or Stripe would move real money, which this system never starts on its own.
   Recording the refund:
   - takes it off what the invoice has been paid (so the balance shows again, unless it was money beyond what was owed);
   - uses up first what was paid beyond what was owed (the excess), which earned no commission;
   - gives back the matching part of the platform's commission: the commission left is the commission times the share of the invoice part still kept.
     That includes any fixed amount and smallest commission, so a full refund gives the whole commission back.
   A refund can be cancelled (typed by mistake); everything is put back as it was. */

type Who = { db: DB; sid: string; user: { id: string; name: string }; school: { name: string; currency: string }; supportBy?: string | null };
export type Refund = typeof s.refunds.$inferSelect;
export const REFUND_METHODS: Record<string, string> = { mobile: "Mobile money", bank: "Bank transfer", cash: "Cash", card: "Back to the card", cheque: "Cheque", other: "Other" };

/** The commission left on a payment once `refunded` of it was paid back, in cents. Half a cent rounds up. */
export function commissionLeft(c: { gross: number; excess: number; commission: number }, refunded: number) {
  const part = toCents(c.gross) - toCents(c.excess); const back = Math.max(0, toCents(refunded) - toCents(c.excess)); const keep = Math.max(0, part - back); const com = toCents(c.commission);
  if (part <= 0 || keep >= part) return com; if (keep === 0) return 0;
  return Number((2n * BigInt(com) * BigInt(keep) + BigInt(part)) / (2n * BigInt(part)));
}
/** How much of a payment can still be refunded, and how much of it is excess still to give back, in cents. */
export function refundable(p: { amount: number; excess: number; refunded: number; voided: boolean }) {
  if (p.voided) return { left: 0, excessLeft: 0 };
  return { left: Math.max(0, toCents(p.amount) - toCents(p.refunded)), excessLeft: Math.max(0, toCents(p.excess) - Math.min(toCents(p.refunded), toCents(p.excess))) };
}

/** Brings the payment's commission record up to date with its refunds. Returns how much more commission was given back now, in cents (negative when a refund was cancelled). */
async function syncCommission(db: DB, paymentId: string) {
  const [p] = await db.select().from(s.payments).where(eq(s.payments.id, paymentId));
  const [c] = await db.select().from(s.platformCommissions).where(eq(s.platformCommissions.paymentId, paymentId)).for("update");
  if (!p || !c || c.status === "reversed") return 0;
  const back = toCents(c.commission) - commissionLeft(c, p.refunded); const before = toCents(c.commissionRefunded);
  const shares = shareOut(back, c.categories.map((x) => toCents(x.commission)));
  await db.update(s.platformCommissions).set({ refunded: p.refunded, commissionRefunded: fromCents(back), categories: c.categories.map((x, i) => ({ ...x, refunded: fromCents(shares[i]) })) }).where(eq(s.platformCommissions.id, c.id));
  return back - before;
}

/** Locks the invoice and then the payment, always in that order, so a refund, a new receipt and a cancellation never wait on each other in a circle. */
async function lockPayment(db: DB, sid: string, paymentId: string) {
  const [p0] = await db.select({ invoiceId: s.payments.invoiceId }).from(s.payments).where(and(eq(s.payments.id, paymentId), eq(s.payments.schoolId, sid)));
  if (!p0) throw new UserError("This payment no longer exists.");
  const [inv] = await db.select().from(s.invoices).where(eq(s.invoices.id, p0.invoiceId)).for("update");
  const [p] = await db.select().from(s.payments).where(eq(s.payments.id, paymentId)).for("update"); return { inv, p };
}

/** Records money paid back against a receipt. The same form sent twice (the same token) is recorded once. */
export async function recordRefund(ctx: Who, v: { paymentId: string; amount: number; method: string; reference: string | null; refundedOn: string; reason: string; token: string }) {
  if (!(v.method in REFUND_METHODS)) throw new UserError("Choose how the money was paid back.");
  if (!isDay(v.refundedOn)) throw new UserError("Choose the day the money was paid back.");
  if (!v.reason.trim()) throw new UserError("Write why the money is paid back.");
  if (!/^[\w-]{16,80}$/.test(v.token)) throw new UserError("Open the page again and fill in the refund once more.");
  return ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; const money = (c: number) => fmtMoney(fromCents(c), ctx.school.currency);
    const { p } = await lockPayment(db, ctx.sid, v.paymentId);
    const [again] = await db.select().from(s.refunds).where(and(eq(s.refunds.schoolId, ctx.sid), eq(s.refunds.token, v.token)));
    if (again) return { refund: again, again: true };
    if (p.voided) throw new UserError("This receipt was cancelled, so there is nothing to refund.");
    const { left, excessLeft } = refundable(p); const want = toCents(v.amount);
    if (want <= 0) throw new UserError("Enter an amount above zero.");
    if (want > left) throw new UserError(left ? `At most ${money(left)} of ${p.number} can still be refunded.` : `${p.number} was already refunded in full.`);
    if (v.refundedOn < p.paidOn) throw new UserError("A refund can't be dated before the payment it pays back.");
    const fromExcess = Math.min(want, excessLeft);
    await db.update(s.payments).set({ refunded: sql`${s.payments.refunded} + ${v.amount}` }).where(eq(s.payments.id, p.id));
    await db.update(s.invoices).set({ paid: sql`${s.invoices.paid} - ${v.amount}` }).where(eq(s.invoices.id, p.invoiceId));
    const given = await syncCommission(db, p.id);
    const [r] = await db.insert(s.refunds).values({
      schoolId: ctx.sid, paymentId: p.id, invoiceId: p.invoiceId, studentId: p.studentId, number: await nextNumber(db, ctx.sid, "refund", "RFD-"), amount: v.amount, fromExcess: fromCents(fromExcess),
      method: v.method, reference: v.reference, refundedOn: v.refundedOn, reason: v.reason.trim().slice(0, 300), commission: fromCents(given), userId: ctx.user.id, userName: ctx.user.name, token: v.token,
    }).returning();
    await audit({ ...ctx, db }, "Refunded a payment", `${r.number}: ${money(want)} of ${p.number}${fromExcess ? ` (${money(fromExcess)} of it paid beyond what was owed)` : ""}, ${REFUND_METHODS[v.method].toLowerCase()}. ${r.reason}`);
    return { refund: r, again: false };
  });
}

/** Cancels a refund recorded by mistake: the payment, the invoice and the commission go back to how they were. */
export async function cancelRefund(ctx: Who, id: string, why: string) {
  if (!why.trim()) throw new UserError("Write why this refund is being cancelled.");
  return ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [r0] = await db.select().from(s.refunds).where(and(eq(s.refunds.id, id), eq(s.refunds.schoolId, ctx.sid))); if (!r0) throw new UserError("This refund no longer exists.");
    await lockPayment(db, ctx.sid, r0.paymentId);
    const [r] = await db.update(s.refunds).set({ voided: true, voidReason: why.trim().slice(0, 300), voidedAt: new Date(), voidedBy: ctx.user.name }).where(and(eq(s.refunds.id, id), eq(s.refunds.voided, false))).returning();
    if (!r) throw new UserError("This refund was already cancelled.");
    await db.update(s.payments).set({ refunded: sql`${s.payments.refunded} - ${r.amount}` }).where(eq(s.payments.id, r.paymentId));
    await db.update(s.invoices).set({ paid: sql`${s.invoices.paid} + ${r.amount}` }).where(eq(s.invoices.id, r.invoiceId));
    await syncCommission(db, r.paymentId);
    await audit({ ...ctx, db }, "Cancelled a refund", `${r.number}, ${fmtMoney(r.amount, ctx.school.currency)}: ${r.voidReason}`);
    return r;
  });
}

/** The refunds of a school, the newest first, with the receipt and student they belong to. */
export async function schoolRefunds(db: DB, sid: string, o: { paymentId?: string; invoiceId?: string; from?: string; to?: string; limit?: number } = {}) {
  return db.select({ r: s.refunds, receipt: s.payments.number, student: sql<string>`${s.students.firstName} || ' ' || ${s.students.lastName}`, invoice: s.invoices.number })
    .from(s.refunds).innerJoin(s.payments, eq(s.payments.id, s.refunds.paymentId)).innerJoin(s.invoices, eq(s.invoices.id, s.refunds.invoiceId)).leftJoin(s.students, eq(s.students.id, s.refunds.studentId))
    .where(and(eq(s.refunds.schoolId, sid), o.paymentId ? eq(s.refunds.paymentId, o.paymentId) : undefined, o.invoiceId ? eq(s.refunds.invoiceId, o.invoiceId) : undefined, o.from ? gte(s.refunds.refundedOn, o.from) : undefined, o.to ? lte(s.refunds.refundedOn, o.to) : undefined))
    .orderBy(sql`${s.refunds.refundedOn} desc, ${s.refunds.createdAt} desc`).limit(o.limit ?? 200);
}
