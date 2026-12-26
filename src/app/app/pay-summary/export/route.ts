import { audit, requireSchool } from "@/lib/core";
import { csv } from "@/lib/csv";
import { guard } from "@/lib/nav";
import { readYear, yearPay } from "@/lib/pay-summary";

const amt = (n: number) => n.toFixed(2);

/** The yearly pay summary as a spreadsheet, one line per worker. Each download is noted in the activity log. */
export async function GET(req: Request) {
  const ctx = await requireSchool(guard("pay-summary")); const year = readYear(new URL(req.url).searchParams.get("year") ?? undefined, ctx); const cur = ctx.school.currency;
  const { workers, total } = await yearPay(ctx, year);
  const line = (name: string, no: string, status: string, x: typeof total) => [year, name, no, status, cur, x.months, amt(x.basic), amt(x.allowances), amt(x.gross), amt(x.paye), amt(x.napsa), amt(x.nhima), amt(x.deductions), amt(x.loanRepayment), amt(x.net), x.unpaidMonths, amt(x.unpaid)];
  const rows = [["Year", "Staff member", "Staff number", "Status", "Currency", "Months paid", "Basic salary", "Allowances", "Gross pay", "PAYE", "NAPSA", "NHIMA", "Other deductions", "Loan repayments", "Paid", "Payslips not paid yet", "Not paid yet"],
    ...workers.map((w) => line(w.name, w.staffNo, w.status === "left" ? "Left" : "Active", w)), line("Total", "", "", total)];
  await audit(ctx, "Exported the yearly pay summary", String(year));
  return csv(`pay-summary-${year}`, rows);
}
