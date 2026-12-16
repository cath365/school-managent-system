"use server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, like, lt, notInArray, or } from "drizzle-orm";
import { s } from "@/db";
import { UserError, action, audit, requireSchool, saveFile, str, underLimit } from "@/lib/core";
import { guard } from "@/lib/nav";
import { siteOf, sitePhotos } from "@/lib/site";
import { ownPhotos } from "@/lib/site-data";
import { deleteFiles } from "@/lib/storage";

/** Keeps one website photo, already made smaller in the browser, and answers with its number. */
export async function addSitePhoto(f: FormData): Promise<{ id?: string; error?: string }> {
  const ctx = await requireSchool(guard("website")); const t = ctx.t;
  try {
    if (!(await underLimit(`site-photo:${ctx.sid}`, 120, 60))) return { error: t("Too many photos at once. Try again in an hour.") };
    const file = f.get("photo"); if (!(file instanceof File)) return { error: t("Choose a photo.") };
    const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type]; if (!ext) return { error: t("Please choose a PNG, JPG, WEBP or GIF picture.") };
    const id = await saveFile(ctx, new File([await file.arrayBuffer()], `website-${Date.now()}.${ext}`, { type: file.type }), { access: "public", image: true }); return id ? { id } : { error: t("Choose a photo.") };
  } catch (e) { if (e instanceof UserError) return { error: t(e.message) }; console.error("site photo", e); return { error: t("The photo couldn't be saved. Try again.") }; }
}
export const saveSite = action(async (f) => {
  const ctx = await requireSchool(guard("website")); let raw: unknown; try { raw = JSON.parse(str(f, "site", 60_000)); } catch { throw new UserError("Something went wrong. Reload the page and try again."); }
  const site = await ownPhotos(ctx.db, ctx.sid, siteOf(raw)); const before = sitePhotos(siteOf(ctx.school.site));
  await ctx.db.update(s.schools).set({ site, about: str(f, "about", 5000) || null, motto: str(f, "motto", 120) || null }).where(eq(s.schools.id, ctx.sid));
  // Photos that were replaced, and ones added some time ago that were never used
  const used = sitePhotos(site); const old = await ctx.db.select({ id: s.files.id }).from(s.files).where(and(eq(s.files.schoolId, ctx.sid), eq(s.files.access, "public"), like(s.files.name, "website-%"), used.length ? notInArray(s.files.id, used) : undefined, or(before.length ? inArray(s.files.id, before) : undefined, lt(s.files.createdAt, new Date(Date.now() - 3_600_000))))); if (old.length) await deleteFiles(ctx.db, ctx.sid, old.map((o) => o.id));
  await audit(ctx, "Changed the school website"); revalidatePath(`/s/${ctx.school.slug}`, "layout"); revalidatePath("/app/website"); const given = raw as Record<string, unknown>; const lost = (["facebook", "instagram", "youtube", "tiktok"] as const).some((k) => typeof given?.[k] === "string" && (given[k] as string).trim() && !site[k]);
  return { ok: lost ? "Saved, but a social media link wasn't recognised and is not shown. Copy the address from your own page there." : "Saved. Your website is updated." };
});
