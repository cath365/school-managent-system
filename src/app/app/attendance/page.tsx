import { and, asc, count, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { saveAttendance } from "@/app/actions/academics";
import { ActionForm, AutoForm, MarkAll, Submit } from "@/components/client";
import { Key, StatusPick } from "@/components/register";
import { Badge, Empty, Head, Table } from "@/components/ui";
import { requireSchool, type Ctx } from "@/lib/core";
import { formOptions } from "@/lib/engine";
import { fmtDay, isDay } from "@/lib/format";
import { guard } from "@/lib/nav";

export const metadata = { title: "Attendance" };
export default async function Attendance({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("attendance")); if (!ctx.isStaff) return <Family ctx={ctx} />;
  const q = await searchParams; const { t, db, sid } = ctx;
  const { classes } = await formOptions(ctx, [{ name: "c", label: "", type: "ref", ref: "classes" }]);
  const cls = classes.find((c) => c.id === q.class) ?? classes[0]; const day = isDay(q.day) && q.day <= ctx.today ? q.day : ctx.today;
  if (!cls) return <><Head title={t("Attendance register")} /><section className="card"><Empty>{t(ctx.role === "teacher" ? "No classes are assigned to you yet. Ask the administrator." : "Add a class first.")}</Empty></section></>;
  const [students, marks, sections, [holiday]] = await Promise.all([
    db.select().from(s.students).where(and(eq(s.students.schoolId, sid), eq(s.students.classId, cls.id), eq(s.students.status, "active"))).orderBy(asc(s.students.firstName)),
    db.select().from(s.attendance).where(and(eq(s.attendance.schoolId, sid), eq(s.attendance.day, day))),
    db.select().from(s.sections).where(and(eq(s.sections.schoolId, sid), eq(s.sections.classId, cls.id))),
    db.select().from(s.events).where(and(eq(s.events.schoolId, sid), eq(s.events.kind, "holiday"), eq(s.events.startsOn, day))).limit(1),
  ]);
  const by = new Map(marks.map((m) => [m.studentId, m])); const sec = new Map(sections.map((x) => [x.id, x.name])); const list = q.section && sec.has(q.section) ? students.filter((x) => x.sectionId === q.section) : students;
  return <><Head title={t("Attendance register")} />
    <AutoForm><div><label htmlFor="class">{t("Class")}</label><select id="class" name="class" defaultValue={cls.id}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
      {sections.length > 0 && <div><label htmlFor="section">{t("Section")}</label><select id="section" name="section" defaultValue={q.section ?? ""}><option value="">{t("All")}</option>{sections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
      <div><label htmlFor="day">{t("Date")}</label><input id="day" type="date" name="day" defaultValue={day} max={ctx.today} /></div></AutoForm>
    {holiday && <p className="note warn">{t("The calendar shows a holiday on this day")}: {holiday.title}</p>}
    <section className="card flush">{list.length ? <ActionForm key={`${cls.id}${day}${q.section}`} action={saveAttendance} className=""><input type="hidden" name="class" value={cls.id} /><input type="hidden" name="day" value={day} />
      <div className="card-head row between"><div><h2>{cls.label}, {fmtDay(day, ctx.lang)}</h2><Key t={t} /></div><MarkAll value="present">{t("Mark everyone present")}</MarkAll></div>
      <div className="scroll"><table><thead><tr><th>{t("Student")}</th><th>{t("Attendance")}</th><th>{t("Note")}</th></tr></thead><tbody>{list.map((x) => <tr key={x.id}><td><b>{x.firstName} {x.lastName}</b><br /><span className="small muted">{x.admissionNo}{x.sectionId && sec.get(x.sectionId) ? ` · ${sec.get(x.sectionId)}` : ""}</span></td><td><StatusPick id={x.id} value={by.get(x.id)?.status} t={t} name={`${x.firstName} ${x.lastName}`} /></td><td><input name={`n_${x.id}`} defaultValue={by.get(x.id)?.note ?? ""} aria-label={`${t("Note")}: ${x.firstName} ${x.lastName}`} style={{ minWidth: 140 }} /></td></tr>)}</tbody></table></div>
      <div className="card-head" style={{ border: 0, borderTop: "1px solid var(--line)" }}><Submit>{t("Save attendance")}</Submit></div></ActionForm> : <Empty>{t("No active students in this class yet.")}</Empty>}</section></>;
}
async function Family({ ctx }: { ctx: Ctx }) {
  const { t } = ctx; const label: Record<string, string> = { present: "Present", absent: "Absent", late: "Late", excused: "Excused" };
  const data = await Promise.all(ctx.children.map(async (c) => { const w = and(eq(s.attendance.schoolId, ctx.sid), eq(s.attendance.studentId, c.id)); return { c, totals: await ctx.db.select({ status: s.attendance.status, n: count() }).from(s.attendance).where(w).groupBy(s.attendance.status), rows: await ctx.db.select().from(s.attendance).where(w).orderBy(desc(s.attendance.day)).limit(40) }; }));
  return <><Head title={t("Attendance")} />{data.map(({ c, totals, rows }) => <section className="card flush" key={c.id}><div className="card-head"><h2>{c.firstName} {c.lastName}</h2><p className="small muted">{totals.map((x) => `${t(label[x.status])}: ${x.n}`).join(" · ")}</p></div><Table head={[t("Date"), t("Attendance"), t("Note")]} empty={t("No attendance taken yet.")} rows={rows.map((r) => [fmtDay(r.day, ctx.lang), <Badge key="b" value={r.status}>{t(label[r.status])}</Badge>, r.note])} /></section>)}</>;
}
