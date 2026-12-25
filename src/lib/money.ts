import { round2 } from "./format";
/** Fee and payroll arithmetic. Pure functions, covered by tests. */
export function invoiceState(i: { total: number; paid: number; dueOn: string; cancelled: boolean }, today: string) {
  if (i.cancelled) return { key: "cancelled", label: "Cancelled" };
  if (i.paid > i.total + 0.004) return { key: "overpaid", label: "Paid more than owed" }; // two payments went through for the same balance
  if (i.paid >= i.total) return { key: "paid", label: "Paid" };
  if (i.dueOn < today) return { key: "overdue", label: "Overdue" };
  return i.paid > 0 ? { key: "partial", label: "Part paid" } : { key: "unpaid", label: "Unpaid" };
}
export function payslipFor(st: { basicSalary: number; allowances: number; deductions: number }, loan: { amount: number; repaid: number; monthlyRepayment: number } | null) {
  const before = round2(st.basicSalary + st.allowances - st.deductions);
  // A repayment never takes more than what is owed, or more than the pay itself
  const loanRepayment = loan ? Math.max(0, round2(Math.min(loan.monthlyRepayment, loan.amount - loan.repaid, Math.max(0, before)))) : 0;
  return { basic: st.basicSalary, allowances: st.allowances, deductions: st.deductions, loanRepayment, net: round2(before - loanRepayment) };
}
