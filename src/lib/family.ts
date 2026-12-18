import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { s, type DB } from "@/db";
import { notify, type AlertKind } from "./alerts";
import { queueMail, type News } from "./mail";
import { fmtDay } from "./format";
import { translator } from "./i18n";

/* News about a child. It rings the parent (and the student, where it is for them too) and emails the parent.
   Parents without a login still get the email. */

/** "Due date: 19 Dec 2026" in the school's language. */
export const dueText = (day: string, lang: string) => `${translator(lang)("Due date")}: ${fmtDay(day, lang)}`;

type About = { schoolId: string; kind: AlertKind; from: string; skip?: string; student?: boolean };
export async function tellFamily(db: DB, v: About, items: { studentId: string; title: string; href: string }[]) {
  if (!items.length) return; const kids = new Map<string, { name: string; userId: string | null; parentId: string | null; parentUser: string | null }>(); const ids = [...new Set(items.map((i) => i.studentId))];
  for (let i = 0; i < ids.length; i += 1000) for (const k of await db.select({ id: s.students.id, name: s.students.firstName, userId: s.students.userId, parentId: s.parents.id, parentUser: s.parents.userId }).from(s.students).leftJoin(s.parents, eq(s.parents.id, s.students.parentId)).where(and(eq(s.students.schoolId, v.schoolId), eq(s.students.status, "active"), inArray(s.students.id, ids.slice(i, i + 1000))))) kids.set(k.id, k);
  const ring: { userId: string | null; title: string; href: string }[] = []; const same = new Map<string, News & { userId: string | null }>();
  for (const i of items) {
    const k = kids.get(i.studentId); if (!k) continue; if (v.student) ring.push({ userId: k.userId, title: i.title, href: i.href });
    if (!k.parentId) continue; const key = `${k.parentId}|${i.title}|${i.href}`; const had = same.get(key); // two children in one class: one piece of news
    if (had) had.child += `, ${k.name}`; else same.set(key, { parentId: k.parentId, child: k.name, title: i.title, href: i.href, userId: k.parentUser });
  }
  const news = [...same.values()];
  await notify(db, v, [...ring, ...news.map((n) => ({ userId: n.userId, title: `${n.child}: ${n.title}`, href: n.href }))]);
  await queueMail(db, v, news);
}
/** The same news for every student of a class. */
export async function tellClass(db: DB, v: About, classId: string, title: string, href: string) {
  const kids = await db.select({ id: s.students.id }).from(s.students).where(and(eq(s.students.schoolId, v.schoolId), eq(s.students.classId, classId), eq(s.students.status, "active")));
  await tellFamily(db, v, kids.map((k) => ({ studentId: k.id, title, href })));
}
