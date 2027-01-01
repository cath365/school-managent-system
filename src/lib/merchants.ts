import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError } from "@/lib/core";
import { notifyRoles, type AlertKind } from "@/lib/alerts";
import { agreementFor, percentAtOnce } from "@/lib/commission";
import { today } from "@/lib/format";
import { askBila, businessName, feesOpen, intlPhone, merchantOf, momoAccount, ownerBila, type Account, type Merchant } from "@/lib/momo";
import { zambiaNetwork } from "@/lib/wallet";

/* Bila Platforms: every school has its own balance at Bila, under the platform owner's one account and key. Bila calls such a school a merchant.
   1. The school's administrator gives its details here, and Bila makes the balance.
   2. Its owner finishes on Bila's own page: terms, identity, papers, and the account the school is paid into. None of that is seen or kept here.
   3. Bila checks the school. Only when Bila says "ready" can parents pay, and the money goes straight to the school's balance, less the platform's commission.
   4. Bila pays the school into its own mobile money or bank account. The school follows its money, and refunds parents, on Bila's money page.
   Bila's id and status for the school are kept with its business name (momo_accounts.settings). The pages' links work once, so they are never kept. */

export const PROVINCES = ["Central", "Copperbelt", "Eastern", "Luapula", "Lusaka", "Muchinga", "North-Western", "Northern", "Southern", "Western"];
/** What Bila can still be waiting for, in words. */
export const NEEDS: Record<string, string> = {
  terms: "Accept Bila's terms", id_check: "Photos of the owner's NRC or passport, and a selfie", questions: "A few questions about the school",
  papers: "A proof of address as a PDF, and the PACRA papers if the school is registered", payout_account: "The mobile money number or bank account the school is paid into",
  fix_payout_account: "The account the school is paid into did not work. Choose it again or use another one",
};
/** How far a school is with Bila, in words. "gone": Bila no longer knows it, so the school can start again. */
export const STAGES: Record<string, string> = {
  invited: "Not finished yet", setting_up: "Not finished yet", pending: "Bila is checking the school", needs_something: "Bila needs something more", ready: "Ready",
  rejected: "Bila can't accept the school", paused: "Stopped by Bila", declined: "Turned down by the school", gone: "Not set up",
};
/** The owner of the school still has something to do on Bila's page. */
export const unfinished = (m: Merchant) => ["invited", "setting_up", "needs_something"].includes(m.status);
const over = (m: Merchant) => ["declined", "gone"].includes(m.status);
/** The school's balance at Bila on the side in use now (test or real payments), or null when it has to be set up. */
export const currentMerchant = (school: Account | null, bila: Account | null) => { const m = merchantOf(school); return m && bila && m.live === bila.live && !over(m) ? m : null; };

const text = (f: FormData, k: string, label: string, min: number, max: number) => {
  const v = String(f.get(k) ?? "").trim().replace(/\s+/g, " "); if (v.length < min) throw new UserError(`${label} is required.`);
  if (v.length > max) throw new UserError(`${label}: use at most ${max} letters.`); return v;
};
/** The school's details for Bila, checked. Bila asks for the tax and PACRA numbers of a registered school only. */
function details(f: FormData, name: string) {
  const type = f.get("type") === "individual" ? "individual" : "business";
  const phone = intlPhone(String(f.get("ownerPhone") ?? "").trim(), "260"); if (!phone || !/^260\d{9}$/.test(phone) || !zambiaNetwork(phone)) throw new UserError("The owner's mobile number: enter an MTN, Airtel or Zamtel number, such as 097 123 4567.");
  const tpin = String(f.get("tpin") ?? "").replace(/\s/g, ""), companyNumber = String(f.get("companyNumber") ?? "").trim();
  if (type === "business" && !/^\d{10}$/.test(tpin)) throw new UserError("TPIN: enter the school's 10-digit tax number.");
  if (type === "business" && !/^[A-Za-z0-9/-]{3,30}$/.test(companyNumber)) throw new UserError("PACRA number: copy the registration number from the school's certificate.");
  const province = String(f.get("province") ?? ""); if (!PROVINCES.includes(province)) throw new UserError("Choose the province.");
  return {
    type, name: text(f, "legalName", type === "business" ? "Registered name" : "The owner's full name", 2, 120), tradingName: name, phone: `0${phone.slice(3)}`, category: "education",
    description: `School fees and other school charges, paid by parents of ${name}.`.slice(0, 300), ...(type === "business" && { tpin, companyNumber }),
    address: { line: text(f, "line", "Street or plot", 3, 160), town: text(f, "town", "Town", 2, 60), province },
  };
}
const opened = async (db: DB) => { const a = await ownerBila(db); if (!feesOpen(a)) throw new UserError("Paying fees by phone isn't open yet."); return a; };
const keys = (d: any, extra: Record<string, string> = {}) => ({ merchantStatus: String(d.status ?? ""), merchantNeeds: (Array.isArray(d.needs) ? d.needs : []).filter((x: unknown) => typeof x === "string" && /^\w+$/.test(x)).join(","), merchantPercent: String(Number(d.commissionPercent) || 0), merchantAt: String(Date.now()), ...extra });
const A = s.momoAccounts;
const keep = (v: Record<string, string>) => ({ settings: sql`${A.settings} || ${JSON.stringify(v)}::jsonb`, updatedAt: new Date() });

