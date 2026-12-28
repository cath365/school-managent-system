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
    admin: ["How many pupils are in each class?", "Which pupils were absent most this week?", "Who owes more than 500 in school fees?", "Draft an SMS telling parents the school closes early on Friday."],
    teacher: ["How did my classes do in the exams this term?", "Which of my pupils were absent most this month?", "Give me three ideas for teaching fractions to Grade 4.", "Draft a short letter to parents about homework."],
    accountant: ["How much did we collect this month?", "Who owes the most in school fees?", "Draft a polite SMS reminding parents to pay school fees."],
    proprietor: ["How much money came in and went out this month?", "How much is still owed in school fees?", "Explain the difference between fees billed and fees collected."],
  };
  const words: ChatWords = {
    ask: t("Ask a question or ask for a draft"), send: t("Send"), stop: t("Stop"), again: t("Try again"), fresh: t("New conversation"), copy: t("Copy"), copied: t("Copied"),
    you: t("You"), ai: t("Assistant"), thinking: t("Looking it up…"), looked: t("Looked at"), failed: t("The AI didn't answer. Please try again in a moment."),
    hint: t("Enter sends. Shift and Enter for a new line."), check: t("The assistant can be wrong. Check names and numbers before you send anything to families."),
    tools: { school_overview: t("the school's classes and terms"), find_students: t("pupils"), attendance: t("attendance"), fees_owed: t("unpaid fees"), money_totals: t("money in and out"), exam_results: t("exam results"), staff_list: t("staff") },
  };
  return <><Head title={t("AI assistant")}>{["admin", "teacher"].includes(ctx.role) && <Link className="btn" href="/app/assistant/lesson">{t("Plan a lesson with AI")}</Link>}</Head>
    <p className="muted">{t("Ask about your school's pupils, attendance, fees and results, or ask for a letter, SMS or notice. The assistant only sees what you can see in the app, and it never sends or changes anything.")}</p>
    {!aiConnected() ? <p className="note warn">{t("The AI isn't connected yet. The platform owner needs to set it up.")}</p> : <>
      <AiAllowance ctx={ctx} />
      <section className="card"><Assistant w={words} starters={(starters[ctx.role] ?? ["What can you help me with?", "Draft a notice about the school open day."]).map((x) => t(x))} /></section></>}</>;
}
