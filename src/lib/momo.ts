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
   Schools use it for school fees (their own account) and the platform owner for rent (the account with no school). */

export type Account = typeof s.momoAccounts.$inferSelect;
export type MomoRow = typeof s.momoPayments.$inferSelect;
export type Provider = "practice" | "lenco" | "bila" | "mpesa" | "mtn" | "airtel";
type Setting = { key: string; label: string; hint?: string; secret?: boolean; optional?: boolean };

export const PROVIDERS: Record<Provider, { label: string; note: string; settings: Setting[] }> = {
  practice: { label: "Practice (no real money)", note: "Try it out safely. No money moves: the payer's answer is given on the screen instead of on a phone.", settings: [] },
  lenco: {
    label: "Lenco: MTN, Airtel and Zamtel (Zambia)", note: "The easiest way in Zambia. Open a Lenco business account, then create an API token in the Lenco Pay part of your Lenco dashboard. Lenco's fee is added on top for the payer, so the school receives the whole amount. Kwacha only.",
    settings: [{ key: "apiToken", label: "API token", secret: true }],
  },
  bila: {
    label: "Bila: MTN, Airtel and Zamtel (Zambia)", note: "Open a Bila merchant account and get it verified. In the Bila dashboard, make a secret API key and copy your wallet ID. Then add the webhook address shown here and copy its signing secret, and add the payment relay's address to the IP allowlist: Bila takes calls only from addresses on that list. Bila's fee is added on top for the payer, so you receive the whole amount. Kwacha only.",
    settings: [
      { key: "apiKey", label: "Secret API key", secret: true, hint: "Starts with sk_test_ for testing, or sk_live_ for real payments" },
      { key: "walletId", label: "Wallet ID", hint: "The Bila account the money goes into. It is listed in your Bila dashboard." },
      { key: "webhookSecret", label: "Webhook signing secret", secret: true, optional: true, hint: "Shown once when you add the webhook address in Bila. With it, notices that weren't signed by Bila are turned away." },
    ],
  },
  mpesa: {
    label: "M-Pesa (Safaricom)", note: "Needs an M-Pesa paybill or till number and an app on Safaricom's Daraja website. Amounts are in KES.",
    settings: [
      { key: "consumerKey", label: "Consumer key" }, { key: "consumerSecret", label: "Consumer secret", secret: true },
      { key: "shortcode", label: "Business short code", hint: "Your paybill number, or the head office number of a till" },
      { key: "passkey", label: "Passkey", secret: true },
      { key: "till", label: "Till number", hint: "Only for Buy Goods. Leave empty for a paybill.", optional: true },
    ],
  },
  mtn: {
    label: "MTN Mobile Money", note: "Needs a Collections account from MTN's MoMo developer website.",
    settings: [
      { key: "subscriptionKey", label: "Collections subscription key", secret: true }, { key: "apiUser", label: "API user" }, { key: "apiKey", label: "API key", secret: true },
      { key: "environment", label: "Target environment", hint: "Given by MTN, such as mtnzambia or mtnuganda. For testing: sandbox" },
      { key: "currency", label: "Currency", hint: "Such as ZMW, UGX or GHS" },
      { key: "countryCode", label: "Country dialling code", hint: "Such as 260, 256 or 233" },
    ],
  },
  airtel: {
    label: "Airtel Money", note: "Needs a merchant app from Airtel's Africa developer website.",
    settings: [
      { key: "clientId", label: "Client ID" }, { key: "clientSecret", label: "Client secret", secret: true },
      { key: "country", label: "Country", hint: "Two letters, such as ZM, KE, TZ or UG" },
      { key: "currency", label: "Currency", hint: "Such as ZMW, KES, TZS or UGX" },
      { key: "countryCode", label: "Country dialling code", hint: "Such as 260, 254, 255 or 256" },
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
/** Reads a service's keys from the form. A secret left empty keeps the one saved before. */
function readKeys(f: FormData, provider: Provider, old: Account | null) {
  const settings: Record<string, string> = {};
  for (const x of PROVIDERS[provider].settings) {
    const v = textOf(f, `set_${x.key}`) || (x.secret && old?.provider === provider ? old.settings[x.key] ?? "" : "");
    if (!v && !x.optional) throw new UserError(`${x.label} is required.`);
    settings[x.key] = v;
  }
  if (provider === "mtn" || provider === "airtel") {
    settings.currency = settings.currency.toUpperCase(); settings.countryCode = settings.countryCode.replace(/\D/g, "");
    if (!/^[A-Z]{3}$/.test(settings.currency)) throw new UserError("Currency: use the three-letter code, such as ZMW.");
    if (!/^\d{1,4}$/.test(settings.countryCode)) throw new UserError("Country dialling code: digits only, such as 260.");
  }
  if (provider === "airtel") { settings.country = settings.country.toUpperCase(); if (!/^[A-Z]{2}$/.test(settings.country)) throw new UserError("Country: use the two-letter code, such as ZM."); }
  if (provider === "bila") bilaKeys(settings, f.get("live") === "on");
  return settings;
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

/** Saves the settings. */
export async function saveAccount(db: DB, schoolId: string | null, f: FormData) {
  const provider = textOf(f, "provider", 20); if (provider !== "off" && !isProvider(provider)) throw new UserError("Choose a mobile money service.");
  const old = await momoAccount(db, schoolId); const settings = isProvider(provider) ? readKeys(f, provider, old) : {};
  const v = { provider, live: f.get("live") === "on", settings, numbers: textOf(f, "numbers", 1000) || null, updatedAt: new Date() };
  if (old) await db.update(s.momoAccounts).set(v).where(eq(s.momoAccounts.id, old.id)); else await db.insert(s.momoAccounts).values({ schoolId, ...v });
  return (await momoAccount(db, schoolId))!;
}

/* The platform owner can use several services side by side: one account for each, all without a school.
   An account may hold only the number schools send money to, or also the keys for automatic requests. */
export const OWNER_SERVICES = ["lenco", "bila", "mtn", "airtel", "mpesa"] as const;
export type OwnerService = (typeof OWNER_SERVICES)[number];
/** Filled in for the owner to start with. These alone don't count as keys. */
export const STARTING: Record<OwnerService, Record<string, string>> = { lenco: {}, bila: {}, mtn: { environment: "mtnzambia", currency: "ZMW", countryCode: "260" }, airtel: { country: "ZM", currency: "ZMW", countryCode: "260" }, mpesa: {} };
/** What the owner pays for: rent and purchases go to the owner's accounts, school fees to the school's own. */
export const toOwner = (kind: string) => kind !== "fee";
/** Pretend payments are only for trying the system out on your own computer. Online they would give schools free time. */
export const pretendAllowed = () => !process.env.DATABASE_URL;
export const hasKeys = (a: Account | null): a is Account & { provider: Provider } => ready(a) && PROVIDERS[a.provider].settings.every((x) => x.optional || !!a.settings[x.key]);

export async function ownerAccounts(db: DB) {
  const rows = await db.select().from(s.momoAccounts).where(isNull(s.momoAccounts.schoolId)).orderBy(desc(s.momoAccounts.updatedAt));
  return [...OWNER_SERVICES, "practice" as const].flatMap((p) => rows.find((a) => a.provider === p) ?? []);
}
/** The owner's accounts that can send a payment request to a school's phone for this currency. */
export const rentAccounts = (all: Account[], currency: string) => all.filter((a) => hasKeys(a) && (a.provider === "practice" || !a.live ? pretendAllowed() : true) && [null, currency].includes(accountCurrency(a)));
/** The services a payer is shown. Bila and Lenco each reach MTN, Airtel and Zamtel, so with one of them there is nothing to choose: the payer only types a number. */
export const payThrough = (offered: Account[]) => { const one = ["practice", "bila", "lenco"].flatMap((p) => offered.find((a) => a.provider === p) ?? [])[0]; return one ? [one] : offered; };

/** Saves one of the owner's services: the number, and the keys if any were given. */
export async function saveOwnerAccount(db: DB, f: FormData) {
  const provider = textOf(f, "provider", 20) as OwnerService; if (!OWNER_SERVICES.includes(provider)) throw new UserError("Choose a mobile money service.");
  const old = (await ownerAccounts(db)).find((a) => a.provider === provider) ?? null; const clear = f.get("clear") === "on";
  const number = textOf(f, "number", 60); if (number && number.replace(/\D/g, "").length < 5) throw new UserError("Enter the whole mobile money number.");
  const started = !clear && PROVIDERS[provider].settings.some((x) => !(x.key in STARTING[provider]) && (textOf(f, `set_${x.key}`) || (x.secret && old?.settings[x.key])));
  const settings = started ? readKeys(f, provider, old) : {};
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
export function accountCurrency(a: Account) {
  if (a.provider === "mpesa") return "KES";
  if (a.provider === "lenco" || a.provider === "bila") return "ZMW";
  if ((a.provider === "mtn" || a.provider === "airtel") && !(a.provider === "mtn" && !a.live)) return a.settings.currency; // MTN's sandbox takes EUR only, so it isn't checked
  return null;
}

/** A phone number with its country code and no "+", such as 254712345678. */
export function intlPhone(raw: string, code: string) {
  let d = raw.replace(/[\s\-().]/g, "");
  if (d.startsWith("+")) d = d.slice(1); else if (d.startsWith("00")) d = d.slice(2); else if (d.startsWith("0")) d = code + d.slice(1); else if (!(d.startsWith(code) && d.length >= code.length + 8)) d = code + d;
  return /^\d{10,15}$/.test(d) ? d : null;
}
const dialCode = (a: Account) => (a.provider === "mpesa" ? "254" : a.provider === "lenco" || a.provider === "bila" ? "260" : a.settings.countryCode || "");
export function payerPhone(a: Account, raw: string) {
  const code = dialCode(a); const p = code ? intlPhone(raw, code) : (raw.replace(/[^\d]/g, "").length >= 7 ? raw.replace(/[^\d+]/g, "") : null);
  if (!p || (a.provider === "mpesa" && !/^254\d{9}$/.test(p)) || (code && !p.startsWith(code))) throw new UserError("Enter a valid mobile money number, such as 0712 345 678.");
  if ((a.provider === "lenco" || a.provider === "bila") && (!/^260\d{9}$/.test(p) || !zambiaNetwork(p))) throw new UserError("Enter an MTN, Airtel or Zamtel number, such as 097 123 4567.");
  return p;
}

/* -------------------------------------------------------------- talking to the services */

const BASE: Record<Exclude<Provider, "practice">, [string, string]> = {
  mpesa: ["https://sandbox.safaricom.co.ke", "https://api.safaricom.co.ke"],
  mtn: ["https://sandbox.momodeveloper.mtn.com", "https://proxy.momoapi.mtn.com"],
  airtel: ["https://openapiuat.airtel.africa", "https://openapi.airtel.africa"],
  lenco: ["https://sandbox.lenco.co/access/v2", "https://api.lenco.co/access/v2"],
  bila: ["https://sandbox.usebila.com/api/v1", "https://api.usebila.com/api/v1"],
};
// MOMO_TEST_URL is only for the automatic tests, which answer in place of the real services.
const base = (a: Account) => process.env.MOMO_TEST_URL || (a.provider === "bila" && relay() ? `${relay()}/${a.live ? "live" : "sandbox"}/api/v1` : BASE[a.provider as Exclude<Provider, "practice">][a.live ? 1 : 0]);
const NAME: Record<string, string> = { mpesa: "M-Pesa", mtn: "MTN Mobile Money", airtel: "Airtel Money", lenco: "Lenco", bila: "Bila" };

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
  return refused(a, said || `error ${r.status}`);
}
/** True when Bila's webhook signature fits the body: HMAC-SHA256 of "<timestamp>.<raw body>" with the signing secret, at most five minutes old. */
export function bilaSigned(secret: string, raw: string, h: { signature: string | null; timestamp: string | null }, now = Date.now()) {
  const ts = Number(h.timestamp); if (!h.signature || !Number.isInteger(ts) || Math.abs(now / 1000 - ts) > 300) return false;
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}`), got = Buffer.from(h.signature.trim());
  return want.length === got.length && timingSafeEqual(want, got);
}

async function call(url: string, init: RequestInit) {
  let res: Response;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(25_000), cache: "no-store" }); } catch { throw new UserError("Couldn't reach the mobile money service. Check the internet connection and try again."); }
  const text = await res.text(); let body: any = null; try { body = text ? JSON.parse(text) : null; } catch { body = { message: text.slice(0, 200) }; }
  return { status: res.status, body };
}
const b64 = (x: string) => Buffer.from(x).toString("base64");
const refused = (a: Account, why: unknown) => new UserError(`${NAME[a.provider]}: ${String(why || "the request was refused").slice(0, 200)}`);

const tokens = new Map<string, { token: string; until: number }>();
async function token(a: Account) {
  const key = `${a.id}:${a.updatedAt.getTime()}`; const hit = tokens.get(key); if (hit && hit.until > Date.now()) return hit.token;
  const x = a.settings; let r;
  if (a.provider === "lenco") return x.apiToken; // Lenco gives a lasting token instead of keys to swap
  if (a.provider === "bila") return x.apiKey; // so does Bila, sent in x-api-key
  if (a.provider === "mpesa") r = await call(`${base(a)}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${b64(`${x.consumerKey}:${x.consumerSecret}`)}` } });
  else if (a.provider === "mtn") r = await call(`${base(a)}/collection/token/`, { method: "POST", headers: { Authorization: `Basic ${b64(`${x.apiUser}:${x.apiKey}`)}`, "Ocp-Apim-Subscription-Key": x.subscriptionKey } });
  else r = await call(`${base(a)}/auth/oauth2/token`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "*/*" }, body: JSON.stringify({ client_id: x.clientId, client_secret: x.clientSecret, grant_type: "client_credentials" }) });
  const t = r.body?.access_token; if (r.status >= 300 || !t) throw new UserError(`${NAME[a.provider]} did not accept the keys. Check them in the mobile money settings.`);
  tokens.set(key, { token: t, until: Date.now() + Math.max(60, Number(r.body.expires_in) || 3000) * 1000 - 60_000 }); return t as string;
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
  if (a.provider === "lenco") { const r = await call(`${base(a)}/collections?page=1`, { headers: { Authorization: `Bearer ${a.settings.apiToken}` } }); if (r.status === 401 || r.status === 403) throw new UserError(`Lenco did not accept this token. Make sure it is a ${a.live ? "live" : "sandbox (test)"} token, or change Real payments.`); if (r.status >= 300) throw refused(a, r.body?.message); return; }
  if (a.provider !== "practice") await token(a);
}
/** Which network a Zambian number belongs to, for Lenco: 096/076 MTN, 097/077 Airtel, 095/075 Zamtel. It lives in lib/wallet.ts. */
export { zambiaNetwork };

const kenyaNow = () => new Date(Date.now() + 3 * 3_600_000).toISOString().replace(/\D/g, "").slice(0, 14);
const mpesaPassword = (a: Account, ts: string) => b64(`${a.settings.shortcode}${a.settings.passkey}${ts}`);

/** Sends the request to the phone. Returns the service's id for it. */
export async function startRequest(a: Account, v: { phone: string; amount: number; currency: string; reference: string; about: string; callback: string }): Promise<string> {
  const x = a.settings;
  if (a.provider === "practice") return `PRACTICE-${randomBytes(4).toString("hex").toUpperCase()}`;
  if (a.provider === "lenco") {
    const id = randomUUID(); const operator = zambiaNetwork(v.phone); if (!operator) throw new UserError("Enter an MTN, Airtel or Zamtel number, such as 097 123 4567.");
    const r = await call(`${base(a)}/collections/mobile-money`, { method: "POST", headers: { Authorization: `Bearer ${x.apiToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ amount: v.amount, reference: id, phone: `0${v.phone.slice(3)}`, operator, country: "zm", bearer: "customer" }) });
    if (r.status >= 300 || r.body?.status !== true || r.body?.data?.status === "failed") throw refused(a, r.body?.data?.reasonForFailure ?? r.body?.message);
    return id;
  }
  if (a.provider === "bila") {
    const id = randomUUID(); const operator = zambiaNetwork(v.phone); if (!operator) throw new UserError("Enter an MTN, Airtel or Zamtel number, such as 097 123 4567.");
    if (v.amount < 1) throw new UserError("Bila takes payments of at least K1.");
    const r = await call(`${base(a)}/bila/collections/mobile-money`, { method: "POST", headers: bilaHeaders(a), body: JSON.stringify({ amount: Math.round(v.amount * 100) / 100, reference: id, phone: `0${v.phone.slice(3)}`, operator, country: "zm", walletId: x.walletId, bearer: "customer", narration: v.about.slice(0, 100) }) });
    if (r.status >= 300 || r.body?.status !== true) throw bilaRefused(a, r);
    if (r.body?.data?.status === "failed") throw refused(a, r.body?.data?.message ?? "the payment was turned down");
    return id; // Bila is asked about it by this reference
  }
  const auth = `Bearer ${await token(a)}`;
  if (a.provider === "mpesa") {
    const ts = kenyaNow();
    const r = await call(`${base(a)}/mpesa/stkpush/v1/processrequest`, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify({
      BusinessShortCode: x.shortcode, Password: mpesaPassword(a, ts), Timestamp: ts, TransactionType: x.till ? "CustomerBuyGoodsOnline" : "CustomerPayBillOnline",
      Amount: Math.round(v.amount), PartyA: v.phone, PartyB: x.till || x.shortcode, PhoneNumber: v.phone, CallBackURL: v.callback, AccountReference: v.reference.slice(0, 12), TransactionDesc: v.about.slice(0, 13),
    }) });
    if (String(r.body?.ResponseCode) !== "0" || !r.body?.CheckoutRequestID) throw refused(a, r.body?.errorMessage ?? r.body?.ResponseDescription);
    return r.body.CheckoutRequestID;
  }
  if (a.provider === "mtn") {
    const id = randomUUID();
    const r = await call(`${base(a)}/collection/v1_0/requesttopay`, { method: "POST", headers: { Authorization: auth, "X-Reference-Id": id, "X-Target-Environment": x.environment, "Ocp-Apim-Subscription-Key": x.subscriptionKey, "Content-Type": "application/json", ...(v.callback.startsWith("https:") ? { "X-Callback-Url": v.callback } : {}) },
      body: JSON.stringify({ amount: String(v.amount), currency: a.live ? x.currency : x.currency || "EUR", externalId: v.reference, payer: { partyIdType: "MSISDN", partyId: v.phone }, payerMessage: v.about.slice(0, 160), payeeNote: v.about.slice(0, 160) }) });
    if (r.status !== 202) throw refused(a, r.body?.message ?? r.body?.code);
    return id;
  }
  const id = randomBytes(8).toString("hex").toUpperCase();
  const r = await call(`${base(a)}/merchant/v1/payments/`, { method: "POST", headers: { Authorization: auth, "X-Country": x.country, "X-Currency": x.currency, "Content-Type": "application/json", Accept: "*/*" },
    body: JSON.stringify({ reference: v.about.slice(0, 64), subscriber: { country: x.country, currency: x.currency, msisdn: v.phone.slice(x.countryCode.length) }, transaction: { amount: v.amount, country: x.country, currency: x.currency, id } }) });
  if (r.status >= 300 || r.body?.status?.success !== true) throw refused(a, r.body?.status?.message ?? r.body?.message);
  return id;
}

