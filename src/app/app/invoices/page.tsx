import Link from "next/link";
import { and, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm } from "@/components/client";
import { Badge, Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { like, refOptions } from "@/lib/engine";
import { fmtDay, fmtMoney, isUuid } from "@/lib/format";
import { invoiceState } from "@/lib/money";
import { guard } from "@/lib/nav";
export const metadata = { title: "Invoices" };
const PER = 30;
export default async function Invoices({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("invoices")); const { t, db, sid } = ctx; const q = await searchParams; const i = s.invoices;
  const money = (n: number) => fmtMoney(n, ctx.school.currency); const page = Math.max(1, Math.trunc(Number(q.page)) || 1);
  const open = and(eq(i.cancelled, false), sql`${i.paid} < ${i.total}`);
  const status: Record<string, any> = { open, overdue: and(open, sql`${i.dueOn} < ${ctx.today}`), paid: and(eq(i.cancelled, false), sql`${i.paid} >= ${i.total}`), cancelled: eq(i.cancelled, true) };
  const where = and(eq(i.schoolId, sid), ctx.isStaff ? undefined : ctx.children.length ? inArray(i.studentId, ctx.children.map((c) => c.id)) : sql`false`, status[q.status ?? ""],
    isUuid(q.class) ? eq(s.students.classId, q.class) : undefined,
    q.q ? or(ilike(i.number, like(q.q)), ilike(i.title, like(q.q)), ilike(sql`concat_ws(' ', ${s.students.firstName}, ${s.students.lastName}, ${s.students.admissionNo})`, like(q.q))) : undefined);
  const [rows, [tot], classes] = await Promise.all([
    db.select({ i, st: s.students }).from(i).innerJoin(s.students, eq(s.students.id, i.studentId)).where(where).orderBy(desc(i.issuedOn), desc(i.number)).limit(PER).offset((page - 1) * PER),
    db.select({ n: count(), due: sql<number>`coalesce(sum(case when ${i.cancelled} then 0 else ${i.total} - ${i.paid} end), 0)::float8` }).from(i).innerJoin(s.students, eq(s.students.id, i.studentId)).where(where),
    ctx.isStaff ? refOptions(ctx, "classes") : [],
  ]);
  const url = (p: number) => `?${new URLSearchParams({ ...(Object.fromEntries(Object.entries(q).filter(([, v]) => v)) as Record<string, string>), page: String(p) })}`;
  return <><Head title={t(ctx.isStaff ? "Invoices" : "School fees")}>{ctx.isStaff && <Link className="btn primary" href="/app/invoices/new">{t("Create invoices")}</Link>}</Head>
    {ctx.isStaff && <AutoForm>
      <div className="grow"><label htmlFor="q">{t("Search")}</label><input id="q" type="search" name="q" defaultValue={q.q} /></div>
      <div><label htmlFor="class">{t("Class")}</label><select id="class" name="class" defaultValue={q.class}><option value="">{t("All")}</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
      <div><label htmlFor="status">{t("Status")}</label><select id="status" name="status" defaultValue={q.status}><option value="">{t("All")}</option><option value="open">{t("Not fully paid")}</option><option value="overdue">{t("Overdue")}</option><option value="paid">{t("Paid")}</option><option value="cancelled">{t("Cancelled")}</option></select></div>
      <button className="btn">{t("Search")}</button></AutoForm>}
    <p>{tot.n} {t("in total")}. {t("Still to pay")}: <b>{money(tot.due)}</b></p>
    <section className="card flush"><Table head={[t("Invoice"), t("Student"), t("Title"), t("Due"), { num: t("Total") }, { num: t("Balance") }, t("Status")]} empty={t("No invoices yet.")}
      rows={rows.map(({ i, st }) => { const x = invoiceState(i, ctx.today); return [<Link key="a" href={`/app/invoices/${i.id}`}><b>{i.number}</b></Link>, `${st.firstName} ${st.lastName}`, i.title, fmtDay(i.dueOn, ctx.lang), money(i.total), money(i.cancelled ? 0 : i.total - i.paid), <Badge key="b" value={x.key}>{t(x.label)}</Badge>]; })} /></section>
    {tot.n > PER && <div className="row">{page > 1 && <Link className="btn slim" href={url(page - 1)}>{t("Previous")}</Link>}<span>{t("Page")} {page} / {Math.ceil(tot.n / PER)}</span>{page * PER < tot.n && <Link className="btn slim" href={url(page + 1)}>{t("Next")}</Link>}</div>}</>;
}
