"use server";
import { revalidatePath } from "next/cache";
import { UserError, action, requireSchool, str } from "@/lib/core";
import { fmtMoney, isDay, isUuid } from "@/lib/format";
import { cancelRefund, recordRefund } from "@/lib/refunds";

/* Refunds are recorded by the school's administrator only, like cancelling a receipt: money going out is checked by the person in charge. */
const done = () => revalidatePath("/app", "layout");

export const refundPayment = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], module: "finance" }); const id = str(f, "payment", 40); if (!isUuid(id)) throw new UserError("This payment no longer exists.");
  const raw = str(f, "amount", 16); if (!/^\d{1,11}(\.\d{1,2})?$/.test(raw)) throw new UserError("Amount: enter an amount such as 150 or 150.50.");
  const on = str(f, "refundedOn", 10); if (!isDay(on)) throw new UserError("Date: choose a valid date."); if (on > ctx.today) throw new UserError("The refund date can't be in the future.");
  const { refund, again } = await recordRefund(ctx, { paymentId: id, amount: Number(raw), method: str(f, "method", 10), reference: str(f, "reference", 100) || null, refundedOn: on, reason: str(f, "reason", 300), token: str(f, "token", 80) });
  done(); return { ok: again ? `This refund was already recorded as ${refund.number}.` : `Refund ${refund.number} of ${fmtMoney(refund.amount, ctx.school.currency)} recorded. The invoice balance was updated.` };
});

export const cancelRefundAction = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], module: "finance" }); const id = str(f, "id", 40); if (!isUuid(id)) throw new UserError("This refund no longer exists.");
  const r = await cancelRefund(ctx, id, str(f, "reason", 300)); done(); return { ok: `Refund ${r.number} cancelled. The invoice balance was put back.` };
});
