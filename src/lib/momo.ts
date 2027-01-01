import "server-only";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import Stripe from "stripe";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, nextNumber } from "@/lib/core";
import type { Cycle } from "@/lib/access";
import { periodFor } from "@/lib/rent";
import { fmtMoney, today } from "@/lib/format";
import { notify, notifyOwners, notifyRoles } from "@/lib/alerts";
import { tellFamily } from "@/lib/family";
import { designName } from "@/lib/papers";
import { fromCents, toCents } from "@/lib/cents";
import { chargeCommission } from "@/lib/commission";
import { recordOnline } from "@/lib/statements";
import { zambiaNetwork } from "@/lib/wallet";

/** The page where a school buys this item, and sees it once it is paid. */
export const purchasePage = (item: string) => (item.startsWith("sms-") ? "/app/sms" : item === "stamp" ? "/app/date-stamp" : "/app/certificates");

/* Mobile money: a payment request goes to the payer's phone, they enter their PIN, and the money is recorded by itself.
   Everything goes through one service, Bila, with the platform owner's key. What schools pay the platform goes to the owner's own Bila wallet.
   What parents pay goes to the school's own balance at Bila (Bila Platforms: lib/merchants.ts), never to the owner's wallet. */

export type Account = typeof s.momoAccounts.$inferSelect;
export type MomoRow = typeof s.momoPayments.$inferSelect;
export type Provider = "practice" | "bila";
type Setting = { key: string; label: string; hint?: string; secret?: boolean; optional?: boolean };

export const PROVIDERS: Record<Provider, { label: string; note: string; settings: Setting[] }> = {
  practice: { label: "Practice (no real money)", note: "Try it out safely. No money moves: the payer's answer is given on the screen instead of on a phone.", settings: [] },
  bila: {
    label: "Bila: MTN, Airtel and Zamtel (Zambia)", note: "Open a Bila merchant account and get it verified. In the Bila dashboard, make a secret API key and copy your wallet ID. Tick these permissions on the key: View accounts, Create collections and View collections; for schools' fees also Add merchants, View your merchants and Open money pages. Then add the webhook address shown here and copy its signing secret, and add the payment relay's address to the IP allowlist: Bila takes calls only from addresses on that list. Bila's fee is added on top for the payer, so you receive the whole amount. Kwacha only.",
    settings: [
      { key: "apiKey", label: "Secret API key", secret: true, hint: "Starts with sk_test_ for testing, or sk_live_ for real payments" },
      { key: "walletId", label: "Wallet ID", hint: "The Bila account the money goes into. It is listed in your Bila dashboard." },
      { key: "webhookSecret", label: "Webhook signing secret", secret: true, optional: true, hint: "Shown once when you add the webhook address in Bila. With it, notices that weren't signed by Bila are turned away." },
    ],
  },
};
export const isProvider = (p: string): p is Provider => p in PROVIDERS;
export const ready = (a: Account | null): a is Account & { provider: Provider } => !!a && isProvider(a.provider);

export async function momoAccount(db: DB, schoolId: string | null) {
  const [a] = await db.select().from(s.momoAccounts).where(schoolId ? eq(s.momoAccounts.schoolId, schoolId) : isNull(s.momoAccounts.schoolId)).limit(1);
  return a ?? null;
}

const textOf = (f: FormData, k: string, max = 300) => String(f.get(k) ?? "").trim().slice(0, max);
/** Reads Bila's keys from the form. A secret left empty keeps the one saved before. */
function readKeys(f: FormData, old: Account | null) {
  const settings: Record<string, string> = {};
  for (const x of PROVIDERS.bila.settings) {
    const v = textOf(f, `set_${x.key}`) || (x.secret ? old?.settings[x.key] ?? "" : "");
    if (!v && !x.optional) throw new UserError(`${x.label} is required.`);
    settings[x.key] = v;
  }
  bilaKeys(settings, f.get("live") === "on"); return settings;
}
/** Bila's keys work only on their own side: a test key on Bila's test system, a live key on real payments. */
function bilaKeys(x: Record<string, string>, live: boolean) {
  if (!/^sk_(test|live)_\S{8,}$/.test(x.apiKey)) throw new UserError("Secret API key: copy the whole key from your Bila dashboard. It starts with sk_test_ or sk_live_.");
  const test = x.apiKey.startsWith("sk_test_");
  if (test && live) throw new UserError("This is a test key (sk_test_). Untick Real payments, or use your live key (sk_live_).");
  if (!test && !live) throw new UserError("This is a live key (sk_live_). Tick Real payments, or use your test key (sk_test_).");
  if (!/^[a-z0-9]{20,40}$/i.test(x.walletId)) throw new UserError("Wallet ID: copy it from your Bila dashboard, such as cmrurfctf0002qci31ixsb3xg.");
  if (x.webhookSecret && x.webhookSecret.length < 16) throw new UserError("Webhook signing secret: copy the whole secret Bila showed you.");
}

