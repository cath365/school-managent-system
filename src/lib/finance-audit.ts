import "server-only";
import { s, type DB } from "@/db";
import { notifyRoles } from "@/lib/alerts";
import { fmtMoney } from "@/lib/format";

/* The money record history (finance_changes). Every addition, change, removal, decision and payment on a money record is added here,
   in the same transaction as the change itself, with what the record was before and after. Rows are never changed afterwards: the
   database refuses (migration 0018). The proprietor reads it as the financial activity timeline, so nobody has to send them reports. */

type Who = { db: DB; sid: string; user: { id: string; name: string }; role: string; supportBy?: string | null; school: { currency: string } };

/** Money record types, by their key in resources.ts. Anything else is not money and is not recorded here. */
export const FINANCE_ENTITY: Record<string, string> = {
  expenses: "expense", "other-income": "income", "fee-structure": "fee-structure", "fee-types": "fee-type", "expense-categories": "expense-category", suppliers: "supplier", budgets: "budget",
};
export const ENTITY_LABEL: Record<string, string> = {
  expense: "Expense", income: "Other income", "fee-structure": "Class fee", "fee-type": "Fee type", "expense-category": "Expense category", supplier: "Supplier", budget: "Budget",
  purchase: "Purchase request", quotation: "Quotation", settings: "Approval limits and alerts", receipt: "Payment received",
};
export const ACTION_LABEL: Record<string, string> = {
  added: "Added", changed: "Changed", removed: "Removed", submitted: "Sent for approval", recommended: "Recommended", approved: "Approved", rejected: "Rejected",
  withdrawn: "Taken back to change", payment_pending: "Payment being made", paid: "Payment recorded", cancelled: "Cancelled", reversed: "Reversed", chosen: "Quotation chosen",
};

/** Fields that say nothing about the money and change by themselves. */
const SKIP = new Set(["id", "schoolId", "createdAt", "updatedAt"]);
const plain = (v: unknown) => (v instanceof Date ? v.toISOString() : v ?? null);

/** What changed between two versions of a record: only the fields that differ, before and after. */
export function changedFields(before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].filter((k) => !SKIP.has(k));
  const was: Record<string, unknown> = {}, now: Record<string, unknown> = {};
  for (const k of keys) {
    const a = plain(before?.[k]), b = plain(after?.[k]);
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if (before) was[k] = a; if (after) now[k] = b;
  }
  return { before: before ? was : null, after: after ? now : null, same: before !== null && after !== null && !Object.keys(now).length };
}

/** Adds one line to the history. `db` must be the transaction that makes the change, so the line and the change stand or fall together. */
export async function logChange(ctx: Who, db: DB, v: { entity: string; entityId?: string | null; reference?: string | null; action: string; amount?: number | null; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null; note?: string | null }) {
  await db.insert(s.financeChanges).values({
    schoolId: ctx.sid, entity: v.entity, entityId: v.entityId ?? null, reference: v.reference?.slice(0, 200) ?? null, action: v.action, amount: v.amount ?? null,
    before: v.before ?? null, after: v.after ?? null, userId: ctx.user.id, userName: ctx.supportBy ? `${ctx.user.name} (platform support)` : ctx.user.name, role: ctx.supportBy ? "support" : ctx.role,
    note: v.note?.slice(0, 500) ?? null,
  });
}

/** Records a change made through the usual add, edit and remove forms (lib/engine.ts). A change to money already recorded (a paid expense,
    other income) also rings the proprietor, so a quiet edit can't go unseen. */
export async function recordFormChange(ctx: Who, db: DB, key: string, title: string, old: Record<string, any> | null, row: Record<string, any> | null) {
  const entity = FINANCE_ENTITY[key]; if (!entity) return;
  const d = changedFields(old, row); if (d.same) return;
  const action = !old ? "added" : !row ? "removed" : "changed"; const amount = (row ?? old)?.amount ?? (row ?? old)?.estimate ?? null;
  await logChange(ctx, db, { entity, entityId: (row ?? old)!.id, reference: title, action, amount, before: d.before, after: d.after });
  const recorded = old && (entity === "income" || (entity === "expense" && old.status === "paid"));
  if (recorded) await notifyRoles(db, { schoolId: ctx.sid, kind: "finance", title: `${action === "removed" ? "Removed" : "Changed"}: ${title}${amount !== null ? `, ${fmtMoney(Number(amount), ctx.school.currency)}` : ""}`, from: ctx.user.name, skip: ctx.user.id }, ["proprietor"], "/app/finance-activity?view=history");
}
