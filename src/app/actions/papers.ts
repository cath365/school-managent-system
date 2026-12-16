"use server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { s } from "@/db";
import { UserError, action, audit, requireSchool, str } from "@/lib/core";
import { guard } from "@/lib/nav";
import { PAPER_COLORS, REPORT_PARTS, REPORT_TEMPLATES } from "@/lib/papers";
import { stampOf } from "@/lib/stamp";

export const saveReportStyle = action(async (f) => {
  const ctx = await requireSchool(guard("report-design")); const template = str(f, "template", 20); const color = str(f, "color", 20);
  if (!Object.hasOwn(REPORT_TEMPLATES, template) || !Object.hasOwn(PAPER_COLORS, color)) throw new UserError("Choose a design and a colour.");
  await ctx.db.update(s.schools).set({ reportStyle: { template, color, parts: Object.fromEntries(Object.keys(REPORT_PARTS).map((k) => [k, f.get(`part_${k}`) === "on"])), markLook: str(f, "mark_look", 10), markSize: str(f, "mark_size", 10) } }).where(eq(s.schools.id, ctx.sid));
  await audit(ctx, "Changed the report card design", REPORT_TEMPLATES[template]); revalidatePath("/app", "layout"); return { ok: "Saved. Every report card now uses this design." };
});

const places = (v: FormDataEntryValue | null) => { try { return typeof v === "string" && v.length < 2000 ? JSON.parse(v) : null; } catch { return null; } };
export const saveStamp = action(async (f) => {
  const ctx = await requireSchool(guard("date-stamp")); const on = (k: string) => f.get(k) === "on";
  const stamp = { ...stampOf({ shape: str(f, "shape", 10), ink: str(f, "ink", 10), top: str(f, "top", 60), bottom: str(f, "bottom", 60), office: str(f, "office", 30), label: str(f, "label", 20), receipts: on("receipts"), reports: on("reports"), certificates: on("certificates"), place: places(f.get("place")) }, ctx.school), since: stampOf(ctx.school.stamp, ctx.school).since ?? ctx.today };
  if (!stamp.top) throw new UserError("Write what goes around the top, usually the school's name.");
  await ctx.db.update(s.schools).set({ stamp }).where(eq(s.schools.id, ctx.sid)); await audit(ctx, "Changed the date stamp"); revalidatePath("/app", "layout"); return { ok: "Saved. The stamp is ready." };
});
