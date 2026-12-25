import "server-only";
import { and, desc, eq, gte, inArray, isNull, lte, ne, notInArray, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError } from "@/lib/core";
import { fmtMoney } from "@/lib/format";
import { fromCents, toCents } from "@/lib/cents";
import { ONLINE, chargeCommission } from "@/lib/commission";
import { cardKeyFor, checkCard, checkFlw, checkRequest, hasKeys, momoAccount, ownerAccounts, refresh, settle, toOwner, type MomoRow } from "@/lib/momo";

/* Payment checks: online payments are matched with what the payment service itself says, and the records are checked against each other.
   A check never changes money by itself, except two safe things: it adds a missing commission record (as the receipt was made) and it notes a
   provider's fee the service reports. Everything else becomes a problem for a person to look at, and closes when it is fixed. */

export const KINDS: Record<string, { label: string; help: string; owner?: boolean }> = {
  missed: { label: "Paid, but not recorded", help: "The payment service says this was paid, but it was marked as not gone through, so there is no receipt. Record it, so the invoice and receipt are right." },
  not_received: { label: "Recorded, but the service says it wasn't paid", help: "A receipt was made, but the payment service says the money did not come. Look at your statement before you cancel the receipt." },
  amount: { label: "Amount differs from the service", help: "The payment service gives a different amount or currency. Look at your statement." },
  unchecked: { label: "Could not be checked", help: "The payment service could not be asked, or did not answer. It is checked again next time." },
  no_receipt: { label: "Paid online, but no receipt", help: "An online payment went through but has no receipt. Tell the platform's support." },
  invoice_total: { label: "Invoice paid amount doesn't add up", help: "What the invoice says was paid is not what its receipts less refunds add up to. Correct it to the receipts." },
  refund_total: { label: "Refunds don't add up", help: "The refunded amount kept on a receipt is not what its refunds add up to. Tell the platform's support." },
  ledger: { label: "Commission record doesn't match its receipt", help: "The platform's commission record for this receipt has a different amount, status or refund than the receipt.", owner: true },
  overpaid: { label: "Paid more than owed, not refunded", help: "More was paid than the invoice owed. Refund the extra, or close this with a note if it is kept as credit." },
};
const OWNER_KINDS = Object.keys(KINDS).filter((k) => KINDS[k].owner);
const PROVIDER_KINDS = ["missed", "not_received", "amount", "unchecked"];
const RECORD_KINDS = ["no_receipt", "invoice_total", "refund_total", "ledger", "overpaid"];
export const SYSTEM = "Payment check";
/** At most this many online payments are asked about in one run, so a run stays short. The rest are asked about next time. */
export const MAX_ASK = 300;
const HOUR = 60 * 60_000;

type Said = { status: "paid" | "failed" | "waiting" | "unknown"; amount?: number; currency?: string; fee?: number; receipt?: string | null; message?: string | null };
/** What the payment service says about an online payment, without recording anything. */
export async function askProvider(db: DB, m: MomoRow): Promise<Said> {
  try {
    if (m.provider === "stripe") {
      const key = await cardKeyFor(db, m.kind, m.schoolId); if (!key || !m.outsideId) return { status: "unknown", message: "The card settings were changed, so Stripe can't be asked." };
      return await checkCard(key, m.outsideId);
    }
    if (m.provider === "flutterwave") {
      const key = (await momoAccount(db, m.schoolId))?.flwKey; if (!key) return { status: "unknown", message: "The Flutterwave settings were changed, so Flutterwave can't be asked." };
      const r = await checkFlw(key, m); return r.amount !== undefined ? { ...r, amount: Math.round((r.amount - m.fee) * 100) / 100 } : r; // Flutterwave's amount has the fee in it
    }
    const a = toOwner(m.kind) ? (await ownerAccounts(db)).find((x) => x.provider === m.provider && hasKeys(x)) ?? null : await momoAccount(db, m.schoolId);
    if (!a || a.provider !== m.provider || !m.outsideId) return { status: "unknown", message: "The mobile money settings were changed, so the service can't be asked." };
    return await checkRequest(a, m.outsideId);
  } catch (e) { return { status: "unknown", message: e instanceof Error ? e.message.slice(0, 200) : "The service did not answer." }; }
}

