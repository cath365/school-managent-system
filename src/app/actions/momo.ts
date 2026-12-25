"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { and, count, eq, gt, sql } from "drizzle-orm";
import { s } from "@/db";
import { UserError, action, audit, requireOwner, requireSchool, str, underLimit, type Ctx } from "@/lib/core";
import { CYCLES, type Cycle } from "@/lib/access";
import { notifyRoles } from "@/lib/alerts";
import { fmtMoney, isUuid, round2 } from "@/lib/format";
import { freeToPay, reserveFee, waitingFees } from "@/lib/momo";
import { fromCents, toCents } from "@/lib/cents";
import { accountCurrency, checkFlw, closeCard, flwFee, isFlwTestKey, looksLikeFlwKey, saveFlwKey, startFlw, testFlwKey, hasKeys, momoAccount, newToken, ownerAccounts, ownerCardKey, payerPhone, pretendAllowed, purchasePage, ready, refresh, rentAccounts, rentCardKey, saveAccount, saveCardKey, saveOwnerAccount, savePractice, settle, startCard, startRequest, testAccount, testCardKey, toOwner, wholeOnly, type Account, type MomoRow } from "@/lib/momo";
import { quote } from "@/lib/purchases";

const FINANCE = ["admin", "accountant"];
const done = () => { revalidatePath("/app", "layout"); revalidatePath("/platform", "layout"); };

/** This site's address, for services to report back to and to send payers back to. Set APP_URL when the system is online. */
async function siteUrl() {
  const env = process.env.APP_URL?.replace(/\/+$/, ""); if (env) return env;
  const h = await headers(); const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  return `${(h.get("x-forwarded-proto") ?? "http").split(",")[0]}://${host}`;
}
const callbackUrl = async (token: string) => `${await siteUrl()}/momo/${token}`;
const amountOf = (raw: string) => {
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(raw)) throw new UserError("Amount: enter an amount such as 1500 or 1500.50.");
  const n = Number(raw); if (n <= 0) throw new UserError("Enter an amount above zero."); return n;
};
function checkCurrency(a: Account, currency: string) {
  const want = accountCurrency(a);
  if (want && want !== currency) throw new UserError(`This mobile money account takes ${want}, but the amount is in ${currency}. Make the two currencies the same first.`);
}

/** Sends the request to the phone and keeps a record of it. If the service refuses, the record shows why. */
async function send(ctx: Pick<Ctx, "db" | "sid" | "user">, a: Account, v: { kind: "fee" | "rent" | "purchase" | "statement"; phone: string; amount: number; currency: string; invoiceId?: string; planId?: string; cycle?: string; item?: string; statementId?: string; reference: string; about: string }) {
  if (!(await underLimit(`momo:${ctx.user.id}`, 6, 10))) throw new UserError("Too many payment requests in a short time. Please wait a few minutes.");
  if (a.provider === "mpesa" && !Number.isInteger(v.amount)) throw new UserError("M-Pesa takes whole amounts only. Leave out the cents.");
  const phone = payerPhone(a, v.phone); const token = newToken();
  const row = { schoolId: ctx.sid, kind: v.kind, provider: a.provider, phone, amount: v.amount, currency: v.currency, invoiceId: v.invoiceId, planId: v.planId, cycle: v.cycle, item: v.item, statementId: v.statementId, token, userId: ctx.user.id, userName: ctx.user.name };
  const m = v.invoiceId ? await reserveFee(ctx.db, { ...row, invoiceId: v.invoiceId }) : (await ctx.db.insert(s.momoPayments).values(row).returning())[0];
  try {
    const outsideId = await startRequest(a, { phone, amount: v.amount, currency: v.currency, reference: v.reference, about: v.about, callback: await callbackUrl(token) });
    await ctx.db.update(s.momoPayments).set({ outsideId }).where(eq(s.momoPayments.id, m.id));
  } catch (e) {
    await settle(ctx.db, m.id, { paid: false, message: e instanceof UserError ? e.message : "The request could not be sent." }); throw e;
  }
  done();
}

