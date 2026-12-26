import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { audit, requireSchool } from "@/lib/core";
import { csv } from "@/lib/csv";
import { guard } from "@/lib/nav";
import { remitTotals } from "@/lib/paye";

const amt = (n: number) => n.toFixed(2);

/** A month's PAYE, NAPSA and NHIMA, one line per worker, to fill in the returns to ZRA, NAPSA and NHIMA. Each download is noted in the activity log. */
export async function GET(req: Request) {
  const ctx = await requireSchool(guard("payroll")); const raw = new URL(req.url).searchParams.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : ctx.today.slice(0, 7);
  const rows = await ctx.db.select({ p: s.payslips, st: s.staff }).from(s.payslips).innerJoin(s.staff, eq(s.staff.id, s.payslips.staffId))
    .where(and(eq(s.payslips.schoolId, ctx.sid), eq(s.payslips.month, month))).orderBy(asc(s.staff.firstName), asc(s.staff.lastName));
  const z = remitTotals(rows.map((r) => r.p)); const gross = rows.reduce((n, r) => n + r.p.basic + r.p.allowances, 0); const basic = rows.reduce((n, r) => n + r.p.basic, 0);
  const out = [["Month", "Staff member", "Staff number", "NRC", "TPIN", "NAPSA number", "NHIMA number", "Currency", "Basic salary", "Gross pay", "PAYE", "NAPSA (worker)", "NAPSA (school)", "NHIMA (worker)", "NHIMA (school)", "Paid"],
    ...rows.map(({ p, st }) => [month, `${st.firstName} ${st.lastName}`, st.staffNo, st.nrc ?? "", st.tpin ?? "", st.napsaNo ?? "", st.nhimaNo ?? "", ctx.school.currency, amt(p.basic), amt(p.basic + p.allowances), amt(p.paye), amt(p.napsa), amt(p.napsaEmployer), amt(p.nhima), amt(p.nhimaEmployer), p.paidOn ?? "Not paid"]),
    [month, "Total", "", "", "", "", "", ctx.school.currency, amt(basic), amt(gross), amt(z.paye), amt(z.napsa), amt(z.napsaEmployer), amt(z.nhima), amt(z.nhimaEmployer), ""]];
  await audit(ctx, "Exported payroll taxes", month);
  return csv(`payroll-taxes-${month}`, out);
}
