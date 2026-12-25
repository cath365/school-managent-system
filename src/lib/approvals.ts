import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, nextNumber, type Ctx } from "@/lib/core";
import { notify, notifyRoles } from "@/lib/alerts";
import { fmtMoney } from "@/lib/format";
import { toCents } from "@/lib/cents";
import { changedFields, logChange } from "@/lib/finance-audit";
import { LEVEL_LABEL, decisionFor, levelFor, rankOf, type Level } from "@/lib/approval-rules";

export { LEVEL_LABEL, decisionFor, levelFor, rankOf };

/* Expense approvals, and purchase requests that become expenses. The rules themselves (which level, who may decide) are pure and live in
   lib/approval-rules.ts. Here: the steps, each in one transaction that also adds to the money record history and the approval history.

   An expense goes draft -> submitted (sent for approval) -> pending (recommended by someone below the level it needs) -> approved or rejected.
   Approval is not payment: an approved expense becomes paid only when someone records the payment (method, reference, date), possibly after
   "payment pending" (a cheque written, a transfer started). Only paid expenses are money out. A paid expense is corrected by a reversal: a new
   entry taking the same amount back, never by changing it. With approvals off, the school works as before: a new expense is paid at once. */

export type Settings = typeof s.financeSettings.$inferSelect;
export const defaultSettings = (schoolId: string): Settings => ({ schoolId, approvalsOn: false, accountantLimit: 0, adminLimit: null, selfApproval: false, largeExpense: null, unusualTimes: 3, overduePercent: 25, waitingDays: 3, updatedAt: new Date(0), updatedBy: null });
export async function getSettings(db: DB, sid: string): Promise<Settings> {
  const [r] = await db.select().from(s.financeSettings).where(eq(s.financeSettings.schoolId, sid));
  return r ?? defaultSettings(sid);
}
/** The school's active proprietor logins. */
export const proprietors = (db: DB, sid: string) => db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(and(eq(s.users.schoolId, sid), eq(s.users.role, "proprietor"), eq(s.users.active, true)));

type Expense = typeof s.expenses.$inferSelect; type Purchase = typeof s.purchaseRequests.$inferSelect;
const tx = <T,>(ctx: Ctx, fn: (db: DB) => Promise<T>) => ctx.db.transaction((t) => fn(t as unknown as DB));
const money = (ctx: Ctx, n: number) => fmtMoney(n, ctx.school.currency);
const noSupport = (ctx: Ctx) => { if (ctx.supportBy) throw new UserError("Platform support can't approve, pay or change a school's expenses. The school does this itself."); };
const MONEY = ["admin", "accountant"];
const need = (ok: boolean, why: string) => { if (!ok) throw new UserError(why); };
const reasonOf = (r: string | null | undefined, required = false) => { const x = (r ?? "").trim().slice(0, 500); if (required && x.length < 3) throw new UserError("Say why, so the history shows it."); return x || null; };

async function lockExpense(db: DB, sid: string, id: string) {
  const [e] = await db.select().from(s.expenses).where(and(eq(s.expenses.id, id), eq(s.expenses.schoolId, sid))).for("update");
  if (!e) throw new UserError("This expense no longer exists."); return e;
}
async function lockPurchase(db: DB, sid: string, id: string) {
  const [p] = await db.select().from(s.purchaseRequests).where(and(eq(s.purchaseRequests.id, id), eq(s.purchaseRequests.schoolId, sid))).for("update");
  if (!p) throw new UserError("This purchase request no longer exists."); return p;
}
/** Adds a decision to the approval history. */
const decided = (ctx: Ctx, db: DB, v: { expenseId?: string; purchaseId?: string; reference: string; decision: string; level: number | null; amount: number; reason?: string | null }) =>
  db.insert(s.expenseApprovals).values({ schoolId: ctx.sid, expenseId: v.expenseId ?? null, purchaseId: v.purchaseId ?? null, reference: v.reference.slice(0, 200), decision: v.decision, level: v.level, amount: v.amount, currency: ctx.school.currency,
    userId: ctx.user.id, userName: ctx.user.name, role: ctx.role, reason: v.reason ?? null });

/** People who could decide an item at this level, other than the person who asked for it (unless the school allows that).
    Those of the lowest fitting rank first, so an accountant's expense doesn't ring the proprietor. */