/* ------------------------------------------------------------------- settings */

async function saved(a: Account) {
  try { await testAccount(a); } catch (e) { return { error: `Saved, but the connection test failed. ${e instanceof Error ? e.message : ""}`.trim() }; }
  return { ok: a.provider === "off" ? "Saved. Requests to phones are switched off." : a.provider === "practice" ? "Saved. Practice mode is on: no real money moves." : "Saved. The keys work." };
}
export const saveSchoolMomo = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], module: "finance" }); const a = await saveAccount(ctx.db, ctx.sid, f);
  await audit(ctx, "Changed the mobile money settings", a.provider); done(); return saved(a);
});
export const saveOwnerMomo = action(async (f) => {
  const { db, user, platform } = await requireOwner(); const a = await saveOwnerAccount(db, f);
  await audit({ db, user }, "Changed the mobile money settings", a.provider); done();
  const shown = a.numbers ? "Saved. Schools now see this number on their Subscription page." : "Saved.";
  if (!hasKeys(a)) return { ok: shown };
  try { await testAccount(a); } catch (e) { return { error: `Saved, but the connection test failed. ${e instanceof Error ? e.message : ""}`.trim() }; }
  const takes = accountCurrency(a); if (takes && takes !== platform.currency) return { error: `Saved, and the keys work. But this account takes ${takes} and you charge in ${platform.currency}, so schools can't use it until both are the same.` };
  return { ok: a.live ? "Saved. The keys work, and schools can now pay from their phone." : "Saved. The keys work. Tick Real payments when you are ready for schools to use it." };
});
export const saveOwnerPractice = action(async (f) => {
  const { db, user } = await requireOwner(); const on = f.get("practice") === "on"; await savePractice(db, on);
  await audit({ db, user }, "Changed the mobile money settings", on ? "practice" : "practice off"); done(); return { ok: on ? "Saved. Practice mode is on: no real money moves." : "Saved. Practice mode is off." };
});

/** A school's Stripe key for card payments. Empty with "remove" ticked switches cards off. */
export const saveSchoolCard = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], module: "finance" }); const key = str(f, "cardKey", 300); const off = f.get("remove") === "on";
  if (off) { await saveCardKey(ctx.db, ctx.sid, null); await audit(ctx, "Turned off card payments"); done(); return { ok: "Card payments are off." }; }
  if (!key && (await momoAccount(ctx.db, ctx.sid))?.cardKey) return { ok: "Saved." }; // left empty: keeps the saved key
  if (!/^(sk|rk)_(test|live)_\w{10,}$/.test(key)) throw new UserError("Paste the secret key from your Stripe dashboard. It starts with sk_live_ or sk_test_.");
  await testCardKey(key); await saveCardKey(ctx.db, ctx.sid, key); await audit(ctx, "Turned on card payments", key.includes("_test_") ? "test key" : "live key");
  done(); return { ok: key.includes("_test_") ? "Saved. Card payments are on in test mode: use Stripe's test cards." : "Saved. Card payments are on." };
});

