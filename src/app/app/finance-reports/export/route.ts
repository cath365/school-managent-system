import { audit, requireSchool } from "@/lib/core";
import { csv } from "@/lib/csv";
import { guard } from "@/lib/nav";
import { METHODS } from "@/lib/resources";
import { ACTIVITY_KINDS, GROUPS, HOW, activity, balances, byPeriod, cashFlow, expenseOverview, feesByClass, feesByMethod, moneyIn, periods, readRange, reconciliation, type Group } from "@/lib/proprietor";

const amt = (n: number) => n.toFixed(2);
const WHAT = ["summary", "periods", "classes", "methods", "categories", "departments", "reconciliation", "cashflow", "balances", "activity"] as const;

/** The financial reports as spreadsheets, for the dates chosen. Only those who may open the reports get one; each download is noted in the activity log. */
export async function GET(req: Request) {
  const ctx = await requireSchool(guard("finance-reports")); const u = new URL(req.url); const p = Object.fromEntries(u.searchParams); const what = p.what as (typeof WHAT)[number];
  if (!WHAT.includes(what)) return new Response("Not found", { status: 404 });
  if (what === "activity" && !["admin", "proprietor"].includes(ctx.role)) return new Response("Not found", { status: 404 }); // the same people as the activity page
  const r = readRange(p, (await periods(ctx)).year); const group = (p.group && p.group in GROUPS ? p.group : "month") as Group; const cur = ctx.school.currency;
  const how = (h: string) => (h.startsWith("hand:") ? `Recorded by hand: ${METHODS[h.slice(5)] ?? h.slice(5)}` : HOW[h] ?? h);
  let rows: unknown[][] = [];
  if (what === "summary") { const x = await moneyIn(ctx, r); rows = [["From", "To", "Currency", "School fees received", "Refunds", "School fees, less refunds", "Other income", "Total income", "Expenses", "Salaries", "Total expenditure", "Income less expenditure"], [r.from, r.to, cur, amt(x.received), amt(x.refunds), amt(x.fees), amt(x.other), amt(x.income), amt(x.expenses), amt(x.salaries), amt(x.out), amt(x.net)]]; }
  else if (what === "periods") rows = [["Period", "From", "To", "Currency", "School fees", "Other income", "Total income", "Expenses", "Salaries", "Total expenditure", "Net"], ...(await byPeriod(ctx, r, group)).map((x) => [x.label, x.from, x.to, cur, amt(x.fees), amt(x.other), amt(x.income), amt(x.expenses), amt(x.salaries), amt(x.out), amt(x.net)])];
  else if (what === "classes") rows = [["Class", "Invoices", "Currency", "Billed", "Paid", "Still owed"], ...(await feesByClass(ctx, r)).map((c) => [c.name ?? "No class", c.invoices, cur, amt(c.billed), amt(c.paid), amt(c.owed)])];
  else if (what === "methods") rows = [["Paid by", "Receipts", "Currency", "Amount"], ...(await feesByMethod(ctx, r)).map((m) => [METHODS[m.method] ?? m.method, m.count, cur, amt(m.sum)])];
  else if (what === "categories" || what === "departments") { const e = await expenseOverview(ctx, r); rows = [[what === "categories" ? "Category" : "Department", "Currency", "Paid"], ...(what === "categories" ? e.byCategory : e.byDepartment).map((x) => [x.name ?? "None", cur, amt(x.sum)])]; }
  else if (what === "reconciliation") rows = [["How it came in", "Receipts", "Currency", "Amount", "Cancelled receipts", "Paid beyond what was owed"], ...(await reconciliation(ctx, r)).map((x) => [how(x.how), x.count, cur, amt(x.sum), x.cancelled, amt(x.excess)])];
  else if (what === "cashflow") { const f = await cashFlow(ctx, r); rows = [["Line", "Currency", "Money in", "Money out", "Net"], ["Opening balance", cur, "", "", amt(f.opening)], ...f.lines.map((l) => [METHODS[l.method] ?? (l.method || "Not stated"), cur, amt(l.in), amt(l.out), amt(l.net)]), ...(f.other ? [["Other income (way of paying not recorded)", cur, amt(f.other), "", amt(f.other)]] : []), ["Closing balance", cur, amt(f.in), amt(f.out), amt(f.closing)]]; }
  else if (what === "balances") rows = [["Student", "Admission number", "Class", "Invoices", "Currency", "Still owed", "Overdue"], ...(await balances(ctx, 100_000)).map((b) => [b.name, b.number, b.cls ?? "", b.invoices, cur, amt(b.owed), amt(b.overdue)])];
  else {
    const kind = p.kind && p.kind in ACTIVITY_KINDS ? p.kind : undefined; const dated = !!(p.from && p.to);
    rows = [["Made", "Last changed", "By", "Record", "Title", "Reference", "Category", "Currency", "Amount", "Status", "Approval level", "Reconciliation"]];
    for (let page = 1; ; page++) {
      const a = await activity(ctx, { kind, from: dated ? r.from : undefined, to: dated ? r.to : undefined, page, per: 1000 });
      rows.push(...a.rows.map((x) => [x.createdAt.toISOString(), x.changedAt.toISOString(), x.by ?? "", ACTIVITY_KINDS[x.kind], x.title, x.reference ?? "", x.kind === "receipt" ? METHODS[x.category ?? ""] ?? x.category ?? "" : x.category ?? "", cur, amt(x.amount), x.status, x.level ?? "", x.check]));
      if (page * a.per >= a.total) break;
    }
  }
  await audit(ctx, "Exported a financial report", `${what}, ${r.from} to ${r.to}`);
  return csv(`${what}-${r.from}-${r.to}`, rows);
}
