import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, s, type DB } from "@/db";
import { ALL_MODULES, isStaffRole, isWorkerRole, modulesFor, rentState, type Module, type Role } from "./access";
import { hashPassword } from "./password";
import { putObject, removeObjects, storageOn, storagePath } from "./storage";
import { today, safeTz } from "./format";
import { translateMessage, translator, LANGS, type Lang } from "./i18n";

export { hashPassword, verifyPassword } from "./password";

const COOKIE = "sd_session";
const SESSION_DAYS = 14;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

/* ------------------------------------------------------------ errors, actions */

/** An error whose message is meant for the person using the form. */
export class UserError extends Error {}
export type FormState = { error?: string; ok?: string; secret?: { login: string; password: string }; choose?: { id: string; name: string }[] } | null;

/** Wraps a server action: shows UserError messages, hides everything else. */
export function action(fn: (form: FormData) => Promise<FormState | void>) {
  const run = guarded(fn);
  return async (_prev: FormState, form: FormData): Promise<FormState> => {
    const state = await run(form); const lang = await getLang(); if (!state || lang === "en") return state;
    return { ...state, ...(state.ok && { ok: translateMessage(lang, state.ok) }), ...(state.error && { error: translateMessage(lang, state.error) }) };
  };
}
function guarded(fn: (form: FormData) => Promise<FormState | void>) {
  return async (form: FormData): Promise<FormState> => {
    try {
      return (await fn(form)) ?? { ok: "Saved." };
    } catch (e) {
      unstable_rethrow(e); // redirects and not-found
      if (e instanceof UserError) return { error: e.message };
      const code = pgCode(e);
      if (code === "23505") return { error: "That already exists. Check for a duplicate name or number." };
      if (code === "23503") return { error: "Other records still use this, so it can't be removed." };
      console.error(e);
      return { error: "Something went wrong and nothing was saved. Please try again." };
    }
  };
}
export function pgCode(e: unknown): string | undefined {
  for (let x = e as any; x; x = x.cause) if (typeof x.code === "string" && /^\d{5}$/.test(x.code)) return x.code;
}

/* ------------------------------------------------------------------- sessions */

export async function createSession(userId: string, supportBy?: string) {
  const db = await getDb();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + (supportBy ? 2 / 24 : SESSION_DAYS) * 86_400_000);
  await db.delete(s.userSessions).where(lt(s.userSessions.expiresAt, new Date()));
  await db.insert(s.userSessions).values({ id: sha(token), userId, supportBy: supportBy ?? null, expiresAt });
  const h = await headers();
  const https = (h.get("x-forwarded-proto") ?? "").startsWith("https") || (h.get("origin") ?? "").startsWith("https:");
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: https, path: "/", expires: expiresAt });
}
export async function endSession() {
  const jar = await cookies(); const token = jar.get(COOKIE)?.value;
  if (token) await (await getDb()).delete(s.userSessions).where(eq(s.userSessions.id, sha(token)));
  jar.delete(COOKIE);
}
export async function endOtherSessions(userId: string, keepCurrent = false) {
  const db = await getDb();
  const token = keepCurrent ? (await cookies()).get(COOKIE)?.value : undefined;
  await db.delete(s.userSessions).where(token
    ? and(eq(s.userSessions.userId, userId), sql`${s.userSessions.id} <> ${sha(token)}`)
    : eq(s.userSessions.userId, userId));
}
export const getSession = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const [row] = await db.select({ id: s.userSessions.id, user: s.users, supportBy: s.userSessions.supportBy }).from(s.userSessions)
    .innerJoin(s.users, eq(s.users.id, s.userSessions.userId))
    .where(and(eq(s.userSessions.id, sha(token)), gt(s.userSessions.expiresAt, new Date()), eq(s.users.active, true)));
  return row ?? null;
});