/** Opens Stripe's card page. The payer comes back to `back`, where the result is checked with Stripe. */
async function sendToCard(ctx: Pick<Ctx, "db" | "sid" | "user">, key: string, v: { kind: "fee" | "rent" | "purchase"; amount: number; currency: string; invoiceId?: string; planId?: string; cycle?: string; item?: string; name: string; back: string }) {
  if (!(await underLimit(`momo:${ctx.user.id}`, 6, 10))) throw new UserError("Too many payment requests in a short time. Please wait a few minutes.");
  if (wholeOnly(v.currency) && !Number.isInteger(v.amount)) throw new UserError(`Card payments in ${v.currency} take whole amounts only.`);
  // An earlier card page for the same thing is closed first. If it turns out to be paid, or is being paid, a second one isn't opened.
  const open = await ctx.db.select().from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, ctx.sid), eq(s.momoPayments.provider, "stripe"), eq(s.momoPayments.status, "waiting"), v.invoiceId ? eq(s.momoPayments.invoiceId, v.invoiceId) : v.item ? and(eq(s.momoPayments.kind, "purchase"), eq(s.momoPayments.item, v.item)) : eq(s.momoPayments.kind, "rent")));
  for (const x of open) { const st = (await closeCard(ctx.db, x)).status; if (st !== "failed") { done(); throw new UserError(st === "paid" ? "Your earlier card payment has just gone through. Check the balance before paying again." : "An earlier card payment is still being processed. Wait a minute and try again."); } }
  const row = { schoolId: ctx.sid, kind: v.kind, provider: "stripe", phone: "", amount: v.amount, currency: v.currency, invoiceId: v.invoiceId, planId: v.planId, cycle: v.cycle, item: v.item, token: newToken(), userId: ctx.user.id, userName: ctx.user.name };
  const m = v.invoiceId ? await reserveFee(ctx.db, { ...row, invoiceId: v.invoiceId }) : (await ctx.db.insert(s.momoPayments).values(row).returning())[0];
  let page: { id: string; url: string };
  try { page = await startCard(key, { amount: v.amount, currency: v.currency, name: v.name, ref: m.id, back: `${await siteUrl()}${v.back}` }); }
  catch (e) { await settle(ctx.db, m.id, { paid: false, message: e instanceof UserError ? e.message : "The card payment could not be started." }); throw e; }
  await ctx.db.update(s.momoPayments).set({ outsideId: page.id }).where(eq(s.momoPayments.id, m.id));
  done(); redirect(page.url);
}

/* ------------------------------------------------------------------ school fees */

