"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, like, lt, notInArray } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, action, audit, requireOwner, requireSchool, saveFile, str, underLimit } from "@/lib/core";
import { isUuid, round2 } from "@/lib/format";
import { CERT_PICTURES, PREMIUM, certOptions, designName, designPrices, isPremium, markOnly } from "@/lib/papers";
import { openResource, saveRecord } from "@/lib/engine";
import { ownedDesigns } from "@/lib/report";
import { deleteFiles } from "@/lib/storage";
import { notifyOwners, notifyRoles } from "@/lib/alerts";
import { SMS_PACKS, smsPrices } from "@/lib/sms-count";

const ADMIN = { roles: ["admin"] } as const;
const done = () => { revalidatePath("/app", "layout"); revalidatePath("/platform", "layout"); };
/** Pictures on a certificate must be this school's own. */
async function cleanOptions(db: DB, sid: string, raw: string) {
  let o; try { o = certOptions(JSON.parse(raw || "{}")); } catch { o = certOptions({}); }
  const ids = CERT_PICTURES.flatMap((k) => o[k] ?? []); const ok = new Set(ids.length ? (await db.select({ id: s.files.id }).from(s.files).where(and(inArray(s.files.id, ids), eq(s.files.schoolId, sid)))).map((r) => r.id) : []);
  for (const k of CERT_PICTURES) if (o[k] && !ok.has(o[k]!)) delete o[k]; return o;
}
/** Saves a certificate with its design and how it was made the school's own. */
export const saveCertificate = action(async (f) => {
  const o = await openResource("certificates", "add"); if (!o) throw new UserError("That page doesn't exist."); const { ctx, res } = o;
  const row = await saveRecord(ctx, res, str(f, "_id", 40) || null, f); const options = isPremium(row.template) ? await cleanOptions(ctx.db, ctx.sid, str(f, "options", 4000)) : markOnly(await cleanOptions(ctx.db, ctx.sid, str(f, "options", 4000)));
  await ctx.db.update(s.certificates).set({ options }).where(and(eq(s.certificates.id, row.id), eq(s.certificates.schoolId, ctx.sid)));
  // Pictures uploaded for certificates that no certificate uses any more
  const used = (await ctx.db.select({ o: s.certificates.options }).from(s.certificates).where(eq(s.certificates.schoolId, ctx.sid))).flatMap((r) => CERT_PICTURES.flatMap((k) => (r.o as Record<string, string>)?.[k] ?? []));
  const old = await ctx.db.select({ id: s.files.id }).from(s.files).where(and(eq(s.files.schoolId, ctx.sid), like(s.files.name, "certificate-%"), lt(s.files.createdAt, new Date(Date.now() - 3_600_000)), used.length ? notInArray(s.files.id, used) : undefined)); if (old.length) await deleteFiles(ctx.db, ctx.sid, old.map((x) => x.id));
  revalidatePath("/app/certificates", "layout"); redirect(`/app/certificates/${row.id}`);
});
/** Keeps a signature, stamp or background picture, already made smaller in the browser. */
export async function addCertPicture(f: FormData): Promise<{ id?: string; error?: string }> {
  const ctx = await requireSchool(ADMIN); const t = ctx.t;
  try {
    if (!(await underLimit(`cert-picture:${ctx.sid}`, 60, 60))) return { error: t("Too many photos at once. Try again in an hour.") };
    const file = f.get("photo"); const ext = file instanceof File ? { "image/jpeg": "jpg", "image/png": "png" }[file.type] : null; if (!(file instanceof File) || !ext) return { error: t("Please choose a PNG, JPG, WEBP or GIF picture.") };
    const id = await saveFile(ctx, new File([await file.arrayBuffer()], `certificate-${Date.now()}.${ext}`, { type: file.type }), { access: "staff", image: true }); return id ? { id } : { error: t("Choose a photo.") };
  } catch (e) { if (e instanceof UserError) return { error: t(e.message) }; console.error("certificate picture", e); return { error: t("The photo couldn't be saved. Try again.") }; }
}
/** A school sends the owner a payment for a design, or for all of them. */
export const buyDesign = action(async (f) => {
  const ctx = await requireSchool(ADMIN); if (ctx.supportBy) throw new UserError("Payments can't be sent during a support visit. Record it from the platform instead.");
  const item = str(f, "item", 20); const sms = /^sms-(200|1000|5000)$/.test(item); if (item !== "all" && item !== "stamp" && !sms && !isPremium(item)) throw new UserError("Choose a design."); const reference = str(f, "reference", 100); if (!reference) throw new UserError("Enter the payment reference, so we can find your payment.");
  const owned = await ownedDesigns(ctx); if (item !== "stamp" && !sms && (item === "all" ? owned.size === Object.keys(PREMIUM).length : owned.has(item))) throw new UserError("Your school already has this design.");
  const [waiting] = await ctx.db.select({ id: s.designPurchases.id }).from(s.designPurchases).where(and(eq(s.designPurchases.schoolId, ctx.sid), eq(s.designPurchases.status, "pending"), inArray(s.designPurchases.item, item === "stamp" || sms ? [item] : [item, "all"]))); if (waiting) throw new UserError("We are already checking a payment for this design.");
  const price = designPrices(ctx.platform.designPrices, ctx.platform.currency); const amount = item === "all" ? price.pack : item === "stamp" ? price.stamp : sms ? smsPrices(ctx.platform.designPrices.sms, ctx.platform.currency)[Number(item.slice(4))] : price.prices[item];
  const proofId = await saveFile(ctx, f.get("proof"), { access: "platform" });
  await ctx.db.insert(s.designPurchases).values({ schoolId: ctx.sid, item, amount: round2(amount), currency: ctx.platform.currency, method: str(f, "method", 10) || "mobile", reference, proofId, userName: ctx.user.name, status: amount > 0 ? "pending" : "approved", decidedAt: amount > 0 ? null : new Date() });
  await audit(ctx, "Sent a payment for a certificate design", designName(item));
  if (amount > 0) await notifyOwners(ctx.db, { schoolId: ctx.sid, kind: "pay", title: `${designName(item)}, ${ctx.platform.currency} ${round2(amount)}`, from: ctx.school.name }, "/platform/payments"); done(); return { ok: sms ? "Thank you. We will check the payment, and the SMS are added as soon as it is confirmed." : item === "stamp" ? "Thank you. We will check the payment, and the stamp gets three more months as soon as it is confirmed." : amount > 0 ? "Thank you. We will check the payment, and the design opens here as soon as it is confirmed." : "This design is free. It is yours." };
});

