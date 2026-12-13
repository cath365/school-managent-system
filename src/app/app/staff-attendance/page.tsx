import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { saveStaffAttendance } from "@/app/actions/academics";
import { ActionForm, AutoForm, MarkAll, Submit } from "@/components/client";
import { Key, StatusPick } from "@/components/register";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { ROLE_LABEL } from "@/lib/access";
import { fmtDay, isDay } from "@/lib/format";
import { guard } from "@/lib/nav";
export const metadata = { title: "Staff attendance" };
export default async function StaffAttendance({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("staff-attendance")); const { t } = ctx; const d = (await searchParams).day; const day = isDay(d) && d <= ctx.today ? d : ctx.today;
  const [list, marks] = await Promise.all([ctx.db.select().from(s.staff).where(and(eq(s.staff.schoolId, ctx.sid), eq(s.staff.status, "active"))).orderBy(asc(s.staff.firstName)), ctx.db.select().from(s.staffAttendance).where(and(eq(s.staffAttendance.schoolId, ctx.sid), eq(s.staffAttendance.day, day)))]);
  const by = new Map(marks.map((m) => [m.staffId, m]));
  return <><Head title={t("Staff attendance")} /><AutoForm><div><label htmlFor="day">{t("Date")}</label><input id="day" type="date" name="day" defaultValue={day} max={ctx.today} /></div></AutoForm>
    <section className="card flush"><ActionForm key={day} action={saveStaffAttendance} className=""><input type="hidden" name="day" value={day} /><div className="card-head row between"><div><h2>{fmtDay(day, ctx.lang)}</h2><Key t={t} /></div><MarkAll value="present">{t("Mark everyone present")}</MarkAll></div>
      <div className="scroll"><table><thead><tr><th>{t("Name")}</th><th>{t("Attendance")}</th><th>{t("Note")}</th></tr></thead><tbody>{list.map((x) => <tr key={x.id}><td><b>{x.firstName} {x.lastName}</b><br /><span className="small muted">{t(ROLE_LABEL[x.role] ?? x.role)}</span></td><td><StatusPick id={x.id} value={by.get(x.id)?.status} t={t} name={`${x.firstName} ${x.lastName}`} /></td><td><input name={`n_${x.id}`} defaultValue={by.get(x.id)?.note ?? ""} aria-label={`${t("Note")}: ${x.firstName}`} style={{ minWidth: 140 }} /></td></tr>)}</tbody></table></div>
      <div className="card-head" style={{ border: 0, borderTop: "1px solid var(--line)" }}><Submit>{t("Save attendance")}</Submit></div></ActionForm></section></>;
}