type Run = typeof s.paymentChecks.$inferSelect;
type Raise = { kind: string; subject: string; schoolId: string | null; momoPaymentId?: string | null; paymentId?: string | null; invoiceId?: string | null; detail: string; amount?: number | null; currency?: string | null };
/** Opens a problem, or brings the open one up to date. One closed by a person stays closed while nothing about it changes. */
async function raise(db: DB, x: Raise) {
  const [open] = await db.select().from(s.paymentIssues).where(and(eq(s.paymentIssues.kind, x.kind), eq(s.paymentIssues.subject, x.subject), eq(s.paymentIssues.status, "open")));
  if (open) { await db.update(s.paymentIssues).set({ detail: x.detail.slice(0, 500), amount: x.amount ?? null, seenAt: new Date() }).where(eq(s.paymentIssues.id, open.id)); return false; }
  const [byHand] = await db.select().from(s.paymentIssues).where(and(eq(s.paymentIssues.kind, x.kind), eq(s.paymentIssues.subject, x.subject), eq(s.paymentIssues.status, "resolved"), ne(s.paymentIssues.resolvedBy, SYSTEM))).orderBy(desc(s.paymentIssues.resolvedAt)).limit(1);
  if (byHand && toCents(byHand.amount ?? 0) === toCents(x.amount ?? 0)) return false;
  const made = await db.insert(s.paymentIssues).values({ ...x, detail: x.detail.slice(0, 500) }).onConflictDoNothing().returning(); return made.length > 0;
}
/** Closes the open problems of these kinds and subjects: they were checked again and are fine now. */
async function close(db: DB, where: ReturnType<typeof and>, note: string) {
  const r = await db.update(s.paymentIssues).set({ status: "resolved", resolvedAt: new Date(), resolvedBy: SYSTEM, resolution: note }).where(and(eq(s.paymentIssues.status, "open"), where)).returning({ id: s.paymentIssues.id }); return r.length;
}
const near = (a: number, b: number) => Math.abs(toCents(a) - toCents(b)) <= 0;

