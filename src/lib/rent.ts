import "server-only";
import { inArray } from "drizzle-orm";
import { s, type DB } from "@/db";
import { movedTime, nextPeriod, type Cycle } from "./access";

type School = { planId: string | null; trialEndsAt: Date; paidUntil: Date | null; suspendedAt: Date | null };
/** The time a payment buys. When it is for another plan, the note says what happened to the time that was left. */
export async function periodFor(db: DB, school: School, planId: string | null, cycle: Cycle) {
  const ids = [school.planId, planId].filter((x): x is string => !!x);
  const plans = ids.length ? await db.select().from(s.plans).where(inArray(s.plans.id, ids)) : [];
  const from = plans.find((p) => p.id === school.planId); const to = plans.find((p) => p.id === planId); const now = new Date();
  const moved = movedTime(school, from, to, now);
  return { ...nextPeriod(school, cycle, now, moved), note: moved ? `${moved.daysBefore} days of ${from!.name} became ${moved.daysAfter} days of ${to!.name}` : null };
}
