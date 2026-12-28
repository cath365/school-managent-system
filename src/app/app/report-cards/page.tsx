import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm } from "@/components/client";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { formOptions } from "@/lib/engine";
import { guard } from "@/lib/nav";
import { termList } from "@/lib/report";
export const metadata = { title: "Report cards" };
export default async function Cards({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("report-cards")); const { t } = ctx; const q = await searchParams; const terms = await termList(ctx); const term = terms.find((x) => x.id === q.term) ?? terms.find((x) => x.isCurrent) ?? terms[0];
  const { classes } = await formOptions(ctx, [{ name: "c", label: "", type: "ref", ref: "classes" }]); const cls = classes.find((c) => c.id === q.class) ?? classes[0];
  const list = ctx.isStaff ? cls ? await ctx.db.select().from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, cls.id), eq(s.students.status, "active"))).orderBy(asc(s.students.firstName)) : [] : ctx.children;
  return <><Head title={t("Report cards")}>{ctx.role === "admin" && <Link className="btn" href="/app/report-design">{t("Change the design")}</Link>}{["admin", "teacher"].includes(ctx.role) && ctx.has("ai") && cls && term && <Link className="btn" href={`/app/report-cards/comments?term=${term.id}&class=${cls.id}`}>{t("Comments for the whole class")}</Link>}{ctx.isStaff && cls && term && <Link className="btn primary" href={`/app/report-cards/print?term=${term.id}&class=${cls.id}`}>{t("Print the whole class")}</Link>}</Head><AutoForm><div><label htmlFor="term">{t("Term")}</label><select id="term" name="term" defaultValue={term?.id}>{terms.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.year}</option>)}</select></div>{ctx.isStaff && <div><label htmlFor="class">{t("Class")}</label><select id="class" name="class" defaultValue={cls?.id}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>}</AutoForm>
    <section className="card flush"><Table head={[t("Student"), t("Admission number"), ""]} empty={t("No active students in this class yet.")} rows={list.map((x) => [<b key="n">{x.firstName} {x.lastName}</b>, x.admissionNo, <Link key="l" className="btn slim" href={`/app/report-cards/${x.id}?term=${term?.id ?? ""}`}>{t("Open report card")}</Link>])} /></section></>;
}
