"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { s } from "@/db";
import { UserError, action, audit, issueLogin, requireSchool, saveFile, str } from "@/lib/core";
import { guard } from "@/lib/nav";
import { METHODS } from "@/lib/resources";
import { isDay, isUuid } from "@/lib/format";
import {
  addQuote, cancelExpense, chooseQuote, decideExpense, decidePurchase, expensePaymentPending, payExpense, reverseExpense, savePurchase, saveSettings, submitExpense, submitPurchase, withdrawExpense,
} from "@/lib/approvals";

/* The school's money controls: expense approval and payment steps, purchase requests and quotations, approval limits, and proprietor logins.
   Each action proves who is asking, that the plan includes finance and that the role may do it; the rules themselves are in lib/approvals.ts. */

const MONEY_ROLES = ["admin", "accountant", "proprietor"];
const id = (f: FormData, k = "id") => { const v = str(f, k, 40); if (!isUuid(v)) throw new UserError("This record no longer exists."); return v; };
const amount = (raw: string, what: string, optional = false) => {
  if (optional && raw === "") return null;
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(raw)) throw new UserError(`${what}: enter an amount such as 1500 or 1500.50.`);
  return Number(raw);
};
const whole = (raw: string, what: string) => { if (raw === "") return null; if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) throw new UserError(`${what}: enter a number.`); return Number(raw); };
const optUuid = (f: FormData, k: string) => { const v = str(f, k, 40); if (v && !isUuid(v)) throw new UserError("Choose from the list."); return v || null; };
const finish = () => revalidatePath("/app", "layout");

/** One step of an expense: submit, recommend, approve, reject, withdraw, cancel, paying, pay or reverse. */
export const expenseStep = action(async (f) => {
  const ctx = await requireSchool({ roles: MONEY_ROLES, module: "finance" }); const e = id(f); const step = str(f, "step", 20); const reason = str(f, "reason", 500);
  switch (step) {
    case "submit": await submitExpense(ctx, e); break;
    case "approve": case "recommend": case "reject": await decideExpense(ctx, e, step, reason); break;
    case "withdraw": await withdrawExpense(ctx, e); break;
    case "cancel": await cancelExpense(ctx, e, reason); break;
    case "paying": await expensePaymentPending(ctx, e, reason); break;
    case "pay": {
      const m = str(f, "method", 20); if (!(m in METHODS)) throw new UserError("Say how it was paid.");
      const paidOn = str(f, "paidOn", 10); if (!isDay(paidOn)) throw new UserError("Payment date: choose a valid date.");
      const fileId = await saveFile(ctx, f.get("file"), { access: "staff" });
      await payExpense(ctx, e, { method: m, reference: str(f, "reference", 120) || null, paidOn, fileId }); break;
    }
    case "reverse": { const r = await reverseExpense(ctx, e, reason); finish(); redirect(`/app/expenses/${r.id}`); }
    default: throw new UserError("That isn't something you can do here.");
  }
  finish();
  return { ok: { submit: "Sent for approval.", approve: "Approved. It can now be paid.", recommend: "Recommended. It now waits for the level it needs.", reject: "Turned down.", withdraw: "Taken back. It is a draft again.", cancel: "Cancelled.", paying: "Marked as being paid.", pay: "Payment recorded. The expense is paid." }[step] };
});

