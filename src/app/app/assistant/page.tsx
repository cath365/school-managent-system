import Link from "next/link";
import { Assistant, type ChatWords } from "@/components/assistant";
import { Head, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { guard } from "@/lib/nav";
import { aiConnected } from "@/lib/ai";
import { REMIND_ROLES, waitingTexts } from "@/lib/reminders";
import { cancelLaterText } from "@/app/actions/sms";
import { ActionForm, Submit } from "@/components/client";
import { fmtMoment } from "@/lib/format";
import { AiAllowance } from "@/components/ai-allowance";
export const metadata = { title: "AI assistant" };

export default async function Page() {
  const ctx = await requireSchool(guard("assistant")); const { t } = ctx;
  const starters: Record<string, string[]> = {
    admin: ["Summarise today at the school.", "What needs my attention?", "Which pupils may be falling behind?", "Who owes more than 500 in school fees?", "Draft an SMS telling parents the school closes early on Friday.", "Remind a parent by SMS tomorrow at 8:00 about the fees."],
    teacher: ["Which of my pupils may be falling behind?", "How did my classes do in the exams this term?", "Give me three ideas for teaching fractions to Grade 4.", "Draft a short letter to parents about homework."],
    accountant: ["How much did we collect this month?", "Compare this month's money with last month's.", "Is anything unusual in the money?", "Which receipts came in today?", "Text a parent who owes fees a polite reminder on Monday at 9:00."],
    proprietor: ["How much money came in and went out this month?", "Compare this month's money with last month's.", "Is anything unusual in the money?", "How much is still owed in school fees?", "Remind a parent by SMS tomorrow at 8:00 about the fees."],
    receptionist: ["Which admission applications are waiting?", "What is on the school calendar this month?", "Draft a reply to a parent asking when next term starts."],
  };
  const words: ChatWords = {
    ask: t("Ask a question or ask for a draft"), send: t("Send"), stop: t("Stop"), again: t("Try again"), fresh: t("New conversation"), copy: t("Copy"), copied: t("Copied"),
    you: t("You"), ai: t("Assistant"), thinking: t("Looking it up…"), looked: t("Looked at"), failed: t("The AI didn't answer. Please try again in a moment."),
    check: t("Check names and numbers before sending anything to families."), hello: t("What would you like to know?"), slow: t("Still working. This can take up to a minute."),
    text: { title: t("Text to send"), to: t("To"), when: t("When"), approve: t("Approve and send"), cancel: t("Cancel"), approved: t("Approved. It will be sent on {when}."), sent: t("Sent."), cancelled: t("Cancelled. Nothing was sent."), failed: t("It could not be sent. See the SMS page."), notYet: t("Not sent yet. Check the person and the words, then approve.") },
    tools: { school_overview: t("the school's classes and terms"), find_students: t("pupils"), attendance: t("attendance"), fees_owed: t("unpaid fees"), money_totals: t("money in and out"), exam_results: t("exam results"), staff_list: t("staff"),
      day_summary: t("the day at the school"), things_to_check: t("what is waiting"), student_record: t("a pupil's record"), pupils_at_risk: t("pupils who may be falling behind"), admissions: t("admissions"),
      money_compare: t("two periods' money"), fee_collection: t("fee collection"), expenses_summary: t("expenses"), finance_alerts: t("money matters to look at"), purchasing: t("purchases and budgets"),
      compare_classes: t("classes' results"), teaching_materials: t("syllabus and study materials"), calendar: t("the school calendar"), staff_report: t("staff and leave"), inventory: t("inventory"), library: t("the library"), hostel: t("the hostels"), transport: t("the buses"), homework: t("homework"), timetable: t("the timetable"),
      online_exams: t("online exams"), receipts: t("receipts"), behaviour: t("behaviour records"), find_parents: t("parents"), notices: t("the noticeboard"), sms_summary: t("text messages"), remind_by_sms: t("a text to prepare") },
  };
  const later = REMIND_ROLES.includes(ctx.role) ? await waitingTexts(ctx.db, ctx.sid, ctx.user.id) : [];
  return <><Head title={t("AI assistant")}>{["admin", "teacher"].includes(ctx.role) && <Link className="btn" href="/app/assistant/lesson">{t("Plan a lesson with AI")}</Link>}</Head>
    {!aiConnected() ? <p className="note warn">{t("The assistant isn't available right now. Please try again later.")}</p> : <>
      <AiAllowance ctx={ctx} quiet />
      <section className="card"><Assistant w={words} texts={REMIND_ROLES.includes(ctx.role) ? "/app/assistant/texts" : undefined} starters={(starters[ctx.role] ?? ["What can you help me with?", "Draft a notice about the school open day."]).map((x) => t(x))} /></section>
      {later.length > 0 && <section className="card flush" id="my-later"><h2>{t("Your texts set for later")}</h2><Table head={[t("When"), t("To"), t("Message"), ""]} rows={later.map((r) => [fmtMoment(r.sendAt, ctx.tz, ctx.lang), r.toName, <span key="b" className="clip">{r.body}</span>,
        <ActionForm key="c" action={cancelLaterText} confirm={t("Cancel this text?")}><input type="hidden" name="id" value={r.id} /><Submit className="btn slim">{t("Cancel")}</Submit></ActionForm>])} /></section>}</>}</>;
}