export const getPlatform = cache(async () => {
  const db = await getDb();
  const [row] = await db.select().from(s.platformSettings).limit(1);
  if (row) return row;
  await db.insert(s.platformSettings).values({ id: 1 }).onConflictDoNothing();
  return (await db.select().from(s.platformSettings).limit(1))[0];
});

/** The language this person picked, or else their school's language. */
export const getLang = cache(async (fallback?: string): Promise<Lang> => {
  let v = (await headers()).get("x-page-lang") || (await cookies()).get("lang")?.value || fallback; // first: an address that is in one language, /fr (proxy.ts)
  if (!v) {
    const schoolId = (await getSession())?.user.schoolId;
    if (schoolId) v = (await (await getDb()).select({ lang: s.schools.lang }).from(s.schools).where(eq(s.schools.id, schoolId)))[0]?.lang;
  }
  return (v && v in LANGS ? v : "en") as Lang;
});

/* ------------------------------------------------------------------- contexts */

/** A page to go back to after signing in: only this site's own pages in that part of the app. */
export function safeBack(v: unknown, area: "/app" | "/platform") {
  const p = typeof v === "string" ? v : "";
  return p.length <= 500 && (p.startsWith(`${area}/`) || p.startsWith(`${area}?`)) && !/[\\\s]|\/\/|^\/app\/account/.test(p) ? p : null;
}
/** "?back=…" with the page that was asked for, when there is one worth coming back to. */
async function backQuery(area: "/app" | "/platform") {
  const b = safeBack((await headers()).get("x-return-to"), area); return b ? `?back=${encodeURIComponent(b)}` : "";
}

export async function requireOwner() {
  const session = await getSession();
  if (!session) redirect(`/login${await backQuery("/platform")}`);
  if (session.user.role !== "owner" || session.user.schoolId) redirect("/app");
  return { db: await getDb(), user: session.user, platform: await getPlatform() };
}

const loadSchool = cache(async () => {
  const session = await getSession();
  if (!session?.user.schoolId) return null;
  const db = await getDb(); const sid = session.user.schoolId;
  const [row] = await db.select({ school: s.schools, plan: s.plans }).from(s.schools)
    .leftJoin(s.plans, eq(s.plans.id, s.schools.planId)).where(eq(s.schools.id, sid));
  if (!row) return null;
  const platform = await getPlatform();
  const rent = rentState(row.school, platform.graceDays);
  const modules = modulesFor(rent, row.plan?.modules);
  const role = session.user.role as Role;
  const lang = await getLang();
  // Who this login belongs to
  const staffLike = isStaffRole(role) || isWorkerRole(role);
  const [me] = staffLike ? await db.select({ id: s.staff.id, departmentId: s.staff.departmentId }).from(s.staff).where(and(eq(s.staff.schoolId, sid), eq(s.staff.userId, session.user.id))) : [];
  const children = role === "student"
    ? await db.select().from(s.students).where(and(eq(s.students.schoolId, sid), eq(s.students.userId, session.user.id)))
    : role === "parent"
      ? (await db.select({ st: s.students }).from(s.students).innerJoin(s.parents, eq(s.parents.id, s.students.parentId))
        .where(and(eq(s.students.schoolId, sid), eq(s.parents.schoolId, sid), eq(s.parents.userId, session.user.id)))).map((r) => r.st)
      : [];
  return {
    db, sid, user: session.user, role, school: row.school, plan: row.plan, platform, rent, modules,
    supportBy: session.supportBy, lang, t: translator(lang), tz: safeTz(row.school.timezone), today: today(row.school.timezone),
    isStaff: staffLike, staffId: me?.id ?? null, departmentId: me?.departmentId ?? null, children,
    headOf: me ? (await db.select({ id: s.departments.id }).from(s.departments).where(and(eq(s.departments.schoolId, sid), eq(s.departments.headId, me.id)))).map((d) => d.id) : [],
    has: (m?: Module | null) => !m || modules.includes(m),
  };
});
export type Ctx = NonNullable<Awaited<ReturnType<typeof loadSchool>>>;

