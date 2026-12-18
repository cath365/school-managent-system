import Link from "next/link";
import { and, asc, count, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { admit, giveLogin } from "@/app/actions/records";
import { ActionForm, Submit } from "./client";
import { Badge, Table } from "./ui";
import type { Ctx } from "@/lib/core";
import { fmtDay, fmtMoney, fmtMoment } from "@/lib/format";
import { invoiceState } from "@/lib/money";
import { smsLeft, smsMode } from "@/lib/sms";
import { smsNumber } from "@/lib/sms-count";

export async function LoginPanel({ ctx, kind, row }: { ctx: Ctx; kind: "staff" | "students" | "parents"; row: any }) {
  const { t } = ctx; if (ctx.role !== "admin" && !(ctx.role === "teacher" && kind === "students")) return null;
  const [u] = row.userId ? await ctx.db.select().from(s.users).where(and(eq(s.users.id, row.userId), eq(s.users.schoolId, ctx.sid))) : [];
  // The login can also go to the phone by SMS: the person's own, or for a child without one, the parent's.
  const texts = smsMode() !== "off";
  const [p] = texts && kind === "students" && !row.phone && row.parentId ? await ctx.db.select({ phone: s.parents.phone }).from(s.parents).where(and(eq(s.parents.id, row.parentId), eq(s.parents.schoolId, ctx.sid))) : [];
  const phone = texts ? smsNumber(row.phone || p?.phone, ctx.school.country) : null; const left = phone ? await smsLeft(ctx.db, ctx.sid) : 0;
  return <section className="card stack"><h2>{t("Login")}</h2>
    {u ? <p>{t("Signs in as")} <b>{u.login}</b>. {u.lastLoginAt ? `${t("Last sign-in")}: ${fmtMoment(u.lastLoginAt, ctx.tz, ctx.lang)}` : t("Hasn't signed in yet.")}</p> : <p className="muted">{t("This person can't sign in yet.")}</p>}
    <ActionForm action={giveLogin} confirm={u ? t("Give this person a new password? The old one stops working.") : undefined}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={row.id} />
      {phone && (left > 0 ? <label className="check"><input type="checkbox" name="sms" defaultChecked /> {t("Also send it by SMS to")} {phone.replace(/^\+?/, "+")}{p && ` (${t("the parent")})`} <span className="muted small">{left} {t("SMS left")}</span></label>
        : <p className="muted small">{t("To send logins by SMS too, the school needs SMS.")} {ctx.role === "admin" && <Link href="/app/sms#buy">{t("Buy SMS")}</Link>}</p>)}
      <div><Submit className="btn">{t(u ? "Give a new password" : "Create login")}</Submit></div></ActionForm>
  </section>;
}

export async function StudentPanels({ ctx, row }: { ctx: Ctx; row: any }) {
  const { db, sid, t } = ctx; const mine = (tb: any) => and(eq(tb.schoolId, sid), eq(tb.studentId, row.id));
  const money = (n: number) => fmtMoney(n, ctx.school.currency); const seesMoney = ["admin", "accountant"].includes(ctx.role) && ctx.has("finance");
  const [att, invoices, moves, siblings] = await Promise.all([
    db.select({ status: s.attendance.status, n: count() }).from(s.attendance).where(mine(s.attendance)).groupBy(s.attendance.status),
    seesMoney ? db.select().from(s.invoices).where(mine(s.invoices)).orderBy(desc(s.invoices.issuedOn)).limit(8) : [],
    db.select().from(s.promotions).where(mine(s.promotions)).orderBy(desc(s.promotions.createdAt)),
    row.parentId ? db.select().from(s.students).where(and(eq(s.students.schoolId, sid), eq(s.students.parentId, row.parentId))) : [],
  ]);
  const total = att.reduce((a, b) => a + b.n, 0); const n = (k: string) => att.find((a) => a.status === k)?.n ?? 0; const here = n("present") + n("late");
  return <>
    {ctx.has("attendance") && <section className="card stack"><h2>{t("Attendance")}</h2>{total ? <><div className="meter" role="img" aria-label={`${Math.round((here / total) * 100)}%`}><i style={{ width: `${(here / total) * 100}%` }} /></div><p>{Math.round((here / total) * 100)}% {t("attended")}. {t("Present")} {n("present")}, {t("Late").toLowerCase()} {n("late")}, {t("Absent").toLowerCase()} {n("absent")}, {t("Excused").toLowerCase()} {n("excused")}.</p></> : <p className="muted">{t("No attendance taken yet.")}</p>}</section>}
    {seesMoney && <section className="card flush"><div className="card-head row between"><h2>{t("School fees")}</h2><Link className="btn slim" href={`/app/invoices/new?student=${row.id}`}>{t("New invoice")}</Link></div>
      <Table head={[t("Invoice"), t("Due"), { num: t("Total") }, { num: t("Balance") }, t("Status")]} empty={t("No invoices yet.")} rows={invoices.map((i) => { const st = invoiceState(i, ctx.today); return [<Link key="a" href={`/app/invoices/${i.id}`}>{i.number}</Link>, fmtDay(i.dueOn, ctx.lang), money(i.total), money(i.cancelled ? 0 : i.total - i.paid), <Badge key="b" value={st.key}>{t(st.label)}</Badge>]; })} /></section>}
    {siblings.length > 1 && <section className="card"><h2>{t("Brothers and sisters here")}</h2><ul className="stack-s">{siblings.filter((x) => x.id !== row.id).map((x) => <li key={x.id}><Link href={`/app/students/${x.id}`}>{x.firstName} {x.lastName}</Link></li>)}</ul></section>}
    {moves.length > 0 && <section className="card flush"><h2>{t("Class history")}</h2><Table head={[t("Academic session"), t("From"), t("To")]} rows={moves.map((m) => [m.yearName, m.fromClass, m.toClass])} /></section>}
  </>;
}
export async function ParentPanels({ ctx, row }: { ctx: Ctx; row: any }) {
  const kids = await ctx.db.select({ st: s.students, c: s.classes.name }).from(s.students).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.parentId, row.id)));
  return <section className="card flush"><div className="card-head row between"><h2>{ctx.t("Children")}</h2>{["admin", "receptionist", "teacher"].includes(ctx.role) && <Link className="btn slim" href={`/app/students/new?parentId=${row.id}`}>{ctx.t("Add a child")}</Link>}</div><Table head={[ctx.t("Name"), ctx.t("Class")]} empty={ctx.t("No children linked yet.")} rows={kids.map((k) => [<Link key="a" href={`/app/students/${k.st.id}`}>{k.st.firstName} {k.st.lastName}</Link>, k.c])} /></section>;
}
/** The workers of a department, or everyone with a position. */
export async function WorkersPanel({ ctx, by, row }: { ctx: Ctx; by: "departmentId" | "positionId"; row: any }) {
  const { t } = ctx; const opens = ["admin", "accountant", "receptionist"].includes(ctx.role);
  const rows = await ctx.db.select({ st: s.staff, job: s.positions.name, dep: s.departments.name }).from(s.staff).leftJoin(s.positions, eq(s.positions.id, s.staff.positionId)).leftJoin(s.departments, eq(s.departments.id, s.staff.departmentId))
    .where(and(eq(s.staff.schoolId, ctx.sid), eq(s.staff.status, "active"), eq(s.staff[by], row.id))).orderBy(asc(s.positions.name), asc(s.staff.firstName));
  const add = new URLSearchParams(by === "departmentId" ? { departmentId: row.id } : { ...(row.departmentId && { departmentId: row.departmentId }), positionId: row.id });
  return <section className="card flush"><div className="card-head row between"><h2>{t("Workers")} ({rows.length})</h2>{ctx.role === "admin" && <span className="row"><Link className="btn slim" href="/app/staff-placement?show=all">{t("Place workers")}</Link><Link className="btn slim primary" href={`/app/staff/new?${add}`}>{t("Add a worker")}</Link></span>}</div>
    <Table head={[t("Name"), by === "departmentId" ? t("Position") : t("Department")]} empty={t("Nobody works here yet.")} rows={rows.map((r) => { const name = `${r.st.firstName} ${r.st.lastName}`; return [<span key="n">{opens ? <Link href={`/app/staff/${r.st.id}`}><b>{name}</b></Link> : <b>{name}</b>}{row.headId === r.st.id && <> <Badge value="good">{t("Head of department")}</Badge></>}</span>, by === "departmentId" ? r.job ?? t("Not set") : r.dep ?? t("Not set")]; })} /></section>;
}
/** For the administrator: what a teacher teaches, and what is still needed before they can work. */
export async function TeachingPanel({ ctx, row }: { ctx: Ctx; row: any }) {
  const { t, db, sid } = ctx; if (ctx.role !== "admin" || row.role !== "teacher" || row.status !== "active") return null;
  const [subjects, classes] = await Promise.all([
    db.select({ id: s.classSubjects.id, c: s.classes.name, sub: s.subjects.name }).from(s.classSubjects).innerJoin(s.classes, eq(s.classes.id, s.classSubjects.classId)).innerJoin(s.subjects, eq(s.subjects.id, s.classSubjects.subjectId)).where(and(eq(s.classSubjects.schoolId, sid), eq(s.classSubjects.staffId, row.id))).orderBy(asc(s.classes.level), asc(s.subjects.name)),
    db.select({ id: s.classes.id, name: s.classes.name }).from(s.classes).where(and(eq(s.classes.schoolId, sid), eq(s.classes.teacherId, row.id))).orderBy(asc(s.classes.level))]);
  const ready = !!row.userId && (subjects.length > 0 || classes.length > 0);
  return <section className="card flush"><div className="card-head row between"><h2>{t("Teaching")}</h2><span className="row"><Link className="btn slim" href="/app/classes">{t("Make class teacher")}</Link><Link className="btn slim primary" href={`/app/class-subjects/new?staffId=${row.id}`}>{t("Give a class and subject")}</Link></span></div>
    {!ready && <div className="note" style={{ margin: "1rem" }}><b>{t("To let this teacher use their dashboard:")}</b><ol style={{ margin: ".4rem 0 0", paddingLeft: "1.2rem" }}><li>{row.userId ? <s>{t("Create their login below.")}</s> : t("Create their login below.")}</li><li>{subjects.length || classes.length ? <s>{t("Give them at least one class.")}</s> : t("Give them at least one class.")} {t("They can then add students, take attendance, plan the timetable and enter marks for that class.")}</li></ol></div>}
    <Table head={[t("Class"), t("Subject")]} empty={t("No classes are given to this teacher yet.")} rows={[...classes.map((c) => [<b key="c">{c.name}</b>, <Badge key="b" value="good">{t("Class teacher")}</Badge>]), ...subjects.map((x) => [x.c, x.sub])]} /></section>;
}
export function ApplicationPanel({ ctx, row }: { ctx: Ctx; row: any }) {
  const { t } = ctx;
  return <section className="card stack"><h2>{t("Decision")}</h2>{row.studentId ? <p>{t("Admitted.")} <Link href={`/app/students/${row.studentId}`}>{t("Open the student")}</Link></p>
    : <><p className="muted">{t("Admitting creates the student and the parent from this application.")}</p><ActionForm action={admit}><input type="hidden" name="id" value={row.id} /><div><Submit>{t("Admit this student")}</Submit></div></ActionForm></>}</section>;
}