type Result = { status: "waiting" | "paid" | "failed"; receipt?: string | null; message?: string | null; fee?: number; amount?: number; currency?: string }; // amount, currency: what the service says was paid, when it says
/** Asks the service how the request went. */
export async function checkRequest(a: Account, outsideId: string, want?: { amount: number; currency: string }): Promise<Result> {
  if (a.provider === "bila") {
    const r = await call(`${base(a)}/bila/collections/status/${encodeURIComponent(outsideId)}`, { headers: bilaHeaders(a) }); const d = r.body?.data;
    if (r.status >= 300 || r.body?.status !== true || !d) return { status: "waiting" }; // not there yet, or Bila is busy: asked again later
    if (d.status === "successful") {
      const said = { amount: Number(d.amount), currency: String(d.currency ?? "ZMW").toUpperCase() };
      if (want && (said.currency !== want.currency || !(said.amount + 0.005 >= want.amount))) return { status: "failed", ...said, message: `Bila says ${said.currency} ${d.amount} was paid, not ${want.currency} ${want.amount}. Look at your Bila dashboard.` };
      const fee = Number(d.fee); return { status: "paid", ...said, receipt: d.id ?? null, ...(d.feeBearer === "customer" && Number.isFinite(fee) && fee > 0 ? { fee } : {}) };
    }
    if (d.status === "failed") return { status: "failed", message: d.message ?? d.reasonForFailure ?? null };
    return { status: "waiting" }; // pending, otp-required, pay-offline: the payer still has to finish it
  }
  const x = a.settings; const auth = `Bearer ${await token(a)}`;
  if (a.provider === "lenco") {
    const r = await call(`${base(a)}/collections/status/${encodeURIComponent(outsideId)}`, { headers: { Authorization: auth } }); const d = r.body?.data;
    if (r.status >= 300 || r.body?.status !== true || !d) return { status: "waiting" }; // not there yet, or Lenco is busy: asked again later
    if (d.status === "successful") {
      const said = { amount: Number(d.amount), currency: String(d.currency).toUpperCase() };
      if (want && (said.currency !== want.currency || said.amount + 0.005 < want.amount)) return { status: "failed", ...said, message: `Lenco says ${d.currency} ${d.amount} was paid, not ${want.currency} ${want.amount}. Look at your Lenco dashboard.` };
      const fee = Number(d.fee); return { status: "paid", ...said, receipt: d.mobileMoneyDetails?.operatorTransactionId ?? d.lencoReference ?? null, ...(d.bearer === "customer" && Number.isFinite(fee) && fee > 0 ? { fee } : {}) };
    }
    if (d.status === "failed") return { status: "failed", message: d.reasonForFailure ?? null };
    return { status: "waiting" };
  }
  if (a.provider === "mpesa") {
    const ts = kenyaNow();
    const r = await call(`${base(a)}/mpesa/stkpushquery/v1/query`, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify({ BusinessShortCode: x.shortcode, Password: mpesaPassword(a, ts), Timestamp: ts, CheckoutRequestID: outsideId }) });
    const code = r.body?.ResultCode; if (code === undefined || code === null) return { status: "waiting" }; // still being processed
    return String(code) === "0" ? { status: "paid" } : { status: "failed", message: r.body?.ResultDesc ?? null };
  }
  if (a.provider === "mtn") {
    const r = await call(`${base(a)}/collection/v1_0/requesttopay/${encodeURIComponent(outsideId)}`, { headers: { Authorization: auth, "X-Target-Environment": x.environment, "Ocp-Apim-Subscription-Key": x.subscriptionKey } });
    const st = String(r.body?.status ?? "").toUpperCase(); const why = r.body?.reason; const reason = typeof why === "string" ? why : why?.message ?? why?.code ?? null;
    if (st === "SUCCESSFUL") return { status: "paid", receipt: r.body.financialTransactionId ?? null };
    if (["FAILED", "REJECTED", "TIMEOUT"].includes(st)) return { status: "failed", message: reason ? String(reason).replace(/_/g, " ").toLowerCase() : null };
    return { status: "waiting" };
  }
  const r = await call(`${base(a)}/standard/v1/payments/${encodeURIComponent(outsideId)}`, { headers: { Authorization: auth, "X-Country": x.country, "X-Currency": x.currency, Accept: "*/*" } });
  const tr = r.body?.data?.transaction;
  if (tr?.status === "TS") return { status: "paid", receipt: tr.airtel_money_id ?? null };
  if (tr?.status === "TF") return { status: "failed", message: tr.message ?? null };
  return { status: "waiting" };
}

