import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, count, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { CalendarClock, ClipboardCheck, HeartHandshake, KeyRound, MonitorCheck, NotebookPen, PenLine, Send, Upload, UserPlus, BookOpen, CalendarCheck, GraduationCap, Mail, MessageSquare, Presentation, Users, Wallet, Calculator, AlertCircle, ClipboardList, Receipt } from "lucide-react";
import { s } from "@/db";
import { Columns } from "@/components/client";
import { MonthGrid, gridFor } from "@/components/calendar";
import { Badge, Empty, Head, Table } from "@/components/ui";
import { requireSchool, teacherClassIds } from "@/lib/core";
import { listRows } from "@/lib/engine";
import { departmentSummary } from "@/lib/team";
import { RESOURCES } from "@/lib/resources";
import { addDays, fmtDay, fmtMoney, fmtTime, weekday } from "@/lib/format";
import { ledger, monthNames } from "@/lib/ledger";

type Tile = { n: string | number; label: string; sub: string; href?: string; icon: typeof Users; tone: string };
export default async function Dashboard({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const ctx = await requireSchool(); const { t, db, sid, role, today } = ctx;
  if (role === "proprietor") redirect(ctx.has("finance") ? "/app/proprietor" : "/app/denied?plan=finance"); /* the proprietor's home is the school's money */ const m = (await searchParams).month; const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? "") ? m! : today.slice(0, 7);
  const g = gridFor(month); const money = (n: number) => fmtMoney(n, ctx.school.currency); const n = async (tb: any, ...w: any[]) => (await db.select({ n: count() }).from(tb).where(and(eq(tb.schoolId, sid), ...w)))[0].n;
  const staffN = (r: string) => n(s.staff, eq(s.staff.role, r), eq(s.staff.status, "active")); const seesMoney = ["admin", "accountant"].includes(role) && ctx.has("finance");
  const [events, notices, unread] = await Promise.all([
    db.select().from(s.events).where(and(eq(s.events.schoolId, sid), lte(s.events.startsOn, g.at(-1)!), sql`coalesce(${s.events.endsOn}, ${s.events.startsOn}) >= ${g[0]}`)).orderBy(asc(s.events.startsOn)),
    listRows(ctx, RESOURCES.notices, {}).then((r) => r.rows.slice(0, 5)), n(s.messages, eq(s.messages.recipientId, ctx.user.id), sql`${s.messages.readAt} is null`)]);
  const mail: Tile = { n: unread, label: t("Messages"), sub: t("Not read yet"), href: "/app/messages", icon: Mail, tone: "blue" }; let tiles: Tile[] = [];
  const due = async (w?: any) => (await db.select({ n: sql<number>`coalesce(sum(${s.invoices.total} - ${s.invoices.paid}), 0)::float8` }).from(s.invoices).where(and(eq(s.invoices.schoolId, sid), eq(s.invoices.cancelled, false), w)))[0].n;
  if (role === "admin" || role === "receptionist") {
    const [st, te, pa, li, ac, en, at] = await Promise.all([n(s.students, eq(s.students.status, "active")), staffN("teacher"), n(s.parents), staffN("librarian"), staffN("accountant"), n(s.enquiries, eq(s.enquiries.status, "new")), n(s.attendance, eq(s.attendance.day, today), inArray(s.attendance.status, ["present", "late"]))]);
    tiles = [{ n: st, label: t("Students"), sub: t("Active students"), href: "/app/students", icon: GraduationCap, tone: "coral" }, { n: te, label: t("Teachers"), sub: t("Active teachers"), href: "/app/teachers", icon: Presentation, tone: "green" }, { n: pa, label: t("Parents"), sub: t("Total parents"), href: "/app/parents", icon: Users, tone: "sky" }, { n: li, label: t("Librarians"), sub: t("Active librarians"), href: "/app/librarians", icon: BookOpen, tone: "blue" },
      { n: ac, label: t("Accountants"), sub: t("Active accountants"), href: "/app/accountants", icon: Calculator, tone: "green" }, ...(ctx.has("frontoffice") ? [{ n: en, label: t("Enquiries"), sub: t("New enquiries"), href: "/app/enquiries?status=new", icon: MessageSquare, tone: "coral" }] : []), mail, ...(ctx.has("attendance") ? [{ n: at, label: t("Attendance"), sub: t("Students here today"), href: role === "admin" ? "/app/attendance" : undefined, icon: CalendarCheck, tone: "sky" }] : [])];
  } else if (role === "accountant") {
    const [[got], owed, late, [back]] = await Promise.all([db.select({ n: sql<number>`coalesce(sum(${s.payments.amount}), 0)::float8` }).from(s.payments).where(and(eq(s.payments.schoolId, sid), eq(s.payments.voided, false), gte(s.payments.paidOn, `${today.slice(0, 7)}-01`))), due(), due(sql`${s.invoices.dueOn} < ${today}`),
      db.select({ n: sql<number>`coalesce(sum(${s.refunds.amount}), 0)::float8` }).from(s.refunds).where(and(eq(s.refunds.schoolId, sid), eq(s.refunds.voided, false), gte(s.refunds.refundedOn, `${today.slice(0, 7)}-01`)))]);
    got.n = Math.round((got.n - back.n) * 100) / 100; // less what was paid back this month
    tiles = [...(ctx.has("finance") ? [{ n: money(got.n), label: t("Fees received"), sub: t("This month"), href: "/app/payments", icon: Wallet, tone: "green" }, { n: money(owed), label: t("Still to pay"), sub: t("All open invoices"), href: "/app/fees-due", icon: Receipt, tone: "sky" }, { n: money(late), label: t("Overdue"), sub: t("Past the due date"), href: "/app/invoices?status=overdue", icon: AlertCircle, tone: "coral" }] : []), mail];
  } else if (role === "teacher") {
    const cls = (await teacherClassIds(ctx)) ?? []; const w = cls.length ? inArray(s.students.classId, cls) : sql`false`; const [st, hw] = await Promise.all([n(s.students, eq(s.students.status, "active"), w), n(s.submissions, sql`${s.submissions.marks} is null`, inArray(s.submissions.assignmentId, db.select({ id: s.assignments.id }).from(s.assignments).where(cls.length ? inArray(s.assignments.classId, cls) : sql`false`)))]);
    tiles = [{ n: cls.length, label: t("My classes"), sub: t("Assigned to you"), href: "/app/class-subjects", icon: Presentation, tone: "green" }, { n: st, label: t("Students"), sub: t("In your classes"), href: "/app/students", icon: GraduationCap, tone: "coral" }, ...(ctx.has("learning") ? [{ n: hw, label: t("Homework"), sub: t("Waiting to be marked"), href: "/app/homework", icon: ClipboardList, tone: "sky" }] : []), mail];
  } else if (role === "librarian") {
    const [b, out, late] = await Promise.all([n(s.books), n(s.bookLoans, sql`${s.bookLoans.returnedOn} is null`), n(s.bookLoans, sql`${s.bookLoans.returnedOn} is null and ${s.bookLoans.dueOn} < ${today}`)]);
    tiles = [...(ctx.has("library") ? [{ n: b, label: t("Books"), sub: t("Titles in the library"), href: "/app/books", icon: BookOpen, tone: "green" }, { n: out, label: t("On loan"), sub: t("Books still out"), href: "/app/book-loans", icon: Users, tone: "sky" }, { n: late, label: t("Overdue"), sub: t("Past the return date"), href: "/app/book-loans", icon: AlertCircle, tone: "coral" }] : []), mail];
  } else if (role === "hostel_manager") {
    const [h, p, [beds]] = await Promise.all([n(s.hostels), n(s.hostelAllocations, sql`(${s.hostelAllocations.toDay} is null or ${s.hostelAllocations.toDay} >= ${today})`), db.select({ n: sql<number>`coalesce(sum(${s.hostelRooms.beds}), 0)::int` }).from(s.hostelRooms).where(eq(s.hostelRooms.schoolId, sid))]);
    tiles = [...(ctx.has("hostel") ? [{ n: h, label: t("Hostels"), sub: t("In this school"), href: "/app/hostels", icon: BookOpen, tone: "green" }, { n: `${p} / ${beds.n}`, label: t("Beds taken"), sub: t("Students living in"), href: "/app/hostel-allocations", icon: Users, tone: "sky" }] : []), mail];
  } else if (ctx.isStaff) { // drivers and support staff
    tiles = [mail];
  } else {
    const ids = ctx.children.map((c) => c.id); const w = (tb: any) => (ids.length ? inArray(tb.studentId, ids) : sql`false`); const [all, here, owed, hw] = await Promise.all([n(s.attendance, w(s.attendance)), n(s.attendance, w(s.attendance), inArray(s.attendance.status, ["present", "late"])), due(w(s.invoices)), listRows(ctx, RESOURCES.homework, {}, true).then((r) => r.rows.filter((x) => x.dueOn >= today).length)]);
    tiles = [...(ctx.has("attendance") ? [{ n: all ? `${Math.round((here / all) * 100)}%` : "–", label: t("Attendance"), sub: t("Days attended"), href: "/app/attendance", icon: CalendarCheck, tone: "green" }] : []), ...(ctx.has("learning") ? [{ n: hw, label: t("Homework"), sub: t("Still to come"), href: "/app/homework", icon: ClipboardList, tone: "sky" }] : []), ...(ctx.has("finance") ? [{ n: money(owed), label: t("School fees"), sub: t("Still to pay"), href: "/app/invoices", icon: Wallet, tone: "coral" }] : []), mail];
  }
  const weekAgo = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).filter((d) => weekday(d) < 6);
  const [att, book, lessons, setup] = await Promise.all([
    ctx.has("attendance") && role === "admin" ? db.select({ day: s.attendance.day, here: sql<number>`count(*) filter (where ${s.attendance.status} in ('present','late'))::int`, all: count() }).from(s.attendance).where(and(eq(s.attendance.schoolId, sid), gte(s.attendance.day, weekAgo[0]))).groupBy(s.attendance.day) : null,
    seesMoney ? ledger(ctx, today.slice(0, 4)) : null,
    ctx.has("attendance") && (role === "teacher" || !ctx.isStaff) ? db.select({ l: s.timetable, sub: s.subjects.name, c: s.classes.name }).from(s.timetable).innerJoin(s.subjects, eq(s.subjects.id, s.timetable.subjectId)).innerJoin(s.classes, eq(s.classes.id, s.timetable.classId)).where(and(eq(s.timetable.schoolId, sid), eq(s.timetable.day, weekday(today)), role === "teacher" ? (ctx.staffId ? eq(s.timetable.staffId, ctx.staffId) : sql`false`) : ctx.children.length ? inArray(s.timetable.classId, ctx.children.flatMap((c) => c.classId ?? [])) : sql`false`)).orderBy(asc(s.timetable.startsAt)) : null,
    role === "admin" ? Promise.all([n(s.classes), n(s.subjects), n(s.staff, eq(s.staff.role, "teacher")), n(s.students), n(s.classSubjects)]) : null]);
  const unplaced = role === "admin" ? await n(s.staff, eq(s.staff.status, "active"), sql`(${s.staff.departmentId} is null or ${s.staff.positionId} is null)`) : 0;
  const myClasses = role === "teacher" && ctx.staffId ? await (async () => {
    const ids = (await teacherClassIds(ctx)) ?? []; if (!ids.length) return [];
    const [cls, subs, counts] = await Promise.all([db.select().from(s.classes).where(and(eq(s.classes.schoolId, sid), inArray(s.classes.id, ids))).orderBy(asc(s.classes.level)),
      db.select({ c: s.classSubjects.classId, n: s.subjects.name }).from(s.classSubjects).innerJoin(s.subjects, eq(s.subjects.id, s.classSubjects.subjectId)).where(and(eq(s.classSubjects.schoolId, sid), eq(s.classSubjects.staffId, ctx.staffId!))),
      db.select({ c: s.students.classId, n: count() }).from(s.students).where(and(eq(s.students.schoolId, sid), eq(s.students.status, "active"), inArray(s.students.classId, ids))).groupBy(s.students.classId)]);
    return cls.map((c) => ({ id: c.id, name: c.name, lead: c.teacherId === ctx.staffId, subjects: subs.filter((x) => x.c === c.id).map((x) => x.n), n: counts.find((x) => x.c === c.id)?.n ?? 0 }));
  })() : [];
  const myDeps = ctx.isStaff ? await departmentSummary(ctx, role === "admin" ? undefined : [...new Set([ctx.departmentId ?? "", ...ctx.headOf])].filter(Boolean)) : [];
  const steps = setup ? ([["Add your classes", "/app/classes/new", setup[0]], ["Add subjects", "/app/subjects/new", setup[1]], ["Add teachers", "/app/teachers/new", setup[2]], ["Choose which subjects each class takes", "/app/class-subjects/new", setup[4]], ["Add or import students", "/app/student-import", setup[3]]] as const) : []; const left = steps.filter((x) => !x[2]);
  return <><Head title={role === "admin" ? t("Admin dashboard") : `${t("Welcome")}, ${ctx.user.name.split(" ")[0]}`} />
    {left.length > 0 && <section className="card stack"><h2>{t("Set up your school")}</h2><ul className="stack-s">{steps.map(([l, h, ok]) => <li key={l} className="row"><Badge value={ok ? "good" : "pending"}>{ok ? t("Done") : t("To do")}</Badge>{ok ? <span className="muted">{t(l)}</span> : <Link href={h}>{t(l)}</Link>}</li>)}</ul></section>}
    {unplaced > 0 && <p className="note"><b>{unplaced}</b> {t("workers have no department or position yet.")} <Link href="/app/staff-placement">{t("Place workers")}</Link></p>}
    {role === "teacher" && <section className="card stack"><h2>{t("What you can do")}</h2>{myClasses.length ? <div className="actions">{([
      ["/app/attendance", t("Take attendance"), ClipboardCheck, "attendance"], ["/app/marks", t("Enter marks"), PenLine, "exams"], ["/app/students/new", t("Add a student"), UserPlus, null], ["/app/student-import", t("Import a class list"), Upload, null],
      ["/app/timetable?view=class", t("Plan the timetable"), CalendarClock, "attendance"], ["/app/homework/new", t("Give homework"), NotebookPen, "learning"], ["/app/materials/new", t("Share study material"), BookOpen, "learning"], ["/app/online-exams/new", t("Create an online exam"), MonitorCheck, "learning"],
      ["/app/behaviour/new", t("Record behaviour"), HeartHandshake, "welfare"], ["/app/messages?box=new", t("Message parents"), Send, null], ["/app/students", t("Give students a login"), KeyRound, null],
    ] as const).filter((a) => ctx.has(a[3])).map(([h, l, Icon]) => <Link key={h} href={h}><Icon size={20} aria-hidden />{l}</Link>)}</div> : <p className="muted">{t("No classes are assigned to you yet. Ask the administrator.")}</p>}
      {myClasses.length > 0 && <div className="scroll"><table><thead><tr><th>{t("My classes")}</th><th>{t("Subjects")}</th><th className="num">{t("Students")}</th></tr></thead><tbody>{myClasses.map((c) => <tr key={c.id}><td><Link href={`/app/students?classId=${c.id}`}><b>{c.name}</b></Link>{c.lead && <> <Badge value="good">{t("Class teacher")}</Badge></>}</td><td>{c.subjects.join(", ")}</td><td className="num">{c.n}</td></tr>)}</tbody></table></div>}</section>}
    <div className="tiles">{tiles.map((x) => { const body = <><b>{x.n}</b><span>{x.label}</span><small>{x.sub}</small><x.icon size={92} strokeWidth={1.6} aria-hidden /></>; const c = `tile ${x.tone} ${String(x.n).length > 7 ? "long" : ""}`; return x.href ? <Link key={x.label} href={x.href} className={c}>{body}</Link> : <div key={x.label} className={c}>{body}</div>; })}</div>
    <div className="grid-2">
      <section className="card flush"><MonthGrid month={month} today={today} events={events} t={t} lang={ctx.lang} base="/app" /></section>
      <div className="stack">
        {att && <section className="card"><h2>{t("Students present")}, {t("last two weeks")}</h2>{att.length ? <Columns caption={t("Students present")} tableLabel={t("Show as a table")} labels={weekAgo.map((d) => fmtDay(d, ctx.lang).split(" ").slice(0, 2).join(" "))} series={[{ name: t("Present"), color: "#0e8a55", values: weekAgo.map((d) => att.find((a) => a.day === d)?.here ?? 0) }]} /> : <Empty>{t("No attendance taken yet.")}</Empty>}</section>}
        {book && <section className="card"><h2>{t("Money in and out")}, {today.slice(0, 4)}</h2><Columns caption={t("Money in and out")} tableLabel={t("Show as a table")} labels={monthNames(ctx.lang)} format={{ currency: ctx.school.currency }} series={[{ name: t("Money in"), color: "#0e8a55", values: book.income }, { name: t("Money out"), color: "#1f6fb2", values: book.out }]} /></section>}
        {lessons && <section className="card flush"><h2>{t("Lessons today")}</h2>{lessons.length ? <div className="feed">{lessons.map((r) => <div key={r.l.id}><b>{r.sub}</b><span className="small muted">{fmtTime(r.l.startsAt)}–{fmtTime(r.l.endsAt)} · {[r.c, r.l.room].filter(Boolean).join(" · ")}</span></div>)}</div> : <Empty>{t("No lessons today.")}</Empty>}</section>}
        {myDeps.length > 0 && <section className="card flush"><div className="card-head row between"><h2>{role === "admin" ? t("Departments") : t("My department")}</h2><Link className="btn slim" href={role === "admin" ? "/app/team" : `/app/team/${myDeps[0].id}`}>{t("Open dashboard")}</Link></div>
          <Table head={[t("Department"), { num: t("Workers") }, ...(ctx.has("hr") ? [{ num: t("Away today") }, { num: t("Leave requests") }] : [])]} rows={myDeps.map((d) => [<Link key="d" href={`/app/team/${d.id}`}><b>{d.name}</b></Link>, d.workers, ...(ctx.has("hr") ? [d.away, d.waiting] : [])])} /></section>}
        <section className="card flush"><h2>{t("Noticeboard")}</h2>{notices.length ? <div className="feed">{notices.map((x) => <Link key={x.id} href={`/app/notices/${x.id}`} style={{ textDecoration: "none", color: "inherit" }}><b>{x.title}</b><span className="small muted">{fmtDay(x.publishOn, ctx.lang)}</span></Link>)}</div> : <Empty>{t("No notices yet.")}</Empty>}</section>
      </div>
    </div></>;
}