async function invoiceFor(ctx: Ctx, id: string) {
  const [inv] = isUuid(id) ? await ctx.db.select().from(s.invoices).where(and(eq(s.invoices.id, id), eq(s.invoices.schoolId, ctx.sid))) : [];
  if (!inv || inv.cancelled || (!FINANCE.includes(ctx.role) && !ctx.children.some((c) => c.id === inv.studentId))) throw new UserError("This invoice was cancelled or no longer exists.");
  const left = round2(inv.total - inv.paid); if (left <= 0) throw new UserError("This invoice is already paid.");
  return { inv, left };
}
const busy = async (ctx: Ctx, invoiceId: string) => {
  const [{ n }] = await ctx.db.select({ n: count() }).from(s.momoPayments).where(and(eq(s.momoPayments.invoiceId, invoiceId), eq(s.momoPayments.status, "waiting"), gt(s.momoPayments.createdAt, new Date(Date.now() - 2 * 60_000))));
  if (n) throw new UserError("A request for this invoice is already waiting. Answer it on the phone, or wait two minutes and try again.");
};
/** A parent, or the accountant on the parent's behalf, sends a payment request to a phone. */
export const payFeeByPhone = action(async (f) => {
  const ctx = await requireSchool({ roles: [...FINANCE, "parent", "student"], module: "finance" }); const { inv, left } = await invoiceFor(ctx, str(f, "invoice", 40));
  const a = await momoAccount(ctx.db, ctx.sid); if (!ready(a)) throw new UserError("Mobile money payments are not set up for this school yet.");
  const amount = amountOf(str(f, "amount", 16)); if (amount > left) throw new UserError(`Only ${fmtMoney(left, ctx.school.currency)} is left to pay on this invoice.`);
  checkCurrency(a, ctx.school.currency); await waitingFees(ctx.db, inv.id); await busy(ctx, inv.id);
  await send(ctx, a, { kind: "fee", phone: str(f, "phone", 30), amount, currency: ctx.school.currency, invoiceId: inv.id, reference: inv.number, about: `${ctx.school.name.slice(0, 40)} ${inv.number}` });
  return { ok: a.provider === "practice" ? "Practice request made. Answer it below as if you were the phone." : "Request sent. The payer should now see it on their phone and enter their PIN." };
});
/** A parent, or the accountant, pays an invoice by card on Stripe's page. */
export const payFeeByCard = action(async (f) => {
  const ctx = await requireSchool({ roles: [...FINANCE, "parent", "student"], module: "finance" }); const { inv, left } = await invoiceFor(ctx, str(f, "invoice", 40));
  const a = await momoAccount(ctx.db, ctx.sid); if (!a?.cardKey) throw new UserError("Card payments are not set up for this school yet.");
  const amount = amountOf(str(f, "amount", 16)); if (amount > left) throw new UserError(`Only ${fmtMoney(left, ctx.school.currency)} is left to pay on this invoice.`);
  await waitingFees(ctx.db, inv.id);
  await sendToCard(ctx, a.cardKey, { kind: "fee", amount, currency: ctx.school.currency, invoiceId: inv.id, name: `${ctx.school.name}: ${inv.number} ${inv.title}`, back: `/app/invoices/${inv.id}` });
});
/** A school's Flutterwave key. Empty with "remove" ticked switches Flutterwave off. */
export const saveSchoolFlutterwave = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], module: "finance" }); const key = str(f, "flwKey", 300); const off = f.get("remove") === "on";
  if (off) { await saveFlwKey(ctx.db, ctx.sid, null); await audit(ctx, "Turned off Flutterwave payments"); done(); return { ok: "Flutterwave payments are off." }; }
  if (!key && (await momoAccount(ctx.db, ctx.sid))?.flwKey) return { ok: "Saved." }; // left empty: keeps the saved key
  if (!looksLikeFlwKey(key)) throw new UserError("Paste the secret key from your Flutterwave dashboard. It starts with FLWSECK-.");
  await testFlwKey(key, ctx.school.currency); await saveFlwKey(ctx.db, ctx.sid, key); await audit(ctx, "Turned on Flutterwave payments", isFlwTestKey(key) ? "test key" : "live key");
  done(); return { ok: isFlwTestKey(key) ? "Saved. Flutterwave is on in test mode: no real money moves." : "Saved. Parents can now pay with MTN, Airtel, Zamtel or a card." };
});
/** A parent, or the accountant, pays an invoice on Flutterwave's page. Flutterwave's fee is added on top, so the school gets the whole amount. */
export const payFeeByFlutterwave = action(async (f) => {
  const ctx = await requireSchool({ roles: [...FINANCE, "parent", "student"], module: "finance" }); const { inv, left } = await invoiceFor(ctx, str(f, "invoice", 40));
  const key = (await momoAccount(ctx.db, ctx.sid))?.flwKey; if (!key) throw new UserError("Flutterwave payments are not set up for this school yet.");
  const amount = amountOf(str(f, "amount", 16)); if (amount > left) throw new UserError(`Only ${fmtMoney(left, ctx.school.currency)} is left to pay on this invoice.`);
  if (!(await underLimit(`momo:${ctx.user.id}`, 6, 10))) throw new UserError("Too many payment requests in a short time. Please wait a few minutes.");
  // A payment page opened earlier for this invoice: if it was paid, say so; if it is still open, carry on with it; if it expired, close it.
  const open = await ctx.db.select().from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, ctx.sid), eq(s.momoPayments.provider, "flutterwave"), eq(s.momoPayments.status, "waiting"), eq(s.momoPayments.invoiceId, inv.id)));
  for (const x of open) {
    const r = await checkFlw(key, x).catch(() => ({ status: "waiting" as const })); if (r.status !== "waiting") { await refresh(ctx.db, x, true); if (r.status === "paid") { done(); throw new UserError("Your earlier payment has just gone through. Check the balance before paying again."); } continue; }
    if (Date.now() - x.createdAt.getTime() > 31 * 60_000) { await settle(ctx.db, x.id, { paid: false, message: "The payment was not finished." }); continue; }
    if (x.link && x.amount === amount) { done(); redirect(x.link); }
    throw new UserError("A payment for this invoice was started less than half an hour ago. Finish it, or wait half an hour to start a new one.");
  }
  const fee = await flwFee(key, amount, ctx.school.currency); const [parent] = await ctx.db.select({ phone: s.parents.phone }).from(s.students).innerJoin(s.parents, eq(s.parents.id, s.students.parentId)).where(eq(s.students.id, inv.studentId));
  await waitingFees(ctx.db, inv.id); const m = await reserveFee(ctx.db, { schoolId: ctx.sid, kind: "fee", provider: "flutterwave", phone: "", amount, fee, currency: ctx.school.currency, invoiceId: inv.id, token: newToken(), userId: ctx.user.id, userName: ctx.user.name });
  let link: string;
  try { link = await startFlw(key, { total: Math.round((amount + fee) * 100) / 100, currency: ctx.school.currency, ref: m.id, back: `${await siteUrl()}/app/invoices/${inv.id}`, email: ctx.user.login.includes("@") ? ctx.user.login : ctx.school.email, phone: parent?.phone, name: ctx.user.name, title: `${ctx.school.name}: ${inv.number}` }); }
  catch (e) { await settle(ctx.db, m.id, { paid: false, message: e instanceof UserError ? e.message : "The payment could not be started." }); throw e; }
  await ctx.db.update(s.momoPayments).set({ link, outsideId: m.id }).where(eq(s.momoPayments.id, m.id));
  done(); redirect(link);
});
/** A parent who sent money by themselves gives the transaction code. The accountant checks it before it counts. */
export const reportFeePayment = action(async (f) => {
  const ctx = await requireSchool({ roles: ["parent", "student"], module: "finance" }); const { inv, left } = await invoiceFor(ctx, str(f, "invoice", 40));
  const amount = amountOf(str(f, "amount", 16)); if (amount > left) throw new UserError(`Only ${fmtMoney(left, ctx.school.currency)} is left to pay on this invoice.`);
  const code = str(f, "code", 40).toUpperCase(); if (!/^[A-Z0-9.\-]{4,40}$/.test(code)) throw new UserError("Enter the transaction code from the mobile money message.");
  const phone = str(f, "phone", 30); if (phone.replace(/\D/g, "").length < 7) throw new UserError("Enter the number the money was sent from.");
  const [same] = await ctx.db.select({ id: s.momoPayments.id }).from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, ctx.sid), eq(s.momoPayments.receipt, code), sql`${s.momoPayments.status} <> 'failed'`)).limit(1);
  if (same) throw new UserError("This transaction code was already sent.");
  if (!(await underLimit(`momo:${ctx.user.id}`, 6, 10))) throw new UserError("Too many payment requests in a short time. Please wait a few minutes.");
  await ctx.db.insert(s.momoPayments).values({ schoolId: ctx.sid, kind: "fee", provider: "manual", phone, amount, currency: ctx.school.currency, invoiceId: inv.id, receipt: code, token: newToken(), userId: ctx.user.id, userName: ctx.user.name });
  await notifyRoles(ctx.db, { schoolId: ctx.sid, kind: "pay", title: `${ctx.school.currency} ${amount}, ${code}`, from: ctx.user.name }, FINANCE, "/app/mobile-money");
  done(); return { ok: "Thank you. The school will check the payment and it will then show on the invoice." };
});
/** The accountant confirms or turns down a payment a parent reported. */
export const decideMomo = action(async (f) => {
  const ctx = await requireSchool({ roles: FINANCE, module: "finance" }); const id = str(f, "id", 40); const yes = str(f, "decision", 10) === "approve"; const note = str(f, "note", 300);
  const [m] = isUuid(id) ? await ctx.db.select().from(s.momoPayments).where(and(eq(s.momoPayments.id, id), eq(s.momoPayments.schoolId, ctx.sid), eq(s.momoPayments.provider, "manual"))) : [];
  if (!m || m.status !== "waiting") throw new UserError("This payment was already decided.");
  if (!yes && !note) throw new UserError("Write why, so the parent knows what to fix.");
  if (yes) {
    const [inv] = await ctx.db.select().from(s.invoices).where(and(eq(s.invoices.id, m.invoiceId!), eq(s.invoices.schoolId, ctx.sid))); if (!inv || inv.cancelled) throw new UserError("This invoice was cancelled or no longer exists.");
    await waitingFees(ctx.db, inv.id); const { owed, held, free } = await freeToPay(ctx.db, inv); const money = (c: number) => fmtMoney(fromCents(c), m.currency);
    if (toCents(m.amount) > owed) throw new UserError(`Only ${money(owed)} is left to pay on this invoice. Turn this one down and ask for the right amount.`);
    if (toCents(m.amount) > free) throw new UserError(`A mobile money or card payment of ${money(held)} for this invoice is still waiting for an answer. Wait for it to finish before you confirm this one.`);
  }
  await settle(ctx.db, m.id, { paid: yes, message: yes ? null : note, by: { id: ctx.user.id, name: ctx.user.name } });
  done(); return { ok: yes ? "Confirmed. A receipt was made." : "Turned down. The parent can see your note." };
});

