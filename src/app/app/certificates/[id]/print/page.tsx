import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { s } from "@/db";
import { AutoForm, Picker, PrintButton } from "@/components/client";
import { Empty, Field, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow } from "@/lib/engine";
import { fmtDay, isUuid } from "@/lib/format";
import { RESOURCES } from "@/lib/resources";
export default async function Print({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ student?: string }> }) {
  const ctx = await requireSchool({ roles: RESOURCES.certificates.read }); const { t } = ctx; const c = await getRow(ctx, RESOURCES.certificates, (await params).id); if (!c) notFound(); const id = (await searchParams).student;
  const [r] = isUuid(id) ? await ctx.db.select({ x: s.students, c: s.classes.name }).from(s.students).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).where(and(eq(s.students.id, id), eq(s.students.schoolId, ctx.sid))) : []; const [year] = await ctx.db.select().from(s.years).where(and(eq(s.years.schoolId, ctx.sid), eq(s.years.isCurrent, true)));
  const v: Record<string, string> = r ? { name: `${r.x.firstName} ${r.x.lastName}`, class: r.c ?? "", admission_no: r.x.admissionNo, school: ctx.school.name, date: fmtDay(ctx.today, ctx.lang), session: year?.name ?? "" } : {}; const text = c.body.replace(/\{(\w+)\}/g, (m: string, k: string) => v[k] ?? m);
  return <><Head title={c.name} back={`/app/certificates/${c.id}`} backLabel={t("Certificates")}>{r && <PrintButton>{t("Print")}</PrintButton>}</Head><section className="card no-print"><AutoForm><div className="grow"><Field label={t("Student")} id="student"><Picker inputId="student" name="student" kind="students" value={r?.x.id} label={v.name} required placeholder={t("Type a name to search")} /></Field></div><button className="btn">{t("Show certificate")}</button></AutoForm></section>
    {r ? <article className="paper cert">{ctx.school.logoId && <img src={`/files/${ctx.school.logoId}`} alt="" style={{ width: 90, margin: "0 auto" }} />}<h2 style={{ fontSize: "1.5rem" }}>{ctx.school.name}</h2><h1>{c.heading}</h1><p className="pre">{text}</p><div className="sign" style={{ justifyContent: "center" }}><div style={{ maxWidth: 260 }}>{c.signatory ?? t("Head of school")}</div></div></article> : <section className="card"><Empty>{t("Choose a student to fill in the certificate.")}</Empty></section>}</>;
}
