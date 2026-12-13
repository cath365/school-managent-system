import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { rentState } from "./access";
export const STATE_LABEL: Record<string, string> = { trial: "Free trial", active: "Paying", grace: "Payment due", expired: "Ended", suspended: "Paused" };
export async function allSchools(db: DB, graceDays: number) {
  const rows = await db.select({ x: s.schools, plan: s.plans, students: sql<number>`(select count(*) from students st where st.school_id = ${s.schools.id} and st.status = 'active')::int`, seen: sql<string | null>`(select max(u.last_login_at) from users u where u.school_id = ${s.schools.id})` }).from(s.schools).leftJoin(s.plans, eq(s.plans.id, s.schools.planId)).orderBy(desc(s.schools.createdAt));
  return rows.map((r) => ({ ...r, rent: rentState(r.x, graceDays) }));
}
