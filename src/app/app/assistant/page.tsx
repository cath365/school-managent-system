import Link from "next/link";
import { Assistant, type ChatWords } from "@/components/assistant";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { aiConnected } from "@/lib/ai";
import { AiAllowance } from "@/components/ai-allowance";
export const metadata = { title: "AI assistant" };

export default async function Page() {
  const ctx = await requireSchool(guard("assistant")); const { t } = ctx;
  const starters: Record<string, string[]> = {
    admin: ["Summarise today at the school.", "What needs my attention?", "Which pupils may be falling behind?", "Who owes more than 500 in school fees?", "Draft an SMS telling parents the school closes early on Friday."],
    teacher: ["Which of my pupils may be falling behind?", "How did my classes do in the exams this term?", "Give me three ideas for teaching fractions to Grade 4.", "Draft a short letter to parents about homework."],
    accountant: ["How much did we collect this month?", "Compare this month's money with last month's.", "Is anything unusual in the money?", "Draft a polite SMS reminding parents to pay school fees."],
    proprietor: ["How much money came in and went out this month?", "Compare this month's money with last month's.", "Is anything unusual in the money?", "How much is still owed in school fees?"],
    receptionist: ["Which admission applications are waiting?", "What is on the school calendar this month?", "Draft a reply to a parent asking when next term starts."],
  };
  const words: ChatWords = {
    ask: t("Ask a question or ask for a draft"), send: t("Send"), stop: t("Stop"), again: t("Try again"), fresh: t("New conversation"), copy: t("Copy"), copied: t("Copied"),
    you: t("You"), ai: t("Assistant"), thinking: t("Looking it up…"), looked: t("Looked at"), failed: t("The AI didn't answer. Please try again in a moment."),
    hint: t("Enter sends. Shift and Enter for a new line."), check: t("The assistant can be wrong. Check names and numbers before you send anything to families."),
    tools: { school_overview: t("the school's classes and terms"), find_students: t("pupils"), attendance: t("attendance"), fees_owed: t("unpaid fees"), money_totals: t("money in and out"), exam_results: t("exam results"), staff_list: t("staff"),
      day_summary: t("the day at the school"), things_to_check: t("what is waiting"), student_record: t("a pupil's record"), pupils_at_risk: t("pupils who may be falling behind"), admissions: t("admissions"),
      money_compare: t("two periods' money"), fee_collection: t("fee collection"), expenses_summary: t("expenses"), finance_alerts: t("money matters to look at"), purchasing: t("purchases and budgets"),
      compare_classes: t("classes' results"), teaching_materials: t("syllabus and study materials"), calendar: t("the school calendar"), staff_report: t("staff and leave"), inventory: t("inventory") },
  };
  return <><Head title={t("AI assistant")}>{["admin", "teacher"].includes(ctx.role) && <Link className="btn" href="/app/assistant/lesson">{t("Plan a lesson with AI")}</Link>}</Head>
    <p className="muted">{t("Ask about your school's pupils, attendance, fees and results, or ask for a letter, SMS or notice. The assistant only sees what you can see in the app, and it never sends or changes anything.")}</p>
    {!aiConnected() ? <p className="note warn">{t("The AI isn't connected yet. The platform owner needs to set it up.")}</p> : <>
      <AiAllowance ctx={ctx} />
      <section className="card"><Assistant w={words} starters={(starters[ctx.role] ?? ["What can you help me with?", "Draft a notice about the school open day."]).map((x) => t(x))} /></section></>}</>;
}
