import { and, asc, between, eq } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm, PrintButton } from "@/components/client";
import { Empty, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { formOptions } from "@/lib/engine";
import { addDays, fmtMonth, weekday } from "@/lib/format";
import { guard } from "@/lib/nav";
export const metadata = { title: "Attendance report" };
const SHORT: Record<string, string> = { present: "P", absent: "A", late: "L", excused: "E" };
export default async function Report({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("attendance-report")); const { t } = ctx; const q = await searchParams;
  const { classes } = await formOptions(ctx, [{ name: "c", label: "", type: "ref", ref: "classes" }]); const cls = classes.find((c) => c.id === q.class) ?? classes[0];
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month ?? "") ? q.month! : ctx.today.slice(0, 7); const days: string[] = []; for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  const [students, rows] = cls ? await Promise.all([ctx.db.select().from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, cls.id), eq(s.students.status, "active"))).orderBy(asc(s.students.firstName)), ctx.db.select().from(s.attendance).where(and(eq(s.attendance.schoolId, ctx.sid), eq(s.attendance.classId, cls.id), between(s.attendance.day, days[0], days.at(-1)!)))]) : [[], []];
  const by = new Map(rows.map((r) => [`${r.studentId}${r.day}`, r.status]));
  return <><Head title={t("Attendance report")}><PrintButton>{t("Print")}</PrintButton></Head>
    <AutoForm><div><label htmlFor="class">{t("Class")}</label><select id="class" name="class" defaultValue={cls?.id}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div><div><label htmlFor="month">{t("Month")}</label><input id="month" type="month" name="month" defaultValue={month} /></div></AutoForm>
    <section className="card flush"><h2>{cls?.label}, {fmtMonth(month, ctx.lang)}</h2>{students.length ? <div className="scroll"><table className="small"><thead><tr><th>{t("Student")}</th>{days.map((d) => <th key={d} style={{ padding: ".4rem .3rem", textAlign: "center", opacity: weekday(d) > 5 ? .45 : 1 }}>{Number(d.slice(8))}</th>)}<th className="num">%</th></tr></thead>
      <tbody>{students.map((x) => { const st = days.map((d) => by.get(x.id + d)); const taken = st.filter(Boolean).length; const here = st.filter((v) => v === "present" || v === "late").length; return <tr key={x.id}><td style={{ whiteSpace: "nowrap" }}>{x.firstName} {x.lastName}</td>{st.map((v, i) => <td key={i} style={{ padding: ".4rem .3rem", textAlign: "center", fontWeight: v === "absent" ? 700 : 400, color: v === "absent" ? "var(--bad)" : undefined }}>{v ? SHORT[v] : ""}</td>)}<td className="num"><b>{taken ? Math.round((here / taken) * 100) : ""}</b></td></tr>; })}</tbody></table></div> : <Empty>{t("No active students in this class yet.")}</Empty>}</section></>;
}
