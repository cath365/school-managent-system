"use server";
import { revalidatePath } from "next/cache";
import { action, audit, requireOwner, str } from "@/lib/core";
import { backfillCommissions, describeRule, endAgreement, saveAgreement } from "@/lib/commission";

/* The platform owner's commission agreements. Each action starts with requireOwner(). */
const done = () => revalidatePath("/platform", "layout");

export const saveCommissionAgreement = action(async (f) => {
  const { db, user } = await requireOwner(); const a = await saveAgreement(db, f, user.name);
  await audit({ db, user }, "Set a commission agreement", `${a.schoolId ? `School ${a.schoolId}` : "Every school"} from ${a.startsOn}: ${describeRule(a)}`); done();
  return { ok: `Saved. From ${a.startsOn}: ${describeRule(a)}. Commission already recorded keeps the terms it was made with.` };
});
export const endCommissionAgreement = action(async (f) => {
  const { db, user } = await requireOwner(); const a = await endAgreement(db, str(f, "id", 40), str(f, "lastDay", 10));
  await audit({ db, user }, "Ended a commission agreement", str(f, "id", 40)); done();
  return { ok: a ? `Ended. Its last day is ${a.endsOn}.` : "Removed. It had not started yet." };
});
export const backfillCommission = action(async () => {
  const { db, user } = await requireOwner(); const r = await backfillCommissions(db);
  await audit({ db, user }, "Worked out commission on past payments", `${r.made} new records from ${r.looked} receipts`); done();
  return { ok: r.made ? `${r.made} past payments now have a commission record${r.reversed ? `, ${r.reversed} of them reversed because their receipt was cancelled` : ""}. Running it again adds nothing twice.` : "Every past payment that earns a commission already has its record." };
});