/**
 * Every school page and every school action starts here. It proves who is asking, that their
 * school's rental is open, that the plan includes the module and that the role is allowed.
 */
export async function requireSchool(opts: { roles?: readonly string[]; module?: Module | null; evenIfClosed?: boolean } = {}): Promise<Ctx> {
  const ctx = await loadSchool();
  if (!ctx) { const session = await getSession(); redirect(session?.user.role === "owner" ? "/platform" : `/login${await backQuery("/app")}`); }
  if (!ctx.rent.open && !opts.evenIfClosed) redirect("/app/closed");
  if (ctx.user.mustChangePassword && !ctx.supportBy && !opts.evenIfClosed) redirect(`/app/account?first=1${(await backQuery("/app")).replace("?", "&")}`);
  if (opts.roles && !opts.roles.includes(ctx.role)) redirect("/app/denied");
  if (!ctx.has(opts.module)) redirect(`/app/denied?plan=${opts.module}`);
  return ctx;
}
export const ADMIN = ["admin"] as const;

/** Classes a teacher may work with: those they lead or teach a subject in. Null = no limit. */
/** Classes this teacher leads as class teacher. They plan the whole timetable of these. */
export const leadClassIds = cache(async (ctx: Ctx): Promise<string[]> => {
  if (ctx.role !== "teacher" || !ctx.staffId) return [];
  return (await ctx.db.select({ id: s.classes.id }).from(s.classes).where(and(eq(s.classes.schoolId, ctx.sid), eq(s.classes.teacherId, ctx.staffId)))).map((r) => r.id);
});
export const teacherClassIds = cache(async (ctx: Ctx): Promise<string[] | null> => {
  if (ctx.role !== "teacher") return null;
  if (!ctx.staffId) return [];
  const { db, sid, staffId } = ctx;
  const [a, b, c] = await Promise.all([
    db.select({ id: s.classSubjects.classId }).from(s.classSubjects).where(and(eq(s.classSubjects.schoolId, sid), eq(s.classSubjects.staffId, staffId))),
    db.select({ id: s.classes.id }).from(s.classes).where(and(eq(s.classes.schoolId, sid), eq(s.classes.teacherId, staffId))),
    db.select({ id: s.sections.classId }).from(s.sections).where(and(eq(s.sections.schoolId, sid), eq(s.sections.teacherId, staffId))),
  ]);
  return [...new Set([...a, ...b, ...c].map((r) => r.id))];
});

export async function audit(ctx: { db: DB; sid?: string; user: { id: string; name: string }; supportBy?: string | null }, what: string, detail?: string) {
  await ctx.db.insert(s.auditLog).values({
    schoolId: ctx.sid ?? null, userId: ctx.user.id, userName: ctx.supportBy ? `${ctx.user.name} (platform support)` : ctx.user.name, action: what, detail: detail?.slice(0, 500),
  });
}

/* ------------------------------------------------------------------- utilities */

/** True while under the limit. Counted in the database, so it holds across servers. */
export async function underLimit(key: string, max: number, minutes: number) {
  const db = await getDb(); const resetAt = new Date(Date.now() + minutes * 60_000);
  const [row] = await db.insert(s.rateLimits).values({ key, count: 1, resetAt }).onConflictDoUpdate({
    target: s.rateLimits.key,
    set: {
      count: sql`case when ${s.rateLimits.resetAt} < now() then 1 else ${s.rateLimits.count} + 1 end`,
      resetAt: sql`case when ${s.rateLimits.resetAt} < now() then excluded.reset_at else ${s.rateLimits.resetAt} end`,
    },
  }).returning();
  return row.count <= max;
}
export async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
}

