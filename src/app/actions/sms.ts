"use server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { UserError, action, audit, requireSchool, str } from "@/lib/core";
import { fmtMoney } from "@/lib/format";
import { guard } from "@/lib/nav";
import { joinNames, sendSms, smsAuto, smsFamilies, smsProspects, staffPhones } from "@/lib/sms";
import { callName, fillSms, smsNumber } from "@/lib/sms-count";
import { isProspectGroup, mayFollowUp, phoneKey, prospectDays, prospectsIn } from "@/lib/prospects";
import type { Ctx } from "@/lib/core";
import { isUuid } from "@/lib/format";
import { REMIND_ROLES, cancelText } from "@/lib/reminders";

export const sendSmsNow = action(async (f) => {
  const ctx = await requireSchool(guard("sms")); const { t } = ctx; const to = str(f, "to", 60); const text = str(f, "message", 700); if (text.length < 3) throw new UserError("Write the message.");
  if (ctx.supportBy) throw new UserError("Messages can't be sent during a support visit.");
  if (to.startsWith("p:")) return followUp(ctx, f, to.slice(2), text);
  const head = `${ctx.school.name}: `; const money = (n: number) => fmtMoney(n, ctx.school.currency);
  const list = to === "staff" ? (await staffPhones(ctx)).map((p) => ({ to: p.phone, body: head + fillSms(text, { parent: p.name, child: "", balance: "", school: ctx.school.name }), kind: "manual" }))
    : (await smsFamilies(ctx)).filter((p) => to === "parents" || (to === "owing" ? p.balance > 0.004 : to.startsWith("class:") && p.classes.has(to.slice(6)))).map((p) => ({ to: p.phone, kind: to === "owing" ? "reminder" : "manual", body: head + fillSms(text, { parent: callName(p.name), child: joinNames(p.children, t("and")), balance: money(p.balance), school: ctx.school.name }) }));
  if (!list.length) throw new UserError("Nobody is in this group.");
  const n = await sendSms(ctx.db, ctx.school, list, ctx.user.name); await audit(ctx, "Sent SMS", `${n} messages`); revalidatePath("/app/sms");
  return { ok: `${n} ${t(n === 1 ? "message is on its way." : "messages are on their way.")}` };
});
/** A text to the families who enquired or applied. Enquiries not answered yet can be marked as contacted at the same time. */
async function followUp(ctx: Ctx, f: FormData, group: string, text: string) {
  const { t } = ctx; if (!isProspectGroup(group) || !mayFollowUp(ctx)) throw new UserError("Nobody is in this group.");
  const all = await smsProspects(ctx); const people = prospectsIn(all, group, prospectDays(f.get("since"))); if (!people.length) throw new UserError("Nobody is in this group.");
  const head = `${ctx.school.name}: `;
  const list = people.map((p) => ({ to: p.phone, kind: "followup", body: head + fillSms(text, { parent: callName(p.name), child: p.child || t("your child"), balance: "", school: ctx.school.name }) }));
  const n = await sendSms(ctx.db, ctx.school, list, ctx.user.name);
  // Every enquiry not answered yet from a phone that was texted, also an older one from the same phone.
  const texted = new Set(people.filter((p) => smsNumber(p.phone, ctx.school.country)).map((p) => phoneKey(p.phone)));
  const mark = group.startsWith("enquired") && f.get("mark") === "on" ? all.filter((p) => p.kind === "enquiry" && p.status === "new" && texted.has(phoneKey(p.phone))).map((p) => p.id) : [];
  if (mark.length) await ctx.db.update(s.enquiries).set({ status: "contacted" }).where(and(eq(s.enquiries.schoolId, ctx.sid), inArray(s.enquiries.id, mark)));
  await audit(ctx, "Sent follow-up SMS", `${n} messages${mark.length ? `, ${mark.length} enquiries marked contacted` : ""}`); revalidatePath("/app/sms"); revalidatePath("/app/enquiries");
  return { ok: `${n} ${t(n === 1 ? "message is on its way." : "messages are on their way.")}${mark.length ? ` ${mark.length} ${t(mark.length === 1 ? "enquiry is marked as contacted." : "enquiries are marked as contacted.")}` : ""}` };
}
export const saveSmsAuto = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"] }); const was = smsAuto(ctx.school.sms), rides = ctx.has("transport"); await ctx.db.update(s.schools).set({ sms: { absence: f.get("absence") === "on", receipts: f.get("receipts") === "on", bus: rides ? f.get("bus") === "on" : was.bus, busStart: rides ? f.get("busStart") === "on" : was.busStart, plans: f.get("plans") === "on" } }).where(eq(s.schools.id, ctx.sid));
  await audit(ctx, "Changed automatic SMS"); revalidatePath("/app/sms"); return { ok: "Saved." };
});

/** Cancels a text set for later through the assistant, before it goes: the person who set it, or the administrator. From the SMS page or the assistant page. */
export const cancelLaterText = action(async (f) => {
  const ctx = await requireSchool({ roles: REMIND_ROLES }); const id = str(f, "id", 40); if (!isUuid(id)) throw new UserError("Choose a text.");
  if (ctx.supportBy) throw new UserError("Messages can't be changed during a support visit.");
  const r = await cancelText(ctx.db, { userId: ctx.user.id, schoolId: ctx.sid, role: ctx.role }, id); if (r.error) throw new UserError(r.error);
  await audit(ctx, "Cancelled a text set for later"); revalidatePath("/app/sms"); revalidatePath("/app/assistant"); return { ok: ctx.t("Cancelled. Nothing was sent.") };
});
