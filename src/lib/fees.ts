import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, audit, nextNumber } from "@/lib/core";
import { tellFamily } from "@/lib/family";
import { fmtMoney } from "@/lib/format";
import { fromCents, toCents } from "@/lib/cents";
import { freeToPay, waitingFees } from "@/lib/momo";
import { chargeCommission, reverseCommission } from "@/lib/commission";

/* Receipts the school's staff record by hand, and taking them back. The online ones are made in lib/momo.ts settle. */

type Who = { db: DB; sid: string; user: { id: string; name: string }; school: { name: string; currency: string }; supportBy?: string | null };

/** Records money received for an invoice. It may not be more than is still owed, counting the online payments still waiting for an answer. */
export async function recordReceipt(ctx: Who, v: { invoiceId: string; amount: number; method: string; reference: string | null; paidOn: string }) {
  await waitingFees(ctx.db, v.invoiceId); // asks the services first, so a payment that has just gone through is counted
  return ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; const money = (c: number) => fmtMoney(fromCents(c), ctx.school.currency);
    const [inv] = await db.select().from(s.invoices).where(and(eq(s.invoices.id, v.invoiceId), eq(s.invoices.schoolId, ctx.sid))).for("update");
    if (!inv || inv.cancelled) throw new UserError("This invoice was cancelled or no longer exists.");
    const { owed, held, free } = await freeToPay(db, inv); const want = toCents(v.amount);
    if (want > owed) throw new UserError(`Only ${money(owed)} is left to pay on this invoice.`);
    if (want > free) throw new UserError(`A mobile money or card payment of ${money(held)} for this invoice is still waiting for an answer. Take at most ${money(free)} now, or wait for it to finish.`);
    const [p] = await db.insert(s.payments).values({
      schoolId: ctx.sid, invoiceId: inv.id, studentId: inv.studentId, number: await nextNumber(db, ctx.sid, "receipt", "RCT-"), amount: v.amount, method: v.method,
      reference: v.reference, paidOn: v.paidOn, receivedBy: ctx.user.name,
    }).returning();
    await db.update(s.invoices).set({ paid: sql`${s.invoices.paid} + ${v.amount}` }).where(eq(s.invoices.id, inv.id));
    await chargeCommission(db, p); // only when the school's agreement covers payments recorded by hand
    await tellFamily(db, { schoolId: ctx.sid, kind: "paid", from: ctx.school.name, skip: ctx.user.id }, [{ studentId: inv.studentId, title: `${fmtMoney(v.amount, ctx.school.currency)}, ${p.number}`, href: `/app/receipts/${p.id}` }]);
    await audit({ ...ctx, db }, "Received a payment", `${p.number}, ${fmtMoney(v.amount, ctx.school.currency)}`);
    return p;
  });
}

/** Cancels a receipt and puts the invoice balance back. */
export async function voidReceipt(ctx: Who, id: string, why: string) {
  return ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    // The invoice first, then the payment: the same order as refunds, so the two never wait on each other.
    const [p0] = await db.select().from(s.payments).where(and(eq(s.payments.id, id), eq(s.payments.schoolId, ctx.sid))); if (!p0) throw new UserError("This payment no longer exists.");
    await db.select({ id: s.invoices.id }).from(s.invoices).where(eq(s.invoices.id, p0.invoiceId)).for("update");
    const [p] = await db.update(s.payments).set({ voided: true, voidReason: why }).where(and(eq(s.payments.id, id), eq(s.payments.voided, false), eq(s.payments.refunded, 0))).returning();
    if (!p) { const [now] = await db.select().from(s.payments).where(eq(s.payments.id, id)); throw new UserError(now?.voided ? "This payment was already cancelled." : "Money was already refunded on this payment. Cancel the refunds first, or refund the rest of it instead."); }
    await db.update(s.invoices).set({ paid: sql`${s.invoices.paid} - ${p.amount}` }).where(eq(s.invoices.id, p.invoiceId));
    await reverseCommission(db, p.id, `The receipt was cancelled: ${why}`);
    await audit({ ...ctx, db }, "Cancelled a payment", `${p.number}: ${why}`);
    return p;
  });
}

/** Cancels an invoice with nothing paid on it. Not while an online payment for it is still waiting: that money could still arrive. */
export async function cancelInvoiceRecord(ctx: Who, id: string) {
  await waitingFees(ctx.db, id);
  return ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; // the invoice stays locked from the check to the change, so no payment can start in between
    const [inv] = await db.select().from(s.invoices).where(and(eq(s.invoices.id, id), eq(s.invoices.schoolId, ctx.sid))).for("update");
    if (inv && (await freeToPay(db, inv)).held) throw new UserError("A mobile money or card payment for this invoice is still waiting for an answer. Wait for it to finish, then cancel the invoice.");
    const [i] = inv ? await db.update(s.invoices).set({ cancelled: true }).where(and(eq(s.invoices.id, id), eq(s.invoices.paid, 0), eq(s.invoices.cancelled, false))).returning() : [];
    if (!i) throw new UserError("An invoice with payments on it can't be cancelled. Cancel the payments first.");
    await audit({ ...ctx, db }, "Cancelled an invoice", i.number); return i;
  });
}
