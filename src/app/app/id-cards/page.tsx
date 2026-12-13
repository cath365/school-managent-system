import { and, asc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm, PrintButton } from "@/components/client";
import { Empty, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { refOptions } from "@/lib/engine";
import { fmtDay, isUuid } from "@/lib/format";
import { guard } from "@/lib/nav";
import { ROLE_LABEL } from "@/lib/access";
export const metadata = { title: "ID cards" };
export default async function Cards({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("id-cards")); const { t, db, sid } = ctx; const q = await searchParams; const classes = await refOptions(ctx, "classes"); const who = q.class ?? classes[0]?.id ?? "staff"; const [year] = await db.select().from(s.years).where(and(eq(s.years.schoolId, sid), eq(s.years.isCurrent, true)));
  const people = !q.student && who === "staff" ? (await db.select({ st: s.staff, job: s.positions.name }).from(s.staff).leftJoin(s.positions, eq(s.positions.id, s.staff.positionId)).where(and(eq(s.staff.schoolId, sid), eq(s.staff.status, "active"))).orderBy(asc(s.staff.firstName))).map(({ st: x, job }) => ({ id: x.id, name: `${x.firstName} ${x.lastName}`, photo: x.photoId, lines: [job ?? t(ROLE_LABEL[x.role] ?? x.role), `${t("Staff number")}: ${x.staffNo}`, x.phone] }))
    : (await db.select({ x: s.students, c: s.classes.name, p: s.parents.phone }).from(s.students).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).leftJoin(s.parents, eq(s.parents.id, s.students.parentId)).where(and(eq(s.students.schoolId, sid), isUuid(q.student) ? inArray(s.students.id, [q.student]) : and(eq(s.students.status, "active"), isUuid(who) ? eq(s.students.classId, who) : undefined))).orderBy(asc(s.students.firstName))).map(({ x, c, p }) => ({ id: x.id, name: `${x.firstName} ${x.lastName}`, photo: x.photoId, lines: [c, `${t("Admission number")}: ${x.admissionNo}`, x.birthDate && `${t("Born")}: ${fmtDay(x.birthDate, ctx.lang)}`, x.bloodGroup && `${t("Blood group")}: ${x.bloodGroup}`, p && `${t("Parent")}: ${p}`] }));
  return <><Head title={t("ID cards")}><PrintButton>{t("Print")}</PrintButton></Head><div className="no-print"><AutoForm><div><label htmlFor="class">{t("Cards for")}</label><select id="class" name="class" defaultValue={who}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}<option value="staff">{t("Staff")}</option></select></div></AutoForm></div>
    {people.length ? <div className="ids">{people.map((p) => <article className="idc" key={p.id}><header>{ctx.school.logoId && <img src={`/files/${ctx.school.logoId}`} alt="" />}{ctx.school.name}</header><div>{p.photo ? <img className="pic" src={`/files/${p.photo}`} alt="" /> : <span className="pic">{p.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>}<p><b>{p.name}</b>{p.lines.filter(Boolean).map((l, i) => <span key={i}>{l}<br /></span>)}{year && <span className="muted">{t("Valid")} {year.name}</span>}</p></div></article>)}</div> : <section className="card"><Empty>{t("No active students in this class yet.")}</Empty></section>}</>;
}
