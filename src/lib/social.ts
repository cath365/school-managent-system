import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { s, type DB } from "@/db";

/* Signing in with Google or Facebook. A button appears only when that service's keys are set.
   Google and Facebook only tell us who someone is; the session afterwards is the system's own.
   An outside account is tied to a login by the service's own id, never by email alone: whoever first
   typed in an email address may not be the person who owns it. */

export type Social = "google" | "facebook";
export type Person = { provider: Social; subject: string; email: string | null; verified: boolean; name: string };
export const SOCIAL: Record<Social, string> = { google: "Google", facebook: "Facebook" };
export const isSocial = (x: string): x is Social => x === "google" || x === "facebook";
/** A login made through Google or Facebook has no password until its owner chooses one. */
export const NO_PASSWORD = "none";

const FACEBOOK = "v24.0";
// SOCIAL_TEST_URL is only for the automatic tests, which answer in place of Google and Facebook. It is ignored online.
const fake = () => (process.env.DATABASE_URL ? undefined : process.env.SOCIAL_TEST_URL);
const keys = (p: Social) => {
  const [id, secret] = p === "google" ? [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET] : [process.env.FACEBOOK_APP_ID, process.env.FACEBOOK_APP_SECRET];
  return id && secret && !/PASTE/.test(id + secret) ? { id: id.trim(), secret: secret.trim() } : null;
};
export const socialOn = (): Social[] => (["google", "facebook"] as const).filter((p) => keys(p));

/** This site's own address. Google and Facebook send people back only to the exact address they were given. */
export async function siteUrl() {
  const env = process.env.APP_URL?.replace(/\/+$/, ""); if (env) return env;
  const h = await headers(); return `${(h.get("x-forwarded-proto") ?? "http").split(",")[0]}://${h.get("x-forwarded-host") ?? h.get("host") ?? "localhost"}`;
}
const backTo = async (p: Social) => `${await siteUrl()}/auth/${p}/callback`;
const b64 = (x: Buffer) => x.toString("base64url");
const same = (a: string, b: string) => { const [x, y] = [Buffer.from(a), Buffer.from(b)]; return x.length === y.length && timingSafeEqual(x, y); };
const put = async (name: string, value: string, minutes: number) => (await cookies()).set(name, value, { httpOnly: true, sameSite: "lax", secure: (await siteUrl()).startsWith("https:"), path: "/", maxAge: minutes * 60 });

/** Starts a sign-in: remembers it in this browser and returns the address to send the person to. */
export async function startSocial(p: Social, connectUser: string | null) {
  const k = keys(p)!; const state = b64(randomBytes(24)); const proof = b64(randomBytes(32));
  await put("social_start", JSON.stringify({ p, state, proof, user: connectUser }), 10);
  const common = { client_id: k.id, redirect_uri: await backTo(p), response_type: "code", state };
  if (p === "google") return `${fake() ?? "https://accounts.google.com"}/o/oauth2/v2/auth?${new URLSearchParams({ ...common, scope: "openid email profile", prompt: "select_account", nonce: proofHash(`nonce:${proof}`), code_challenge: proofHash(proof), code_challenge_method: "S256" })}`;
  return `${fake() ?? "https://www.facebook.com"}/${FACEBOOK}/dialog/oauth?${new URLSearchParams({ ...common, scope: "public_profile,email" })}`;
}
const proofHash = (x: string) => b64(createHash("sha256").update(x).digest());

async function ask(url: string, init?: RequestInit) {
  const r = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(20_000) }); const body: any = await r.json().catch(() => null);
  if (!r.ok || !body) throw new Error(`Sign-in service answered ${r.status}: ${String(body?.error_description ?? body?.error?.message ?? body?.error ?? "").slice(0, 200)}`); // never log the request: it holds the secret
  return body;
}