export async function deciders(db: DB, sid: string, level: number, requestedBy: string | null, selfApproval: boolean) {
  const people = await db.select({ id: s.users.id, name: s.users.name, role: s.users.role }).from(s.users).where(and(eq(s.users.schoolId, sid), eq(s.users.active, true), inArray(s.users.role, ["accountant", "admin", "proprietor"])));
  const fit = people.filter((p) => rankOf(p.role) >= level && (selfApproval || p.id !== requestedBy)).sort((a, b) => rankOf(a.role) - rankOf(b.role) || a.name.localeCompare(b.name));
  return fit;
}
async function ringDeciders(ctx: Ctx, db: DB, level: number, requestedBy: string | null, x: Settings, title: string, href: string) {
  const fit = await deciders(db, ctx.sid, level, requestedBy, x.selfApproval); const low = fit.length ? rankOf(fit[0].role) : 0;
  await notify(db, { schoolId: ctx.sid, kind: "approval", title, from: ctx.user.name, skip: ctx.user.id }, fit.filter((p) => rankOf(p.role) === low).map((p) => ({ userId: p.id, href })));
}
/** The proprietor hears of every expense from the school's "large expense" amount, whoever approves it. */
async function ringLarge(ctx: Ctx, db: DB, x: Settings, amount: number, title: string, href: string) {
  if (x.largeExpense === null || toCents(amount) < toCents(x.largeExpense)) return;
  await notifyRoles(db, { schoolId: ctx.sid, kind: "bigExpense", title: `${title}, ${money(ctx, amount)}`, from: ctx.user.name, skip: ctx.user.id }, ["proprietor"], href);
}
async function checkLevelReachable(db: DB, sid: string, level: Level) {
  if (level === 3 && !(await proprietors(db, sid)).length) throw new UserError("This amount needs the proprietor's approval, and the school has no active proprietor login. Ask the administrator to add one under Logins, or change the limits under Approval limits and alerts.");
}

/* ------------------------------------------------------------- expense form rules */

/** Rules for the usual expense form (lib/engine.ts). A new expense is a draft while approvals are on, and paid at once while they are off. */
export async function expenseBeforeSave(ctx: Ctx, db: DB, v: Record<string, any>, old: Expense | null) {
  v.updatedAt = new Date();
  if (!old) {
    const x = await getSettings(db, ctx.sid); v.requestedBy = ctx.user.id; v.requestedName = ctx.user.name;
    if (x.approvalsOn) v.status = "draft";
    else Object.assign(v, { status: "paid", paidAt: new Date(), paidBy: ctx.user.name }); // as before approvals: recorded as money spent
    return;
  }
  if (old.reversalOf) throw new UserError("A reversal can't be changed. It is the correction itself.");
  const amountChanged = v.amount !== undefined && toCents(v.amount) !== toCents(old.amount); const dayChanged = v.spentOn !== undefined && v.spentOn !== old.spentOn;
  switch (old.status) {
    case "draft": return;
    case "rejected": Object.assign(v, { status: "draft", level: null }); return; // changed after being turned down: a draft again, to be sent anew
    case "submitted": case "pending": throw new UserError("This expense is waiting for approval, so it can't be changed. Take it back first, change it, then send it again.");
    case "cancelled": throw new UserError("A cancelled expense can't be changed.");
    case "approved": case "payment_pending": if (amountChanged) throw new UserError(`This expense was approved for ${money(ctx, old.amount)}. To change the amount, cancel it and ask again.`); return;
    case "paid": if (amountChanged || dayChanged) throw new UserError("This expense is paid. To correct its amount or date, reverse it and record it again."); return;
  }
}
export async function expenseBeforeDelete(db: DB, row: Expense) {
  if (row.reversalOf) throw new UserError("A reversal can't be removed. It is the correction itself.");
  if (row.status !== "draft") throw new UserError("Only a draft can be removed. Cancel this expense, or reverse it if it was paid.");
  const [x] = await db.select({ id: s.expenseApprovals.id }).from(s.expenseApprovals).where(eq(s.expenseApprovals.expenseId, row.id)).limit(1);
  if (x) throw new UserError("This expense was sent for approval before, so it is kept. Cancel it instead.");
}

/* ------------------------------------------------------------------- expense steps */