/** The name parents see when they pay a school. */
export const businessName = (a: Account | null) => a?.settings.businessName || null;
/** A school's own balance at Bila, as last heard from Bila. Its id names the school on every payment from a parent. */
export type Merchant = { id: string; ref: string; status: string; needs: string[]; percent: number; live: boolean; at: number };
export function merchantOf(school: Account | null): Merchant | null {
  const x = school?.settings; if (!x?.merchantId) return null;
  return { id: x.merchantId, ref: x.merchantRef ?? "", status: x.merchantStatus ?? "", needs: (x.merchantNeeds ?? "").split(",").filter(Boolean), percent: Number(x.merchantPercent) || 0, live: x.merchantLive === "on", at: Number(x.merchantAt) || 0 };
}
/** A school sets up nothing but its business name (and, if it likes, numbers for parents who send money by hand). An empty name turns paying by phone off.
    Practice mode is offered on your own computer only. */
export async function saveSchoolAccount(db: DB, schoolId: string, f: FormData) {
  const name = textOf(f, "businessName", 200).replace(/\s+/g, " "); const practice = f.get("practice") === "on";
  if (practice && !pretendAllowed()) throw new UserError("Practice mode works only on your own computer.");
  if (name && (name.length < 3 || name.length > 40)) throw new UserError("Business name: use 3 to 40 letters.");
  if (name && !/^[\p{L}\p{N}][\p{L}\p{N} .,&'’()/-]*$/u.test(name)) throw new UserError("Business name: use letters and numbers only.");
  const old = await momoAccount(db, schoolId);
  const kept = Object.fromEntries(Object.entries(old?.settings ?? {}).filter(([k]) => k.startsWith("merchant"))); // the school's balance at Bila stays whatever name it shows
  const v = { provider: practice ? "practice" : name ? "bila" : "off", live: false, settings: { ...kept, ...(name && { businessName: name }) } as Record<string, string>, numbers: textOf(f, "numbers", 1000) || null, updatedAt: new Date() };
  if (old) await db.update(s.momoAccounts).set(v).where(eq(s.momoAccounts.id, old.id)); else await db.insert(s.momoAccounts).values({ schoolId, ...v });
  return (await momoAccount(db, schoolId))!;
}
export const ownerBila = async (db: DB) => (await ownerAccounts(db)).find((a) => a.provider === "bila" && hasKeys(a)) ?? null;
/** Whether schools can have their fees paid into their own balance at Bila. Off until the owner ticks it, once Bila has switched Bila Platforms on for the account. */
export const feesOpen = (bila: Account | null): bila is Account => hasKeys(bila) && bila.settings.platforms === "on" && (bila.live || pretendAllowed());
/** The account a school's fees are paid through now, or null when parents can't pay by phone: the owner's Bila account, once Bila has approved the school.
    Every payment then names the school (merchantOf), so the money goes to the school's own balance. */
export async function feeAccount(db: DB, school: Account | null) {
  if (school?.provider === "practice") return school;
  const merchant = merchantOf(school); if (school?.provider !== "bila" || !businessName(school) || merchant?.status !== "ready") return null;
  const bila = await ownerBila(db); return feesOpen(bila) && bila.live === merchant.live ? bila : null;
}
/** For the owner: each school that gave its business name or received fees through Bila, how far it is with Bila, and what parents paid so far.
    "held" is the part that went to the owner's own wallet instead of the school's balance: the owner still has to pay it on. */
export async function feeSchools(db: DB) {
  const M = s.momoPayments; const sum = (cond: ReturnType<typeof sql>) => sql<number>`coalesce(sum(${M.amount}) filter (where ${cond}), 0)::float8`;
  const got = db.select({ sid: M.schoolId, all: sum(sql`true`).as("got_all"), held: sum(sql`${M.merchant} is null`).as("got_held"), taken: sql<number>`coalesce(sum(${M.taken}), 0)::float8`.as("got_taken") }).from(M).where(and(eq(M.kind, "fee"), eq(M.provider, "bila"), eq(M.status, "paid"))).groupBy(M.schoolId).as("got");
  const rows = await db.select({ id: s.schools.id, name: s.schools.name, account: s.momoAccounts, got: got.all, held: got.held, taken: got.taken }).from(s.schools).leftJoin(s.momoAccounts, eq(s.momoAccounts.schoolId, s.schools.id)).leftJoin(got, eq(got.sid, s.schools.id)).orderBy(s.schools.name);
  return rows.map((r) => ({ id: r.id, name: r.name, shown: businessName(r.account), merchant: merchantOf(r.account), got: Number(r.got ?? 0), held: Number(r.held ?? 0), taken: Number(r.taken ?? 0) })).filter((r) => r.shown || r.got > 0);
}
/** The account that can be asked about a payment made before, whatever is switched on now. */
export const accountOf = async (db: DB, m: Pick<MomoRow, "provider">) => (m.provider === "bila" ? ownerBila(db) : null);

/* The platform owner's account: it may hold only the number schools send money to, or also the keys for automatic requests. */
/** What is the owner's own money: rent, purchases and statements. School fees belong to the school. */
export const toOwner = (kind: string) => kind !== "fee";
/** Pretend payments are only for trying the system out on your own computer. Online they would give schools free time. */
export const pretendAllowed = () => !process.env.DATABASE_URL;
export const hasKeys = (a: Account | null): a is Account & { provider: Provider } => ready(a) && PROVIDERS[a.provider].settings.every((x) => x.optional || !!a.settings[x.key]);

export async function ownerAccounts(db: DB) {
  const rows = await db.select().from(s.momoAccounts).where(isNull(s.momoAccounts.schoolId)).orderBy(desc(s.momoAccounts.updatedAt));
  return (["bila", "practice"] as const).flatMap((p) => rows.find((a) => a.provider === p) ?? []);
}
/** The owner's accounts that can send a payment request to a school's phone for this currency. */
export const rentAccounts = (all: Account[], currency: string) => all.filter((a) => hasKeys(a) && (a.provider === "practice" || !a.live ? pretendAllowed() : true) && [null, currency].includes(accountCurrency(a)));
/** What a payer pays through: there is nothing to choose, they only type a number. Practice mode comes first when it is on. */
export const payThrough = (offered: Account[]) => (offered.find((a) => a.provider === "practice") ? offered.filter((a) => a.provider === "practice") : offered).slice(0, 1);

/** Saves the owner's Bila account: the number, the keys if any were given, and whether schools' fees may come in through it. */
export async function saveOwnerAccount(db: DB, f: FormData) {
  const provider = "bila"; const old = (await ownerAccounts(db)).find((a) => a.provider === provider) ?? null; const clear = f.get("clear") === "on";
  const number = textOf(f, "number", 60); if (number && number.replace(/\D/g, "").length < 5) throw new UserError("Enter the whole mobile money number.");
  const started = !clear && PROVIDERS.bila.settings.some((x) => (textOf(f, `set_${x.key}`) || (x.secret && old?.settings[x.key])));
  const settings = started ? { ...readKeys(f, old), platforms: f.get("platforms") === "on" ? "on" : "" } : {};
  const v = { provider, live: started && f.get("live") === "on", settings: { ...settings, receiveName: textOf(f, "receiveName", 120) } as Record<string, string>, numbers: number || null, updatedAt: new Date() };
  const [a] = old ? await db.update(s.momoAccounts).set(v).where(eq(s.momoAccounts.id, old.id)).returning() : await db.insert(s.momoAccounts).values({ schoolId: null, ...v }).returning();
  return a;
}
/** Turns pretend payments on or off, on your own computer only. */
export async function savePractice(db: DB, on: boolean) {
  if (on && !pretendAllowed()) throw new UserError("Practice mode works only on your own computer.");
  await db.delete(s.momoAccounts).where(and(isNull(s.momoAccounts.schoolId), eq(s.momoAccounts.provider, "practice")));
  if (on) await db.insert(s.momoAccounts).values({ schoolId: null, provider: "practice" });
}

/** The currency the account takes, or null when any currency works. */
export const accountCurrency = (a: Account) => (a.provider === "bila" ? "ZMW" : null);

/** A phone number with its country code and no "+", such as 254712345678. */
export function intlPhone(raw: string, code: string) {
  let d = raw.replace(/[\s\-().]/g, "");
  if (d.startsWith("+")) d = d.slice(1); else if (d.startsWith("00")) d = d.slice(2); else if (d.startsWith("0")) d = code + d.slice(1); else if (!(d.startsWith(code) && d.length >= code.length + 8)) d = code + d;
  return /^\d{10,15}$/.test(d) ? d : null;
}
export function payerPhone(a: Account, raw: string) {
  if (a.provider === "practice") { if (raw.replace(/[^\d]/g, "").length < 7) throw new UserError("Enter a valid mobile money number, such as 0712 345 678."); return raw.replace(/[^\d+]/g, ""); }
  const p = intlPhone(raw, "260"); if (!p || !/^260\d{9}$/.test(p) || !zambiaNetwork(p)) throw new UserError("Enter an MTN, Airtel or Zamtel number, such as 097 123 4567.");
  return p;
}

/* -------------------------------------------------------------- talking to the services */

const BASE = ["https://sandbox.usebila.com/api/v1", "https://api.usebila.com/api/v1"];
// MOMO_TEST_URL is only for the automatic tests, which answer in place of the real services.
const base = (a: Account) => process.env.MOMO_TEST_URL || (relay() ? `${relay()}/${a.live ? "live" : "sandbox"}/api/v1` : BASE[a.live ? 1 : 0]);

/* Bila takes calls only from addresses on the account's IP allowlist, and Vercel has no fixed address. So the calls can go through the payment
   relay (scripts/bila-relay.mjs), a small server with a fixed address: BILA_RELAY_URL is its https address, BILA_RELAY_KEY the secret it asks for. */
const relay = () => process.env.BILA_RELAY_URL?.trim().replace(/\/+$/, "") || null;
const bilaHeaders = (a: Account) => ({ "x-api-key": a.settings.apiKey, "Content-Type": "application/json", Accept: "application/json", ...(relay() && process.env.BILA_RELAY_KEY ? { "x-relay-key": process.env.BILA_RELAY_KEY.trim() } : {}) });
/** What Bila says when it refuses, in words the owner or school can act on. */
function bilaRefused(a: Account, r: { status: number; body: any }) {
  const said = String(r.body?.message ?? "").slice(0, 200);
  if (r.body?.relay) return new UserError(r.status === 401 ? "The payment relay turned the call away. Check that BILA_RELAY_KEY is the same on Vercel and on the relay server." : `The payment relay could not reach Bila: ${said || `error ${r.status}`}`);
  if (r.status === 401) return new UserError(`Bila did not accept this API key. Make sure it is your ${a.live ? "live (sk_live_)" : "test (sk_test_)"} key, copied whole.`);
  if (r.status === 403 && /cannot be processed/i.test(said)) return new UserError("Bila turned the call away because it didn't come from an address on your IP allowlist. Add the payment relay's address to the allowlist in your Bila dashboard.");
  if (r.status === 403 && /kyc/i.test(said)) return new UserError("Bila says the account must be verified first. Finish the verification in your Bila dashboard.");
  if (r.status === 403 && /not set up to work with other merchants/i.test(said)) return new UserError("Bila Platforms isn't switched on for this Bila account yet. In your Bila dashboard, open Bila Platforms and apply, or ask Bila's support.");
  if (r.status === 403 && /merchant is not ready/i.test(said)) return new UserError("Bila isn't taking payments for this school right now. Pay the school another way, or try again later.");
  if (r.status === 403 && /limit for its first 30 days/i.test(said)) return new UserError("This school has reached Bila's limit for new schools, so Bila can't take more payments for it yet. Pay the school another way for now.");
  return refused(said || `error ${r.status}`);
}
/** True when Bila's webhook signature fits the body: HMAC-SHA256 of "<timestamp>.<raw body>" with the signing secret, at most five minutes old. */
export function bilaSigned(secret: string, raw: string, h: { signature: string | null; timestamp: string | null }, now = Date.now()) {
  const ts = Number(h.timestamp); if (!h.signature || !Number.isInteger(ts) || Math.abs(now / 1000 - ts) > 300) return false;
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}`), got = Buffer.from(h.signature.trim());
  return want.length === got.length && timingSafeEqual(want, got);
}

async function call(url: string, init: RequestInit, ms = 25_000) {
  let res: Response;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms), cache: "no-store" }); } catch { throw new UserError("Couldn't reach the mobile money service. Check the internet connection and try again."); }
  const text = await res.text(); let body: any = null; try { body = text ? JSON.parse(text) : null; } catch { body = { message: text.slice(0, 200) }; }
  return { status: res.status, body };
}
const refused = (why: unknown) => new UserError(`Bila: ${String(why || "the request was refused").slice(0, 200)}`);
/** One call to Bila about schools (lib/merchants.ts). Returns the code and the answer; the caller says what a refusal means with `no`. */
export async function askBila(a: Account, method: "GET" | "POST", path: string, body?: object, ms?: number) {
  const r = await call(`${base(a)}/bila${path}`, { method, headers: bilaHeaders(a), ...(body && { body: JSON.stringify(body) }) }, ms);
  return { status: r.status, said: String(r.body?.message ?? "").slice(0, 200), data: r.body?.data, ok: r.status < 300 && r.body?.status === true, no: () => bilaRefused(a, r) };
}

/** Checks that the keys work. */
export async function testAccount(a: Account) {
  if (a.provider === "bila") {
    const r = await call(`${base(a)}/bila/accounts?perPage=100`, { headers: bilaHeaders(a) }); if (r.status >= 300) throw bilaRefused(a, r);
    const w = (Array.isArray(r.body?.data?.data) ? r.body.data.data : []).find((x: any) => x?.id === a.settings.walletId);
    if (!w) throw new UserError("Bila accepted the key, but this wallet ID is not one of the account's wallets. Copy it again from your Bila dashboard.");
    if (w.status && w.status !== "active") throw new UserError(`Bila says this wallet is ${w.status}. Choose an active wallet.`);
    if (w.currency && String(w.currency).toUpperCase() !== "ZMW") throw new UserError(`This wallet takes ${w.currency}. Choose a Kwacha (ZMW) wallet.`);
    return;
  }
}
/** Which network a Zambian number belongs to, for Bila: 096/076 MTN, 097/077 Airtel, 095/075 Zamtel. It lives in lib/wallet.ts. */
export { zambiaNetwork };

/** The reference a new request gets. It is saved before the request is sent, so a payment can still be found when no answer came back. */
export const newReference = (a: Account) => (a.provider === "practice" ? `PRACTICE-${randomBytes(4).toString("hex").toUpperCase()}` : randomUUID());
/** Sends the request to the phone. Returns the service's id for it. `merchant` is the school the money is for; without it, the money is the platform owner's. */
export async function startRequest(a: Account, v: { phone: string; amount: number; currency: string; about: string; merchant?: string | null; reference?: string }): Promise<string> {
  const id = v.reference ?? newReference(a); if (a.provider === "practice") return id;
  const operator = zambiaNetwork(v.phone); if (!operator) throw new UserError("Enter an MTN, Airtel or Zamtel number, such as 097 123 4567.");
  if (v.amount < 1) throw new UserError("Bila takes payments of at least K1.");
  const url = `${base(a)}/bila/collections/mobile-money`; const init = { method: "POST", headers: { ...bilaHeaders(a), ...(v.merchant && { "Bila-Merchant": v.merchant }) }, body: JSON.stringify({ amount: Math.round(v.amount * 100) / 100, reference: id, phone: `0${v.phone.slice(3)}`, operator, country: "zm", walletId: a.settings.walletId, bearer: "customer", narration: v.about.slice(0, 100) }) };
  // No answer, or Bila had a fault: the same request is sent once more. With the same reference Bila gives the first payment back, so nobody is asked twice.
  let r = await call(url, init).catch(() => null); if (!r || r.status >= 500) r = await call(url, init);
  if (r.status >= 300 || r.body?.status !== true) throw bilaRefused(a, r);
  if (r.body?.data?.status === "failed") throw refused(r.body?.data?.message ?? "the payment was turned down");
  return id; // Bila is asked about it by this reference
}

// amount, currency: what the service says was paid, when it says. merchant: whose balance Bila put the money in (null = the platform owner's). taken: the commission Bila kept for the platform.
type Result = { status: "waiting" | "paid" | "failed"; receipt?: string | null; message?: string | null; fee?: number; amount?: number; currency?: string; merchant?: string | null; taken?: number };
/** Asks the service how the request went. */
export async function checkRequest(a: Account, outsideId: string, want?: { amount: number; currency: string }): Promise<Result> {
  const r = await call(`${base(a)}/bila/collections/status/${encodeURIComponent(outsideId)}`, { headers: bilaHeaders(a) }); const d = r.body?.data;
  if (r.status >= 300 || r.body?.status !== true || !d) return { status: "waiting" }; // not there yet, or Bila is busy: asked again later
  if (d.status === "successful") {
    const said = { amount: Number(d.amount), currency: String(d.currency ?? "ZMW").toUpperCase() };
    if (want && (said.currency !== want.currency || !(said.amount + 0.005 >= want.amount))) return { status: "failed", ...said, message: `Bila says ${said.currency} ${d.amount} was paid, not ${want.currency} ${want.amount}. Look at your Bila dashboard.` };
    const part = Array.isArray(d.splits) ? d.splits[0] : null; // a platform's payment is for one school
    const fee = part ? Number(part.fee) - Number(part.feeFromMerchant ?? 0) : d.feeBearer === "customer" ? Number(d.fee) : 0;
    return { status: "paid", ...said, receipt: d.id ?? null, ...(Number.isFinite(fee) && fee > 0 ? { fee } : {}), merchant: part?.merchant ?? null, taken: Number(part?.commission) || 0 };
  }
  if (d.status === "failed") return { status: "failed", message: d.message ?? d.reasonForFailure ?? null };
  return { status: "waiting" }; // pending, otp-required, pay-offline: the payer still has to finish it
}

/* ------------------------------------------------------------------- cards (Stripe) */

/* Card payers type their card on Stripe's own page, so card numbers never reach this system.
   Rent goes to the platform owner's Stripe (STRIPE_SECRET_KEY); schools have no card setup of their own. */
const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);
export const wholeOnly = (currency: string) => ZERO_DECIMAL.has(currency.toUpperCase());
export const ownerCardKey = () => process.env.STRIPE_SECRET_KEY || null;
export const isTestKey = (key: string | null | undefined) => !!key && /^(sk|rk)_test_/.test(key);
/** The key schools can pay rent with now, or null. A test key doesn't count online: its test cards would give free time. */
export const rentCardKey = () => { const k = ownerCardKey(); return k && (!isTestKey(k) || pretendAllowed()) ? k : null; };
export async function cardKeyFor(db: DB, kind: string, schoolId: string) { return toOwner(kind) ? ownerCardKey() : (await momoAccount(db, schoolId))?.cardKey ?? null; }
function stripeFor(key: string) {
  const fake = process.env.MOMO_TEST_URL ? new URL(process.env.MOMO_TEST_URL) : null; // automatic tests only
  return new Stripe(key, { maxNetworkRetries: 1, timeout: 25_000, ...(fake && { host: fake.hostname, port: fake.port, protocol: "http" as const }) });
}
const stripeSays = (e: unknown) => String((e as { message?: string })?.message ?? "the payment could not be started").slice(0, 200);
/** Opens a Stripe payment page. Returns its id and the address to send the payer to. */
export async function startCard(key: string, v: { amount: number; currency: string; name: string; ref: string; back: string }) {
  const cur = v.currency.toUpperCase(); const unit = Math.round(wholeOnly(cur) ? v.amount : v.amount * 100);
  try {
    const page = await stripeFor(key).checkout.sessions.create({
      mode: "payment", client_reference_id: v.ref, metadata: { momo: v.ref }, expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      line_items: [{ quantity: 1, price_data: { currency: cur.toLowerCase(), unit_amount: unit, product_data: { name: v.name.slice(0, 200) } } }],
      success_url: v.back, cancel_url: v.back,
    });
    if (!page.url) throw new Error("Stripe did not return a payment page.");
    return { id: page.id, url: page.url };
  } catch (e) { throw new UserError(`Stripe: ${stripeSays(e)}`); }
}
/** Closes a payment page that was opened earlier, so the same thing can't be paid twice. Returns the payment's final state. */
export async function closeCard(db: DB, m: MomoRow): Promise<MomoRow> {
  const key = await cardKeyFor(db, m.kind, m.schoolId); const seen = await refresh(db, m, true); if (seen.status !== "waiting") return seen;
  // Stripe refuses to close a page that is being paid; then the payment is looked at again.
  if (key && m.outsideId) try { await stripeFor(key).checkout.sessions.expire(m.outsideId); } catch { return refresh(db, m, true); }
  return settle(db, m.id, { paid: false, message: "Replaced by a newer card payment." });
}
/** Asks Stripe how the payment page went. */
export async function checkCard(key: string, id: string): Promise<Result> {
  const page = await stripeFor(key).checkout.sessions.retrieve(id);
  if (page.payment_status === "paid") return { status: "paid", receipt: (typeof page.payment_intent === "string" ? page.payment_intent : page.payment_intent?.id) ?? page.id };
  if (page.status === "expired") return { status: "failed", message: "The card payment was not finished." };
  return { status: "waiting" };
}

/* -------------------------------------------------------------- recording the result */

export const newToken = () => randomBytes(24).toString("base64url");
/** Said on a school's payment that Bila put in the platform owner's wallet instead of the school's balance. */
export const ASTRAY = "Bila put this money in the platform's wallet, not in the school's balance. The platform still has to pay it on to the school.";
type Outcome = { paid: boolean; receipt?: string | null; message?: string | null; by?: { id: string; name: string }; how?: string; fee?: number; merchant?: string | null; taken?: number };

/** Records the outcome once. A paid fee becomes a receipt; paid rent extends the school's time. */
export async function settle(db: DB, id: string, outcome: Outcome) {
  const r = await settleOnce(db, id, outcome);
  if (r && fresh.has(r)) await tell(db, r, outcome).catch((e) => console.error("notify", e));
  if (r?.kind === "fee" && r.status === "paid" && r.paymentId) { const { smsReceipt } = await import("./sms"); await smsReceipt(db, r.paymentId).catch((e) => console.error("receipt sms", e)); }
  return r;
}
/** Why a payment failed, in words the payer can act on. Bila gives no reason, so the usual ones are named instead of guessing at one. */
export function whyFailed(said?: string | null) {
  const x = said?.trim() ?? "";
  if (/insufficient|not enough|low balance|balance (is )?(too )?low/i.test(x)) return "There is not enough money on this number for the price and the fee. Add money, then try again.";
  if (/(wrong|invalid|incorrect) pin/i.test(x)) return "The PIN was wrong. Try again.";
  if (/time[d ]?-?\s?out|expired/i.test(x)) return "No PIN was entered in time. Try again.";
  return x || "The payment service gave no reason. Check that the number has enough money for the price and the fee, and that the PIN is right, then try again.";
}
/** Rows settled just now, so each payment is announced once even if two checks finish together. */
const fresh = new WeakSet<object>();
/** Announces a settled payment: money in rings the school's accountants or the owner, an answer rings the parent who reported it. */
async function tell(db: DB, m: typeof s.momoPayments.$inferSelect, outcome: { paid: boolean; message?: string | null; by?: { id: string; name: string } }) {
  const money = `${m.currency} ${m.amount}`; const invoice = `/app/invoices/${m.invoiceId}`;
  if (m.kind === "fee" && m.provider === "manual") return notify(db, { schoolId: m.schoolId, kind: outcome.paid ? "payYes" : "payNo", title: [money, outcome.paid ? null : outcome.message].filter(Boolean).join(": "), from: outcome.by?.name ?? "" }, [{ userId: m.userId, href: invoice }]);
  if (!outcome.paid) return;
  if (m.kind === "fee" && m.message?.startsWith(ASTRAY)) await notifyOwners(db, { schoolId: m.schoolId, kind: "pay", title: `${money}: ${ASTRAY}`, from: "" }, "/platform/settings#school-names");
  if (m.kind === "fee") return notifyRoles(db, { schoolId: m.schoolId, kind: "paid", title: m.message ? `${money}: ${m.message}` : money, from: m.userName ?? "" }, ["admin", "accountant"], invoice); // the message says when more was paid than owed
  const [school] = await db.select({ name: s.schools.name }).from(s.schools).where(eq(s.schools.id, m.schoolId));
  const title = m.kind === "purchase" && m.item ? `${designName(m.item)}, ${money}` : money;
  if (m.kind === "purchase" && m.item) await notifyRoles(db, { schoolId: m.schoolId, kind: "payYes", title, from: "" }, ["admin"], purchasePage(m.item));
  if (m.kind === "statement" && m.statementId) { await notifyRoles(db, { schoolId: m.schoolId, kind: "payYes", title, from: "" }, ["admin"], `/app/statements/${m.statementId}`); return notifyOwners(db, { schoolId: m.schoolId, kind: "paid", title, from: school?.name ?? "" }, `/platform/statements/${m.statementId}`); }
  return notifyOwners(db, { schoolId: m.schoolId, kind: "paid", title, from: school?.name ?? "" }, "/platform/payments");
}
async function settleOnce(db: DB, id: string, outcome: Outcome) {
  return db.transaction(async (tx) => {
    const t = tx as unknown as DB;
    const [m] = await t.select().from(s.momoPayments).where(eq(s.momoPayments.id, id)).for("update");
    if (!m || m.status !== "waiting") return m;
    const astray = outcome.paid && !!m.merchant && outcome.merchant !== undefined && outcome.merchant !== m.merchant;
    const done = { doneAt: new Date(), receipt: outcome.receipt ?? m.receipt, ...(outcome.fee !== undefined && { fee: outcome.fee }), ...(outcome.taken !== undefined && { taken: outcome.taken }), ...(astray && { merchant: null }) };
    const log = (action: string, detail: string) => t.insert(s.auditLog).values({ schoolId: m.schoolId, userId: outcome.by?.id ?? m.userId, userName: outcome.by?.name ?? "Mobile money", action, detail: detail.slice(0, 500) });
    if (!outcome.paid) {
      const [r] = await t.update(s.momoPayments).set({ ...done, status: "failed", message: outcome.message?.slice(0, 300) ?? null }).where(eq(s.momoPayments.id, id)).returning(); fresh.add(r); return r;
    }
    const [school] = await t.select().from(s.schools).where(eq(s.schools.id, m.schoolId)).for("update");
    const reference = done.receipt ?? m.outsideId; const how = outcome.how ?? (m.provider === "stripe" ? "card" : "mobile"); const card = how === "card"; const via = card ? "Card" : "Mobile money";
    if (m.kind === "fee") {
      const [inv] = await t.select().from(s.invoices).where(and(eq(s.invoices.id, m.invoiceId!), eq(s.invoices.schoolId, m.schoolId))).for("update");
      // The money really reached the school, so it is always recorded. What was more than the invoice still owed is marked, so the school can refund it or keep it as credit.
      const owed = inv.cancelled ? 0 : Math.max(0, toCents(inv.total) - toCents(inv.paid)); const excess = fromCents(Math.max(0, toCents(m.amount) - owed));
      const [p] = await t.insert(s.payments).values({ schoolId: m.schoolId, invoiceId: inv.id, studentId: inv.studentId, number: await nextNumber(t, m.schoolId, "receipt", "RCT-"), amount: m.amount, method: how, reference, paidOn: today(school.timezone), receivedBy: outcome.by?.name ?? via, excess }).returning();
      await t.update(s.invoices).set({ paid: sql`${s.invoices.paid} + ${m.amount}` }).where(eq(s.invoices.id, inv.id));
      await tellFamily(t, { schoolId: m.schoolId, kind: "paid", from: school.name, skip: m.userId ?? undefined }, [{ studentId: inv.studentId, title: `${fmtMoney(m.amount, m.currency)}, ${p.number}`, href: `/app/receipts/${p.id}` }]);
      await log("Received a payment", `${p.number}, ${m.currency} ${m.amount} by ${card ? "card" : "mobile money"}`);
      const extra = excess > 0 ? `${fmtMoney(excess, m.currency)} more than ${inv.number} still owed${inv.cancelled ? " (the invoice was cancelled)" : ""}. Refund it or keep it as credit.` : null;
      if (extra) await log("Received more than was owed", `${p.number}: ${extra}`);
      if (astray) await log("Fees went to the platform's wallet", `${p.number}: ${ASTRAY}`);
      const say = [astray && ASTRAY, extra].filter(Boolean).join(" ");
      await chargeCommission(t, p, { momo: { ...m, fee: done.fee ?? m.fee, taken: done.taken ?? m.taken } }); // what the school owes the platform for it, in the same transaction as the receipt
      const [r] = await t.update(s.momoPayments).set({ ...done, status: "paid", paymentId: p.id, ...(say && { message: say.slice(0, 300) }) }).where(eq(s.momoPayments.id, id)).returning(); fresh.add(r); return r;
    }
    if (m.kind === "purchase") { // the design, the stamp's three months or the SMS are the school's from now on
      const [bp] = await t.insert(s.designPurchases).values({ schoolId: m.schoolId, item: m.item!, amount: m.amount, currency: m.currency, method: how, reference, status: "approved", decidedAt: new Date(), userName: m.userName, note: card ? "Paid by card" : "Paid by mobile money" }).returning();
      await log(card ? "Paid by card" : "Paid by mobile money", `${designName(m.item!)}, ${m.currency} ${m.amount}`);
      const [r] = await t.update(s.momoPayments).set({ ...done, status: "paid", purchaseId: bp.id }).where(eq(s.momoPayments.id, id)).returning(); fresh.add(r); return r;
    }
    if (m.kind === "statement") { // the platform's monthly commission statement
      const { st, p } = await recordOnline(t, m, { method: how, reference, by: outcome.by });
      await log(card ? "Paid a statement by card" : "Paid a statement by mobile money", `${st.number}, ${m.currency} ${m.amount}${p ? "" : " (it was already recorded)"}`);
      const [r] = await t.update(s.momoPayments).set({ ...done, status: "paid" }).where(eq(s.momoPayments.id, id)).returning(); fresh.add(r); return r;
    }
    const [plan] = m.planId ? await t.select().from(s.plans).where(eq(s.plans.id, m.planId)) : [];
    const period = await periodFor(t, school, m.planId, m.cycle as Cycle);
    const [rp] = await t.insert(s.rentPayments).values({ schoolId: m.schoolId, planId: m.planId, planName: plan?.name ?? "Plan", cycle: m.cycle!, amount: m.amount, currency: m.currency, method: how, reference, status: "approved", decidedAt: new Date(), periodStart: period.start, periodEnd: period.end, note: [card ? "Paid by card" : "Paid by mobile money", period.note].filter(Boolean).join(". ") }).returning();
    await t.update(s.schools).set({ planId: m.planId ?? school.planId, paidUntil: period.end }).where(eq(s.schools.id, school.id));
    await log(card ? "Paid the subscription by card" : "Paid the subscription by mobile money", `${rp.planName}, ${m.currency} ${m.amount}`);
    const [r] = await t.update(s.momoPayments).set({ ...done, status: "paid", rentPaymentId: rp.id }).where(eq(s.momoPayments.id, id)).returning(); fresh.add(r); return r;
  });
}

const lastCheck = new Map<string, number>();
const GIVE_UP = 60 * 60_000;
/** Asks the service about a request that is still waiting, and records the answer. `now` skips the pause between checks. */
export async function refresh(db: DB, m: MomoRow, now = false): Promise<MomoRow> {
  if (m.status !== "waiting" || m.provider === "manual") return m;
  const old = Date.now() - m.createdAt.getTime() > GIVE_UP;
  if (m.provider === "practice") return old ? settle(db, m.id, { paid: false, message: "Nobody answered on the phone." }) : m;
  if (!now && (lastCheck.get(m.id) ?? 0) > Date.now() - 3000) return m; lastCheck.set(m.id, Date.now());
  if (m.provider === "stripe") {
    const key = await cardKeyFor(db, m.kind, m.schoolId);
    if (!key || !m.outsideId) return old ? settle(db, m.id, { paid: false, message: "The card settings were changed before this payment finished, so it can't be checked. Look at your Stripe dashboard." }) : m;
    let r: Result; try { r = await checkCard(key, m.outsideId); } catch { return m; }
    return r.status === "waiting" ? m : settle(db, m.id, { paid: r.status === "paid", receipt: r.receipt, message: r.message });
  }
  const a = await accountOf(db, m);
  if (!a || !m.outsideId) return settle(db, m.id, { paid: false, message: "The mobile money settings were changed before this payment finished, so it can't be checked. Look at your mobile money statement." });
  let r: Result; try { r = await checkRequest(a, m.outsideId, m); } catch { return m; } // try again later
  if (r.status === "paid") return settle(db, m.id, { paid: true, receipt: r.receipt, fee: r.fee, merchant: r.merchant, taken: r.taken });
  if (r.status === "failed") return settle(db, m.id, { paid: false, message: whyFailed(r.message) });
  return old ? settle(db, m.id, { paid: false, message: "Nobody answered on the phone." }) : m;
}
/** Now and then a network says late that a payment it turned down did go through. Bila is asked again, and only its own "paid" counts: then it is recorded like any other. */
export async function paidAfterAll(db: DB, m: MomoRow): Promise<MomoRow> {
  if (m.status !== "failed" || m.provider !== "bila" || !m.outsideId) return m;
  const a = await accountOf(db, m); if (!a) return m; const r = await checkRequest(a, m.outsideId, m); if (r.status !== "paid") return m;
  const [back] = await db.update(s.momoPayments).set({ status: "waiting", message: null, doneAt: null }).where(and(eq(s.momoPayments.id, m.id), eq(s.momoPayments.status, "failed"))).returning();
  return back ? settle(db, m.id, { paid: true, receipt: r.receipt, fee: r.fee, merchant: r.merchant, taken: r.taken }) : m;
}

/* ------------------------------------------------- one invoice, one payment at a time */

const waitingOn = (invoiceId: string) => and(eq(s.momoPayments.invoiceId, invoiceId), eq(s.momoPayments.status, "waiting"), ne(s.momoPayments.provider, "manual"));
/** Online payments for this invoice that are still waiting, after asking each service again. An open card page is closed first.
    Codes a parent reported (manual) aren't counted: the accountant checks those against the balance. */
export async function waitingFees(db: DB, invoiceId: string) {
  const still: MomoRow[] = [];
  for (const row of await db.select().from(s.momoPayments).where(waitingOn(invoiceId))) {
    let x = await refresh(db, row, true).catch(() => row);
    if (x.status === "waiting" && x.provider === "stripe") x = await closeCard(db, x).catch(() => x);
    if (x.status === "waiting") still.push(x);
  }
  return still;
}
/** What is still owed on an invoice once the online payments waiting for it are counted, in cents. Run it inside a transaction that holds the invoice. */
export async function freeToPay(db: DB, inv: { id: string; total: number; paid: number }) {
  const [{ held }] = await db.select({ held: sql<number>`coalesce(sum(${s.momoPayments.amount}), 0)::float8` }).from(s.momoPayments).where(waitingOn(inv.id));
  const owed = Math.max(0, toCents(inv.total) - toCents(inv.paid)); return { owed, held: toCents(held), free: Math.max(0, owed - toCents(held)) };
}
/** Keeps a new online payment for an invoice, but only if it fits in what is still owed after the payments already waiting.
    The invoice row is locked while this is checked, so two payments started at the same moment can't both take the same balance. */
export async function reserveFee(db: DB, v: typeof s.momoPayments.$inferInsert & { invoiceId: string }) {
  return db.transaction(async (tx) => {
    const t = tx as unknown as DB;
    const [inv] = await t.select().from(s.invoices).where(and(eq(s.invoices.id, v.invoiceId), eq(s.invoices.schoolId, v.schoolId))).for("update");
    if (!inv || inv.cancelled) throw new UserError("This invoice was cancelled or no longer exists.");
    const { owed, held, free } = await freeToPay(t, inv); const money = (c: number) => fmtMoney(fromCents(c), v.currency);
    if (toCents(v.amount) > free) throw new UserError(!owed ? "This invoice is already paid." : !held ? `Only ${money(owed)} is left to pay on this invoice.`
      : free ? `A payment of ${money(held)} for this invoice is still waiting for an answer, so at most ${money(free)} can be paid now.` : "A payment for the rest of this invoice is still waiting for an answer. Answer it on the phone, or wait a few minutes and try again.");
    const [m] = await t.insert(s.momoPayments).values(v).returning(); return m;
  });
}
