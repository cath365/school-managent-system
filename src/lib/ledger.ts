import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { s } from "@/db";
import type { Ctx } from "./core";
/** Money in and out per month of a year, on the day it was actually paid. */
export async function ledger(ctx: Ctx, year: string) {
  const { db, sid } = ctx; const by = (t: any, col: any, amount: any, more?: any) => db.select({ m: sql<number>`extract(month from ${col})::int`, n: sql<number>`sum(${amount})::float8` }).from(t).where(and(eq(t.schoolId, sid), sql`extract(year from ${col}) = ${Number(year)}`, more)).groupBy(sql`1`);
  const [fees, other, spent, wages, cats] = await Promise.all([by(s.payments, s.payments.paidOn, s.payments.amount, eq(s.payments.voided, false)), by(s.otherIncome, s.otherIncome.receivedOn, s.otherIncome.amount), by(s.expenses, s.expenses.spentOn, s.expenses.amount, eq(s.expenses.status, "paid")), by(s.payslips, s.payslips.paidOn, s.payslips.net),
    db.select({ name: s.expenseCategories.name, n: sql<number>`sum(${s.expenses.amount})::float8` }).from(s.expenses).leftJoin(s.expenseCategories, eq(s.expenseCategories.id, s.expenses.categoryId)).where(and(eq(s.expenses.schoolId, sid), eq(s.expenses.status, "paid"), sql`extract(year from ${s.expenses.spentOn}) = ${Number(year)}`)).groupBy(s.expenseCategories.name).orderBy(sql`2 desc`)]);
  const months = (rows: { m: number; n: number }[]) => Array.from({ length: 12 }, (_, i) => rows.find((r) => r.m === i + 1)?.n ?? 0); const add = (a: number[], b: number[]) => a.map((x, i) => Math.round((x + b[i]) * 100) / 100); const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const back = months(await by(s.refunds, s.refunds.refundedOn, s.refunds.amount, eq(s.refunds.voided, false))); // fees paid back (refunds), on the day they were paid back
  const f = add(months(fees), back.map((x) => -x)), o = months(other), e = months(spent), w = months(wages); return { income: add(f, o), out: add(e, w), totals: { fees: sum(f), other: sum(o), expenses: sum(e), wages: sum(w) }, cats };
}
export const monthNames = (lang: string) => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(lang, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, i, 1))));