/* ------------------------------------------------------------------------ rent */

export const payRentByPhone = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true });
  if (ctx.rent.state === "suspended") throw new UserError("This account is paused. Please contact us first.");
  if (ctx.supportBy) throw new UserError("Payments can't be sent during a support visit. Record it from the platform instead.");
  const offered = rentAccounts(await ownerAccounts(ctx.db), ctx.platform.currency); if (!offered.length) throw new UserError("Paying by phone is not available yet. Use the payment details instead.");
  const network = str(f, "network", 20); const a = offered.find((x) => x.provider === network) ?? (offered.length === 1 && !network ? offered[0] : null); if (!a) throw new UserError("Choose a mobile money service.");
  const planId = str(f, "plan", 40); const cycle = str(f, "cycle", 10) as Cycle;
  const [plan] = isUuid(planId) ? await ctx.db.select().from(s.plans).where(and(eq(s.plans.id, planId), eq(s.plans.active, true))) : [];
  if (!plan || !(cycle in CYCLES)) throw new UserError("Choose a plan and how long to pay for.");
  const [{ n }] = await ctx.db.select({ n: count() }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.status, "active")));
  if (plan.studentLimit && n > plan.studentLimit) throw new UserError(`You have ${n} active students and the ${plan.name} plan covers ${plan.studentLimit}. Choose a larger plan.`);
  const amount = round2({ monthly: plan.monthlyPrice, term: plan.termPrice, yearly: plan.yearlyPrice }[cycle]); if (amount <= 0) throw new UserError("This plan has no price for that period.");
  checkCurrency(a, ctx.platform.currency);
  const [wait] = await ctx.db.select({ id: s.momoPayments.id }).from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, ctx.sid), eq(s.momoPayments.kind, "rent"), eq(s.momoPayments.status, "waiting"), gt(s.momoPayments.createdAt, new Date(Date.now() - 2 * 60_000)))).limit(1);
  if (wait) throw new UserError("A payment request is already waiting. Answer it on the phone, or wait two minutes and try again.");
  await send(ctx, a, { kind: "rent", phone: str(f, "phone", 30), amount, currency: ctx.platform.currency, planId: plan.id, cycle, reference: ctx.school.slug.slice(0, 12), about: `${plan.name} ${CYCLES[cycle].label}` });
  return { ok: a.provider === "practice" ? "Practice request made. Answer it below as if you were the phone." : "Request sent. Check the phone and enter your PIN. Your time is added as soon as the payment goes through." };
});