export async function submitExpense(ctx: Ctx, id: string) {
  noSupport(ctx);
  return tx(ctx, async (db) => {
    const e = await lockExpense(db, ctx.sid, id); const x = await getSettings(db, ctx.sid);
    need(["draft", "rejected"].includes(e.status), "Only a draft can be sent for approval.");
    need(MONEY.includes(ctx.role) || e.requestedBy === ctx.user.id, "You can't send this expense for approval.");
    need(e.amount > 0, "Give the expense an amount first.");
    const level = levelFor(e.amount, x); await checkLevelReachable(db, ctx.sid, level);
    const [r] = await db.update(s.expenses).set({ status: "submitted", level, submittedAt: new Date(), decidedAt: null, updatedAt: new Date(), requestedBy: e.requestedBy ?? ctx.user.id, requestedName: e.requestedName ?? ctx.user.name }).where(eq(s.expenses.id, id)).returning();
    await decided(ctx, db, { expenseId: id, reference: e.title, decision: "submitted", level, amount: e.amount });
    await logChange(ctx, db, { entity: "expense", entityId: id, reference: e.title, action: "submitted", amount: e.amount, before: { status: e.status }, after: { status: "submitted", level } });
    const href = `/app/expenses/${id}`;
    await ringDeciders(ctx, db, level, r.requestedBy, x, `${e.title}, ${money(ctx, e.amount)}`, href); await ringLarge(ctx, db, x, e.amount, e.title, href);
    return r;
  });
}

/** approve | recommend | reject, by someone allowed to (lib/approval-rules.ts). */
export async function decideExpense(ctx: Ctx, id: string, what: "approve" | "recommend" | "reject", reason?: string) {
  noSupport(ctx);
  return tx(ctx, async (db) => {
    const e = await lockExpense(db, ctx.sid, id); const x = await getSettings(db, ctx.sid);
    const may = decisionFor({ role: ctx.role, userId: ctx.user.id, support: !!ctx.supportBy }, { level: e.level ?? levelFor(e.amount, x), requestedBy: e.requestedBy, status: e.status }, x);
    const why = reasonOf(reason, what === "reject"); const href = `/app/expenses/${id}`;
    if (what === "recommend") {
      need(may.recommend, may.why ?? "You can't recommend this expense.");
      const [r] = await db.update(s.expenses).set({ status: "pending", updatedAt: new Date() }).where(eq(s.expenses.id, id)).returning();
      await decided(ctx, db, { expenseId: id, reference: e.title, decision: "recommended", level: e.level, amount: e.amount, reason: why });
      await logChange(ctx, db, { entity: "expense", entityId: id, reference: e.title, action: "recommended", amount: e.amount, before: { status: e.status }, after: { status: "pending" }, note: why });
      const fit = (await deciders(db, ctx.sid, e.level!, e.requestedBy, x.selfApproval)).filter((p) => rankOf(p.role) >= e.level!);
      await notify(db, { schoolId: ctx.sid, kind: "approval", title: `${e.title}, ${money(ctx, e.amount)}`, from: ctx.user.name, skip: ctx.user.id }, fit.map((p) => ({ userId: p.id, href })));
      return r;
    }
    need(may.approve, may.why ?? "You can't decide this expense.");
    const status = what === "approve" ? "approved" : "rejected";
    const [r] = await db.update(s.expenses).set({ status, decidedAt: new Date(), updatedAt: new Date() }).where(eq(s.expenses.id, id)).returning();
    await decided(ctx, db, { expenseId: id, reference: e.title, decision: status, level: e.level, amount: e.amount, reason: why });
    await logChange(ctx, db, { entity: "expense", entityId: id, reference: e.title, action: status, amount: e.amount, before: { status: e.status }, after: { status }, note: why });
    await notify(db, { schoolId: ctx.sid, kind: status === "approved" ? "approvalYes" : "approvalNo", title: `${e.title}, ${money(ctx, e.amount)}`, from: ctx.user.name, skip: ctx.user.id }, [{ userId: e.requestedBy, href }]);
    if (status === "approved") await notifyRoles(db, { schoolId: ctx.sid, kind: "toPay", title: `${e.title}, ${money(ctx, e.amount)}`, from: ctx.user.name, skip: ctx.user.id }, ["accountant"], href);
    return r;
  });
}

/** Back to a draft, to be changed and sent again. Only before anyone has decided it. */
export async function withdrawExpense(ctx: Ctx, id: string) {
  noSupport(ctx);
  return tx(ctx, async (db) => {
    const e = await lockExpense(db, ctx.sid, id);
    need(["submitted", "pending"].includes(e.status), "Only an expense waiting for approval can be taken back.");
    need(e.requestedBy === ctx.user.id || ctx.role === "admin", "Only the person who asked for it, or an administrator, can take it back.");
    const [r] = await db.update(s.expenses).set({ status: "draft", level: null, updatedAt: new Date() }).where(eq(s.expenses.id, id)).returning();
    await logChange(ctx, db, { entity: "expense", entityId: id, reference: e.title, action: "withdrawn", amount: e.amount, before: { status: e.status }, after: { status: "draft" } });
    return r;
  });
}

