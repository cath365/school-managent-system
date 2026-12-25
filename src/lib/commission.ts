import "server-only";
import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { fromCents, percentOf, toCents } from "@/lib/cents";

/** School fees parents paid online, per school and month. A cancelled receipt doesn't count, and neither does money paid beyond what an invoice owed. */
export async function feeShare(db: DB) {
  const p = s.payments; const month = sql<string>`to_char(${p.paidOn}, 'YYYY-MM')`;
  const rows = await db.select({ schoolId: p.schoolId, school: s.schools.name, month, currency: s.momoPayments.currency, total: sql<number>`sum(${p.amount} - ${p.excess})::float8`, n: sql<number>`count(*)::int` })
    .from(p).innerJoin(s.momoPayments, eq(s.momoPayments.paymentId, p.id)).innerJoin(s.schools, eq(s.schools.id, p.schoolId))
    .where(and(eq(p.voided, false), eq(s.momoPayments.status, "paid"), eq(s.momoPayments.kind, "fee"), notInArray(s.momoPayments.provider, ["practice", "manual"])))
    .groupBy(p.schoolId, s.schools.name, month, s.momoPayments.currency).orderBy(desc(month), s.schools.name).limit(200);
  return rows.map((r) => ({ ...r, total: fromCents(toCents(r.total)), share: fromCents(percentOf(toCents(r.total), 1)) }));
}