/** Runs the checks for one school, or for every school, over online payments started in these days (the records are checked whatever their day). */
export async function runChecks(db: DB, o: { schoolId: string | null; from: string; to: string; by: string }) {
  const [run] = await db.insert(s.paymentChecks).values({ schoolId: o.schoolId, fromDay: o.from, toDay: o.to, by: o.by }).returning();
  const n = { looked: 0, asked: 0, matched: 0, found: 0, closed: 0, fixed: 0, errors: 0 }; let note: string | null = null;
  try {
    const mine = (col: typeof s.payments.schoolId | typeof s.momoPayments.schoolId) => (o.schoolId ? eq(col, o.schoolId) : undefined);
    // Days in Zambia, which keeps UTC+2 all year.
    const start = new Date(`${o.from}T00:00:00+02:00`), end = new Date(`${o.to}T23:59:59.999+02:00`);
    const rows = await db.select().from(s.momoPayments).where(and(mine(s.momoPayments.schoolId), notInArray(s.momoPayments.provider, ["practice", "manual"]), gte(s.momoPayments.createdAt, start), lte(s.momoPayments.createdAt, end)))
      .orderBy(desc(s.momoPayments.createdAt)).limit(MAX_ASK + 1);
    if (rows.length > MAX_ASK) { rows.length = MAX_ASK; note = `Only the latest ${MAX_ASK} online payments of these days were asked about. Choose fewer days to check the others.`; }
    for (let m of rows) {
      n.looked++;
      if (m.status === "waiting") { // asked and recorded the usual way; still waiting after an hour is worth a look
        const was = m; m = await refresh(db, m, true).catch(() => was); n.asked++;
        if (m.status !== "waiting") { n.matched++; n.closed += await close(db, and(eq(s.paymentIssues.kind, "unchecked"), eq(s.paymentIssues.subject, m.id)), "The payment service answered."); } else if (Date.now() - m.createdAt.getTime() > HOUR && await raise(db, { kind: "unchecked", subject: m.id, schoolId: m.schoolId, momoPaymentId: m.id, invoiceId: m.invoiceId, detail: "Still waiting for the payment service's answer after an hour.", amount: m.amount, currency: m.currency })) n.found++;
        continue;
      }
      n.asked++; const r = await askProvider(db, m); const money = (x: number, c = m.currency) => fmtMoney(x, c);
      const issue = (kind: string, detail: string) => raise(db, { kind, subject: m.id, schoolId: m.schoolId, momoPaymentId: m.id, paymentId: m.paymentId, invoiceId: m.invoiceId, detail, amount: m.amount, currency: m.currency }).then((y) => { if (y) n.found++; });
      if (r.status === "unknown") { n.errors++; await issue("unchecked", r.message ?? "The payment service did not answer."); continue; }
      const differs = r.amount !== undefined && (!near(r.amount, m.amount) || (r.currency !== undefined && r.currency.toUpperCase() !== m.currency.toUpperCase()));
      if (m.status === "paid") {
        if (r.status === "paid" && differs) await issue("amount", `Recorded ${money(m.amount)}; the service says ${fmtMoney(r.amount!, r.currency ?? m.currency)}.`);
        else if (r.status === "failed" && r.amount !== undefined) await issue("amount", r.message ?? `The service says ${fmtMoney(r.amount, r.currency ?? m.currency)} was paid.`);
        else if (r.status === "failed") await issue("not_received", `The service says it did not go through${r.message ? `: ${r.message}` : "."}`);
        else if (r.status === "waiting") { n.errors++; await issue("unchecked", "Recorded as paid, but the service gave no final answer for it (it may be busy). It is asked again next time."); } // services also say waiting when busy, so this is no proof the money didn't come
        else {
          n.matched++; n.closed += await close(db, and(inArray(s.paymentIssues.kind, PROVIDER_KINDS), eq(s.paymentIssues.subject, m.id)), "Checked again: it agrees with the payment service now.");
          if (r.fee && !m.fee && m.provider === "lenco") { // the fee the payer paid, which Lenco only says once it is paid
            await db.update(s.momoPayments).set({ fee: r.fee }).where(eq(s.momoPayments.id, m.id));
            if (m.paymentId) await db.update(s.platformCommissions).set({ providerFee: r.fee, feePaidBy: "payer" }).where(and(eq(s.platformCommissions.paymentId, m.paymentId), isNull(s.platformCommissions.feePaidBy)));
            n.fixed++;
          }
        }
      } else if (m.status === "failed") {
        if (r.status === "paid") await issue("missed", `The service says ${r.amount !== undefined ? fmtMoney(r.amount, r.currency ?? m.currency) : money(m.amount)} was paid${r.receipt ? ` (${r.receipt})` : ""}, but it was marked as not gone through: ${m.message ?? "no reason kept"}.`);
        else { n.matched++; n.closed += await close(db, and(inArray(s.paymentIssues.kind, PROVIDER_KINDS), eq(s.paymentIssues.subject, m.id)), "Checked again: the service agrees it did not go through."); }
      }
    }
    const r = await recordChecks(db, o.schoolId); n.found += r.found; n.closed += r.closed; n.fixed += r.fixed;
    const [done] = await db.update(s.paymentChecks).set({ ...n, status: "done", finishedAt: new Date(), note }).where(eq(s.paymentChecks.id, run.id)).returning(); return done;
  } catch (e) {
    await db.update(s.paymentChecks).set({ ...n, status: "failed", finishedAt: new Date(), note: e instanceof Error ? e.message.slice(0, 300) : "The check stopped." }).where(eq(s.paymentChecks.id, run.id)); throw e;
  }
}

