import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { Certificate } from "@/components/certificate";
import { AutoForm, Picker, PrintButton } from "@/components/client";
import { Empty, Field, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { getRow, refOptions } from "@/lib/engine";
import { isDay, isUuid } from "@/lib/format";
import { RESOURCES } from "@/lib/resources";
import { certVars, certWords, mayPrint, ownedDesigns, paperSchool, schoolStamp } from "@/lib/report";
import Link from "next/link";
import { StampAt } from "@/components/date-stamp";
import { certPaper, stampDay } from "@/lib/stamp";
import { certOptions } from "@/lib/papers";
export const metadata = { title: "Certificate" };
export default async function Print({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ student?: string; class?: string; day?: string }> }) {
  const ctx = await requireSchool({ roles: RESOURCES.certificates.read }); const { t, db, sid } = ctx; const c = await getRow(ctx, RESOURCES.certificates, (await params).id); if (!c) notFound(); const q = await searchParams; const day = isDay(q.day) ? q.day : ctx.today;
  const one = isUuid(q.student) ? q.student : null; const many = !one && isUuid(q.class) ? q.class : null;
  const [rows, [year], classes] = await Promise.all([one || many ? db.select({ x: s.students, c: s.classes.name }).from(s.students).leftJoin(s.classes, eq(s.classes.id, s.students.classId)).where(and(eq(s.students.schoolId, sid), one ? eq(s.students.id, one) : and(eq(s.students.classId, many!), eq(s.students.status, "active")))).orderBy(asc(s.students.firstName), asc(s.students.lastName)) : [], db.select().from(s.years).where(and(eq(s.years.schoolId, sid), eq(s.years.isCurrent, true))), refOptions(ctx, "classes")]);
  const school = paperSchool(ctx), w = certWords(ctx); const picked = one ? rows[0] : undefined; const clean = mayPrint(c.template, await ownedDesigns(ctx)); const shown = clean ? rows : rows.slice(0, 1); const options = certOptions(c.options); const st = (await schoolStamp(ctx)).use; const dateStamp = st.certificates ? <StampAt s={st} day={stampDay(day, ctx.lang)} at={st.place[certPaper(c.template)]} /> : null;
  return <><Head title={c.name} back={`/app/certificates/${c.id}`} backLabel={t("Certificates")}>{clean && rows.length > 0 && <PrintButton>{t("Print")}{rows.length > 1 && ` (${rows.length})`}</PrintButton>}</Head>
    <section className="card no-print stack-s"><AutoForm><div className="grow"><Field label={t("Student")} id="student"><Picker key={one ?? ""} inputId="student" name="student" kind="students" value={picked?.x.id} label={picked && `${picked.x.firstName} ${picked.x.lastName}`} placeholder={t("Type a name to search")} /></Field></div><div><label htmlFor="day">{t("Date on the certificate")}</label><input type="date" id="day" name="day" defaultValue={day} /></div><button className="btn">{t("Show certificate")}</button></AutoForm>
      <AutoForm><input type="hidden" name="day" value={day} /><div className="grow"><label htmlFor="class">{t("Or a whole class")}</label><select id="class" name="class" defaultValue={many ?? ""}><option value="">{t("Choose")}</option>{classes.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div></AutoForm>
      {!clean && <p className="note">{t("This is a premium design that your school hasn't bought yet, so it shows the SAMPLE mark and can't be printed.")} {ctx.role === "admin" && <Link href={`/app/certificates/${c.id}/edit#buy`}>{t("Buy it")}</Link>}</p>}{clean && rows.length > 0 && <p className="hint">{t("For the best result, choose A4 paper and turn on background graphics in the print window.")}</p>}</section>
    {shown.length ? <div className="sheets">{shown.map(({ x, c: cls }) => <Certificate key={x.id} template={c.template} color={c.color} school={school} heading={c.heading} body={c.body} signs={[c.signatory ?? t("Head of school"), c.signatory2]} photo={x.photoId && `/files/${x.photoId}`} vars={certVars(ctx, x, cls, year?.name ?? "", day)} w={w} options={options} sample={clean ? null : t("SAMPLE")} dateStamp={dateStamp} />)}</div> : <section className="card"><Empty>{many ? t("No active students in this class yet.") : t("Choose a student to fill in the certificate.")}</Empty></section>}</>;
}
