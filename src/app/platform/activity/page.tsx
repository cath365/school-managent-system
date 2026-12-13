import { desc, eq, isNull, or, sql } from "drizzle-orm";
import { s } from "@/db";
import { Head, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { fmtMoment } from "@/lib/format";
export default async function Activity() {
  const { db, user } = await requireOwner(); const a = s.auditLog; const rows = await db.select({ a, school: s.schools.name }).from(a).leftJoin(s.schools, eq(s.schools.id, a.schoolId)).where(or(isNull(a.schoolId), eq(a.userId, user.id), sql`${a.action} in ('Started free trial','Sent a subscription payment')`)).orderBy(desc(a.createdAt)).limit(200);
  return <><Head title="Activity log" /><section className="card flush"><Table head={["When", "Who", "What", "School", "Details"]} rows={rows.map((r) => [fmtMoment(r.a.createdAt), r.a.userName, r.a.action, r.school, r.a.detail])} /></section></>;
}