/** Stops an expense that hasn't been paid. A paid one is reversed instead. */
export async function cancelExpense(ctx: Ctx, id: string, reason: string) {
  noSupport(ctx);
  return tx(ctx, async (db) => {
    const e = await lockExpense(db, ctx.sid, id); const why = reasonOf(reason, true);
    need(e.status !== "paid", "This expense is paid. Reverse it instead."); need(e.status !== "cancelled", "This expense is already cancelled.");
    need([...MONEY, "proprietor"].includes(ctx.role) || e.requestedBy === ctx.user.id, "You can't cancel this expense.");
    const [r] = await db.update(s.expenses).set({ status: "cancelled", reason: why, updatedAt: new Date() }).where(eq(s.expenses.id, id)).returning();
    if (e.status !== "draft") await decided(ctx, db, { expenseId: id, reference: e.title, decision: "cancelled", level: e.level, amount: e.amount, reason: why });
    await logChange(ctx, db, { entity: "expense", entityId: id, reference: e.title, action: "cancelled", amount: e.amount, before: { status: e.status }, after: { status: "cancelled" }, note: why });
    return r;
  });
}

/** The payment is under way (a cheque written, a transfer started) but not yet made. */
export async function expensePaymentPending(ctx: Ctx, id: string, note?: string) {
  noSupport(ctx);
  return tx(ctx, async (db) => {
    const e = await lockExpense(db, ctx.sid, id); need(MONEY.includes(ctx.role), "Only accountants and administrators record payments.");
    need(e.status === "approved", "Only an approved expense can be marked as being paid.");
    const [r] = await db.update(s.expenses).set({ status: "payment_pending", updatedAt: new Date() }).where(eq(s.expenses.id, id)).returning();
    await logChange(ctx, db, { entity: "expense", entityId: id, reference: e.title, action: "payment_pending", amount: e.amount, before: { status: e.status }, after: { status: "payment_pending" }, note: reasonOf(note) });
    return r;
  });
}

/** Records that the money really left: how, with which reference, on which day. Only then is it money out. */
export async function payExpense(ctx: Ctx, id: string, v: { method: string; reference: string | null; paidOn: string; fileId?: string | null }) {
  noSupport(ctx);
  return tx(ctx, async (db) => {
    const e = await lockExpense(db, ctx.sid, id); need(MONEY.includes(ctx.role), "Only accountants and administrators record payments.");
    need(["approved", "payment_pending"].includes(e.status), e.status === "paid" ? "This expense is already paid." : "Only an approved expense can be paid.");
    need(!!v.method, "Say how it was paid."); need(v.method === "cash" || !!v.reference, "Give the payment's reference: the cheque, transfer or transaction number.");
    need(/^\d{4}-\d{2}-\d{2}$/.test(v.paidOn) && v.paidOn <= ctx.today, "The payment date can't be in the future.");
    const set = { status: "paid", method: v.method, reference: v.reference ?? e.reference, spentOn: v.paidOn, paidAt: new Date(), paidBy: ctx.user.name, updatedAt: new Date(), ...(v.fileId ? { fileId: v.fileId } : {}) };
    const [r] = await db.update(s.expenses).set(set).where(eq(s.expenses.id, id)).returning();
    const d = changedFields(e, r);
    await logChange(ctx, db, { entity: "expense", entityId: id, reference: e.title, action: "paid", amount: e.amount, before: d.before, after: d.after });
    return r;
  });
}

/** Takes a paid expense back with an entry of the same amount the other way, dated today. The original is kept as it was. */
export async function reverseExpense(ctx: Ctx, id: string, reason: string) {
  noSupport(ctx);
  return tx(ctx, async (db) => {
    const e = await lockExpense(db, ctx.sid, id); const why = reasonOf(reason, true); need(MONEY.includes(ctx.role), "Only accountants and administrators reverse expenses.");
    need(e.status === "paid", "Only a paid expense is reversed. Cancel one that isn't paid."); need(!e.reversalOf, "A reversal can't be reversed. Record the expense again instead.");
    const [done] = await db.select({ id: s.expenses.id }).from(s.expenses).where(eq(s.expenses.reversalOf, id)); need(!done, "This expense was already reversed.");
    const [r] = await db.insert(s.expenses).values({
      schoolId: ctx.sid, title: `Reversal: ${e.title}`.slice(0, 200), amount: -e.amount, spentOn: ctx.today, categoryId: e.categoryId, departmentId: e.departmentId, supplierId: e.supplierId,
      method: e.method, reference: e.reference, notes: why, status: "paid", reversalOf: e.id, reason: why, requestedBy: ctx.user.id, requestedName: ctx.user.name, paidAt: new Date(), paidBy: ctx.user.name,
    }).returning();
    await logChange(ctx, db, { entity: "expense", entityId: id, reference: e.title, action: "reversed", amount: e.amount, after: { reversal: r.id }, note: why });
    await logChange(ctx, db, { entity: "expense", entityId: r.id, reference: r.title, action: "added", amount: r.amount, after: { amount: r.amount, reversalOf: e.id, spentOn: r.spentOn }, note: why });
    await notifyRoles(db, { schoolId: ctx.sid, kind: "finance", title: `Reversed: ${e.title}, ${money(ctx, e.amount)}`, from: ctx.user.name, skip: ctx.user.id }, ["proprietor"], `/app/expenses/${r.id}`);
    return r;
  });
}

