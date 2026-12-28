import { eq } from "drizzle-orm";
import { s } from "@/db";
import { requireSchool } from "@/lib/core";
import { csv } from "@/lib/csv";
import { guard } from "@/lib/nav";
export async function GET() {
  const ctx = await requireSchool(guard("staff-import"));
  const [p] = await ctx.db.select({ pos: s.positions.name, dep: s.departments.name }).from(s.positions).innerJoin(s.departments, eq(s.departments.id, s.positions.departmentId)).where(eq(s.positions.schoolId, ctx.sid)).limit(1);
  return csv("staff-template", [
    ["first_name", "last_name", "role", "department", "position", "staff_no", "gender", "birth_date", "phone", "email", "address", "qualification", "joined_on", "basic_salary", "allowances", "deductions", "bank_name", "bank_account", "momo_number", "nrc", "tpin", "napsa_no", "nhima_no"],
    ["Joseph", "Banda", "teacher", p?.dep ?? "Teaching", p?.pos ?? "Class teacher", "", "male", "1988-02-14", "0970000002", "joseph@example.com", "5 Church Road", "Diploma in Education", "2024-01-08", "4500", "500", "0", "", "", "0970000002", "", "", "", ""],
  ]);
}
