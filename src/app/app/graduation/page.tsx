import Link from "next/link";
import { and, asc, count, desc, eq, isNotNull } from "drizzle-orm";
import { s } from "@/db";
import { graduationPupils } from "@/app/actions/graduation";
import { GraduationSteps } from "@/components/graduation";
import { Empty, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { certOptions } from "@/lib/papers";
import { certWords, mayPrint, ownedDesigns, paperSchool, schoolStamp } from "@/lib/report";
export const metadata = { title: "Graduation" };
export default async function Graduation() {
  const ctx = await requireSchool(guard("graduation")); const { t, db, sid } = ctx; const admin = ctx.role === "admin";
  const [designs, classes, active, past, [year], owned, stamp] = await Promise.all([
    db.select().from(s.certificates).where(eq(s.certificates.schoolId, sid)).orderBy(asc(s.certificates.name)), db.select().from(s.classes).where(eq(s.classes.schoolId, sid)).orderBy(desc(s.classes.level), asc(s.classes.name)),
    db.select({ id: s.students.classId, n: count() }).from(s.students).where(and(eq(s.students.schoolId, sid), eq(s.students.status, "active"))).groupBy(s.students.classId),
    db.select({ year: s.students.graduationYear, id: s.students.classId, n: count() }).from(s.students).where(and(eq(s.students.schoolId, sid), eq(s.students.status, "alumni"), isNotNull(s.students.graduationYear), isNotNull(s.students.classId))).groupBy(s.students.graduationYear, s.students.classId).orderBy(desc(s.students.graduationYear)),
    db.select().from(s.years).where(and(eq(s.years.schoolId, sid), eq(s.years.isCurrent, true))), ownedDesigns(ctx), schoolStamp(ctx)]);
  const name = new Map(classes.map((c) => [c.id, c.name])); const many = new Map(active.map((a) => [a.id, a.n]));
  return <><Head title={t("Graduation")} /><p className="muted no-print">{t("Print the certificates of everyone who is graduating, all together.")}</p>
    {!designs.length ? <section className="card"><Empty>{t("Make a certificate design first.")} {admin && <Link href="/app/certificates/new">{t("New certificate")}</Link>}</Empty></section> :
    <GraduationSteps keep={`graduation:${sid}:${ctx.user.id}`} load={graduationPupils} today={ctx.today} lang={ctx.lang} session={year?.name ?? ""} admin={admin}
      classes={classes.filter((c) => many.get(c.id)).map((c) => ({ id: c.id, label: c.name, n: many.get(c.id)! }))} past={past.filter((p) => name.has(p.id!)).slice(0, 30).map((p) => ({ id: `${p.year}:${p.id}`, label: `${name.get(p.id!)}, ${p.year}`, n: p.n }))}
      designs={designs.map((c) => ({ id: c.id, name: c.name, template: c.template, color: c.color, heading: c.heading, body: c.body, signs: [c.signatory ?? t("Head of school"), c.signatory2], options: certOptions(c.options), clean: mayPrint(c.template, owned) }))}
      school={paperSchool(ctx)} words={certWords(ctx)} stamp={stamp.use.certificates ? stamp.use : null}
      t={{ s1: t("Who is graduating"), s2: t("Check the names"), s3: t("Print"), classes: t("Tick the classes that are graduating"), noClasses: t("No active students yet. You can paste the names below."), past: t("Already marked as graduated"), paste: t("Or paste a list of names"), pasteHint: t("Copy the list from Excel, Word or WhatsApp, one name on each line. Nobody needs to be registered."), pasteFor: t("Their class"), pasteForHint: t("Written on the certificate, for example Grade 12."), next: t("Next: check the names"), none: t("Tick a class or paste some names first."), problem: t("That didn't work. Check the internet and try again."), found: t("{n} names found"), tooMany: t("Only the first {n} names were taken. Print these, then do the rest."), loading: t("Getting the names"),
        going: t("{n} will get a certificate"), look: t("{n} to look at"), all: t("Tick everyone"), only: t("Show only the names to look at"), fix: t("Correct all capitals and small letters"), student: t("Name on the certificate"), cls: t("Class"), twice: t("Same name twice"), caps: t("All capitals"), small: t("Small letters"), odd: t("Is this name complete?"), spelling: t("Changing a name here changes only the certificate, not the student's record."), kept: t("This list stays on this computer until you start again."), more: t("Add more names"), again: t("Start again"), sure: t("Clear this list and start again?"), show: t("Next: see the certificates"), noneOn: t("Tick at least one name."), blank: t("One of the ticked names is empty."),
        design: t("Certificate"), day: t("Date on the certificate"), print: t("Print all"), printFew: t("Print only these"), few: t("Print again only a few"), fewHint: t("Did some come out wrong? Tick them and only they will print."), find: t("Type a name to search"), clear: t("Back to everyone"), back: t("Back to the names"), pdf: t("Choose A4 paper and turn on background graphics. To keep a copy, choose Save as PDF as the printer."), test: t("Print one first to check the paper and the colours."), buy: t("This is a premium design that your school hasn't bought yet, so it shows the SAMPLE mark and can't be printed."), buyIt: t("Buy it"), sample: t("SAMPLE"), change: t("Change the design"), noOwn: t("You don't have a graduation certificate yet."), makeOwn: t("Make one, the wording is ready"), empty: t("The wording of this design uses details that some people don't have. They will be left empty:"), mark: t("Printing doesn't mark anyone as graduated. Do that on the Promotion page."), promotion: t("Promotion"),
        class: t("Class"), admission_no: t("Admission number"), born: t("Date of birth"), joined: t("Date admitted"), session: t("Academic session") }} />}</>;
}