/** Makes the school's own balance at Bila. Asked again (after a lost answer, or a double click), the same one comes back: Bila knows it by our reference. */
export async function addMerchant(db: DB, schoolId: string, f: FormData): Promise<Merchant> {
  const a = await opened(db); const row = await momoAccount(db, schoolId); const name = businessName(row); if (!row || !name || row.provider !== "bila") throw new UserError("Save your business name first.");
  const have = currentMerchant(row, a); if (have) return have;
  const [school] = await db.select({ tz: s.schools.timezone, currency: s.schools.currency }).from(s.schools).where(eq(s.schools.id, schoolId)); if (school.currency !== "ZMW") throw new UserError("Paying by phone works in Kwacha (ZMW) only, and your school uses another currency.");
  // A new try gets a new reference only after the last one was turned down: otherwise the school would be at Bila twice.
  const last = merchantOf(row); const again = last && last.live === a.live && last.status === "declined"; const tries = again ? Number(/-(\d+)$/.exec(last.ref)?.[1] ?? 1) + 1 : 1;
  const reference = `school-${schoolId}${tries > 1 ? `-${tries}` : ""}`; const body = { reference, ...details(f, name), commissionPercent: percentAtOnce(await agreementFor(db, schoolId, today(school.tz))) };
  const add = () => askBila(a, "POST", "/merchants", body); let r = await add();
  // Bila's test system wants to be told once that this is a platform. Real accounts are set up by Bila itself.
  if (!a.live && r.status === 403 && /not set up to work with other merchants/i.test(r.said)) { const set = await askBila(a, "POST", "/merchants/test-setup", { type: "platform" }); if (!set.ok) throw set.no(); r = await add(); }
  let d = r.data;
  if (r.status === 409 && /already used this reference/i.test(r.said)) { // it arrived before, with other details: that one is found again and finished on Bila's page
    d = null; for (let page = 1; !d && page <= 10; page++) { const l = await askBila(a, "GET", `/merchants?page=${page}&perPage=100`); if (!l.ok) throw l.no(); const all = Array.isArray(l.data?.merchants) ? l.data.merchants : []; d = all.find((x: any) => x?.reference === reference) ?? null; if (all.length < 100) break; }
    if (!d) throw r.no();
  } else if (!r.ok) throw r.no();
  if (typeof d?.id !== "string" || !/^[a-z0-9]{10,60}$/i.test(d.id)) throw new UserError("Bila gave no answer we could use. Try again in a few minutes.");
  const [saved] = await db.update(A).set(keep(keys(d, { merchantId: d.id, merchantRef: reference, merchantLive: a.live ? "on" : "" }))).where(eq(A.id, row.id)).returning();
  return merchantOf(saved)!;
}

/** What the school's administrators hear when Bila has decided something. */
const NEWS: Record<string, AlertKind> = { ready: "feesReady", needs_something: "feesNeeds", paused: "feesStopped", rejected: "feesStopped" };
/** Asks Bila how far the school is, and tells the school when that changed. Without `now`, at most once a minute (every few hours once it is ready). */
export async function refreshMerchant(db: DB, schoolId: string, now = false): Promise<Account | null> {
  const row = await momoAccount(db, schoolId); const a = await ownerBila(db); const m = currentMerchant(row, a); if (!row || !a || !m) return row;
  if (!now && Date.now() - m.at < (m.status === "ready" ? 6 * 60 : 1) * 60_000) return row;
  const r = await askBila(a, "GET", `/merchants/${m.id}`, undefined, 8_000).catch(() => null); if (!r || (r.ok ? !r.data?.status : r.status !== 404)) return row; // no answer we can use: asked again next time
  const v = r.ok ? keys(r.data) : { merchantStatus: "gone", merchantNeeds: "", merchantAt: String(Date.now()) }; const same = and(eq(A.id, row.id), sql`${A.settings}->>'merchantId' = ${m.id}`);
  const [changed] = await db.update(A).set(keep(v)).where(and(same, sql`${A.settings}->>'merchantStatus' is distinct from ${v.merchantStatus}`)).returning();
  if (!changed) return (await db.update(A).set(keep(v)).where(same).returning())[0] ?? row;
  if (NEWS[v.merchantStatus]) await notifyRoles(db, { schoolId, kind: NEWS[v.merchantStatus], title: businessName(changed) ?? "", from: "" }, ["admin"], "/app/mobile-money");
  return changed;
}
/** The school a notice from Bila is about. */
export async function schoolOfMerchant(db: DB, merchantId: string) {
  const [x] = await db.select({ id: A.schoolId }).from(A).where(sql`${A.settings}->>'merchantId' = ${merchantId}`).limit(1); return x?.id ?? null;
}

/** A fresh link to one of Bila's pages for this school: "visit" to finish signing up, "money" for its balance, payouts and refunds.
    It opens the school's own money pages and works once, for ten minutes: ask for it only when its administrator presses the button, and never keep or show it. */
export async function merchantPage(db: DB, schoolId: string, page: "visit" | "money", back: string | null) {
  const a = await ownerBila(db); const m = currentMerchant(await momoAccount(db, schoolId), a); if (!a || !m) throw new UserError("Set up where your fees are paid first.");
  const r = await askBila(a, "POST", `/merchants/${m.id}/${page}`, back ? { returnUrl: back } : {});
  if (!r.ok) { await refreshMerchant(db, schoolId, true); throw r.status === 409 ? new UserError(page === "visit" ? "Bila needs nothing more from you. Open this page again to see how far it is." : "Bila can show your money once the school is ready.") : r.no(); }
  const link = URL.parse(String(r.data?.joinLink ?? "")); if (!link || link.protocol !== "https:" || !/(^|\.)usebila\.com$/.test(link.hostname)) throw new UserError("Bila gave no answer we could use. Try again in a few minutes.");
  return link.href;
}
