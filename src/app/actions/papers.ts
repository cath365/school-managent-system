"use server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { s } from "@/db";
import { UserError, action, audit, requireSchool, str } from "@/lib/core";
import { guard } from "@/lib/nav";
import { PAPER_COLORS, REPORT_PARTS, REPORT_TEMPLATES } from "@/lib/papers";

export const saveReportStyle = action(async (f) => {
  const ctx = await requireSchool(guard("report-design")); const template = str(f, "template", 20); const color = str(f, "color", 20);
  if (!Object.hasOwn(REPORT_TEMPLATES, template) || !Object.hasOwn(PAPER_COLORS, color)) throw new UserError("Choose a design and a colour.");
  await ctx.db.update(s.schools).set({ reportStyle: { template, color, parts: Object.fromEntries(Object.keys(REPORT_PARTS).map((k) => [k, f.get(`part_${k}`) === "on"])) } }).where(eq(s.schools.id, ctx.sid));
  await audit(ctx, "Changed the report card design", REPORT_TEMPLATES[template]); revalidatePath("/app", "layout"); return { ok: "Saved. Every report card now uses this design." };
});