export const payRentByCard = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true });
  if (ctx.rent.state === "suspended") throw new UserError("This account is paused. Please contact us first.");
  if (ctx.supportBy) throw new UserError("Payments can't be sent during a support visit. Record it from the platform instead.");
  const key = rentCardKey(); if (!key) throw new UserError(ownerCardKey() ? "Paying by card is in test mode, so it can't be used for real subscriptions yet. Use the payment details instead." : "Paying by card is not available yet. Use the payment details instead.");
  const planId = str(f, "plan", 40); const cycle = str(f, "cycle", 10) as Cycle;
  const [plan] = isUuid(planId) ? await ctx.db.select().from(s.plans).where(and(eq(s.plans.id, planId), eq(s.plans.active, true))) : [];
  if (!plan || !(cycle in CYCLES)) throw new UserError("Choose a plan and how long to pay for.");
  const [{ n }] = await ctx.db.select({ n: count() }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.status, "active")));
  if (plan.studentLimit && n > plan.studentLimit) throw new UserError(`You have ${n} active students and the ${plan.name} plan covers ${plan.studentLimit}. Choose a larger plan.`);
  const amount = round2({ monthly: plan.monthlyPrice, term: plan.termPrice, yearly: plan.yearlyPrice }[cycle]); if (amount <= 0) throw new UserError("This plan has no price for that period.");
  await sendToCard(ctx, key, { kind: "rent", amount, currency: ctx.platform.currency, planId: plan.id, cycle, name: `${ctx.platform.name}: ${plan.name}, ${CYCLES[cycle].label} (${ctx.school.name})`, back: "/app/subscription" });
});

