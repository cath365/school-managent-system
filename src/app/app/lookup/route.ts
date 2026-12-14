import { and, eq, inArray, ilike, sql } from "drizzle-orm";
import { s } from "@/db";
import { requireSchool, teacherClassIds } from "@/lib/core";
import { like, refOptions } from "@/lib/engine";
import { searchUsers } from "@/lib/people";
import { ROLE_LABEL } from "@/lib/access";

/** Search-as-you-type for long lists. Staff only; teachers find only their own students. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams; const kind = p.get("kind") ?? ""; const q = (p.get("q") ?? "").slice(0, 80);
  if (kind === "users") { const c = await requireSchool(); return Response.json((await searchUsers(c, q)).map((u) => ({ id: u.id, label: `${u.name} (${c.t(ROLE_LABEL[u.role])})` }))); }
  const ctx = await requireSchool({ roles: ["admin", "teacher", "accountant", "librarian", "receptionist", "hostel_manager"] });
  if (kind === "students" && ctx.role === "teacher") {
    const ids = (await teacherClassIds(ctx)) ?? [];
    const rows = ids.length ? await ctx.db.select().from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.status, "active"), inArray(s.students.classId, ids),
      ilike(sql`concat_ws(' ', ${s.students.firstName}, ${s.students.lastName}, ${s.students.admissionNo})`, like(q)))).orderBy(s.students.firstName).limit(20) : [];
    return Response.json(rows.map((r) => ({ id: r.id, label: `${r.firstName} ${r.lastName} (${r.admissionNo})` })));
  }
  const allowed: Record<string, string[] | undefined> = { students: undefined, books: undefined, parents: ["admin", "receptionist", "teacher"] };
  if (!(kind in allowed) || (allowed[kind] && !allowed[kind]!.includes(ctx.role))) return Response.json([], { status: 403 });
  if (kind === "books" && !ctx.has("library")) return Response.json([], { status: 403 });
  return Response.json(await refOptions(ctx, kind as "students", { q: q || undefined, limit: 20 }));
}