/** Checks the records against each other, whatever their day. Problems no longer found are closed. */
async function recordChecks(db: DB, schoolId: string | null) {
  const n = { found: 0, closed: 0, fixed: 0 }; const seen = new Map<string, Set<string>>(RECORD_KINDS.map((k) => [k, new Set()]));
  const up = async (x: Raise) => { seen.get(x.kind)!.add(x.subject); if (await raise(db, x)) n.found++; };
  const P = s.payments, M = s.momoPayments, C = s.platformCommissions, I = s.invoices, R = s.refunds; const cur = sql<string>`(select currency from schools where id = ${P.schoolId})`;
  // An online fee paid with no receipt.
  for (const m of await db.select().from(M).where(and(schoolId ? eq(M.schoolId, schoolId) : undefined, eq(M.kind, "fee"), eq(M.status, "paid"), isNull(M.paymentId))))
    await up({ kind: "no_receipt", subject: m.id, schoolId: m.schoolId, momoPaymentId: m.id, invoiceId: m.invoiceId, detail: `${fmtMoney(m.amount, m.currency)} paid through ${m.provider} has no receipt.`, amount: m.amount, currency: m.currency });
  // An invoice whose paid amount is not its receipts less their refunds.
  const sums = await db.select({ id: I.id, schoolId: I.schoolId, number: I.number, paid: I.paid, expect: sql<number>`coalesce(sum(${P.amount} - ${P.refunded}) filter (where not ${P.voided}), 0)::float8`, currency: sql<string>`(select currency from schools where id = ${I.schoolId})` })
    .from(I).leftJoin(P, eq(P.invoiceId, I.id)).where(schoolId ? eq(I.schoolId, schoolId) : undefined).groupBy(I.id).having(sql`round(${I.paid} * 100) <> round(coalesce(sum(${P.amount} - ${P.refunded}) filter (where not ${P.voided}), 0) * 100)`);
  for (const x of sums) await up({ kind: "invoice_total", subject: x.id, schoolId: x.schoolId, invoiceId: x.id, detail: `${x.number} says ${fmtMoney(x.paid, x.currency)} was paid; its receipts less refunds add up to ${fmtMoney(x.expect, x.currency)}.`, amount: x.expect, currency: x.currency });
  // A receipt whose refunded amount is not its refunds.
  const refs = await db.select({ id: P.id, schoolId: P.schoolId, number: P.number, invoiceId: P.invoiceId, refunded: P.refunded, expect: sql<number>`coalesce(sum(${R.amount}) filter (where not ${R.voided}), 0)::float8`, currency: cur })
    .from(P).leftJoin(R, eq(R.paymentId, P.id)).where(schoolId ? eq(P.schoolId, schoolId) : undefined).groupBy(P.id).having(sql`round(${P.refunded} * 100) <> round(coalesce(sum(${R.amount}) filter (where not ${R.voided}), 0) * 100)`);
  for (const x of refs) await up({ kind: "refund_total", subject: x.id, schoolId: x.schoolId, paymentId: x.id, invoiceId: x.invoiceId, detail: `${x.number} says ${fmtMoney(x.refunded, x.currency)} was refunded; its refunds add up to ${fmtMoney(x.expect, x.currency)}.`, amount: x.expect, currency: x.currency });
  // A commission record that doesn't match its receipt.
  for (const x of await db.select({ c: C, p: P }).from(C).innerJoin(P, eq(P.id, C.paymentId)).where(and(schoolId ? eq(C.schoolId, schoolId) : undefined,
    sql`(round(${C.gross} * 100) <> round(${P.amount} * 100) or (${C.status} = 'reversed') <> ${P.voided} or round(${C.refunded} * 100) <> round(${P.refunded} * 100))`))) {
    const why = [!near(x.c.gross, x.p.amount) && `the record has ${x.c.gross}, the receipt ${x.p.amount}`, (x.c.status === "reversed") !== x.p.voided && (x.p.voided ? "the receipt was cancelled but the record is not reversed" : "the record is reversed but the receipt is not cancelled"), !near(x.c.refunded, x.p.refunded) && `refunded ${x.c.refunded} on the record, ${x.p.refunded} on the receipt`].filter(Boolean).join("; ");
    await up({ kind: "ledger", subject: x.c.id, schoolId: x.c.schoolId, paymentId: x.p.id, invoiceId: x.p.invoiceId, detail: `${x.p.number}: ${why}.`, amount: x.c.commission, currency: x.c.currency });
  }
  // An online receipt with no commission record: made now, as it would have been with the receipt.
  for (const x of await db.select({ p: P, m: M }).from(M).innerJoin(P, eq(P.id, M.paymentId)).leftJoin(C, eq(C.paymentId, P.id)).where(and(schoolId ? eq(M.schoolId, schoolId) : undefined, eq(M.kind, "fee"), eq(M.status, "paid"), inArray(M.provider, ONLINE), isNull(C.id)))) {
    const made = await db.transaction(async (tx) => { const t = tx as unknown as DB; const r = await chargeCommission(t, x.p, { momo: x.m, source: "backfill" }); if (r && x.p.voided) await t.update(C).set({ status: "reversed", reversedAt: new Date(), reverseReason: "The receipt was cancelled before commission was recorded" }).where(eq(C.id, r.id)); return r; });
    if (made) n.fixed++;
  }
  // An invoice paid beyond what it owed (all of it, once cancelled), with the extra not refunded. Looked at per invoice, so a refund on any of its receipts counts.
  const over = sql<number>`(case when ${I.cancelled} then ${I.paid} else ${I.paid} - ${I.total} end)::float8`;
  for (const x of await db.select({ i: I, over, currency: sql<string>`(select currency from schools where id = ${I.schoolId})` }).from(I).where(and(schoolId ? eq(I.schoolId, schoolId) : undefined, sql`round((case when ${I.cancelled} then ${I.paid} else ${I.paid} - ${I.total} end) * 100) > 0`))) {
    const left = fromCents(toCents(x.over));
    await up({ kind: "overpaid", subject: x.i.id, schoolId: x.i.schoolId, invoiceId: x.i.id, detail: `${x.i.number}: ${fmtMoney(left, x.currency)} more than the invoice owed${x.i.cancelled ? " (it was cancelled)" : ""} has not been refunded.`, amount: left, currency: x.currency });
  }
  for (const [kind, subjects] of seen) {
    const gone = await db.select({ id: s.paymentIssues.id, subject: s.paymentIssues.subject }).from(s.paymentIssues).where(and(eq(s.paymentIssues.kind, kind), eq(s.paymentIssues.status, "open"), schoolId ? eq(s.paymentIssues.schoolId, schoolId) : undefined));
    const ids = gone.filter((g) => !subjects.has(g.subject)).map((g) => g.id); if (ids.length) n.closed += await close(db, inArray(s.paymentIssues.id, ids), "Checked again: no longer found.");
  }
  return n;
}

