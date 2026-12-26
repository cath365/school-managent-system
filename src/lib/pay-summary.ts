import "server-only";
import { and, asc, eq, like, sql } from "drizzle-orm";
import { s } from "@/db";
import type { Ctx } from "./core";
import { round2 } from "./format";

/** One payslip, as the yearly summary needs it. */
export type Slip = { month: string; basic: number; allowances: number; deductions: number; loanRepayment: number; net: number; paidOn: string | null; method: string | null; paye: number; napsa: number; nhima: number; napsaEmployer: number; nhimaEmployer: number };
export type YearTotals = { months: number; basic: number; allowances: number; gross: number; paye: number; napsa: number; nhima: number; napsaEmployer: number; nhimaEmployer: number; deductions: number; loanRepayment: number; net: number; unpaidMonths: number; unpaid: number };
const SUMS = ["basic", "allowances", "paye", "napsa", "nhima", "napsaEmployer", "nhimaEmployer", "deductions", "loanRepayment", "net"] as const;

/** What a worker earned in a year: only paid payslips count as paid; ones prepared but not paid yet are shown on their own. */
export function sumSlips(slips: Slip[]): YearTotals {
  const z: YearTotals = { months: 0, basic: 0, allowances: 0, gross: 0, paye: 0, napsa: 0, nhima: 0, napsaEmployer: 0, nhimaEmployer: 0, deductions: 0, loanRepayment: 0, net: 0, unpaidMonths: 0, unpaid: 0 };
  for (const p of slips) {
    if (!p.paidOn) { z.unpaidMonths++; z.unpaid += p.net; continue; }
    z.months++; for (const k of SUMS) z[k] += p[k];
  }
  for (const k of [...SUMS, "unpaid"] as const) z[k] = round2(z[k]);
  z.gross = round2(z.basic + z.allowances); return z;
}

/** Years that have payslips, newest first, always with this year. A pay year runs January to December, by the month the payslip is for. */
export async function payYears(ctx: Ctx) {
  const rows = await ctx.db.selectDistinct({ y: sql<string>`substr(${s.payslips.month}, 1, 4)` }).from(s.payslips).where(eq(s.payslips.schoolId, ctx.sid));
  return [...new Set([Number(ctx.today.slice(0, 4)), ...rows.map((r) => Number(r.y))])].sort((a, b) => b - a);
}

/** Every worker who had a payslip in the year, with their totals, by name. Workers who have left are kept: they were paid that year. */
export async function yearPay(ctx: Ctx, year: number) {
  const rows = await ctx.db.select({ p: s.payslips, st: { id: s.staff.id, firstName: s.staff.firstName, lastName: s.staff.lastName, staffNo: s.staff.staffNo, status: s.staff.status, momoNumber: s.staff.momoNumber } })
    .from(s.payslips).innerJoin(s.staff, eq(s.staff.id, s.payslips.staffId))
    .where(and(eq(s.payslips.schoolId, ctx.sid), like(s.payslips.month, `${year}-%`))).orderBy(asc(s.staff.firstName), asc(s.staff.lastName), asc(s.payslips.month));
  const by = new Map<string, { staff: (typeof rows)[number]["st"]; slips: Slip[] }>();
  for (const r of rows) { const w = by.get(r.st.id) ?? { staff: r.st, slips: [] }; w.slips.push(r.p); by.set(r.st.id, w); }
  const workers = [...by.values()].map((w) => ({ ...w.staff, name: `${w.staff.firstName} ${w.staff.lastName}`, ...sumSlips(w.slips) }));
  return { workers, total: sumSlips(rows.map((r) => r.p)) };
}

/** One worker's year, month by month, for their printed statement. */
export async function workerYear(ctx: Ctx, staffId: string, year: number) {
  const slips = await ctx.db.select().from(s.payslips).where(and(eq(s.payslips.schoolId, ctx.sid), eq(s.payslips.staffId, staffId), like(s.payslips.month, `${year}-%`))).orderBy(asc(s.payslips.month));
  return { slips, total: sumSlips(slips) };
}

/** A year from the address, or this year. */
export const readYear = (raw: string | undefined, ctx: Ctx) => (/^(19|20)\d\d$/.test(raw ?? "") ? Number(raw) : Number(ctx.today.slice(0, 4)));
