import "server-only";
import { and, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { s } from "@/db";
import { teacherClassIds, type Ctx } from "./core";
import { ALL_STAFF_ROLES, isWorkerRole } from "./access";

/** Who this person may write to. Every worker reaches every other worker. The proprietor reaches the administrator and accountants, who can answer. Families reach the office and their own teachers; teachers also reach their own classes; drivers and support staff reach staff only. */
export async function mayWriteTo(ctx: Ctx): Promise<SQL> {
  const { db, sid } = ctx; const base = and(eq(s.users.schoolId, sid), eq(s.users.active, true), ne(s.users.id, ctx.user.id))!;
  const none = "00000000-0000-0000-0000-000000000000"; const ids = (a: string[]) => (a.length ? a : [none]);
  if (ctx.role === "teacher") {
    const cls = ids((await teacherClassIds(ctx)) ?? []);
    const inClass = and(eq(s.students.schoolId, sid), inArray(s.students.classId, cls));
    return and(base, or(inArray(s.users.role, ALL_STAFF_ROLES), inArray(s.users.id, db.select({ id: sql<string>`${s.students.userId}` }).from(s.students).where(and(inClass, sql`${s.students.userId} is not null`))),
      inArray(s.users.id, db.select({ id: sql<string>`${s.parents.userId}` }).from(s.parents).innerJoin(s.students, eq(s.students.parentId, s.parents.id)).where(and(inClass, sql`${s.parents.userId} is not null`)))))!;
  }
  if (ctx.role === "proprietor") return and(base, inArray(s.users.role, ["admin", "accountant"]))!; // the people who keep the school's money
  if (isWorkerRole(ctx.role)) return and(base, inArray(s.users.role, ctx.role === "accountant" ? [...ALL_STAFF_ROLES, "proprietor"] : [...ALL_STAFF_ROLES]))!; // staff, not families; accountants also answer the proprietor
  if (!ctx.isStaff) {
    const cls = ids(ctx.children.flatMap((c) => c.classId ?? []));
    const teachers = db.select({ id: sql<string>`${s.staff.userId}` }).from(s.staff).where(and(eq(s.staff.schoolId, sid), sql`${s.staff.userId} is not null`,
      or(inArray(s.staff.id, db.select({ id: sql<string>`${s.classSubjects.staffId}` }).from(s.classSubjects).where(and(inArray(s.classSubjects.classId, cls), sql`${s.classSubjects.staffId} is not null`))), inArray(s.staff.id, db.select({ id: sql<string>`${s.classes.teacherId}` }).from(s.classes).where(and(inArray(s.classes.id, cls), sql`${s.classes.teacherId} is not null`))))));
    return and(base, or(inArray(s.users.role, ["admin", "receptionist", "accountant"]), inArray(s.users.id, teachers)))!;
  }
  return base;
}
export const searchUsers = async (ctx: Ctx, q: string) => ctx.db.select({ id: s.users.id, name: s.users.name, role: s.users.role }).from(s.users).where(and(await mayWriteTo(ctx), q ? ilike(s.users.name, `%${q.replace(/[\\%_]/g, "\\$&")}%`) : undefined)).orderBy(s.users.name).limit(20);
