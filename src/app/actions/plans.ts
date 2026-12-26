"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, action, audit, requireSchool, str } from "@/lib/core";
import { guard } from "@/lib/nav";
import { checkPlan, type Part } from "@/lib/discounts";
import { tellFamily } from "@/lib/family";
import { fmtDay, fmtMoney, isDay, isUuid, round2 } from "@/lib/format";
import { remindPlans } from "@/lib/plans";

const EDIT = ["admin", "accountant"]; // the proprietor sees plans and discounts, and changes none of them
const finish = () => revalidatePath("/app", "layout");
const editor = async (page: string) => { const ctx = await requireSchool(guard(page)); if (!EDIT.includes(ctx.role)) throw new UserError("You don't have permission to change this."); return ctx; };

/** Agrees a payment plan for an invoice: what is still owed, in parts with their own dates. A new plan replaces the old one. */
export const savePlan = action(async (f) => {
  const ctx = await editor("payment-plans"); const id = str(f, "invoice", 40); if (!isUuid(id)) throw new UserError("This invoice no longer exists.");
  const parts: Part[] = [];
  for (let i = 0; i < 12; i++) {
    const due = str(f, `due${i}`, 10); const raw = str(f, `amount${i}`, 16).replace(/,/g, ""); if (!due && !raw) continue;
    if (!isDay(due)) throw new UserError(`Part ${parts.length + 1}: choose the date it is due.`);
    if (!/^\d{1,11}(\.\d{1,2})?$/.test(raw)) throw new UserError(`Part ${parts.length + 1}: enter an amount such as 1500 or 1500.50.`);
    parts.push({ n: parts.length + 1, dueOn: due, amount: Number(raw) });
  }
  const note = str(f, "note", 300) || null;
  const inv = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [i] = await db.select().from(s.invoices).where(and(eq(s.invoices.id, id), eq(s.invoices.schoolId, ctx.sid))).for("update");
    if (!i) throw new UserError("This invoice no longer exists."); if (i.cancelled) throw new UserError("This invoice was cancelled.");
    const owed = round2(i.total - i.paid); if (owed <= 0) throw new UserError("This invoice is paid, so it needs no payment plan.");
    const bad = checkPlan(parts, owed, i.issuedOn); if (bad) throw new UserError(bad);
    const [old] = await db.select().from(s.paymentPlans).where(eq(s.paymentPlans.invoiceId, i.id));
    if (old) await db.delete(s.paymentPlans).where(eq(s.paymentPlans.id, old.id));
    const [plan] = await db.insert(s.paymentPlans).values({ schoolId: ctx.sid, invoiceId: i.id, paidBefore: i.paid, note, madeBy: ctx.user.name, dueBefore: old?.dueBefore ?? i.dueOn }).returning();
    await db.insert(s.planParts).values(parts.map((p) => ({ schoolId: ctx.sid, planId: plan.id, n: p.n, dueOn: p.dueOn, amount: p.amount })));
    // The invoice as a whole is due when the last part is; each part is followed on its own
    await db.update(s.invoices).set({ dueOn: parts.at(-1)!.dueOn }).where(eq(s.invoices.id, i.id));
    const money = (n: number) => fmtMoney(n, ctx.school.currency);
    await tellFamily(db, { schoolId: ctx.sid, kind: "plan", from: ctx.school.name, skip: ctx.user.id }, [{ studentId: i.studentId, href: `/app/invoices/${i.id}`,
      title: `${ctx.t("Payment plan agreed")}: ${parts.length} ${ctx.t("parts")}. ${ctx.t("First part")}: ${money(parts[0].amount)}, ${fmtDay(parts[0].dueOn, ctx.school.lang)}` }]);
    await audit({ ...ctx, db }, old ? "Changed a payment plan" : "Agreed a payment plan", `${i.number}: ${parts.length} parts`);
    return i;
  });
  finish(); return { ok: `${ctx.t("Payment plan saved")}: ${parts.length} ${ctx.t("parts")}. ${ctx.t("The family can see it on the invoice.")}`, id: inv.id };
});

/** Ends a payment plan. The invoice is due on its old date again. */
export const removePlan = action(async (f) => {
  const ctx = await editor("payment-plans"); const id = str(f, "invoice", 40); if (!isUuid(id)) throw new UserError("This invoice no longer exists.");
  await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [p] = await db.select({ plan: s.paymentPlans, number: s.invoices.number }).from(s.paymentPlans).innerJoin(s.invoices, eq(s.invoices.id, s.paymentPlans.invoiceId)).where(and(eq(s.paymentPlans.invoiceId, id), eq(s.paymentPlans.schoolId, ctx.sid))).for("update");
    if (!p) throw new UserError("This invoice has no payment plan.");
    await db.delete(s.paymentPlans).where(eq(s.paymentPlans.id, p.plan.id));
    if (p.plan.dueBefore) await db.update(s.invoices).set({ dueOn: p.plan.dueBefore }).where(eq(s.invoices.id, id));
    await audit({ ...ctx, db }, "Ended a payment plan", p.number);
  });
  finish(); redirect(`/app/invoices/${id}?plan=ended`);
});

/** Sends the reminders that are due now, without waiting for the hourly check. */
export const remindNow = action(async () => {
  const ctx = await editor("payment-plans"); const n = await remindPlans(ctx.db, ctx.sid, true); finish();
  return { ok: n ? `${n} ${ctx.t(n === 1 ? "reminder sent." : "reminders sent.")}` : "No reminders are due today. Families are reminded 3 days before a part is due, and once if it is missed." };
});

/** The school's sibling discounts: a percentage for the second child, the third, and the fourth and later. */
export const saveSiblingRules = action(async (f) => {
  const ctx = await editor("discounts");
  const pct = (k: string, what: string) => { const raw = str(f, k, 6); if (!raw) return 0; if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw) || Number(raw) > 100) throw new UserError(`${what}: enter a percentage from 0 to 100.`); return Number(raw); };
  const sibling = [pct("second", "Second child"), pct("third", "Third child"), pct("fourth", "Fourth child and later")];
  const feeRules = { sibling: sibling.some((n) => n > 0) ? sibling : [], siblingCovers: str(f, "covers", 4) === "all" ? "all" as const : "fees" as const, together: f.get("together") === "on" };
  await ctx.db.update(s.schools).set({ feeRules }).where(eq(s.schools.id, ctx.sid)); await audit(ctx, "Changed sibling discounts", sibling.join("% / ") + "%"); finish();
  return { ok: feeRules.sibling.length ? "Saved. Invoices made from now on take the sibling discount off." : "Saved. Sibling discounts are off." };
});
