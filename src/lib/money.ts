import { round2 } from "./format";
import { NO_TAX, statutory, type Pays, type TaxRules } from "./paye";
/** Fee and payroll arithmetic. Pure functions, covered by tests. */
export function invoiceState(i: { total: number; paid: number; dueOn: string; cancelled: boolean }, today: string) {
  if (i.cancelled) return { key: "cancelled", label: "Cancelled" };
  if (i.paid > i.total + 0.004) return { key: "overpaid", label: "Paid more than owed" }; // two payments went through for the same balance
  if (i.paid >= i.total) return { key: "paid", label: "Paid" };
  if (i.dueOn < today) return { key: "overdue", label: "Overdue" };
  return i.paid > 0 ? { key: "partial", label: "Part paid" } : { key: "unpaid", label: "Unpaid" };
}
/** One month's payslip. With tax rules, PAYE, NAPSA and NHIMA come off first, then other deductions, then any loan repayment. */
export function payslipFor(st: { basicSalary: number; allowances: number; deductions: number } & Partial<Pays>, loan: { amount: number; repaid: number; monthlyRepayment: number } | null, tax?: TaxRules | null) {
  const z = tax ? statutory(st.basicSalary, st.allowances, tax, { paysPaye: st.paysPaye ?? true, paysNapsa: st.paysNapsa ?? true, paysNhima: st.paysNhima ?? true }) : NO_TAX;
  const before = round2(st.basicSalary + st.allowances - st.deductions - z.paye - z.napsa - z.nhima);
  // A repayment never takes more than what is owed, or more than the pay itself
  const loanRepayment = loan ? Math.max(0, round2(Math.min(loan.monthlyRepayment, loan.amount - loan.repaid, Math.max(0, before)))) : 0;
  return { basic: st.basicSalary, allowances: st.allowances, deductions: st.deductions, ...z, loanRepayment, net: round2(before - loanRepayment) };
}