/** M-Pesa sends its receipt number only in its report. The report itself isn't trusted: the payment is still checked with M-Pesa. */
export function mpesaReceipt(body: any, outsideId: string | null) {
  const cb = body?.Body?.stkCallback; if (!cb || cb.CheckoutRequestID !== outsideId) return null;
  const item = (cb.CallbackMetadata?.Item ?? []).find((i: any) => i?.Name === "MpesaReceiptNumber");
  return typeof item?.Value === "string" && /^[A-Z0-9]{6,20}$/.test(item.Value) ? item.Value : null;
}

/* ------------------------------------------------------------------- cards (Stripe) */

/* Card payers type their card on Stripe's own page, so card numbers never reach this system.
   Rent goes to the platform owner's Stripe (STRIPE_SECRET_KEY); fees to each school's own key. */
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
/** Checks that a school's key works. */
export async function testCardKey(key: string) {
  try { await stripeFor(key).balance.retrieve(); } catch { throw new UserError("Stripe did not accept this key. Copy the secret key (it starts with sk_) from your Stripe dashboard."); }
}
/** Saves a school's Stripe key, or removes it when empty. */
export async function saveCardKey(db: DB, schoolId: string, key: string | null) {
  const old = await momoAccount(db, schoolId);
  if (old) await db.update(s.momoAccounts).set({ cardKey: key, updatedAt: new Date() }).where(eq(s.momoAccounts.id, old.id)); else await db.insert(s.momoAccounts).values({ schoolId, cardKey: key });
}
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