/** Next number in a per-school series, e.g. INV-00042. Safe when several people save at once. */
export async function nextNumber(db: DB, sid: string, name: string, prefix: string, width = 5) {
  const [row] = await db.insert(s.counters).values({ schoolId: sid, name, value: 1 })
    .onConflictDoUpdate({ target: [s.counters.schoolId, s.counters.name], set: { value: sql`${s.counters.value} + 1` } }).returning();
  return `${prefix}${String(row.value).padStart(width, "0")}`;
}

export function tempPassword() {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const pick = (from: string, n: number) => Array.from({ length: n }, () => from[randomInt(from.length)]).join("");
  return `${pick(letters, 4)}-${pick("23456789", 4)}-${pick(letters, 2)}`;
}

const ALLOWED: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "text/plain": "txt", "text/csv": "csv", "audio/mpeg": "mp3", "video/mp4": "mp4", "application/zip": "zip", "application/x-zip-compressed": "zip",
};
export const MAX_FILE = 4 * 1024 * 1024;
export async function saveFile(ctx: { db: DB; sid: string | null; user?: { id: string } }, f: unknown, opts: { access?: "school" | "staff" | "public" | "platform"; image?: boolean } = {}) {
  if (!(f instanceof File) || !f.size) return null;
  if (f.size > MAX_FILE) throw new UserError("That file is larger than 4 MB. Please choose a smaller one.");
  if (!ALLOWED[f.type] || (opts.image && !f.type.startsWith("image/"))) throw new UserError(opts.image ? "Please choose a PNG, JPG, WEBP or GIF picture." : "That type of file isn't accepted. Use a PDF, picture, Office document, text, audio or video file.");
  const bytes = new Uint8Array(await f.arrayBuffer());
  const meta = { schoolId: ctx.sid, name: f.name.replace(/[^\p{L}\p{N}. _()-]/gu, "_").slice(-120) || "file", mime: f.type, size: f.size, access: opts.access ?? "school", uploadedBy: ctx.user?.id ?? null };
  if (!storageOn()) return (await ctx.db.insert(s.files).values({ ...meta, data: bytes }).returning({ id: s.files.id }))[0].id;
  // In file storage: the bytes go first, then the row that points to them (its data stays empty).
  const id = randomUUID(); const path = storagePath(ctx.sid, id);
  await putObject(path, bytes, f.type);
  try { await ctx.db.insert(s.files).values({ ...meta, id, data: new Uint8Array(0) }); }
  catch (e) { await removeObjects([path]).catch(() => {}); throw e; }
  return id;
}

/** Creates or resets a login and returns the one-time password to show on screen. */
export async function issueLogin(ctx: { db: DB; sid: string }, opts: { userId: string | null; login: string; name: string; role: string }) {
  const password = tempPassword(); const passwordHash = await hashPassword(password);
  if (opts.userId) {
    const [u] = await ctx.db.update(s.users).set({ passwordHash, mustChangePassword: true, active: true, role: opts.role, name: opts.name })
      .where(and(eq(s.users.id, opts.userId), eq(s.users.schoolId, ctx.sid))).returning();
    // A reset also takes off any Google or Facebook account, so nobody else keeps a way in
    if (u) { await endOtherSessions(u.id); await ctx.db.delete(s.userIdentities).where(eq(s.userIdentities.userId, u.id)); return { userId: u.id, login: u.login, password }; }
  }
  const login = opts.login.trim().toLowerCase();
  const [taken] = await ctx.db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.schoolId, ctx.sid), eq(s.users.login, login)));
  if (taken) throw new UserError(`The login “${login}” is already used by someone else in this school. Change the email or phone first.`);
  const [u] = await ctx.db.insert(s.users).values({ schoolId: ctx.sid, login, name: opts.name, role: opts.role, passwordHash, mustChangePassword: true }).returning();
  return { userId: u.id, login, password };
}

export const str = (f: FormData, k: string, max = 5000) => String(f.get(k) ?? "").trim().slice(0, max);
export { and, eq, isNull, or, sql, ALL_MODULES };
