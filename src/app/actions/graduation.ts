"use server";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { requireSchool } from "@/lib/core";
import { isUuid } from "@/lib/format";
import type { Graduate } from "@/lib/graduation";
import { guard } from "@/lib/nav";

/** The pupils of the ticked classes, and of classes that have already graduated ("2026:class"). */
export async function graduationPupils(classes: string[], past: string[]): Promise<Omit<Graduate, "on">[]> {
  const ctx = await requireSchool(guard("graduation")); const { db, sid } = ctx; const list = (x: unknown) => (Array.isArray(x) ? x.map(String).slice(0, 60) : []);
  const now = list(classes).filter(isUuid); const before = list(past).map((x) => x.split(":")).filter(([y, c]) => /^\d{4}$/.test(y) && isUuid(c)); const ids = [...new Set([...now, ...before.map(([, c]) => c)])]; if (!ids.length) return [];
  const rows = await db.select({ x: s.students, cls: s.classes.name, level: s.classes.level }).from(s.students).innerJoin(s.classes, eq(s.classes.id, s.students.classId)).where(and(eq(s.students.schoolId, sid), inArray(s.students.classId, ids), inArray(s.students.status, ["active", "alumni"]))).orderBy(asc(s.classes.level), asc(s.classes.name), asc(s.students.firstName), asc(s.students.lastName));
  const picked = rows.filter(({ x }) => (x.status === "active" ? now.includes(x.classId!) : before.some(([y, c]) => c === x.classId && Number(y) === x.graduationYear)));
  const gone = picked.filter(({ x }) => x.status === "alumni").map(({ x }) => x.id);
  const [[year], moves] = await Promise.all([db.select().from(s.years).where(and(eq(s.years.schoolId, sid), eq(s.years.isCurrent, true))), gone.length ? db.select({ id: s.promotions.studentId, year: s.promotions.yearName }).from(s.promotions).where(and(eq(s.promotions.schoolId, sid), eq(s.promotions.outcome, "graduated"), inArray(s.promotions.studentId, gone))).orderBy(desc(s.promotions.createdAt)) : []]);
  return picked.map(({ x, cls }) => ({ key: x.id, id: x.id, name: `${x.firstName} ${x.lastName}`.trim(), cls, no: x.admissionNo, born: x.birthDate ?? "", joined: x.admittedOn ?? "", session: x.status === "alumni" ? (moves.find((m) => m.id === x.id)?.year ?? String(x.graduationYear ?? "")) : (year?.name ?? ""), ...(x.photoId && { photo: x.photoId }) }));
}