/* ------------------------------------------------------------- approval settings */

/** Who may change the limits: the proprietor once the school has one, so nobody below them can raise their own limit. Before that, the administrator. */
export async function maySetLimits(ctx: Ctx) {
  if (ctx.supportBy) return { ok: false, why: "Platform support can't change a school's approval limits." };
  const props = await proprietors(ctx.db, ctx.sid);
  if (ctx.role === "proprietor") return { ok: true };
  if (ctx.role === "admin" && !props.length) return { ok: true };
  return { ok: false, why: ctx.role === "admin" ? "The proprietor sets the approval limits and alerts. You can see them here." : "Only the proprietor or the administrator can change these." };
}
export async function saveSettings(ctx: Ctx, v: Omit<Settings, "schoolId" | "updatedAt" | "updatedBy">) {
  const may = await maySetLimits(ctx); if (!may.ok) throw new UserError(may.why!);
  for (const [k, n] of [["accountantLimit", v.accountantLimit], ["adminLimit", v.adminLimit], ["largeExpense", v.largeExpense]] as const) if (n !== null && !(n >= 0)) throw new UserError(`${k === "accountantLimit" ? "The accountant's limit" : k === "adminLimit" ? "The administrator's limit" : "The large expense amount"} can't be below zero.`);
  if (v.adminLimit !== null && toCents(v.adminLimit) < toCents(v.accountantLimit)) throw new UserError("The administrator's limit can't be below the accountant's.");
  if (v.unusualTimes !== null && !(v.unusualTimes >= 1.5 && v.unusualTimes <= 100)) throw new UserError("“Unusually high” must be between 1.5 and 100 times the usual.");
  if (v.overduePercent !== null && !(v.overduePercent >= 1 && v.overduePercent <= 100)) throw new UserError("The share of overdue fees must be between 1 and 100%.");
  if (v.waitingDays !== null && !(v.waitingDays >= 1 && v.waitingDays <= 90)) throw new UserError("Days waiting must be between 1 and 90.");
  if (v.approvalsOn && v.adminLimit !== null && !(await proprietors(ctx.db, ctx.sid)).length) throw new UserError("Above the administrator's limit the proprietor approves, and the school has no proprietor login. Add one under Logins first, or leave the administrator's limit empty.");
  return tx(ctx, async (db) => {
    const old = await getSettings(db, ctx.sid); const row = { ...v, schoolId: ctx.sid, updatedAt: new Date(), updatedBy: ctx.user.name };
    await db.insert(s.financeSettings).values(row).onConflictDoUpdate({ target: s.financeSettings.schoolId, set: row });
    const d = changedFields(old, row);
    if (!d.same) {
      await logChange(ctx, db, { entity: "settings", reference: "Approval limits and alerts", action: "changed", before: d.before, after: d.after });
      await notifyRoles(db, { schoolId: ctx.sid, kind: "finance", title: "Approval limits and alerts were changed", from: ctx.user.name, skip: ctx.user.id }, ["proprietor", "admin"], "/app/finance-settings");
    }
  });
}

/* --------------------------------------------------------------- purchase requests */

const PURCHASE_FIELDS = ["title", "description", "departmentId", "categoryId", "budgetId", "neededBy", "estimate"] as const;
export type PurchaseInput = { title: string; description: string | null; departmentId: string | null; categoryId: string | null; budgetId: string | null; neededBy: string | null; estimate: number };

