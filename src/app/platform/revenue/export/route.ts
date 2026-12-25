import { eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { audit, getPlatform, getSession } from "@/lib/core";
import { toCsv } from "@/lib/csv";
import { CHANNEL } from "@/lib/commission";
import { CHARGE_TYPES } from "@/lib/charges";
import { GROUPS, PAY_STATUSES, STATUSES, ZONE, allPayments, bySchool, currencies, monthly, periods, readFilters, series, statusOf, summary } from "@/lib/revenue";
import { today } from "@/lib/format";

const KINDS = { overview: "platform-revenue", schools: "revenue-by-school", transactions: "payments", monthly: "monthly-commission" } as const;
const amt = (n: number) => n.toFixed(2);

/** The revenue page's figures as a spreadsheet, for the chosen filters. Only the platform owner gets one; anyone else is told there is nothing here. */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session || session.user.role !== "owner" || session.user.schoolId || session.supportBy) return new Response("Not found", { status: 404 });
  const url = new URL(req.url); const what = url.searchParams.get("what") ?? ""; if (!(what in KINDS)) return new Response("Not found", { status: 404 });
  const db = await getDb(); const platform = await getPlatform(); const f = readFilters(Object.fromEntries(url.searchParams)); const money = await currencies(db);
  f.currency = f.currency && money.includes(f.currency) ? f.currency : money.includes(platform.currency) ? platform.currency : money[0] ?? platform.currency;
  const cur = f.currency; let rows: unknown[][] = []; let name = `${KINDS[what as keyof typeof KINDS]}-${cur}`;
  const sums = ["Payments", "Payment volume (school money)", "Paid beyond what was owed", "Commission on", "Commission recorded", "Reversed", "Commission earned", "Owed", "Settled", "Paid back to payers (refunds)", "Commission given back for refunds"];
  const vals = (t: { payments: number; volume: number; excess: number; base: number; gross: number; reversed: number; net: number; owed: number; settled: number; refundedVolume: number; refundedCommission: number }) => [t.payments, amt(t.volume), amt(t.excess), amt(t.base), amt(t.gross), amt(t.reversed), amt(t.net), amt(t.owed), amt(t.settled), amt(t.refundedVolume), amt(t.refundedCommission)];

  if (what === "overview") {
    const ps = periods(f); const [list, shown, all] = await Promise.all([series(db, f), summary(db, { ...f, from: ps.first, to: ps.last }), summary(db, f)]);
    rows = [["Period", "Starts on", "Currency", ...sums], ...list.map((p) => [p.label, p.start, cur, ...vals(p)]), ["The periods above", ps.first, cur, ...vals(shown)], [f.from || f.to ? "The whole date range chosen" : "All time", f.from ?? "", cur, ...vals(all)], [], ["Filters", describe(f)]];
    name += `-${f.group}`;
  } else if (what === "schools") {
    const { rows: list } = await bySchool(db, f, { limit: 100_000 });
    rows = [["School", "Currency", ...sums, "Test payments, not counted", "Latest payment"], ...list.map((x) => [x.name, cur, ...vals(x), x.tests, x.last ?? ""])];
  } else if (what === "monthly") {
    const list = await monthly(db, f);
    rows = [["Month", "School", "Currency", ...sums], ...list.map((x) => [x.month, x.name, cur, ...vals(x)])];
  } else {
    if (f.school) { const [x] = await db.select({ name: s.schools.name }).from(s.schools).where(eq(s.schools.id, f.school)); if (x) name += `-${x.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`; }
    rows = [["Day", "School", "Student", "Invoice", "Receipt", "Provider reference", "Paid through", "Kinds of charge", "Currency", "Paid", "Paid beyond what was owed", "Commission on", "Commission", "School keeps", "Provider's fee", "Fee paid by", "Commission status", "Receipt status", "Terms used", "How it was recorded", "Note", "Paid back (refunds)", "Commission given back", "Commission kept"]];
    for await (const batch of allPayments(db, f)) for (const r of batch) {
      const cats = (r.categories as { type: string; amount: number }[]).filter((c) => c.amount > 0).map((c) => `${CHARGE_TYPES[c.type] ?? c.type} ${amt(c.amount)}`).join("; ");
      const rule = r.rule as { model: string; percent: number; fixed: number; currency: string } | null;
      rows.push([r.paidOn, r.school, r.student ?? "", r.invoice ?? "", r.receipt, r.reference ?? "", CHANNEL[r.channel] ?? r.channel, cats, r.currency, amt(r.gross), amt(r.excess), amt(r.base), amt(r.commission), amt(r.schoolNet),
        !r.online ? "None" : r.feePaidBy ? amt(r.providerFee) : "Not known yet", r.feePaidBy ?? "", STATUSES[statusOf(r)], r.voided ? PAY_STATUSES.cancelled : PAY_STATUSES.paid,
        rule ? `${rule.model === "fixed" ? "" : `${rule.percent}%`}${rule.model === "both" ? " plus " : ""}${rule.model === "percent" ? "" : `${rule.currency} ${amt(rule.fixed)} a payment`}` : "No agreement", r.source === "backfill" ? "Worked out later" : "When paid", r.reverseReason ?? r.note ?? "", amt(r.refunded), amt(r.commissionRefunded), amt(r.status === "reversed" ? 0 : r.commission - r.commissionRefunded)]);
    }
  }
  await audit({ db, user: session.user }, "Exported platform revenue", `${what}: ${describe(f)}`);
  return new Response(toCsv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-${today(ZONE)}.csv"`, "Cache-Control": "no-store" } });

  function describe(x: typeof f) {
    return [`currency ${x.currency}`, x.school && `school ${x.school}`, x.provider && `paid through ${CHANNEL[x.provider]}`, x.type && `kind of charge ${CHARGE_TYPES[x.type]}`, x.from && `from ${x.from}`, x.to && `to ${x.to}`,
      x.status && `commission ${STATUSES[x.status]}`, x.pay && `receipt ${PAY_STATUSES[x.pay]}`, x.q && `search "${x.q}"`, what === "overview" && `${GROUPS[x.group].toLowerCase()}`].filter(Boolean).join(", ");
  }
}