/* ------------------------------------------------------------------- fixing */

/** A payment the service says went through, though it was marked as not gone through: it is asked again, and recorded only if the service still says paid.
    The receipt is made as for any online payment (with its commission record, and any money beyond what was owed marked as such). */
export async function recordMissed(db: DB, issueId: string, by: { id: string; name: string }, schoolId: string | null) {
  const [x] = await db.select().from(s.paymentIssues).where(and(eq(s.paymentIssues.id, issueId), schoolId ? eq(s.paymentIssues.schoolId, schoolId) : undefined));
  if (!x || x.kind !== "missed" || !x.momoPaymentId) throw new UserError("This problem no longer exists.");
  if (x.status !== "open") throw new UserError("This problem was already dealt with.");
  const [m] = await db.select().from(s.momoPayments).where(eq(s.momoPayments.id, x.momoPaymentId)); if (!m) throw new UserError("This payment no longer exists.");
  if (schoolId && toOwner(m.kind)) throw new UserError("This payment was to the platform. The platform owner records it.");
  if (!schoolId && !toOwner(m.kind)) throw new UserError("This is a school's payment. The school records it on its Payment checks page.");
  if (m.status === "paid") { await resolve(db, issueId, by.name, "It was already recorded.", schoolId); return m; }
  const r = await askProvider(db, m);
  if (r.status !== "paid") throw new UserError(r.status === "unknown" ? `The payment service could not be asked: ${r.message ?? "no answer"}. Try again later.` : "The payment service no longer says it was paid, so nothing was recorded.");
  if (r.amount !== undefined && !near(r.amount, m.amount)) throw new UserError(`The service says ${fmtMoney(r.amount, r.currency ?? m.currency)} was paid, not ${fmtMoney(m.amount, m.currency)}. Look at your statement and record it by hand.`);
  const [back] = await db.update(s.momoPayments).set({ status: "waiting", message: null, doneAt: null }).where(and(eq(s.momoPayments.id, m.id), eq(s.momoPayments.status, "failed"))).returning();
  if (!back) throw new UserError("Someone else is recording this payment right now.");
  const done = await settle(db, m.id, { paid: true, receipt: r.receipt ?? null, fee: r.fee, by });
  await resolve(db, issueId, by.name, "Recorded after the payment service confirmed it again.", schoolId); return done;
}
/** Sets an invoice's paid amount to what its receipts less refunds add up to. */
export async function recountInvoice(db: DB, issueId: string, by: { id: string; name: string }, schoolId: string) {
  return db.transaction(async (tx) => {
    const t = tx as unknown as DB;
    const [x] = await t.select().from(s.paymentIssues).where(and(eq(s.paymentIssues.id, issueId), eq(s.paymentIssues.schoolId, schoolId)));
    if (!x || x.kind !== "invoice_total" || !x.invoiceId) throw new UserError("This problem no longer exists."); if (x.status !== "open") throw new UserError("This problem was already dealt with.");
    const [inv] = await t.select().from(s.invoices).where(and(eq(s.invoices.id, x.invoiceId), eq(s.invoices.schoolId, schoolId))).for("update"); if (!inv) throw new UserError("This invoice no longer exists.");
    const [{ expect }] = await t.select({ expect: sql<number>`coalesce(sum(${s.payments.amount} - ${s.payments.refunded}) filter (where not ${s.payments.voided}), 0)::float8` }).from(s.payments).where(eq(s.payments.invoiceId, inv.id));
    const right = fromCents(toCents(expect)); await t.update(s.invoices).set({ paid: right }).where(eq(s.invoices.id, inv.id));
    await t.insert(s.auditLog).values({ schoolId, userId: by.id, userName: by.name, action: "Corrected an invoice's paid amount", detail: `${inv.number}: ${inv.paid} to ${right}, what its receipts less refunds add up to` });
    await resolve(t, issueId, by.name, `Corrected from ${inv.paid} to ${right}.`, schoolId); return right;
  });
}
/** Closes a problem by hand, with a note saying what was done. */
export async function resolve(db: DB, issueId: string, by: string, note: string, schoolId: string | null) {
  if (!note.trim()) throw new UserError("Write what was done about it.");
  const [x] = await db.update(s.paymentIssues).set({ status: "resolved", resolvedAt: new Date(), resolvedBy: by, resolution: note.trim().slice(0, 300) })
    .where(and(eq(s.paymentIssues.id, issueId), eq(s.paymentIssues.status, "open"), schoolId ? and(eq(s.paymentIssues.schoolId, schoolId), notInArray(s.paymentIssues.kind, OWNER_KINDS)) : undefined)).returning();
  if (!x) throw new UserError("This problem was already dealt with, or no longer exists."); return x;
}