/** Checks that what a form points at belongs to this school. */
async function ownRefs(db: DB, sid: string, v: { departmentId?: string | null; categoryId?: string | null; budgetId?: string | null; supplierId?: string | null }) {
  const one = async (t: typeof s.departments | typeof s.expenseCategories | typeof s.budgets | typeof s.suppliers, id: string | null | undefined) => {
    if (!id) return; const [x] = await db.select({ id: t.id }).from(t).where(and(eq(t.id, id), eq(t.schoolId, sid))); if (!x) throw new UserError("Choose from the list.");
  };
  await one(s.departments, v.departmentId); await one(s.expenseCategories, v.categoryId); await one(s.budgets, v.budgetId); await one(s.suppliers, v.supplierId);
}

export async function savePurchase(ctx: Ctx, id: string | null, v: PurchaseInput) {
  noSupport(ctx); need(MONEY.includes(ctx.role), "Only accountants and administrators record purchase requests.");
  need(v.title.length >= 2, "Title is required."); need(v.estimate >= 0, "The estimate can't be below zero.");
  return tx(ctx, async (db) => {
    await ownRefs(db, ctx.sid, v);
    if (!id) {
      const [r] = await db.insert(s.purchaseRequests).values({ ...v, schoolId: ctx.sid, number: await nextNumber(db, ctx.sid, "purchase", "PR-", 4), requestedBy: ctx.user.id, requestedName: ctx.user.name }).returning();
      await logChange(ctx, db, { entity: "purchase", entityId: r.id, reference: `${r.number} ${r.title}`, action: "added", amount: r.estimate, after: Object.fromEntries(PURCHASE_FIELDS.map((k) => [k, r[k]])) });
      return r;
    }
    const p = await lockPurchase(db, ctx.sid, id); need(["draft", "rejected"].includes(p.status), "This request was sent for approval, so it can't be changed. Take it back first.");
    const [r] = await db.update(s.purchaseRequests).set({ ...v, status: "draft", level: null, updatedAt: new Date() }).where(eq(s.purchaseRequests.id, id)).returning();
    const d = changedFields(p, r); if (!d.same) await logChange(ctx, db, { entity: "purchase", entityId: id, reference: `${p.number} ${r.title}`, action: "changed", amount: r.estimate, before: d.before, after: d.after });
    return r;
  });
}

export async function addQuote(ctx: Ctx, purchaseId: string, v: { supplierId: string; amount: number; validUntil: string | null; reference: string | null; notes: string | null; fileId: string | null }) {
  noSupport(ctx); need(MONEY.includes(ctx.role), "Only accountants and administrators record quotations.");
  need(v.amount >= 0, "The amount can't be below zero.");
  return tx(ctx, async (db) => {
    const p = await lockPurchase(db, ctx.sid, purchaseId); need(["draft", "rejected"].includes(p.status), "Quotations are added before the request is sent for approval.");
    await ownRefs(db, ctx.sid, { supplierId: v.supplierId }); need(!!v.supplierId, "Choose the supplier.");
    const [q] = await db.insert(s.quotations).values({ ...v, schoolId: ctx.sid, purchaseId, addedBy: ctx.user.name }).returning();
    const [sup] = await db.select({ name: s.suppliers.name }).from(s.suppliers).where(eq(s.suppliers.id, v.supplierId));
    await logChange(ctx, db, { entity: "quotation", entityId: q.id, reference: `${p.number}: ${sup?.name ?? ""}`, action: "added", amount: q.amount, after: { supplierId: q.supplierId, amount: q.amount, validUntil: q.validUntil, reference: q.reference } });
    return q;
  });
}

export async function chooseQuote(ctx: Ctx, purchaseId: string, quoteId: string) {
  noSupport(ctx); need(MONEY.includes(ctx.role), "Only accountants and administrators choose quotations.");
  return tx(ctx, async (db) => {
    const p = await lockPurchase(db, ctx.sid, purchaseId); need(["draft", "rejected"].includes(p.status), "The quotation is chosen before the request is sent for approval.");
    const [q] = await db.select().from(s.quotations).where(and(eq(s.quotations.id, quoteId), eq(s.quotations.purchaseId, purchaseId), eq(s.quotations.schoolId, ctx.sid))); need(!!q, "That quotation isn't on this request.");
    const [r] = await db.update(s.purchaseRequests).set({ chosenQuoteId: q.id, updatedAt: new Date() }).where(eq(s.purchaseRequests.id, purchaseId)).returning();
    await logChange(ctx, db, { entity: "purchase", entityId: purchaseId, reference: `${p.number} ${p.title}`, action: "chosen", amount: q.amount, before: { chosenQuoteId: p.chosenQuoteId }, after: { chosenQuoteId: q.id } });
    return r;
  });
}