/* -------------------------------------------------- designs, the date stamp and SMS */

/** A purchase paid by phone or card is the school's as soon as the money arrives, with nobody to confirm it. */
async function forPurchase(f: FormData) {
  const ctx = await requireSchool({ roles: ["admin"] });
  if (ctx.supportBy) throw new UserError("Payments can't be sent during a support visit. Record it from the platform instead.");
  const item = str(f, "item", 20); const { amount, name } = await quote(ctx, item); if (amount <= 0) throw new UserError("This is free. You don't need to pay for it.");
  const [wait] = await ctx.db.select({ id: s.momoPayments.id }).from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, ctx.sid), eq(s.momoPayments.kind, "purchase"), eq(s.momoPayments.item, item), eq(s.momoPayments.status, "waiting"), gt(s.momoPayments.createdAt, new Date(Date.now() - 2 * 60_000)))).limit(1);
  if (wait) throw new UserError("A payment request is already waiting. Answer it on the phone, or wait two minutes and try again.");
  const back = str(f, "back", 100); // the page to come back to from the card page
  return { ctx, item, amount, name, back: /^\/app\/[\w/-]{0,80}(\?design=[\w-]{1,30})?$/.test(back) ? back : purchasePage(item) };
}
export const payPurchaseByPhone = action(async (f) => {
  const { ctx, item, amount, name } = await forPurchase(f);
  const offered = rentAccounts(await ownerAccounts(ctx.db), ctx.platform.currency); if (!offered.length) throw new UserError("Paying by phone is not available yet. Use the payment details instead.");
  const network = str(f, "network", 20); const a = offered.find((x) => x.provider === network) ?? (offered.length === 1 && !network ? offered[0] : null); if (!a) throw new UserError("Choose a mobile money service.");
  checkCurrency(a, ctx.platform.currency);
  await send(ctx, a, { kind: "purchase", item, phone: str(f, "phone", 30), amount, currency: ctx.platform.currency, reference: ctx.school.slug.slice(0, 12), about: name });
  return { ok: a.provider === "practice" ? "Practice request made. Answer it below as if you were the phone." : "Request sent. Check the phone and enter your PIN. It is yours as soon as the payment goes through." };
});
export const payPurchaseByCard = action(async (f) => {
  const { ctx, item, amount, name, back } = await forPurchase(f);
  const key = rentCardKey(); if (!key) throw new UserError("Paying by card is not available yet. Use the payment details instead.");
  await sendToCard(ctx, key, { kind: "purchase", item, amount, currency: ctx.platform.currency, name: `${ctx.platform.name}: ${name} (${ctx.school.name})`, back });
});

