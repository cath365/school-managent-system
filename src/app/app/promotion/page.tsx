import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { promote } from "@/app/actions/records";
import { ActionForm, AutoForm, CheckAll, Submit } from "@/components/client";
import { Empty, Head, Select } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
export const metadata = { title: "Promotion" };
export default async function Promotion({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const ctx = await requireSchool(guard("promotion")); const { t } = ctx; const want = (await searchParams).from; const classes = await ctx.db.select().from(s.classes).where(eq(s.classes.schoolId, ctx.sid)).orderBy(asc(s.classes.level), asc(s.classes.name));
  const from = classes.find((c) => c.id === want) ?? classes.at(-1); const next = from && classes.find((c) => c.level === from.level + 1);
  const list = from ? await ctx.db.select().from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, from.id), eq(s.students.status, "active"))).orderBy(asc(s.students.firstName)) : [];
  return <><Head title={t("Promotion")} /><p className="muted">{t("At the end of the year, start with the highest class so classes don't mix. Untick students who repeat the year.")}</p>
    <AutoForm><div><label htmlFor="from">{t("From class")}</label><select id="from" name="from" defaultValue={from?.id}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div></AutoForm>
    <section className="card flush">{list.length && from ? <ActionForm key={from.id} action={promote} className="" confirm={t("Move the ticked students?")}><input type="hidden" name="from" value={from.id} /><div className="card-head"><div style={{ maxWidth: 320 }}><Select label={t("Move to")} name="to" defaultValue={next?.id ?? "alumni"} options={[...classes.filter((c) => c.id !== from.id).map((c) => ({ id: c.id, label: c.name })), { id: "alumni", label: t("Graduated (alumni)") }]} /></div></div>
      <div className="scroll"><table><thead><tr><th style={{ width: 1 }}><CheckAll label={t("Tick everyone")} /></th><th>{t("Student")}</th><th>{t("Admission number")}</th></tr></thead><tbody>{list.map((x) => <tr key={x.id}><td><input type="checkbox" name="pick" value={x.id} defaultChecked aria-label={`${x.firstName} ${x.lastName}`} /></td><td>{x.firstName} {x.lastName}</td><td>{x.admissionNo}</td></tr>)}</tbody></table></div><div className="card-head" style={{ border: 0, borderTop: "1px solid var(--line)" }}><Submit>{t("Move students")}</Submit></div></ActionForm> : <Empty>{t("No active students in this class yet.")}</Empty>}</section></>;
}