/** The quotation chosen on a request, which is what gets approved. */
async function chosen(db: DB, p: Purchase) {
  const [q] = p.chosenQuoteId ? await db.select().from(s.quotations).where(and(eq(s.quotations.id, p.chosenQuoteId), eq(s.quotations.purchaseId, p.id))) : [];
  return q ?? null;
}

export async function submitPurchase(ctx: Ctx, id: string) {
  noSupport(ctx); need(MONEY.includes(ctx.role), "Only accountants and administrators send purchase requests.");
  return tx(ctx, async (db) => {
    const p = await lockPurchase(db, ctx.sid, id); const x = await getSettings(db, ctx.sid);
    need(["draft", "rejected"].includes(p.status), "Only a draft can be sent for approval.");
    const q = await chosen(db, p); need(!!q, "Choose one of the quotations first. That price is what gets approved.");
    const level = levelFor(q!.amount, x); await checkLevelReachable(db, ctx.sid, level);
    const [r] = await db.update(s.purchaseRequests).set({ status: "submitted", level, submittedAt: new Date(), decidedAt: null, updatedAt: new Date() }).where(eq(s.purchaseRequests.id, id)).returning();
    await decided(ctx, db, { purchaseId: id, reference: `${p.number} ${p.title}`, decision: "submitted", level, amount: q!.amount });
    await logChange(ctx, db, { entity: "purchase", entityId: id, reference: `${p.number} ${p.title}`, action: "submitted", amount: q!.amount, before: { status: p.status }, after: { status: "submitted", level } });
    const href = `/app/purchasing/${id}`;
    await ringDeciders(ctx, db, level, p.requestedBy, x, `${p.number} ${p.title}, ${money(ctx, q!.amount)}`, href); await ringLarge(ctx, db, x, q!.amount, `${p.number} ${p.title}`, href);
    return r;
  });
}