/* ------------------------------------------------------------------- reading */

export async function issues(db: DB, o: { schoolId?: string | null; status?: "open" | "resolved"; kind?: string | null; owner?: boolean; limit?: number }) {
  const kinds = Object.keys(KINDS).filter((k) => o.owner || !KINDS[k].owner);
  return db.select({ x: s.paymentIssues, school: s.schools.name, invoice: s.invoices.number, receipt: s.payments.number, provider: s.momoPayments.provider, kind2: s.momoPayments.kind })
    .from(s.paymentIssues).leftJoin(s.schools, eq(s.schools.id, s.paymentIssues.schoolId)).leftJoin(s.invoices, eq(s.invoices.id, s.paymentIssues.invoiceId))
    .leftJoin(s.payments, eq(s.payments.id, s.paymentIssues.paymentId)).leftJoin(s.momoPayments, eq(s.momoPayments.id, s.paymentIssues.momoPaymentId))
    .where(and(o.schoolId ? eq(s.paymentIssues.schoolId, o.schoolId) : undefined, eq(s.paymentIssues.status, o.status ?? "open"), inArray(s.paymentIssues.kind, o.kind && kinds.includes(o.kind) ? [o.kind] : kinds)))
    .orderBy(o.status === "resolved" ? desc(s.paymentIssues.resolvedAt) : desc(s.paymentIssues.seenAt)).limit(o.limit ?? 200);
}
export async function openCounts(db: DB, o: { schoolId?: string | null; owner?: boolean }) {
  const kinds = Object.keys(KINDS).filter((k) => o.owner || !KINDS[k].owner);
  return db.select({ kind: s.paymentIssues.kind, n: sql<number>`count(*)::int` }).from(s.paymentIssues).where(and(o.schoolId ? eq(s.paymentIssues.schoolId, o.schoolId) : undefined, eq(s.paymentIssues.status, "open"), inArray(s.paymentIssues.kind, kinds))).groupBy(s.paymentIssues.kind);
}
export async function lastRuns(db: DB, schoolId: string | null, limit = 8) {
  return db.select().from(s.paymentChecks).where(schoolId ? eq(s.paymentChecks.schoolId, schoolId) : undefined).orderBy(desc(s.paymentChecks.createdAt)).limit(limit) as Promise<Run[]>;
}