/* -------------------------------------------------------------- following a request */

async function mine(id: string) {
  const ctx = await requireSchool({ evenIfClosed: true });
  const [m] = isUuid(id) ? await ctx.db.select().from(s.momoPayments).where(and(eq(s.momoPayments.id, id), eq(s.momoPayments.schoolId, ctx.sid))) : [];
  if (!m) return { ctx, m: null };
  if (m.userId === ctx.user.id || (m.kind === "fee" ? FINANCE.includes(ctx.role) : ctx.role === "admin")) return { ctx, m };
  const [inv] = m.kind === "fee" && m.invoiceId ? await ctx.db.select({ st: s.invoices.studentId }).from(s.invoices).where(eq(s.invoices.id, m.invoiceId)) : [];
  return { ctx, m: inv && ctx.children.some((c) => c.id === inv.st) ? m : null };
}
/** Asked every few seconds by a page that shows a waiting request. */
export async function momoStatus(id: string): Promise<string> {
  const { ctx, m } = await mine(String(id)); if (!m) return "gone";
  const r: MomoRow = await refresh(ctx.db, m); if (r.status !== "waiting") done(); return r.status;
}
/** Practice mode only: answers the request as the phone would. */
export const answerPractice = action(async (f) => {
  const { ctx, m } = await mine(str(f, "id", 40)); if (!m || m.provider !== "practice" || m.status !== "waiting") throw new UserError("This request was already answered.");
  if (toOwner(m.kind) && !pretendAllowed()) throw new UserError("Practice mode works only on your own computer.");
  const yes = str(f, "answer", 10) === "pay";
  await settle(ctx.db, m.id, { paid: yes, receipt: yes ? m.outsideId : null, message: yes ? null : "The payer turned the request down." });
  done(); return { ok: yes ? "Paid." : "Turned down." };
});

/** The school pays a platform statement from its phone, to the platform's own account. The statement counts as paid only once the service confirms it. */
export const payStatementByPhone = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true });
  if (ctx.supportBy) throw new UserError("Payments can't be sent during a support visit. Record it from the platform instead.");
  const id = str(f, "statement", 40); const [st] = isUuid(id) ? await ctx.db.select().from(s.commissionStatements).where(and(eq(s.commissionStatements.id, id), eq(s.commissionStatements.schoolId, ctx.sid))) : [];
  if (!st || st.status === "cancelled") throw new UserError("This statement no longer exists.");
  const left = fromCents(toCents(st.total) - toCents(st.paid)); if (st.status === "settled" || left <= 0) throw new UserError(`${st.number} is already paid.`);
  const offered = rentAccounts(await ownerAccounts(ctx.db), st.currency); if (!offered.length) throw new UserError("Paying by phone is not available for this statement. Use the payment details instead.");
  const network = str(f, "network", 20); const a = offered.find((x) => x.provider === network) ?? (offered.length === 1 && !network ? offered[0] : null); if (!a) throw new UserError("Choose a mobile money service.");
  checkCurrency(a, st.currency);
  const [wait] = await ctx.db.select({ id: s.momoPayments.id }).from(s.momoPayments).where(and(eq(s.momoPayments.statementId, st.id), eq(s.momoPayments.status, "waiting"))).limit(1);
  if (wait) throw new UserError("A payment request for this statement is already waiting. Answer it on the phone, or wait for it to end.");
  await send(ctx, a, { kind: "statement", phone: str(f, "phone", 30), amount: left, currency: st.currency, statementId: st.id, reference: st.number, about: `${st.number} ${st.month}` });
  revalidatePath(`/app/statements/${st.id}`);
  return { ok: a.provider === "practice" ? "Practice request made. Answer it below as if you were the phone." : "Request sent. Check the phone and enter your PIN. The statement is marked paid as soon as the payment goes through." };
});