/** Approving a purchase makes it an approved expense at the chosen price, ready to pay. */
export async function decidePurchase(ctx: Ctx, id: string, what: "approve" | "recommend" | "reject" | "withdraw" | "cancel", reason?: string) {
  noSupport(ctx);
  return tx(ctx, async (db) => {
    const p = await lockPurchase(db, ctx.sid, id); const x = await getSettings(db, ctx.sid); const q = await chosen(db, p); const amount = q?.amount ?? p.estimate;
    const ref = `${p.number} ${p.title}`; const href = `/app/purchasing/${id}`; const why = reasonOf(reason, what === "reject" || what === "cancel");
    const log = (action: string, after: Record<string, unknown>) => logChange(ctx, db, { entity: "purchase", entityId: id, reference: ref, action, amount, before: { status: p.status }, after, note: why });
    if (what === "withdraw") {
      need(["submitted", "pending"].includes(p.status), "Only a request waiting for approval can be taken back."); need(p.requestedBy === ctx.user.id || ctx.role === "admin", "Only the person who asked for it, or an administrator, can take it back.");
      const [r] = await db.update(s.purchaseRequests).set({ status: "draft", level: null, updatedAt: new Date() }).where(eq(s.purchaseRequests.id, id)).returning(); await log("withdrawn", { status: "draft" }); return r;
    }
    if (what === "cancel") {
      need(!["approved", "cancelled"].includes(p.status), p.status === "approved" ? "This purchase is approved and is now an expense. Cancel the expense instead." : "This request is already cancelled.");
      need([...MONEY, "proprietor"].includes(ctx.role), "You can't cancel this request.");
      const [r] = await db.update(s.purchaseRequests).set({ status: "cancelled", reason: why, updatedAt: new Date() }).where(eq(s.purchaseRequests.id, id)).returning();
      if (p.status !== "draft") await decided(ctx, db, { purchaseId: id, reference: ref, decision: "cancelled", level: p.level, amount, reason: why });
      await log("cancelled", { status: "cancelled" }); return r;
    }
    const may = decisionFor({ role: ctx.role, userId: ctx.user.id, support: !!ctx.supportBy }, { level: p.level ?? levelFor(amount, x), requestedBy: p.requestedBy, status: p.status }, x);
    if (what === "recommend") {
      need(may.recommend, may.why ?? "You can't recommend this request.");
      const [r] = await db.update(s.purchaseRequests).set({ status: "pending", updatedAt: new Date() }).where(eq(s.purchaseRequests.id, id)).returning();
      await decided(ctx, db, { purchaseId: id, reference: ref, decision: "recommended", level: p.level, amount, reason: why }); await log("recommended", { status: "pending" });
      const fit = (await deciders(db, ctx.sid, p.level!, p.requestedBy, x.selfApproval)).filter((u) => rankOf(u.role) >= p.level!);
      await notify(db, { schoolId: ctx.sid, kind: "approval", title: `${ref}, ${money(ctx, amount)}`, from: ctx.user.name, skip: ctx.user.id }, fit.map((u) => ({ userId: u.id, href }))); return r;
    }
    need(may.approve, may.why ?? "You can't decide this request.");
    if (what === "reject") {
      const [r] = await db.update(s.purchaseRequests).set({ status: "rejected", decidedAt: new Date(), reason: why, updatedAt: new Date() }).where(eq(s.purchaseRequests.id, id)).returning();
      await decided(ctx, db, { purchaseId: id, reference: ref, decision: "rejected", level: p.level, amount, reason: why }); await log("rejected", { status: "rejected" });
      await notify(db, { schoolId: ctx.sid, kind: "approvalNo", title: `${ref}, ${money(ctx, amount)}`, from: ctx.user.name, skip: ctx.user.id }, [{ userId: p.requestedBy, href }]); return r;
    }
    need(!!q, "This request has no chosen quotation.");
    const [e] = await db.insert(s.expenses).values({
      schoolId: ctx.sid, title: p.title, amount: q!.amount, spentOn: ctx.today, categoryId: p.categoryId, departmentId: p.departmentId, supplierId: q!.supplierId, purchaseId: p.id,
      reference: q!.reference, notes: `From purchase request ${p.number}.`, status: "approved", level: p.level, requestedBy: p.requestedBy, requestedName: p.requestedName, submittedAt: p.submittedAt, decidedAt: new Date(),
    }).returning();
    const [r] = await db.update(s.purchaseRequests).set({ status: "approved", decidedAt: new Date(), expenseId: e.id, updatedAt: new Date() }).where(eq(s.purchaseRequests.id, id)).returning();
    await decided(ctx, db, { purchaseId: id, reference: ref, decision: "approved", level: p.level, amount, reason: why }); await log("approved", { status: "approved", expenseId: e.id });
    await logChange(ctx, db, { entity: "expense", entityId: e.id, reference: e.title, action: "added", amount: e.amount, after: { status: "approved", purchaseId: p.id, supplierId: e.supplierId }, note: `Approved purchase ${p.number}` });
    await notify(db, { schoolId: ctx.sid, kind: "approvalYes", title: `${ref}, ${money(ctx, amount)}`, from: ctx.user.name, skip: ctx.user.id }, [{ userId: p.requestedBy, href }]);
    await notifyRoles(db, { schoolId: ctx.sid, kind: "toPay", title: `${p.title}, ${money(ctx, amount)}`, from: ctx.user.name, skip: ctx.user.id }, ["accountant"], `/app/expenses/${e.id}`);
    return r;
  });
}

/* ------------------------------------------------------------------ for the pages */

export const approvalHistory = (db: DB, sid: string, v: { expenseId?: string; purchaseId?: string | null }) =>
  db.select().from(s.expenseApprovals).where(and(eq(s.expenseApprovals.schoolId, sid), v.expenseId && v.purchaseId ? sql`(${s.expenseApprovals.expenseId} = ${v.expenseId} or ${s.expenseApprovals.purchaseId} = ${v.purchaseId})` : v.expenseId ? eq(s.expenseApprovals.expenseId, v.expenseId) : eq(s.expenseApprovals.purchaseId, v.purchaseId!))).orderBy(asc(s.expenseApprovals.createdAt));

/** What a budget has spent (paid expenses) and holds (approved, not yet paid) between its dates, for its category and department. */
export async function budgetUse(db: DB, sid: string, b: typeof s.budgets.$inferSelect) {
  const e = s.expenses;
  const [r] = await db.select({
    spent: sql<number>`coalesce(sum(${e.amount}) filter (where ${e.status} = 'paid'), 0)::float8`,
    held: sql<number>`coalesce(sum(${e.amount}) filter (where ${e.status} in ('approved', 'payment_pending')), 0)::float8`,
  }).from(e).where(and(eq(e.schoolId, sid), sql`${e.spentOn} between ${b.startsOn} and ${b.endsOn}`, b.categoryId ? eq(e.categoryId, b.categoryId) : undefined, b.departmentId ? eq(e.departmentId, b.departmentId) : undefined));
  return { spent: r.spent, held: r.held, left: Math.round((b.amount - r.spent - r.held) * 100) / 100 };
}
