import "server-only";
import { and, count, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { s } from "@/db";
import type { Ctx } from "./core";

/** Workers, who is away today and leave waiting for an answer, for each department. */
export async function departmentSummary(ctx: Ctx, ids?: string[]) {
  const { db, sid, today } = ctx; const only = (col: any) => (ids ? (ids.length ? inArray(col, ids) : sql`false`) : undefined);
  const deps = await db.select({ id: s.departments.id, name: s.departments.name, description: s.departments.description, headId: s.departments.headId }).from(s.departments).where(and(eq(s.departments.schoolId, sid), only(s.departments.id))).orderBy(s.departments.name);
  const active = and(eq(s.staff.schoolId, sid), eq(s.staff.status, "active"), only(s.staff.departmentId));
  const [workers, present, away, waiting, heads] = await Promise.all([
    db.select({ d: s.staff.departmentId, n: count() }).from(s.staff).where(active).groupBy(s.staff.departmentId),
    db.select({ d: s.staff.departmentId, n: count() }).from(s.staffAttendance).innerJoin(s.staff, eq(s.staff.id, s.staffAttendance.staffId)).where(and(active, eq(s.staffAttendance.day, today), inArray(s.staffAttendance.status, ["present", "late"]))).groupBy(s.staff.departmentId),
    db.select({ d: s.staff.departmentId, n: count() }).from(s.leaves).innerJoin(s.staff, eq(s.staff.id, s.leaves.staffId)).where(and(active, eq(s.leaves.status, "approved"), lte(s.leaves.fromDay, today), gte(s.leaves.toDay, today))).groupBy(s.staff.departmentId),
    db.select({ d: s.staff.departmentId, n: count() }).from(s.leaves).innerJoin(s.staff, eq(s.staff.id, s.leaves.staffId)).where(and(active, eq(s.leaves.status, "pending"))).groupBy(s.staff.departmentId),
    db.select({ id: s.staff.id, f: s.staff.firstName, l: s.staff.lastName }).from(s.staff).where(and(eq(s.staff.schoolId, sid), inArray(s.staff.id, deps.flatMap((d) => d.headId ?? []).concat("00000000-0000-0000-0000-000000000000")))),
  ]);
  const of = (rows: { d: string | null; n: number }[], id: string) => rows.find((r) => r.d === id)?.n ?? 0;
  return deps.map((d) => { const h = heads.find((x) => x.id === d.headId); return { ...d, head: h ? `${h.f} ${h.l}` : null, workers: of(workers, d.id), present: of(present, d.id), away: of(away, d.id), waiting: of(waiting, d.id) }; });
}
/** Who may open a department's dashboard: the administrator, its workers and its head. */
export const mayOpenDepartment = (ctx: Ctx, id: string) => ctx.role === "admin" || ctx.departmentId === id || ctx.headOf.includes(id);
