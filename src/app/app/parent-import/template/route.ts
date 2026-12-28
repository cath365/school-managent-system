import { asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { requireSchool } from "@/lib/core";
import { csv } from "@/lib/csv";
import { guard } from "@/lib/nav";
export async function GET() {
  const ctx = await requireSchool(guard("parent-import")); const [k] = await ctx.db.select({ no: s.students.admissionNo }).from(s.students).where(eq(s.students.schoolId, ctx.sid)).orderBy(asc(s.students.admissionNo)).limit(1);
  return csv("parents-template", [["name", "relation", "phone", "email", "occupation", "address", "children"], ["Rose Juma", "mother", "0970000001", "rose@example.com", "Nurse", "12 Lake Road", k?.no ?? "0001"]]);
}
