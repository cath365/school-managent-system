import { and, asc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { addLesson, removeLesson } from "@/app/actions/academics";
import { ActionForm, AutoForm, PrintButton, Submit } from "@/components/client";
import { Empty, Head, Input, Select } from "@/components/ui";
import { leadClassIds, requireSchool } from "@/lib/core";
import { formOptions, refOptions } from "@/lib/engine";
import { fmtTime } from "@/lib/format";
import { guard } from "@/lib/nav";
export const metadata = { title: "Timetable" };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export default async function Timetable({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("timetable")); const { t, db, sid } = ctx; const q = await searchParams; const admin = ctx.role === "admin";
  const { classes } = await formOptions(ctx, [{ name: "c", label: "", type: "ref", ref: "classes" }]); const mine = ctx.role === "teacher" && q.view !== "class" && !!ctx.staffId;
  const cls = classes.find((c) => c.id === q.class) ?? classes[0]; const plans = !mine && !!cls && (admin || ctx.role === "teacher"); const leads = admin || (!!cls && (await leadClassIds(ctx)).includes(cls.id)); // a teacher is offered only their own classes
  const rows = !mine && !cls ? [] : await db.select({ l: s.timetable, subject: s.subjects.name, f: s.staff.firstName, n: s.staff.lastName, section: s.sections.name, cls: s.classes.name }).from(s.timetable)
    .innerJoin(s.subjects, eq(s.subjects.id, s.timetable.subjectId)).innerJoin(s.classes, eq(s.classes.id, s.timetable.classId)).leftJoin(s.staff, eq(s.staff.id, s.timetable.staffId)).leftJoin(s.sections, eq(s.sections.id, s.timetable.sectionId))
    .where(and(eq(s.timetable.schoolId, sid), mine ? eq(s.timetable.staffId, ctx.staffId!) : inArray(s.timetable.classId, [cls.id]))).orderBy(asc(s.timetable.startsAt));
  const last = Math.max(5, ...rows.map((r) => r.l.day)); const days = DAYS.slice(0, last);
  const [subjects, staff, sections] = plans ? await Promise.all([refOptions(ctx, "subjects"), refOptions(ctx, "staff"), cls ? db.select({ id: s.sections.id, label: s.sections.name }).from(s.sections).where(and(eq(s.sections.schoolId, sid), eq(s.sections.classId, cls.id))) : []]) : [[], [], []];
  return <><Head title={mine ? t("My timetable") : t("Class timetable")}>{ctx.role === "teacher" && <a className="btn" href={mine ? "?view=class" : "?"}>{t(mine ? "Plan a class timetable" : "My timetable")}</a>}<PrintButton>{t("Print")}</PrintButton></Head>
    {!mine && classes.length > 1 && <AutoForm><input type="hidden" name="view" value="class" /><div><label htmlFor="class">{t("Class")}</label><select id="class" name="class" defaultValue={cls?.id}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div></AutoForm>}
    <section className="card flush">{!mine && cls && <h2>{cls.label}</h2>}{rows.length ? <div className="scroll"><table className="tt"><thead><tr>{days.map((d) => <th key={d}>{t(d)}</th>)}</tr></thead><tbody><tr>{days.map((d, i) => <td key={d} style={{ minWidth: 150 }}>{rows.filter((r) => r.l.day === i + 1).map((r) => <div className="slot" key={r.l.id}><b>{r.subject}</b><span>{fmtTime(r.l.startsAt)}–{fmtTime(r.l.endsAt)}</span><span className="muted">{[mine && r.cls, r.section, !mine && r.f && `${r.f} ${r.n}`, r.l.room].filter(Boolean).join(" · ")}</span>{plans && (leads || r.l.staffId === ctx.staffId) && <ActionForm action={removeLesson} className="no-print"><input type="hidden" name="id" value={r.l.id} /><Submit className="link">{t("Remove")}</Submit></ActionForm>}</div>)}</td>)}</tr></tbody></table></div> : <Empty>{t("No lessons on this timetable yet.")}</Empty>}</section>
    {plans && <section className="card no-print"><h2>{t("Add a lesson")}: {cls.label}</h2><ActionForm action={addLesson}><input type="hidden" name="class" value={cls.id} /><div className="fields"><Select label={t("Subject")} name="subject" options={subjects} blank={t("Choose")} required />{leads ? <Select label={t("Teacher")} name="staff" options={staff} blank={t("Not set")} defaultValue={ctx.role === "teacher" ? ctx.staffId ?? "" : ""} /> : <input type="hidden" name="staff" value={ctx.staffId ?? ""} />}{sections.length > 0 && <Select label={t("Section")} name="section" options={sections} blank={t("Whole class")} />}<Select label={t("Day")} name="day" options={DAYS.map((d, i) => ({ id: String(i + 1), label: t(d) }))} /><Input label={t("Starts at")} name="startsAt" type="time" required /><Input label={t("Ends at")} name="endsAt" type="time" required /><Input label={t("Room")} name="room" /></div><div><Submit>{t("Add lesson")}</Submit></div></ActionForm></section>}
  </>;
}
