import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { s } from "@/db";
import { lendBook, returnBook } from "@/app/actions/school";
import { ActionForm, AutoForm, Picker, Submit } from "@/components/client";
import { Badge, Field, Head, Input, Select, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { refOptions } from "@/lib/engine";
import { addDays, fmtDay, fmtMoney } from "@/lib/format";
import { guard } from "@/lib/nav";
export const metadata = { title: "Borrowed books" };
export default async function Loans({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const ctx = await requireSchool(guard("book-loans")); const { t } = ctx; const all = (await searchParams).show === "all"; const l = s.bookLoans;
  const rows = await ctx.db.select({ l, book: s.books.title, f: s.students.firstName, n: s.students.lastName, sf: s.staff.firstName, sn: s.staff.lastName }).from(l).innerJoin(s.books, eq(s.books.id, l.bookId)).leftJoin(s.students, eq(s.students.id, l.studentId)).leftJoin(s.staff, eq(s.staff.id, l.staffId))
    .where(and(eq(l.schoolId, ctx.sid), ctx.isStaff ? (all ? undefined : isNull(l.returnedOn)) : ctx.children.length ? inArray(l.studentId, ctx.children.map((c) => c.id)) : isNull(l.id))).orderBy(desc(l.issuedOn)).limit(300); const staff = ctx.isStaff ? await refOptions(ctx, "staff") : [];
  const state = (x: typeof rows[number]["l"]) => x.returnedOn ? <Badge value="good">{t("Returned")} {fmtDay(x.returnedOn, ctx.lang)}</Badge> : x.dueOn < ctx.today ? <Badge value="overdue">{t("Overdue")}</Badge> : <Badge value="pending">{t("On loan")}</Badge>;
  return <><Head title={t("Borrowed books")} />
    {ctx.isStaff && <section className="card"><h2>{t("Lend a book")}</h2><ActionForm action={lendBook} resetOnOk><div className="fields"><Field label={t("Book")} required id="book"><Picker inputId="book" name="book" kind="books" required placeholder={t("Type a title to search")} /></Field><Field label={t("Student")} id="student"><Picker inputId="student" name="student" kind="students" placeholder={t("Type a name to search")} /></Field><Select label={t("Or a staff member")} name="staff" options={staff} blank={t("Choose")} /><Input label={t("Return by")} name="due" type="date" min={ctx.today} defaultValue={addDays(ctx.today, 14)} required /></div><div><Submit>{t("Lend book")}</Submit></div></ActionForm></section>}
    {ctx.isStaff && <AutoForm><div><label htmlFor="show">{t("Show")}</label><select id="show" name="show" defaultValue={all ? "all" : ""}><option value="">{t("Books still out")}</option><option value="all">{t("All loans")}</option></select></div></AutoForm>}
    <section className="card flush"><Table head={[t("Book"), t("Borrower"), t("Lent on"), t("Return by"), t("Status"), { num: t("Fine") }, ...(ctx.isStaff ? [""] : [])]} empty={t("No books on loan.")} rows={rows.map((r) => [<b key="b">{r.book}</b>, r.f ? `${r.f} ${r.n}` : `${r.sf} ${r.sn}`, fmtDay(r.l.issuedOn, ctx.lang), fmtDay(r.l.dueOn, ctx.lang), state(r.l), r.l.fine ? fmtMoney(r.l.fine, ctx.school.currency) : "", ...(ctx.isStaff ? [r.l.returnedOn ? null : <ActionForm key="f" action={returnBook} className="row"><input type="hidden" name="id" value={r.l.id} /><input name="fine" inputMode="decimal" placeholder={t("Fine")} aria-label={t("Fine")} style={{ width: 80 }} /><Submit className="btn slim">{t("Returned")}</Submit></ActionForm>] : [])])} /></section></>;
}
