"use server";
import { revalidatePath } from "next/cache";
import { UserError, action, audit, requireOwner, requireSchool, str, underLimit } from "@/lib/core";
import { addDays, isDay, isUuid, today } from "@/lib/format";
import { guard } from "@/lib/nav";
import { recordMissed, recountInvoice, resolve, runChecks } from "@/lib/reconcile";

/* Payment checks: a school checks its own payments; the platform owner checks every school's. */
const days = (f: FormData, now: string) => {
  const from = str(f, "from", 10), to = str(f, "to", 10); if (!isDay(from) || !isDay(to)) throw new UserError("Choose the first and the last day to check.");
  if (from > to) throw new UserError("The first day is after the last day."); if (to > now) throw new UserError("The last day can't be in the future.");
  if (from < addDays(to, -92)) throw new UserError("Check at most three months at a time."); return { from, to };
};
const said = (r: { looked: number; matched: number; found: number; closed: number; fixed: number; errors: number; note: string | null }) =>
  `Checked ${r.looked} online payment${r.looked === 1 ? "" : "s"}: ${r.matched} agree with the payment service, ${r.found} new problem${r.found === 1 ? "" : "s"}, ${r.closed} closed${r.fixed ? `, ${r.fixed} fixed by itself` : ""}${r.errors ? `, ${r.errors} could not be checked` : ""}.${r.note ? ` ${r.note}` : ""}`;

export const checkSchoolPayments = action(async (f) => {
  const ctx = await requireSchool(guard("payment-checks")); const { from, to } = days(f, ctx.today);
  if (!(await underLimit(`checks:${ctx.sid}`, 4, 10))) throw new UserError("The payments were checked several times just now. Wait a few minutes.");
  const r = await runChecks(ctx.db, { schoolId: ctx.sid, from, to, by: ctx.user.name }); await audit(ctx, "Checked the payments", `${from} to ${to}: ${said(r)}`);
  revalidatePath("/app", "layout"); return { ok: said(r) };
});
export const recordMissedPayment = action(async (f) => {
  const ctx = await requireSchool(guard("payment-checks")); const id = str(f, "id", 40); if (!isUuid(id)) throw new UserError("This problem no longer exists.");
  await recordMissed(ctx.db, id, ctx.user, ctx.sid); revalidatePath("/app", "layout"); return { ok: "Recorded. The receipt was made and the invoice updated." };
});
export const recountInvoicePaid = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], module: "finance" }); const id = str(f, "id", 40); if (!isUuid(id)) throw new UserError("This problem no longer exists.");
  await recountInvoice(ctx.db, id, ctx.user, ctx.sid); revalidatePath("/app", "layout"); return { ok: "Corrected to what the receipts add up to." };
});
export const resolveSchoolIssue = action(async (f) => {
  const ctx = await requireSchool(guard("payment-checks")); const id = str(f, "id", 40); if (!isUuid(id)) throw new UserError("This problem no longer exists.");
  const x = await resolve(ctx.db, id, ctx.user.name, str(f, "note", 300), ctx.sid); await audit(ctx, "Closed a payment problem", `${x.kind}: ${x.resolution}`);
  revalidatePath("/app", "layout"); return { ok: "Closed." };
});

export const checkAllPayments = action(async (f) => {
  const { db, user } = await requireOwner(); const now = today("Africa/Lusaka"); const { from, to } = days(f, now); const school = str(f, "school", 40);
  if (school && !isUuid(school)) throw new UserError("Choose a school.");
  if (!(await underLimit(`checks:owner`, 6, 10))) throw new UserError("The payments were checked several times just now. Wait a few minutes.");
  const r = await runChecks(db, { schoolId: school || null, from, to, by: user.name }); await audit({ db, user }, "Checked the payments", `${school ? `School ${school}` : "Every school"}, ${from} to ${to}: ${said(r)}`);
  revalidatePath("/platform", "layout"); return { ok: said(r) };
});
export const ownerRecordMissed = action(async (f) => {
  const { db, user } = await requireOwner(); const id = str(f, "id", 40); if (!isUuid(id)) throw new UserError("This problem no longer exists.");
  await recordMissed(db, id, user, null); revalidatePath("/platform", "layout"); return { ok: "Recorded." };
});
export const ownerResolveIssue = action(async (f) => {
  const { db, user } = await requireOwner(); const id = str(f, "id", 40); if (!isUuid(id)) throw new UserError("This problem no longer exists.");
  const x = await resolve(db, id, user.name, str(f, "note", 300), null); await audit({ db, user }, "Closed a payment problem", `${x.kind}: ${x.resolution}`);
  revalidatePath("/platform", "layout"); return { ok: "Closed." };
});
