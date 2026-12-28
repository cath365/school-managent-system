import { and, asc, eq, inArray } from "drizzle-orm";
import { s } from "@/db";
import { saveComments } from "@/app/actions/ai";
import { ActionForm, AutoForm, Submit } from "@/components/client";
import { AiComments } from "@/components/ai-tools";
import { AiAllowance } from "@/components/ai-allowance";
import { Empty, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { formOptions } from "@/lib/engine";
import { guard } from "@/lib/nav";
import { termList } from "@/lib/report";
import { aiConnected } from "@/lib/ai";
export const metadata = { title: "Report comments with AI" };

/** The class teacher's comment for every pupil of a class on one page. The AI fills the empty ones; the teacher reads them and saves. */
export default async function Comments({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireSchool(guard("report-cards/comments")); const { t } = ctx; const q = await searchParams;
  const head = <Head title={t("Report comments with AI")} back={`/app/report-cards${q.term ? `?term=${q.term}` : ""}`} backLabel={t("Report cards")} />;
  if (!ctx.has("exams")) return <>{head}<p className="note warn">{t("Your school's plan doesn't include this part.")}</p></>;
  const terms = await termList(ctx); const term = terms.find((x) => x.id === q.term) ?? terms.find((x) => x.isCurrent) ?? terms[0];
  const { classes } = await formOptions(ctx, [{ name: "c", label: "", type: "ref", ref: "classes" }]); const cls = classes.find((c) => c.id === q.class) ?? classes[0];
  if (!term || !cls) return <>{head}<section className="card"><Empty>{t("Add a term first.")}</Empty></section></>;
  const pupils = await ctx.db.select().from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, cls.id), eq(s.students.status, "active"))).orderBy(asc(s.students.firstName));
  const notes = pupils.length ? await ctx.db.select().from(s.reportComments).where(and(eq(s.reportComments.termId, term.id), inArray(s.reportComments.studentId, pupils.map((x) => x.id)))) : [];
  const said = new Map(notes.map((n) => [n.studentId, n.teacherComment ?? ""])); const empty = pupils.filter((x) => !said.get(x.id)).length;
  return <>{head}<p className="muted">{t("Write the class teacher's comment for the whole class here. The AI can write the empty ones from each pupil's results and attendance this term. Read every comment and change it before you save: you know your pupils best.")}</p>
    <AutoForm><div><label htmlFor="term">{t("Term")}</label><select id="term" name="term" defaultValue={term.id}>{terms.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.year}</option>)}</select></div>
      <div><label htmlFor="class">{t("Class")}</label><select id="class" name="class" defaultValue={cls.id}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div></AutoForm>
    {aiConnected() && ctx.has("ai") && pupils.length > 0 && <section className="card stack-s"><p>{empty} {t("of")} {pupils.length} {t("pupils have no comment yet.")}</p><AiAllowance ctx={ctx} />
      <AiComments termId={term.id} classId={cls.id} w={{ write: t("Write the empty comments with AI"), writing: t("Writing comments…"), done: t("{n} comments written. Read them, change any, then save."), none: t("Every pupil already has a comment.") }} /></section>}
    {pupils.length ? <ActionForm key={term.id + cls.id} action={saveComments}><input type="hidden" name="term" value={term.id} /><input type="hidden" name="class" value={cls.id} />
      <section className="card stack">{pupils.map((x) => <div key={x.id}><label htmlFor={`c_${x.id}`}><b>{x.firstName} {x.lastName}</b></label><textarea id={`c_${x.id}`} name={`c_${x.id}`} data-pupil={x.id} rows={2} maxLength={600} defaultValue={said.get(x.id) ?? ""} /></div>)}</section>
      <div><Submit>{t("Save comments")}</Submit></div></ActionForm> : <section className="card"><Empty>{t("No active students in this class yet.")}</Empty></section>}</>;
}
