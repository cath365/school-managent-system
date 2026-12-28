"use server";
import { revalidatePath } from "next/cache";
import { s } from "@/db";
import { UserError, action, audit, requireOwner, str } from "@/lib/core";
import { isUuid } from "@/lib/format";
import { pickSchools, sendOwnerSms } from "@/lib/sms";
import { fillSms } from "@/lib/sms-count";
import { cancelText } from "@/lib/reminders";

export const sendSchoolsSms = action(async (f) => {
  const ctx = await requireOwner(); const to = str(f, "to", 60); const text = str(f, "message", 700);
  if (text.length < 3) throw new UserError("Write the message.");
  if (!["all", "trial", "paying"].includes(to) && !(to.startsWith("school:") && isUuid(to.slice(7)))) throw new UserError("Choose who receives it.");
  const list = pickSchools(await ctx.db.select().from(s.schools), to, ctx.platform.graceDays);
  if (!list.length) throw new UserError("No school is in this group.");
  const { sent, skipped } = await sendOwnerSms(ctx.db, list.map((x) => ({ school: x, body: fillSms(text, { school: x.name }) })), ctx.user.name);
  await audit(ctx, "Texted schools", `${sent} messages: ${text}`); revalidatePath("/platform/sms");
  return { ok: `${sent} ${sent === 1 ? "message is" : "messages are"} on the way.${skipped ? ` ${skipped} ${skipped === 1 ? "school has" : "schools have"} no phone number that can receive SMS.` : ""}` };
});

/** Cancels a text to a school set for later through the owner's assistant, before it goes. */
export const cancelOwnerText = action(async (f) => {
  const ctx = await requireOwner(); const id = str(f, "id", 40); if (!isUuid(id)) throw new UserError("Choose a text.");
  const r = await cancelText(ctx.db, { userId: ctx.user.id, schoolId: null, role: "owner" }, id); if (r.error) throw new UserError(r.error);
  revalidatePath("/platform/sms"); return { ok: "Cancelled. Nothing was sent." };
});