const purchaseInput = (f: FormData) => {
  const neededBy = str(f, "neededBy", 10); if (neededBy && !isDay(neededBy)) throw new UserError("Needed by: choose a valid date.");
  return { title: str(f, "title", 200), description: str(f, "description", 2000) || null, departmentId: optUuid(f, "departmentId"), categoryId: optUuid(f, "categoryId"), budgetId: optUuid(f, "budgetId"), neededBy: neededBy || null, estimate: amount(str(f, "estimate", 20) || "0", "Estimate")! };
};
export const savePurchaseAction = action(async (f) => {
  const ctx = await requireSchool(guard("purchasing")); const existing = str(f, "id", 40) || null; if (existing && !isUuid(existing)) throw new UserError("This record no longer exists.");
  const r = await savePurchase(ctx, existing, purchaseInput(f)); finish(); redirect(`/app/purchasing/${r.id}`);
});
export const addQuoteAction = action(async (f) => {
  const ctx = await requireSchool(guard("purchasing")); const p = id(f, "purchaseId"); const until = str(f, "validUntil", 10); if (until && !isDay(until)) throw new UserError("Valid until: choose a valid date.");
  const fileId = await saveFile(ctx, f.get("file"), { access: "staff" });
  await addQuote(ctx, p, { supplierId: id(f, "supplierId"), amount: amount(str(f, "amount", 20), "Amount")!, validUntil: until || null, reference: str(f, "reference", 120) || null, notes: str(f, "notes", 1000) || null, fileId });
  finish(); return { ok: "Quotation added." };
});
export const chooseQuoteAction = action(async (f) => {
  const ctx = await requireSchool(guard("purchasing")); await chooseQuote(ctx, id(f, "purchaseId"), id(f, "quoteId")); finish(); return { ok: "Quotation chosen." };
});
export const purchaseStep = action(async (f) => {
  const ctx = await requireSchool(guard("purchasing")); const p = id(f); const step = str(f, "step", 20); const reason = str(f, "reason", 500);
  if (step === "submit") await submitPurchase(ctx, p);
  else if (["approve", "recommend", "reject", "withdraw", "cancel"].includes(step)) await decidePurchase(ctx, p, step as "approve", reason);
  else throw new UserError("That isn't something you can do here.");
  finish();
  return { ok: { submit: "Sent for approval.", approve: "Approved. It is now an approved expense, ready to pay.", recommend: "Recommended.", reject: "Turned down.", withdraw: "Taken back. It is a draft again.", cancel: "Cancelled." }[step] };
});

export const saveFinanceSettings = action(async (f) => {
  const ctx = await requireSchool(guard("finance-settings"));
  await saveSettings(ctx, {
    approvalsOn: f.get("approvalsOn") === "on", selfApproval: f.get("selfApproval") === "on",
    accountantLimit: amount(str(f, "accountantLimit", 20) || "0", "Accountant's limit")!, adminLimit: amount(str(f, "adminLimit", 20), "Administrator's limit", true),
    largeExpense: amount(str(f, "largeExpense", 20), "Large expense", true), unusualTimes: whole(str(f, "unusualTimes", 10), "Unusually high"),
    overduePercent: whole(str(f, "overduePercent", 10), "Overdue fees") === null ? null : Math.round(whole(str(f, "overduePercent", 10), "Overdue fees")!),
    waitingDays: whole(str(f, "waitingDays", 10), "Days waiting") === null ? null : Math.round(whole(str(f, "waitingDays", 10), "Days waiting")!),
  });
  finish(); return { ok: "Saved." };
});

/** The administrator makes, or resets, a login for the school's proprietor. Not in platform support: a proprietor approves the school's expenses. */
export const proprietorLogin = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"] });
  if (ctx.supportBy) throw new UserError("Platform support can't create a proprietor login. The school's administrator does this.");
  const existing = str(f, "id", 40);
  if (existing) {
    if (!isUuid(existing)) throw new UserError("This login no longer exists.");
    const [u] = await ctx.db.select().from(s.users).where(and(eq(s.users.id, existing), eq(s.users.schoolId, ctx.sid), eq(s.users.role, "proprietor")));
    if (!u) throw new UserError("This login no longer exists.");
    const out = await issueLogin(ctx, { userId: u.id, login: u.login, name: u.name, role: "proprietor" });
    await audit(ctx, "Reset a proprietor login", out.login); finish(); return { secret: { login: out.login, password: out.password } };
  }
  const name = str(f, "name", 120); const login = str(f, "login", 120);
  if (name.length < 2) throw new UserError("Name is required.");
  if (!/^\S+@\S+\.\S+$/.test(login) && !/^\+?[\d\s()-]{7,}$/.test(login)) throw new UserError("Login: give the proprietor's email or phone number.");
  const out = await issueLogin(ctx, { userId: null, login, name, role: "proprietor" });
  await audit(ctx, "Created a proprietor login", out.login); finish();
  return { secret: { login: out.login, password: out.password } };
});
