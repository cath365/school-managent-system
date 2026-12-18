"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { UserError, action, audit, requireOwner, underLimit } from "@/lib/core";
import { saveMailSettings } from "@/lib/mail";

/** The platform owner sets up the mail account. It is saved only if a test email can really be sent with it. */
export const saveMail = action(async (f) => {
  const { db, user } = await requireOwner(); if (!(await underLimit(`mail:${user.id}`, 15, 15))) throw new UserError("Too many tries. Please wait a few minutes.");
  const h = await headers(); const site = process.env.APP_URL || `${(h.get("x-forwarded-proto") ?? "http").split(",")[0]}://${h.get("x-forwarded-host") ?? h.get("host") ?? "localhost"}`;
  const r = await saveMailSettings(db, f, site.replace(/\/+$/, "")); await audit({ db, user }, r.off ? "Turned off emails to parents" : "Set up emails to parents"); revalidatePath("/platform", "layout");
  return { ok: r.off ? "Emails to parents are off." : `Saved and working. A test email was sent to ${r.testTo}. Parents now get emails about their children.` };
});
