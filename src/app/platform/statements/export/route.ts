import { getDb } from "@/db";
import { audit, getSession } from "@/lib/core";
import { toCsv } from "@/lib/csv";
import { isUuid, today } from "@/lib/format";
import { fromCents } from "@/lib/cents";
import { PAY_METHODS, STATES, ZONE, isMonth, leftCents, stateOf, statementList, statementView } from "@/lib/statements";

const amt = (n: number) => n.toFixed(2);
const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Statements as a spreadsheet: the list (with the filters of the page), or one statement's lines and payments. For the platform owner only. */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session || session.user.role !== "owner" || session.user.schoolId || session.supportBy) return new Response("Not found", { status: 404 });
  const url = new URL(req.url); const q = (k: string) => url.searchParams.get(k) ?? ""; const db = await getDb(); let rows: unknown[][]; let name: string;
  if (q("what") === "lines") {
    const v = isUuid(q("id")) ? await statementView(db, q("id")) : null; if (!v) return new Response("Not found", { status: 404 });
    const { st } = v; name = `statement-${slug(v.school.name)}-${st.number}`;
    rows = [["Statement", "School", "Month", "Currency", "Line", "Day", "What", "Amount"], ...v.lines.map((l) => [st.number, v.school.name, st.month, st.currency, l.kind, l.paidOn ?? "", l.detail, amt(l.amount)]),
      [], ["Commission this month", "", "", st.currency, "", "", "", amt(st.charges)], ["Adjustments", "", "", st.currency, "", "", "", amt(st.adjustments)], ["Credit brought forward", "", "", st.currency, "", "", "", amt(st.credit)], ["Total", "", "", st.currency, "", "", "", amt(st.total)], ["Paid", "", "", st.currency, "", "", "", amt(st.paid)],
      [], ["Payment day", "Paid by", "Reference", "How it came", "Status", "Amount"], ...v.pays.map((p) => [p.paidOn, PAY_METHODS[p.method] ?? p.method, p.reference ?? "", p.source, p.status, amt(p.amount)])];
  } else if (q("what") === "list") {
    const status = q("status") in STATES ? q("status") : null; const month = isMonth(q("month")) ? q("month") : null; const school = isUuid(q("school")) ? q("school") : null;
    const list = await statementList(db, { schoolId: school, month, status, limit: 100_000 }); name = `statements${month ? `-${month}` : ""}`;
    rows = [["Statement", "School", "Month", "Currency", "Issued on", "Due on", "Payments billed", "Commission", "Adjustments", "Credit brought forward", "Total", "Paid", "Left to pay", "Status", "Settled at"],
      ...list.map(({ st, school: n }) => [st.number, n, st.month, st.currency, st.issuedOn, st.dueOn, st.payments, amt(st.charges), amt(st.adjustments), amt(st.credit), amt(st.total), amt(st.paid), st.status === "cancelled" ? "" : amt(fromCents(leftCents(st))), STATES[stateOf(st)], st.settledAt?.toISOString() ?? ""])];
  } else return new Response("Not found", { status: 404 });
  await audit({ db, user: session.user }, "Exported commission statements", name);
  return new Response(toCsv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-${today(ZONE)}.csv"`, "Cache-Control": "no-store" } });
}
