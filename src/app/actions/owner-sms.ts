"use server";
import { revalidatePath } from "next/cache";
import { s } from "@/db";
import { UserError, action, audit, requireOwner, str } from "@/lib/core";
import { isUuid } from "@/lib/format";
import { pickSchools, sendOwnerSms } from "@/lib/sms";
import { fillSms } from "@/lib/sms-count";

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
