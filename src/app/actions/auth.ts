"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, or, sql } from "drizzle-orm";
import { getDb, s } from "@/db";
import { UserError, action, audit, clientIp, createSession, endOtherSessions, endSession, getPlatform, getSession, hashPassword, str, underLimit, verifyPassword } from "@/lib/core";
import { createSchool } from "@/lib/setup";
import { safeTz, today } from "@/lib/format";

const WRONG = "That login and password don't match. Check both and try again.";
// Compared against when no account exists, so the reply takes the same time either way
const DUMMY = "00000000000000000000000000000000:" + "00".repeat(64);

export const login = action(async (f) => {
  const id = str(f, "login", 200).toLowerCase(); const password = str(f, "password", 200); const school = str(f, "school", 50);
  if (!id || !password) throw new UserError("Enter your login and password.");
  const ip = await clientIp();
  if (!(await underLimit(`login:${id}`, 10, 15)) || !(await underLimit(`login-ip:${ip}`, 100, 15))) throw new UserError("Too many tries. Wait 15 minutes, then try again.");
  const db = await getDb();
  const found = await db.select({ u: s.users, school: s.schools.name }).from(s.users).leftJoin(s.schools, eq(s.schools.id, s.users.schoolId)).where(eq(s.users.login, id)).limit(20);
  if (!found.length) await verifyPassword(password, DUMMY);
  const ok = [];
  for (const r of found) if (await verifyPassword(password, r.u.passwordHash)) ok.push(r);
  if (!ok.length) throw new UserError(WRONG);
  const open = ok.filter((r) => r.u.active);
  if (!open.length) throw new UserError("This login has been switched off. Ask your school's administrator.");
  const pick = open.length === 1 ? open[0] : open.find((r) => r.u.id === school);
  if (!pick) return { choose: open.map((r) => ({ id: r.u.id, name: r.school ?? "Platform" })) };
  await db.delete(s.rateLimits).where(eq(s.rateLimits.key, `login:${id}`));
  await db.update(s.users).set({ lastLoginAt: new Date() }).where(eq(s.users.id, pick.u.id));
  await endSession(); await createSession(pick.u.id);
  redirect(pick.u.schoolId ? "/app" : "/platform");
});

export const signup = action(async (f) => {
  const platform = await getPlatform();
  if (!platform.signupsOpen) throw new UserError("New schools can't sign up right now. Please contact us.");
  if (str(f, "website")) return { ok: "Thank you." }; // filled in only by bots
  const v = { name: str(f, "school_name", 120), adminName: str(f, "name", 120), email: str(f, "email", 200).toLowerCase(), phone: str(f, "phone", 40), country: str(f, "country", 80), currency: str(f, "currency", 3).toUpperCase(), password: String(f.get("password") ?? "") };
  if (v.name.length < 3 || v.adminName.length < 2) throw new UserError("Enter the school's name and your name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) throw new UserError("Enter a full email address.");
  const digits = v.phone.replace(/\D/g, "");
  if (digits.length < 7) throw new UserError("Enter a phone number we can reach you on.");
  if (!/^[A-Z]{3}$/.test(v.currency)) throw new UserError("Choose a currency.");
  checkPassword(v.password);
  if (!(await underLimit(`signup-try:${await clientIp()}`, 30, 15))) throw new UserError("Too many tries. Wait 15 minutes, then try again.");
  const db = await getDb();
  const [used] = await db.select({ id: s.schools.id }).from(s.schools).where(or(eq(s.schools.email, v.email), sql`regexp_replace(coalesce(${s.schools.phone}, ''), '\\D', '', 'g') = ${digits}`)).limit(1);
  if (used) throw new UserError("A school already uses this email or phone number. Sign in instead, or contact us if you need help.");
  // Counted only now, so a refused form doesn't use up the schools this connection may add
  if (!(await underLimit(`signup:${await clientIp()}`, 10, 60))) throw new UserError("Too many schools were added from this connection. Try again in an hour.");
  const tz = safeTz(str(f, "tz", 60));
  const { user } = await createSchool(db, { ...v, timezone: tz, lang: (await cookies()).get("lang")?.value ?? "en", passwordHash: await hashPassword(v.password), trialDays: platform.trialDays, today: today(tz) });
  await endSession(); await createSession(user.id);
  redirect("/app");
});

function checkPassword(p: string) {
  if (p.length < 8) throw new UserError("Use at least 8 characters for the password.");
  if (p.length > 200 || /^(password|12345678|qwertyui)/i.test(p)) throw new UserError("That password is too easy to guess. Choose another.");
}

export const changePassword = action(async (f) => {
  const session = await getSession(); if (!session) redirect("/login");
  if (session.supportBy) throw new UserError("You can't change a school's password during a support visit.");
  const next = String(f.get("next") ?? "");
  if (!(await underLimit(`pw:${session.user.id}`, 10, 15))) throw new UserError("Too many tries. Wait 15 minutes, then try again.");
  if (!(await verifyPassword(str(f, "current", 200), session.user.passwordHash))) throw new UserError("Your current password isn't right.");
  checkPassword(next);
  if (next !== String(f.get("again") ?? "")) throw new UserError("The two new passwords don't match.");
  const db = await getDb();
  await db.update(s.users).set({ passwordHash: await hashPassword(next), mustChangePassword: false }).where(eq(s.users.id, session.user.id));
  await endOtherSessions(session.user.id, true);
  await audit({ db, sid: session.user.schoolId ?? undefined, user: session.user }, "Changed own password");
  revalidatePath("/", "layout");
  if (session.user.mustChangePassword) redirect("/app");
  return { ok: "Password changed. Other devices have been signed out." };
});

export async function logout() {
  await endSession();
  redirect("/login");
}
