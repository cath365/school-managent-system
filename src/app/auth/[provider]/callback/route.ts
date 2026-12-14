import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { audit, createSession, endSession, getSession } from "@/lib/core";
import { SOCIAL, connect, finishSocial, forgetPerson, isSocial, rememberPerson, socialOn, userOf } from "@/lib/social";

/** Google and Facebook send people back here. */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params; if (!isSocial(provider) || !socialOn().includes(provider)) notFound();
  const q = new URL(req.url).searchParams; if (q.get("error")) redirect("/login?social=cancelled");
  const done = await finishSocial(provider, q).catch((e) => { console.error(e); return null; });
  if (!done) redirect("/login?social=failed");
  const { person, connectUser } = done; const db = await getDb();

  if (connectUser) {
    const session = await getSession(); if (!session || session.user.id !== connectUser || session.supportBy) redirect("/login?social=failed");
    const ok = await connect(db, connectUser, person); const home = session.user.schoolId ? "/app/account" : "/platform/settings";
    if (ok) await audit({ db, sid: session.user.schoolId ?? undefined, user: session.user }, "Connected an outside account", SOCIAL[provider]);
    redirect(`${home}?social=${ok ? "connected" : "taken"}`);
  }
  const user = await userOf(db, person);
  if (user) {
    if (!user.active) redirect("/login?social=off");
    await db.update(s.users).set({ lastLoginAt: new Date() }).where(eq(s.users.id, user.id));
    await forgetPerson(); await endSession(); await createSession(user.id); redirect(user.schoolId ? "/app" : "/platform");
  }
  await rememberPerson(person);
  // A login with this email may exist: its owner proves it with the password once, and the two are tied together
  const [known] = person.email ? await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.login, person.email), eq(s.users.active, true))).limit(1) : [];
  redirect(known ? "/login?social=connect" : "/signup?social=new");
}
