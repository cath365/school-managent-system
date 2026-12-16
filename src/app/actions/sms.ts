"use server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { s } from "@/db";
import { UserError, action, audit, requireSchool, str } from "@/lib/core";
import { fmtMoney } from "@/lib/format";
import { guard } from "@/lib/nav";
import { joinNames, sendSms, smsFamilies, staffPhones } from "@/lib/sms";
import { fillSms } from "@/lib/sms-count";

export const sendSmsNow = action(async (f) => {
  const ctx = await requireSchool(guard("sms")); const { t } = ctx; const to = str(f, "to", 60); const text = str(f, "message", 700); if (text.length < 3) throw new UserError("Write the message.");
  if (ctx.supportBy) throw new UserError("Messages can't be sent during a support visit.");
  const head = `${ctx.school.name}: `; const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const list = to === "staff" ? (await staffPhones(ctx)).map((p) => ({ to: p.phone, body: head + fillSms(text, { parent: p.name, child: "", balance: "", school: ctx.school.name }), kind: "manual" }))
    : (await smsFamilies(ctx)).filter((p) => to === "parents" || (to === "owing" ? p.balance > 0.004 : to.startsWith("class:") && p.classes.has(to.slice(6)))).map((p) => ({ to: p.phone, kind: to === "owing" ? "reminder" : "manual", body: head + fillSms(text, { parent: p.name.split(" ")[0], child: joinNames(p.children, t("and")), balance: money(p.balance), school: ctx.school.name }) }));
  if (!list.length) throw new UserError("Nobody is in this group.");
  const n = await sendSms(ctx.db, ctx.school, list, ctx.user.name); await audit(ctx, "Sent SMS", `${n} messages`); revalidatePath("/app/sms");
  return { ok: `${n} ${t(n === 1 ? "message is on its way." : "messages are on their way.")}` };
});
export const saveSmsAuto = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"] }); await ctx.db.update(s.schools).set({ sms: { absence: f.get("absence") === "on", receipts: f.get("receipts") === "on" } }).where(eq(s.schools.id, ctx.sid));
  await audit(ctx, "Changed automatic SMS"); revalidatePath("/app/sms"); return { ok: "Saved." };
});
