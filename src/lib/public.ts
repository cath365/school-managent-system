import "server-only";
import { eq } from "drizzle-orm";
import { s, type DB } from "@/db";
import { modulesFor, rentState } from "./access";

type School = { planId: string | null; trialEndsAt: Date; paidUntil: Date | null; suspendedAt: Date | null };

/**
 * What a school's public page may offer. Applications and enquiries belong to the front office,
 * so they are open only while the school's plan includes it, the same rule as inside the system.
 */
export async function publicAccess(db: DB, school: School, graceDays: number) {
  const rent = rentState(school, graceDays);
  const [plan] = school.planId ? await db.select({ modules: s.plans.modules }).from(s.plans).where(eq(s.plans.id, school.planId)) : [];
  return { open: rent.open, frontOffice: rent.open && modulesFor(rent.state, plan?.modules).includes("frontoffice") };
}