/** Finishes a sign-in. Returns null when this browser didn't start it. */
export async function finishSocial(p: Social, q: URLSearchParams): Promise<{ person: Person; connectUser: string | null } | null> {
  const jar = await cookies(); const raw = jar.get("social_start")?.value; jar.delete("social_start"); const k = keys(p); const code = q.get("code");
  let start: { p: string; state: string; proof: string; user: string | null } | null = null; try { start = raw ? JSON.parse(raw) : null; } catch { /* not ours */ }
  if (!k || !start || !code || start.p !== p || typeof start.state !== "string" || !same(start.state, q.get("state") ?? "")) return null;
  const redirect_uri = await backTo(p);
  if (p === "google") {
    const t = await ask(fake() ? `${fake()}/token` : "https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: k.id, client_secret: k.secret, code, code_verifier: start.proof, grant_type: "authorization_code", redirect_uri }) });
    // It comes straight from Google over an encrypted connection, so its contents can be trusted; who it is for still has to match
    const c = JSON.parse(Buffer.from(String(t.id_token).split(".")[1] ?? "", "base64url").toString("utf8"));
    if (!["https://accounts.google.com", "accounts.google.com"].includes(c.iss) || c.aud !== k.id || !(c.exp * 1000 > Date.now()) || c.nonce !== proofHash(`nonce:${start.proof}`) || !c.sub) throw new Error("Google's answer was not meant for this sign-in");
    return { connectUser: start.user, person: clean({ provider: p, subject: String(c.sub), email: c.email ?? null, verified: c.email_verified === true, name: c.name ?? "" }) };
  }
  const graph = `${fake() ?? "https://graph.facebook.com"}/${FACEBOOK}`;
  const t = await ask(`${graph}/oauth/access_token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: k.id, client_secret: k.secret, code, redirect_uri }) });
  const me = await ask(`${graph}/me?${new URLSearchParams({ fields: "id,name,email", appsecret_proof: createHmac("sha256", k.secret).update(String(t.access_token)).digest("hex") })}`, { headers: { Authorization: `Bearer ${t.access_token}` } });
  if (!me.id) throw new Error("Facebook did not say who signed in");
  return { connectUser: start.user, person: clean({ provider: p, subject: String(me.id), email: me.email ?? null, verified: false, name: me.name ?? "" }) }; // Facebook doesn't promise the email was checked
}
const clean = (x: Person): Person => ({ ...x, subject: x.subject.slice(0, 200), email: x.email ? String(x.email).trim().toLowerCase().slice(0, 200) : null, name: String(x.name).trim().slice(0, 120) });

/* Someone new is remembered for 20 minutes while they fill in the form. The note is sealed, so it can't be changed in the browser. */
const seal = (p: Social, text: string) => b64(createHmac("sha256", keys(p)!.secret).update(`school-pending:${text}`).digest());
export async function rememberPerson(x: Person) { const text = b64(Buffer.from(JSON.stringify({ ...x, until: Date.now() + 20 * 60_000 }))); await put("social_person", `${x.provider}.${text}.${seal(x.provider, text)}`, 20); }
export async function pendingPerson(): Promise<Person | null> {
  const [p, text, mark] = ((await cookies()).get("social_person")?.value ?? "").split("."); if (!p || !text || !mark || !isSocial(p) || !keys(p) || !same(seal(p, text), mark)) return null;
  const x = JSON.parse(Buffer.from(text, "base64url").toString("utf8")); return x.provider === p && x.until > Date.now() ? x : null;
}
export async function forgetPerson() { (await cookies()).delete("social_person"); }

export async function userOf(db: DB, x: Pick<Person, "provider" | "subject">) {
  const [r] = await db.select({ u: s.users }).from(s.userIdentities).innerJoin(s.users, eq(s.users.id, s.userIdentities.userId)).where(and(eq(s.userIdentities.provider, x.provider), eq(s.userIdentities.subject, x.subject))); return r?.u ?? null;
}
/** Ties an outside account to a login. False when it already belongs to another login. */
export async function connect(db: DB, userId: string, x: Person) {
  const owner = await userOf(db, x); if (owner) return owner.id === userId;
  await db.insert(s.userIdentities).values({ userId, provider: x.provider, subject: x.subject, email: x.email }).onConflictDoUpdate({ target: [s.userIdentities.userId, s.userIdentities.provider], set: { subject: x.subject, email: x.email } });
  return true;
}
