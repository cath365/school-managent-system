import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { s } from "@/db";
import { decideLeave } from "@/app/actions/records";
import { ActionForm, Submit } from "@/components/client";
import { Badge, Empty, Head, Table } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/access";
import { requireSchool } from "@/lib/core";
import { addDays, fmtDay, fmtMoney, isUuid } from "@/lib/format";
import { guard, navFor } from "@/lib/nav";
import { departmentSummary, mayOpenDepartment } from "@/lib/team";

/* The kind of work each role does, as menu groups. A department's dashboard links to the work of the people in it. */
const WORK: Record<string, string[]> = {
  teacher: ["Classes", "Attendance", "Learning", "Exams", "Student welfare"], accountant: ["Fees and accounts", "Payroll and leave"], librarian: ["Library"],
  hostel_manager: ["Hostel"], receptionist: ["Students", "Front office"], driver: ["Transport"], admin: ["Students", "Reports", "Settings"], support: ["Inventory"],
};
export const metadata = { title: "Department dashboard" };
export default async function Team({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSchool(guard("team")); const { t, db, sid, today } = ctx; const id = (await params).id;
  if (!isUuid(id)) notFound(); if (!mayOpenDepartment(ctx, id)) redirect("/app/denied");
  const [dep] = await departmentSummary(ctx, [id]); if (!dep) notFound();
  const admin = ctx.role === "admin"; const head = admin || ctx.headOf.includes(id); const office = admin || ctx.role === "receptionist"; const hr = ctx.has("hr");
  const people = await db.select({ st: s.staff, job: s.positions.name }).from(s.staff).leftJoin(s.positions, eq(s.positions.id, s.staff.positionId)).where(and(eq(s.staff.schoolId, sid), eq(s.staff.departmentId, id), eq(s.staff.status, "active"))).orderBy(asc(s.positions.name), asc(s.staff.firstName));
  const ids = people.map((p) => p.st.id); const some = (col: any) => (ids.length ? inArray(col, ids) : sql`false`); const roles = new Set(people.map((p) => p.st.role));
  const [marks, leaves, notices] = await Promise.all([
    db.select().from(s.staffAttendance).where(and(eq(s.staffAttendance.schoolId, sid), eq(s.staffAttendance.day, today), some(s.staffAttendance.staffId))),
    hr ? db.select().from(s.leaves).where(and(eq(s.leaves.schoolId, sid), some(s.leaves.staffId), or(eq(s.leaves.status, "pending"), and(eq(s.leaves.status, "approved"), gte(s.leaves.toDay, today), lte(s.leaves.fromDay, addDays(today, 14)))))).orderBy(asc(s.leaves.fromDay)) : [],
    db.select().from(s.notices).where(and(eq(s.notices.schoolId, sid), eq(s.notices.audience, "department"), eq(s.notices.departmentId, id), lte(s.notices.publishOn, today))).orderBy(desc(s.notices.publishOn)).limit(5),
  ]);
  const name = (staffId: string) => { const p = people.find((x) => x.st.id === staffId)?.st; return p ? `${p.firstName} ${p.lastName}` : ""; };
  const away = (staffId: string) => leaves.some((l) => l.staffId === staffId && l.status === "approved" && l.fromDay <= today && l.toDay >= today);
  const status = (staffId: string) => { if (away(staffId)) return <Badge value="pending">{t("On leave")}</Badge>; const m = marks.find((x) => x.staffId === staffId); return m ? <Badge value={m.status === "absent" ? "overdue" : "good"}>{t(m.status === "absent" ? "Absent" : m.status === "late" ? "Late" : m.status === "excused" ? "Excused" : "Present")}</Badge> : <span className="muted">{t("Not marked")}</span>; };

  /* Figures for the work this department does, shown only to people allowed to see them */
  const n = async (tb: any, ...w: any[]) => (await db.select({ n: count() }).from(tb).where(and(eq(tb.schoolId, sid), ...w)))[0].n; const figures: { label: string; value: string | number; href?: string }[] = [];
  if (roles.has("teacher") && ctx.has("attendance")) figures.push({ label: t("Students here today"), value: `${await n(s.attendance, eq(s.attendance.day, today), inArray(s.attendance.status, ["present", "late"]))} / ${await n(s.students, eq(s.students.status, "active"))}`, href: "/app/attendance-report" });
  if (roles.has("accountant") && ctx.has("finance") && ["admin", "accountant"].includes(ctx.role)) {
    const [[got], [owed]] = await Promise.all([db.select({ n: sql<number>`coalesce(sum(${s.payments.amount}), 0)::float8` }).from(s.payments).where(and(eq(s.payments.schoolId, sid), eq(s.payments.voided, false), gte(s.payments.paidOn, `${today.slice(0, 7)}-01`))), db.select({ n: sql<number>`coalesce(sum(${s.invoices.total} - ${s.invoices.paid}), 0)::float8` }).from(s.invoices).where(and(eq(s.invoices.schoolId, sid), eq(s.invoices.cancelled, false)))]);
    figures.push({ label: t("Fees received this month"), value: fmtMoney(got.n, ctx.school.currency), href: "/app/payments" }, { label: t("Still to pay"), value: fmtMoney(owed.n, ctx.school.currency), href: "/app/fees-due" });
  }
  if (roles.has("librarian") && ctx.has("library")) figures.push({ label: t("Books still out"), value: await n(s.bookLoans, isNull(s.bookLoans.returnedOn)), href: "/app/book-loans" }, { label: t("Overdue"), value: await n(s.bookLoans, isNull(s.bookLoans.returnedOn), sql`${s.bookLoans.dueOn} < ${today}`), href: "/app/book-loans" });
  if (roles.has("hostel_manager") && ctx.has("hostel")) { const [beds] = await db.select({ n: sql<number>`coalesce(sum(${s.hostelRooms.beds}), 0)::int` }).from(s.hostelRooms).where(eq(s.hostelRooms.schoolId, sid)); figures.push({ label: t("Beds taken"), value: `${await n(s.hostelAllocations, sql`(${s.hostelAllocations.toDay} is null or ${s.hostelAllocations.toDay} >= ${today})`)} / ${beds.n}`, href: "/app/hostel-allocations" }); }
  if (roles.has("driver") && ctx.has("transport")) figures.push({ label: t("Students using transport"), value: await n(s.transportAllocations, sql`(${s.transportAllocations.toDay} is null or ${s.transportAllocations.toDay} >= ${today})`), href: "/app/transport-allocations" });
  if (roles.has("receptionist") && ctx.has("frontoffice")) figures.push({ label: t("New enquiries"), value: await n(s.enquiries, eq(s.enquiries.status, "new")), href: "/app/enquiries?status=new" });
  const groups = new Set([...roles].flatMap((r) => WORK[r] ?? [])); const work = navFor(ctx).filter((g) => groups.has(g.label));
  const waiting = leaves.filter((l) => l.status === "pending"); const coming = leaves.filter((l) => l.status === "approved");

  return <><Head title={dep.name} back={admin ? "/app/team" : undefined} backLabel={t("Department dashboards")}>
      {(office || ctx.departmentId === id) && <Link className="btn" href={`/app/messages?box=new&group=d:${id}`}>{t("Write to the department")}</Link>}
      {office && <Link className="btn" href={`/app/notices/new?audience=department&departmentId=${id}`}>{t("Post a notice")}</Link>}
      {admin && <Link className="btn" href={`/app/departments/${id}/edit`}>{t("Edit")}</Link>}
      {admin && <Link className="btn primary" href={`/app/staff/new?departmentId=${id}`}>{t("Add a worker")}</Link>}
    </Head>
    <p className="muted">{dep.description ? `${dep.description} · ` : ""}{t("Head of department")}: <b>{dep.head ?? t("Not set")}</b></p>
    <div className="tiles">
      <div className="tile green"><b>{dep.workers}</b><span>{t("Workers")}</span><small>{t("In this department")}</small></div>
      <div className="tile sky"><b>{dep.present}</b><span>{t("Present today")}</span><small>{t("Staff attendance")}</small></div>
      <div className="tile coral"><b>{dep.away}</b><span>{t("Away today")}</span><small>{t("On approved leave")}</small></div>
      {hr && <div className="tile blue"><b>{dep.waiting}</b><span>{t("Leave requests")}</span><small>{t("Waiting for an answer")}</small></div>}
    </div>
    {figures.length > 0 && <section className="card"><h2>{t("Our work today")}</h2><dl className="facts">{figures.map((f) => <div key={f.label}><dt>{f.label}</dt><dd className="big">{f.href ? <Link href={f.href}>{f.value}</Link> : f.value}</dd></div>)}</dl></section>}
    <div className="grid-2">
      <section className="card flush"><div className="card-head row between"><h2>{t("Workers")}</h2>{admin && <Link className="btn slim" href="/app/staff-placement?show=all">{t("Place workers")}</Link>}</div>
        <Table head={[t("Name"), t("Position"), t("Phone"), t("Today")]} empty={t("Nobody works here yet.")} rows={people.map(({ st, job }) => [<span key="n">{admin ? <Link href={`/app/staff/${st.id}`}><b>{st.firstName} {st.lastName}</b></Link> : <b>{st.firstName} {st.lastName}</b>}{dep.headId === st.id && <> <Badge value="good">{t("Head")}</Badge></>}<br /><span className="small muted">{t(ROLE_LABEL[st.role] ?? st.role)}</span></span>, job ?? t("Not set"), st.phone ? <a key="p" href={`tel:${st.phone}`}>{st.phone}</a> : "", status(st.id)])} /></section>
      <div className="stack">
        {hr && <section className="card flush"><h2>{t("Leave requests")}</h2>{waiting.length ? <div className="feed">{waiting.map((l) => <div key={l.id} className="stack-s"><span><b>{name(l.staffId)}</b> · {fmtDay(l.fromDay, ctx.lang)} – {fmtDay(l.toDay, ctx.lang)}</span>{l.reason && <span className="small muted">{l.reason}</span>}
          {head && l.staffId !== ctx.staffId ? <ActionForm action={decideLeave} className="row"><input type="hidden" name="id" value={l.id} /><input name="reply" placeholder={t("Reply (optional)")} aria-label={t("Reply (optional)")} style={{ flex: "1 1 10rem", minHeight: 36 }} /><Submit className="btn slim primary" name="decision" value="approved">{t("Approve")}</Submit><Submit className="btn slim danger" name="decision" value="rejected">{t("Turn down")}</Submit></ActionForm> : <span><Badge value="pending">{t("Waiting")}</Badge></span>}</div>)}</div> : <Empty>{t("No leave requests waiting.")}</Empty>}</section>}
        {hr && <section className="card flush"><h2>{t("Away soon")}</h2>{coming.length ? <div className="feed">{coming.map((l) => <div key={l.id}><b>{name(l.staffId)}</b><span className="small muted">{fmtDay(l.fromDay, ctx.lang)} – {fmtDay(l.toDay, ctx.lang)}</span></div>)}</div> : <Empty>{t("Nobody is away in the next two weeks.")}</Empty>}</section>}
        <section className="card flush"><div className="card-head row between"><h2>{t("Department notices")}</h2>{office && <Link className="btn slim" href={`/app/notices/new?audience=department&departmentId=${id}`}>{t("Post a notice")}</Link>}</div>{notices.length ? <div className="feed">{notices.map((x) => <Link key={x.id} href={`/app/notices/${x.id}`} style={{ textDecoration: "none", color: "inherit" }}><b>{x.title}</b><span className="small muted">{fmtDay(x.publishOn, ctx.lang)}</span></Link>)}</div> : <Empty>{t("No notices yet.")}</Empty>}</section>
      </div>
    </div>
    {work.length > 0 && <section className="card stack"><h2>{t("Our work")}</h2>{work.map((g) => <div key={g.label} className="stack-s"><h3 className="small muted">{t(g.label)}</h3><div className="actions">{g.items.map((i) => <Link key={i.href} href={i.href}>{t(i.label)}</Link>)}</div></div>)}</section>}
  </>;
}
