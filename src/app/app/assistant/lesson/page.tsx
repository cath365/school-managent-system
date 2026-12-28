import Link from "next/link";
import { Head } from "@/components/ui";
import { LessonPlanner, type LessonWords } from "@/components/ai-tools";
import { AiAllowance } from "@/components/ai-allowance";
import { requireSchool, teacherClassIds } from "@/lib/core";
import { refOptions } from "@/lib/engine";
import { guard } from "@/lib/nav";
import { aiConnected } from "@/lib/ai";
export const metadata = { title: "Plan a lesson with AI" };

export default async function Lesson() {
  const ctx = await requireSchool(guard("assistant/lesson")); const { t } = ctx;
  const head = <Head title={t("Plan a lesson with AI")} back="/app/assistant" backLabel={t("AI assistant")}><Link className="btn" href="/app/lesson-plans">{t("Lesson plans")}</Link></Head>;
  if (!ctx.has("learning")) return <>{head}<p className="note warn">{t("Your school's plan doesn't include this part.")}</p></>;
  if (!aiConnected()) return <>{head}<p className="note warn">{t("The AI isn't connected yet. The platform owner needs to set it up.")}</p></>;
  const [all, subjects, mine] = await Promise.all([refOptions(ctx, "classes"), refOptions(ctx, "subjects"), teacherClassIds(ctx)]);
  const classes = mine ? all.filter((c) => mine.includes(c.id)) : all;
  const w: LessonWords = {
    cls: t("Class"), subject: t("Subject"), none: t("Any subject"), topic: t("Topic"), topicHint: t("For example: adding fractions with the same denominator"), minutes: t("Minutes"),
    notes: t("Anything else"), notesHint: t("For example: the class has 60 pupils and no textbooks"), write: t("Write the lesson plan"), writing: t("Writing the plan…"), again: t("Write it again"),
    title: t("Title"), day: t("Date"), objectives: t("Objectives"), activities: t("Activities"), save: t("Save as a lesson plan"), check: t("Read the plan and change anything before you save it."),
  };
  return <>{head}<p className="muted">{t("Say what the lesson is about, and the AI writes a plan for it: what pupils will learn, the lesson step by step, how you check they understood, and homework. Change anything, then save it to your lesson plans.")}</p>
    <AiAllowance ctx={ctx} />
    {classes.length ? <section className="card"><LessonPlanner classes={classes} subjects={subjects} today={ctx.today} w={w} /></section> : <p className="note">{t("You don't teach any class yet.")}</p>}</>;
}
