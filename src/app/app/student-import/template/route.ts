import { and, asc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { requireSchool, teacherClassIds } from "@/lib/core";
import { csv } from "@/lib/csv";
import { guard } from "@/lib/nav";
export async function GET() {
  const ctx = await requireSchool(guard("student-import")); const mine = await teacherClassIds(ctx); const [c] = await ctx.db.select().from(s.classes).where(and(eq(s.classes.schoolId, ctx.sid), mine?.length ? inArray(s.classes.id, mine) : undefined)).orderBy(asc(s.classes.level)).limit(1);
  return csv("students-template", [["first_name", "last_name", "class", "section", "admission_no", "gender", "birth_date", "phone", "address", "parent_name", "parent_phone", "parent_email"], ["Amina", "Juma", c?.name ?? "Grade 1", "", "", "female", "2015-04-30", "", "12 Lake Road", "Rose Juma", "0700000001", "rose@example.com"]]);
}