/* Flutterwave: the payer picks MTN, Airtel, Zamtel or a card on Flutterwave's own page, so nothing secret reaches this system.
   The money goes to the school's own Flutterwave account. Flutterwave's fee is added on top, so the school gets the whole amount. */
const flwBase = () => process.env.FLW_TEST_URL && pretendAllowed() ? process.env.FLW_TEST_URL : "https://api.flutterwave.com"; // FLW_TEST_URL: automatic tests only
export const isFlwTestKey = (key: string | null | undefined) => !!key && /^FLWSECK_TEST/i.test(key);
export const looksLikeFlwKey = (key: string) => /^FLWSECK(_TEST)?-[\w-]{16,}$/.test(key);
class FlwError extends UserError { constructor(message: string, readonly code: number) { super(message); } }
async function flw(key: string, path: string, body?: unknown) {
  const { status, body: b } = await call(`${flwBase()}${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (status >= 300 || b?.status !== "success") throw new FlwError(`Flutterwave: ${String(b?.message || "the request was refused").slice(0, 200)}`, status);
  return b;
}
/** What Flutterwave charges for receiving this amount. */
export async function flwFee(key: string, amount: number, currency: string) {
  const b = await flw(key, `/v3/transactions/fee?amount=${amount}&currency=${encodeURIComponent(currency)}`); const fee = Number(b.data?.fee);
  if (!Number.isFinite(fee) || fee < 0) throw new UserError("Flutterwave did not say what its fee is. Please try again.");
  return Math.round(fee * 100) / 100;
}
/** Checks that a school's key works, by asking for a fee. */
export async function testFlwKey(key: string, currency: string) {
  try { await flwFee(key, 100, currency); } catch (e) { throw new UserError(e instanceof FlwError && e.code === 401 ? "Flutterwave did not accept this key. Copy the secret key from Settings, then API keys, in your Flutterwave dashboard." : e instanceof UserError ? e.message : "Couldn't reach Flutterwave."); }
}
export async function saveFlwKey(db: DB, schoolId: string, key: string | null) {
  const old = await momoAccount(db, schoolId);
  if (old) await db.update(s.momoAccounts).set({ flwKey: key, updatedAt: new Date() }).where(eq(s.momoAccounts.id, old.id)); else await db.insert(s.momoAccounts).values({ schoolId, flwKey: key });
}
/** Opens Flutterwave's payment page for the amount plus the fee. Returns the address to send the payer to. */
export async function startFlw(key: string, v: { total: number; currency: string; ref: string; back: string; email: string; phone?: string | null; name: string; title: string }) {
  const b = await flw(key, "/v3/payments", {
    tx_ref: v.ref, amount: v.total, currency: v.currency, redirect_url: v.back, payment_options: v.currency === "ZMW" ? "mobilemoneyzambia, card" : "card, mobilemoney",
    customer: { email: v.email, name: v.name.slice(0, 100), ...(v.phone ? { phone_number: v.phone } : {}) }, customizations: { title: v.title.slice(0, 100) }, configuration: { session_duration: 30 }, meta: { momo: v.ref },
  });
  const link = b.data?.link; if (typeof link !== "string" || !/^https:\/\//.test(link) && !process.env.FLW_TEST_URL) throw new UserError("Flutterwave did not return a payment page."); return link as string;
}
/** Asks Flutterwave how the payment went. A payment that isn't there yet is still waiting. Only the full amount in the right currency counts. */
export async function checkFlw(key: string, m: Pick<MomoRow, "id" | "amount" | "fee" | "currency">): Promise<Result & { how?: string }> {
  let b; try { b = await flw(key, `/v3/transactions/verify_by_reference?tx_ref=${m.id}`); } catch (e) { if (e instanceof FlwError && e.code !== 401 && e.code < 500) return { status: "waiting" }; throw e; }
  const d = b.data ?? {}; const st = String(d.status ?? "").toLowerCase();
  if (st === "successful") {
    const said = { amount: Number(d.amount), currency: String(d.currency) }; // the amount with the fee, as the payer paid it
    if (d.currency !== m.currency || Number(d.amount) + 0.005 < m.amount + m.fee) return { status: "failed", ...said, message: `Flutterwave says ${d.currency} ${d.amount} was paid, not ${m.currency} ${m.amount + m.fee}. Look at your Flutterwave dashboard.` };
    return { status: "paid", ...said, receipt: String(d.flw_ref || d.id || m.id), how: /card/i.test(String(d.payment_type ?? "")) ? "card" : "mobile" };
  }
  if (st === "failed" || st === "cancelled") return { status: "failed", message: String(d.processor_response || "The payment did not go through.").slice(0, 200) };
  return { status: "waiting" };
}

/* -------------------------------------------------------------- recording the result */

export const newToken = () => randomBytes(24).toString("base64url");

/** Records the outcome once. A paid fee becomes a receipt; paid rent extends the school's time. */
export async function settle(db: DB, id: string, outcome: { paid: boolean; receipt?: string | null; message?: string | null; by?: { id: string; name: string }; how?: string; fee?: number }) {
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
  if (m.kind === "fee") return notifyRoles(db, { schoolId: m.schoolId, kind: "paid", title: m.message ? `${money}: ${m.message}` : money, from: m.userName ?? "" }, ["admin", "accountant"], invoice); // the message says when more was paid than owed
  const [school] = await db.select({ name: s.schools.name }).from(s.schools).where(eq(s.schools.id, m.schoolId));
  const title = m.kind === "purchase" && m.item ? `${designName(m.item)}, ${money}` : money;
  if (m.kind === "purchase" && m.item) await notifyRoles(db, { schoolId: m.schoolId, kind: "payYes", title, from: "" }, ["admin"], purchasePage(m.item));
  if (m.kind === "statement" && m.statementId) { await notifyRoles(db, { schoolId: m.schoolId, kind: "payYes", title, from: "" }, ["admin"], `/app/statements/${m.statementId}`); return notifyOwners(db, { schoolId: m.schoolId, kind: "paid", title, from: school?.name ?? "" }, `/platform/statements/${m.statementId}`); }
  return notifyOwners(db, { schoolId: m.schoolId, kind: "paid", title, from: school?.name ?? "" }, "/platform/payments");
}
async function settleOnce(db: DB, id: string, outcome: { paid: boolean; receipt?: string | null; message?: string | null; by?: { id: string; name: string }; how?: string; fee?: number }) {
  return db.transaction(async (tx) => {
    const t = tx as unknown as DB;
    const [m] = await t.select().from(s.momoPayments).where(eq(s.momoPayments.id, id)).for("update");
    if (!m || m.status !== "waiting") return m;
    const done = { doneAt: new Date(), receipt: outcome.receipt ?? m.receipt, ...(outcome.fee !== undefined && { fee: outcome.fee }) };
    const log = (action: string, detail: string) => t.insert(s.auditLog).values({ schoolId: m.schoolId, userId: outcome.by?.id ?? m.userId, userName: outcome.by?.name ?? "Mobile money", action, detail: detail.slice(0, 500) });
    if (!outcome.paid) {
      const [r] = await t.update(s.momoPayments).set({ ...done, status: "failed", message: outcome.message?.slice(0, 300) ?? null }).where(eq(s.momoPayments.id, id)).returning(); fresh.add(r); return r;
    }
    const [school] = await t.select().from(s.schools).where(eq(s.schools.id, m.schoolId)).for("update");
    const reference = done.receipt ?? m.outsideId; const how = outcome.how ?? (m.provider === "stripe" ? "card" : "mobile"); const card = how === "card"; const via = m.provider === "flutterwave" ? "Flutterwave" : card ? "Card" : "Mobile money";
    if (m.kind === "fee") {
      const [inv] = await t.select().from(s.invoices).where(and(eq(s.invoices.id, m.invoiceId!), eq(s.invoices.schoolId, m.schoolId))).for("update");
      // The money really reached the school, so it is always recorded. What was more than the invoice still owed is marked, so the school can refund it or keep it as credit.
      const owed = inv.cancelled ? 0 : Math.max(0, toCents(inv.total) - toCents(inv.paid)); const excess = fromCents(Math.max(0, toCents(m.amount) - owed));
      const [p] = await t.insert(s.payments).values({ schoolId: m.schoolId, invoiceId: inv.id, studentId: inv.studentId, number: await nextNumber(t, m.schoolId, "receipt", "RCT-"), amount: m.amount, method: how, reference, paidOn: today(school.timezone), receivedBy: outcome.by?.name ?? via, excess }).returning();
      await t.update(s.invoices).set({ paid: sql`${s.invoices.paid} + ${m.amount}` }).where(eq(s.invoices.id, inv.id));
      await tellFamily(t, { schoolId: m.schoolId, kind: "paid", from: school.name, skip: m.userId ?? undefined }, [{ studentId: inv.studentId, title: `${fmtMoney(m.amount, m.currency)}, ${p.number}`, href: `/app/receipts/${p.id}` }]);
      await log("Received a payment", `${p.number}, ${m.currency} ${m.amount} by ${card ? "card" : "mobile money"}${m.provider === "flutterwave" ? ` through Flutterwave (the payer also paid ${m.currency} ${m.fee} fee)` : ""}`);
      const extra = excess > 0 ? `${fmtMoney(excess, m.currency)} more than ${inv.number} still owed${inv.cancelled ? " (the invoice was cancelled)" : ""}. Refund it or keep it as credit.` : null;
      if (extra) await log("Received more than was owed", `${p.number}: ${extra}`);
      await chargeCommission(t, p, { momo: { ...m, fee: done.fee ?? m.fee } }); // what the school owes the platform for it, in the same transaction as the receipt
      const [r] = await t.update(s.momoPayments).set({ ...done, status: "paid", paymentId: p.id, ...(extra && { message: extra.slice(0, 300) }) }).where(eq(s.momoPayments.id, id)).returning(); fresh.add(r); return r;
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
  if (m.provider === "flutterwave") {
    const key = (await momoAccount(db, m.schoolId))?.flwKey;
    if (!key) return old ? settle(db, m.id, { paid: false, message: "The Flutterwave settings were changed before this payment finished, so it can't be checked. Look at your Flutterwave dashboard." }) : m;
    let r: Awaited<ReturnType<typeof checkFlw>>; try { r = await checkFlw(key, m); } catch { return m; }
    if (r.status === "waiting") return old ? settle(db, m.id, { paid: false, message: "The payment was not finished." }) : m;
    return settle(db, m.id, { paid: r.status === "paid", receipt: r.receipt, message: r.message, how: r.how });
  }
  const a = toOwner(m.kind) ? (await ownerAccounts(db)).find((x) => x.provider === m.provider && hasKeys(x)) ?? null : await momoAccount(db, m.schoolId);
  if (!a || a.provider !== m.provider || !m.outsideId) return settle(db, m.id, { paid: false, message: "The mobile money settings were changed before this payment finished, so it can't be checked. Look at your mobile money statement." });
  let r: Result; try { r = await checkRequest(a, m.outsideId, m); } catch { return m; } // try again later
  if (r.status === "paid") return settle(db, m.id, { paid: true, receipt: r.receipt, fee: r.fee });
  if (r.status === "failed") return settle(db, m.id, { paid: false, message: whyFailed(r.message) });
  return old ? settle(db, m.id, { paid: false, message: "Nobody answered on the phone." }) : m;
}

/* ------------------------------------------------- one invoice, one payment at a time */

const FLW_PAGE = 31 * 60_000; // Flutterwave's page closes after 30 minutes
const waitingOn = (invoiceId: string) => and(eq(s.momoPayments.invoiceId, invoiceId), eq(s.momoPayments.status, "waiting"), ne(s.momoPayments.provider, "manual"));
/** Online payments for this invoice that are still waiting, after asking each service again. An open card page is closed first,
    and a Flutterwave page that has closed by itself is let go. Codes a parent reported (manual) aren't counted: the accountant checks those against the balance. */
export async function waitingFees(db: DB, invoiceId: string) {
  const still: MomoRow[] = [];
  for (const row of await db.select().from(s.momoPayments).where(waitingOn(invoiceId))) {
    let x = await refresh(db, row, true).catch(() => row);
    if (x.status === "waiting" && x.provider === "stripe") x = await closeCard(db, x).catch(() => x);
    if (x.status === "waiting" && x.provider === "flutterwave" && Date.now() - x.createdAt.getTime() > FLW_PAGE) x = await settle(db, x.id, { paid: false, message: "The payment was not finished." }) ?? x;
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
