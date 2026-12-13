"use server";
import { and, eq } from "drizzle-orm";
import { getDb, s } from "@/db";
import { UserError, action, clientIp, getPlatform, str, underLimit } from "@/lib/core";
import { isDay, isUuid } from "@/lib/format";
import { publicAccess } from "@/lib/public";
/** Applications and enquiries are front-office work: they need an open school whose plan includes it. */
async function openSchool(f: FormData) {
  const db = await getDb(); const [school] = await db.select().from(s.schools).where(eq(s.schools.slug, str(f, "slug", 60)));
  if (!school || !(await publicAccess(db, school, (await getPlatform()).graceDays)).frontOffice) throw new UserError("This school can't receive messages here right now.");
  if (!(await underLimit(`public:${await clientIp()}`, 15, 60))) throw new UserError("Too many messages from this connection. Try again in an hour."); return { db, school };
}
export const apply = action(async (f) => {
  const { db, school } = await openSchool(f); if (str(f, "website")) return { ok: "Thank you." }; if (!school.admissionsOpen) throw new UserError("This school isn't taking applications right now.");
  const v = { firstName: str(f, "firstName", 100), lastName: str(f, "lastName", 100), parentName: str(f, "parentName", 120), parentPhone: str(f, "parentPhone", 40) }; if (!v.firstName || !v.lastName || !v.parentName || v.parentPhone.replace(/\D/g, "").length < 7) throw new UserError("Enter the child's name, the parent's name and a phone number.");
  const classId = str(f, "classId", 40); const [cls] = isUuid(classId) ? await db.select().from(s.classes).where(and(eq(s.classes.id, classId), eq(s.classes.schoolId, school.id))) : []; if (!cls) throw new UserError("Choose a class."); const birth = str(f, "birthDate", 10); const gender = str(f, "gender", 10); const email = str(f, "parentEmail", 200).toLowerCase(); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("Enter a full email address, or leave it empty.");
  await db.insert(s.applications).values({ ...v, schoolId: school.id, classId, gender: gender === "female" || gender === "male" ? gender : null, birthDate: isDay(birth) ? birth : null, parentEmail: email || null, address: str(f, "address", 300) || null, previousSchool: str(f, "previousSchool", 200) || null, message: str(f, "message", 3000) || null }); return { ok: "Thank you. The school has your application and will contact you." };
});
export const enquire = action(async (f) => {
  const { db, school } = await openSchool(f); if (str(f, "website")) return { ok: "Thank you." }; const name = str(f, "name", 120); const message = str(f, "message", 3000); const phone = str(f, "phone", 40); const email = str(f, "email", 200).toLowerCase(); if (!name || !message || (!phone && !email)) throw new UserError("Enter your name, your message and a phone number or email.");
  await db.insert(s.enquiries).values({ schoolId: school.id, name, message, phone: phone || null, email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null }); return { ok: "Thank you. The school will reply to you soon." };
});
