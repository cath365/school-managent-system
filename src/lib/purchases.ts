import "server-only";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { s } from "@/db";
import { UserError, type Ctx } from "./core";
import { round2 } from "./format";
import { PREMIUM, designName, designPrices, isPremium } from "./papers";
import { ownedDesigns } from "./report";
import { SMS_PACKS, smsPrices } from "./sms-count";
import type { PayNowWords } from "@/components/pay-now";
import { ownerAccounts, payThrough, pretendAllowed, rentAccounts, rentCardKey, PROVIDERS, type Provider } from "./momo";

/* What a school buys from the owner besides its plan: premium certificate designs, the date stamp's months and SMS bundles.
   Paid by phone or card, they are the school's as soon as the money arrives; sent by hand, the owner confirms them first. */

export const isSmsItem = (item: string) => SMS_PACKS.some((n) => item === `sms-${n}`);
export const isItem = (item: string) => item === "all" || item === "stamp" || isSmsItem(item) || isPremium(item);

/** The price of an item, after checking the school can buy it now. */
export async function quote(ctx: Ctx, item: string) {
  if (!isItem(item)) throw new UserError("Choose a design.");
  const repeatable = item === "stamp" || isSmsItem(item); // more months, more SMS: these can be bought again and again
  const owned = await ownedDesigns(ctx); if (!repeatable && (item === "all" ? owned.size === Object.keys(PREMIUM).length : owned.has(item))) throw new UserError("Your school already has this design.");
  const [waiting] = await ctx.db.select({ id: s.designPurchases.id }).from(s.designPurchases).where(and(eq(s.designPurchases.schoolId, ctx.sid), eq(s.designPurchases.status, "pending"), inArray(s.designPurchases.item, repeatable ? [item] : [item, "all"])));
  if (waiting) throw new UserError("We are already checking a payment for this design.");
  const price = designPrices(ctx.platform.designPrices, ctx.platform.currency);
  const amount = item === "all" ? price.pack : item === "stamp" ? price.stamp : isSmsItem(item) ? smsPrices(ctx.platform.designPrices.sms, ctx.platform.currency)[Number(item.slice(4))] : price.prices[item];
  return { amount: round2(amount), name: designName(item) };
}

/** How a school can pay the owner straight away, and its latest requests, for the payment window: designs, the stamp and SMS by their item, its plan by the plan, a commission statement by the statement. */
export async function payNowFor(ctx: Ctx, items: string[], kind: "purchase" | "rent" | "statement" = "purchase", currency = ctx.platform.currency) {
  const accounts = await ownerAccounts(ctx.db); const phones = payThrough(rentAccounts(accounts, currency)); const card = kind === "statement" ? null : rentCardKey();
  const what = { purchase: s.momoPayments.item, rent: s.momoPayments.planId, statement: s.momoPayments.statementId }[kind];
  const recent = items.length ? await ctx.db.select().from(s.momoPayments).where(and(eq(s.momoPayments.schoolId, ctx.sid), eq(s.momoPayments.kind, kind), inArray(what, items), gt(s.momoPayments.createdAt, new Date(Date.now() - 30 * 60_000)))).orderBy(desc(s.momoPayments.createdAt)).limit(3) : [];
  return {
    networks: phones.map((a) => ({ id: a.provider, label: ctx.t(PROVIDERS[a.provider as Provider].label) })), card: !!card, cardTest: !!card && card.includes("_test_"),
    practice: phones.some((a) => a.provider === "practice") && pretendAllowed(), phone: ctx.school.phone ?? "",
    recent: recent.map((m) => ({ id: m.id, status: m.status, provider: m.provider, message: m.message && ctx.t(m.message), item: (kind === "rent" ? m.planId : kind === "statement" ? m.statementId : m.item) ?? "", phone: m.phone })),
  };
}
export type PayNowData = Awaited<ReturnType<typeof payNowFor>>;

/** The words of the "Pay now" box. */
export const payNowWords = (t: (x: string) => string): PayNowWords => ({
  howLong: t("Pay for"), how: t("Pay by mobile money or card. It opens by itself as soon as the payment goes through."), practice: t("Practice mode: no real money moves."),
  service: t("Mobile money service"), choose: t("Choose"), phone: t("Mobile money number"), phoneHint: t("The phone that will pay. A message comes to it, and you enter your PIN there."), fee: t("The payment service adds a small fee, so have a little more than this on the number."), named: t("The message may show the name Lipila. That is the payment service we use."),
  card: t("Pay by card"), cardHow: t("Visa, Mastercard and other cards, on Stripe's secure page."), cardTest: t("Test mode: use Stripe's test card 4242 4242 4242 4242. No real money moves."),
  failed: t("The payment did not go through"), paid: t("Paid. It is yours now."), waiting: t("Waiting for the payer to enter their PIN on the phone."), look: t("Check your phone"), pin: t("Enter your PIN only on your phone, never on this page."), again: t("Nothing came? Try again or use another number"), cardWaiting: t("Waiting for the card payment to finish."),
  pay: t("Pay"), decline: t("Turn down"), other: t("Or send the money yourself"), tryIt: t("Try it first"), close: t("Close this window"), done: t("Finish"),
});