/* ------------------------------------------------------------------- the owner */
export const decideDesign = action(async (f) => {
  const { db, user, platform } = await requireOwner(); const id = str(f, "id", 40); const yes = str(f, "decision", 10) === "approve"; const note = str(f, "note", 300) || null; if (!yes && !note) throw new UserError("Write why, so the school knows what to fix.");
  const [p] = isUuid(id) ? await db.select().from(s.designPurchases).where(eq(s.designPurchases.id, id)) : []; if (!p || p.status !== "pending") throw new UserError("This payment was already decided.");
  await db.update(s.designPurchases).set({ status: yes ? "approved" : "rejected", note, decidedAt: new Date() }).where(and(eq(s.designPurchases.id, id), eq(s.designPurchases.status, "pending")));
  await audit({ db, sid: p.schoolId, user }, yes ? "Confirmed a certificate design payment" : "Rejected a certificate design payment", `${designName(p.item)}, ${p.currency} ${p.amount}`);
  await notifyRoles(db, { schoolId: p.schoolId, kind: yes ? "payYes" : "payNo", title: [`${designName(p.item)}, ${p.currency} ${p.amount}`, note].filter(Boolean).join(": "), from: platform.name }, ["admin"], p.item.startsWith("sms-") ? "/app/sms" : p.item === "stamp" ? "/app/date-stamp" : "/app/certificates");
  done(); return { ok: yes ? "Confirmed. The school can use the design now." : "Rejected. The school can see your note." };
});
/** For a payment received another way, or a gift. */
export const giveDesign = action(async (f) => {
  const { db, user, platform } = await requireOwner(); const school = str(f, "school", 40); const item = str(f, "item", 20); if (!isUuid(school) || (item !== "all" && item !== "stamp" && !/^sms-(200|1000|5000)$/.test(item) && !isPremium(item))) throw new UserError("Choose a design.");
  const raw = str(f, "amount", 14) || "0"; if (!/^\d{1,9}(\.\d{1,2})?$/.test(raw)) throw new UserError("Amount: enter a number."); const [x] = await db.select({ id: s.schools.id }).from(s.schools).where(eq(s.schools.id, school)); if (!x) throw new UserError("This school no longer exists.");
  await db.insert(s.designPurchases).values({ schoolId: school, item, amount: Number(raw), currency: platform.currency, method: str(f, "method", 10) || "cash", reference: str(f, "reference", 100) || null, status: "approved", decidedAt: new Date(), userName: user.name });
  await audit({ db, sid: school, user }, "Gave a certificate design", `${designName(item)}, ${platform.currency} ${raw}`); done(); return { ok: "Done. The school can use it now." };
});
export const saveDesignPrices = action(async (f) => {
  const { db, user } = await requireOwner(); const n = (k: string) => { const v = str(f, k, 14); if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) throw new UserError("Prices: enter numbers."); return Number(v); };
  await db.update(s.platformSettings).set({ designPrices: { prices: Object.fromEntries(Object.keys(PREMIUM).map((k) => [k, n(`p_${k}`)])), pack: n("pack"), stamp: n("stamp"), sms: Object.fromEntries(SMS_PACKS.map((k) => [k, n(`sms_${k}`)])) } }); await audit({ db, user }, "Changed certificate design prices"); done(); return { ok: "Prices saved." };
});
