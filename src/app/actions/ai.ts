"use server";
/* The teacher tools. The AI only drafts: a lesson plan, exam questions, suggested marks, report comments.
   Nothing is saved until the teacher has read it and pressed save. */
import { revalidatePath } from "next/cache";
import { generateText, Output } from "ai";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { UserError, action, audit, requireSchool, str, teacherClassIds, type Ctx } from "@/lib/core";
import { isDay, isUuid } from "@/lib/format";
import { AI_OPTIONS, aiModel, aiRun, readyFor, recordUse, schoolBrief, type AiKind, type AiResult } from "@/lib/ai";
import { reportCards, termList } from "@/lib/report";

const TEACH = ["admin", "teacher"];
async function teacher(module: "learning" | "exams") {
  const ctx = await requireSchool({ roles: TEACH, module: "ai" }); if (!ctx.has(module)) throw new UserError("Your school's plan doesn't include this part.");
  return ctx;
}
async function ownClass(ctx: Ctx, id: string) {
  const [c] = isUuid(id) ? await ctx.db.select().from(s.classes).where(and(eq(s.classes.id, id), eq(s.classes.schoolId, ctx.sid))) : [];
  if (!c) throw new UserError("Choose a class."); const mine = await teacherClassIds(ctx);
  if (mine && !mine.includes(c.id)) throw new UserError("You can only do this for your own classes."); return c;
}
async function ownQuiz(ctx: Ctx, id: string) {
  const [q] = isUuid(id) ? await ctx.db.select().from(s.quizzes).where(and(eq(s.quizzes.id, id), eq(s.quizzes.schoolId, ctx.sid))) : [];
  if (!q) throw new UserError("This exam no longer exists."); await ownClass(ctx, q.classId); return q;
}
const started = async (ctx: Ctx, quizId: string) => (await ctx.db.select({ id: s.quizAttempts.id }).from(s.quizAttempts).where(and(eq(s.quizAttempts.schoolId, ctx.sid), eq(s.quizAttempts.quizId, quizId))).limit(1)).length > 0;
const subjectName = async (ctx: Ctx, id: string | null) => (id && isUuid(id) ? (await ctx.db.select({ name: s.subjects.name }).from(s.subjects).where(and(eq(s.subjects.id, id), eq(s.subjects.schoolId, ctx.sid))))[0]?.name ?? null : null);

/** One structured answer from the AI, counted against the school's allowance. */
async function ask<T>(ctx: Ctx, kind: AiKind, asked: string, schema: z.ZodType<T>, instructions: string, prompt: string): Promise<T> {
  const model = await readyFor(ctx);
  const r = await generateText({ model: aiModel(model), instructions: `${schoolBrief(ctx)}\n${instructions}`, prompt, output: Output.object({ schema }), maxOutputTokens: 6000, ...AI_OPTIONS });
  await recordUse(ctx, kind, asked, model, r.totalUsage); return r.output;
}

/* ----------------------------------------------------------------- lesson plans */

const Lesson = z.object({ title: z.string(), objectives: z.string().describe("What pupils will know or be able to do, one per line"), activities: z.string().describe("The lesson step by step with minutes for each part, then how the teacher checks learning, then homework") });
export type LessonDraft = z.infer<typeof Lesson>;
export async function draftLesson(input: { classId: string; subjectId: string; topic: string; minutes: number; notes: string }): Promise<AiResult<LessonDraft>> {
  const ctx = await teacher("learning");
  return aiRun(ctx.lang, async () => {
    const cls = await ownClass(ctx, input.classId); const subject = await subjectName(ctx, input.subjectId);
    const topic = String(input.topic ?? "").trim().slice(0, 300); if (!topic) throw new UserError("Write the topic of the lesson.");
    const minutes = Math.min(240, Math.max(10, Math.round(Number(input.minutes) || 40))); const notes = String(input.notes ?? "").trim().slice(0, 1500);
    const [syl] = subject ? await ctx.db.select({ content: s.syllabi.content }).from(s.syllabi).where(and(eq(s.syllabi.schoolId, ctx.sid), eq(s.syllabi.classId, cls.id), eq(s.syllabi.subjectId, input.subjectId))).limit(1) : [];
    return ask(ctx, "lesson", `${cls.name}${subject ? `, ${subject}` : ""}: ${topic}`, Lesson,
      "You help teachers plan lessons. Plan one lesson the teacher can teach tomorrow with what a normal classroom has: a board, exercise books and things found nearby. Keep it practical, with pupils doing and talking, not only listening.",
      [`Class: ${cls.name}`, subject && `Subject: ${subject}`, `Topic: ${topic}`, `Length: ${minutes} minutes`, notes && `The teacher's notes: ${notes}`, syl?.content && `The class's syllabus for this subject:\n${syl.content.slice(0, 3000)}`].filter(Boolean).join("\n"));
  });
}
export const saveLessonPlan = action(async (f) => {
  const ctx = await teacher("learning"); const cls = await ownClass(ctx, str(f, "classId", 40)); const subjectId = str(f, "subjectId", 40);
  const title = str(f, "title", 200); const day = str(f, "day", 10); if (!title) throw new UserError("Give the lesson a title."); if (!isDay(day)) throw new UserError("Choose the day of the lesson.");
  const sub = subjectId ? await subjectName(ctx, subjectId) : null; if (subjectId && !sub) throw new UserError("Choose a subject.");
  await ctx.db.insert(s.lessonPlans).values({ schoolId: ctx.sid, classId: cls.id, subjectId: sub ? subjectId : null, staffId: ctx.staffId, title, day, objectives: str(f, "objectives", 5000) || null, activities: str(f, "activities", 10000) || null });
  await audit(ctx, "Saved a lesson plan made with AI", `${cls.name}: ${title}`); revalidatePath("/app/lesson-plans");
  return { ok: "Lesson plan saved. You will find it in Lesson plans." };
});

/* ---------------------------------------------------------- online exam questions */

const Question = z.object({
  kind: z.enum(["choice", "written"]), prompt: z.string(),
  options: z.array(z.string()).describe("For choice: four short answers to choose from. For written: empty"),
  answer: z.number().int().describe("For choice: the position of the right answer, counting from 0. For written: -1"),
  points: z.number().int(), guide: z.string().describe("For written: what a good answer says, for the teacher marking it. For choice: empty"),
});
const Questions = z.object({ questions: z.array(Question) });
export type DraftQuestion = z.infer<typeof Question>;
/** A question as it may be saved: a choice question has 2 to 4 answers and one of them right. */
function clean(q: DraftQuestion): DraftQuestion | null {
  const prompt = String(q.prompt ?? "").trim().slice(0, 3000); const points = Math.min(100, Math.max(1, Math.round(Number(q.points) || 1))); if (!prompt) return null;
  if (q.kind === "written") return { kind: "written", prompt, options: [], answer: -1, points, guide: String(q.guide ?? "").trim().slice(0, 3000) };
  const options = (q.options ?? []).map((o) => String(o).trim().slice(0, 500)).filter(Boolean).slice(0, 4);
  return options.length >= 2 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < options.length ? { kind: "choice", prompt, options, answer: q.answer, points, guide: "" } : null;
}
export async function draftQuestions(quizId: string, input: { topic: string; choice: number; written: number }): Promise<AiResult<DraftQuestion[]>> {
  const ctx = await teacher("learning");
  return aiRun(ctx.lang, async () => {
    const q = await ownQuiz(ctx, quizId); if (await started(ctx, q.id)) throw new UserError("Students have already started, so the questions can't change.");
    const choice = Math.min(20, Math.max(0, Math.round(Number(input.choice) || 0))), written = Math.min(10, Math.max(0, Math.round(Number(input.written) || 0)));
    if (!choice && !written) throw new UserError("Ask for at least one question.");
    const topic = String(input.topic ?? "").trim().slice(0, 1500); const [cls] = await ctx.db.select({ name: s.classes.name }).from(s.classes).where(eq(s.classes.id, q.classId)); const subject = await subjectName(ctx, q.subjectId);
    const have = await ctx.db.select({ prompt: s.questions.prompt }).from(s.questions).where(eq(s.questions.quizId, q.id));
    const out = await ask(ctx, "questions", `${q.title}: ${topic || q.title}`, Questions,
      "You write school exam questions. Each question tests one thing, in words pupils of this class read easily. A choice question has four answers, one clearly right and three that a pupil who misunderstood might pick, with the right one in a different place each time. Give a choice question 1 point and a written question 2 to 10 points by how much it asks for.",
      [`Exam: ${q.title}`, `Class: ${cls?.name ?? ""}`, subject && `Subject: ${subject}`, topic && `What it should cover: ${topic}`, `Write ${choice} choice questions and ${written} written questions.`, have.length && `The exam already has these, so don't repeat them:\n${have.map((x) => `- ${x.prompt}`).join("\n")}`].filter(Boolean).join("\n"));
    return out.questions.map(clean).filter((x): x is DraftQuestion => !!x).slice(0, choice + written);
  });
}
export async function addDraftedQuestions(quizId: string, items: DraftQuestion[]): Promise<AiResult<number>> {
  const ctx = await teacher("learning");
  return aiRun(ctx.lang, async () => {
    const q = await ownQuiz(ctx, quizId); if (await started(ctx, q.id)) throw new UserError("Students have already started, so the questions can't change.");
    const ok = (Array.isArray(items) ? items.slice(0, 40) : []).map((x) => (Question.safeParse(x).success ? clean(x) : null)).filter((x): x is DraftQuestion => !!x);
    if (!ok.length) throw new UserError("Tick the questions to add.");
    // One after another, so they keep their order (questions are listed by when they were made)
    const at = Date.now(); await ctx.db.insert(s.questions).values(ok.map((x, i) => ({ schoolId: ctx.sid, quizId: q.id, kind: x.kind, prompt: x.prompt, options: x.options, answer: x.answer, points: x.points, guide: x.kind === "written" ? x.guide || null : null, createdAt: new Date(at + i) })));
    revalidatePath("/app/online-exams", "layout"); return ok.length;
  });
}

/* ------------------------------------------------------------- written answers */

const Marks = z.object({ marks: z.array(z.object({ id: z.string(), mark: z.number(), why: z.string().describe("One or two sentences for the teacher: what the answer got right and what it missed") })) });
export type MarkSuggestion = Record<string, { mark: number; why: string }>;
export async function suggestMarks(attemptId: string): Promise<AiResult<MarkSuggestion>> {
  const ctx = await teacher("learning");
  return aiRun(ctx.lang, async () => {
    const [a] = isUuid(attemptId) ? await ctx.db.select().from(s.quizAttempts).where(and(eq(s.quizAttempts.id, attemptId), eq(s.quizAttempts.schoolId, ctx.sid))) : [];
    if (!a) throw new UserError("This exam no longer exists."); const q = await ownQuiz(ctx, a.quizId);
    if (!a.submittedAt) throw new UserError("The student is still writing. Mark it once it is handed in.");
    const qs = (await ctx.db.select().from(s.questions).where(and(eq(s.questions.quizId, q.id), eq(s.questions.kind, "written"))).orderBy(asc(s.questions.createdAt)));
    const answered = qs.filter((x) => a.written[x.id]?.trim()); const none = Object.fromEntries(qs.filter((x) => !a.written[x.id]?.trim()).map((x) => [x.id, { mark: 0, why: "" }]));
    if (!answered.length) return none as MarkSuggestion;
    // The pupil's name isn't sent: only the questions, the marking guides and the answers
    const out = await ask(ctx, "marking", `${q.title}: ${answered.length} written answers`, Marks,
      "You help a teacher mark written exam answers. Mark each answer fairly against the question and the marking guide: give marks for what is right even if the words differ, and never more than the question's points. Spelling only matters if the question is about spelling. The teacher decides the final mark.",
      answered.map((x) => `Question id: ${x.id}\nQuestion (${x.points} points): ${x.prompt}\nMarking guide: ${x.guide || "none given"}\nThe pupil's answer: ${a.written[x.id].slice(0, 4000)}`).join("\n\n"));
    const got: MarkSuggestion = { ...none } as MarkSuggestion;
    for (const x of answered) { const m = out.marks.find((y) => y.id === x.id); if (m) got[x.id] = { mark: Math.min(x.points, Math.max(0, Math.round(m.mark))), why: String(m.why ?? "").slice(0, 600) }; }
    return got;
  });
}

/* ------------------------------------------------------------ report comments */

const Comments = z.object({ comments: z.array(z.object({ id: z.string(), comment: z.string() })) });
async function classTermOf(ctx: Ctx, termId: string, classId: string) {
  const cls = await ownClass(ctx, classId); const terms = await termList(ctx); const term = terms.find((x) => x.id === termId); if (!term) throw new UserError("Choose a term.");
  const students = await ctx.db.select().from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, cls.id), eq(s.students.status, "active"))).orderBy(asc(s.students.firstName));
  return { cls, term, terms, students };
}
export async function draftComments(termId: string, classId: string, ids: string[]): Promise<AiResult<Record<string, string>>> {
  const ctx = await teacher("exams");
  return aiRun(ctx.lang, async () => {
    const { cls, term, terms, students } = await classTermOf(ctx, termId, classId); const want = new Set((Array.isArray(ids) ? ids : []).filter(isUuid));
    const pick = students.filter((x) => want.has(x.id)).slice(0, 60); if (!pick.length) throw new UserError("Choose the pupils who need a comment.");
    const cards = await reportCards(ctx, term, terms, cls.id, pick); const first = new Map(pick.map((x) => [x.id, x]));
    // First names and results only: no surnames, admission numbers or other records
    const lines = cards.map(({ id, d }) => { const st = first.get(id)!; return [`Pupil id: ${id}`, `First name: ${st.firstName}${st.gender ? ` (${st.gender})` : ""}`,
      d.overall ? `Average: ${d.overall.average.toFixed(0)}% (${d.overall.grade}), place ${d.overall.place} of ${d.overall.of}` : "No exam results this term",
      d.rows.length ? `Subjects: ${d.rows.map((r) => `${r.subject} ${Math.round(r.pct)}%`).join(", ")}` : "", d.days ? `Days at school: ${d.days.here} of ${d.days.all}${d.days.late ? `, late ${d.days.late}` : ""}` : ""].filter(Boolean).join("\n"); });
    const out = await ask(ctx, "comments", `${cls.name}, ${term.name}: ${pick.length} report comments`, Comments,
      "You write the class teacher's comment on school report cards. For each pupil write one or two warm, honest sentences (at most 250 characters) that a parent understands: name a real strength from the results, and one clear thing to work on. Use the pupil's first name. Don't repeat the same sentence for different pupils. Don't mention places in class for pupils near the bottom.",
      `Class: ${cls.name}\nTerm: ${term.name}, ${term.year}\n\n${lines.join("\n\n")}`);
    return Object.fromEntries(out.comments.filter((c) => first.has(c.id)).map((c) => [c.id, String(c.comment).trim().slice(0, 600)]));
  });
}
export const saveComments = action(async (f) => {
  const ctx = await requireSchool({ roles: TEACH, module: "exams" }); const { cls, term, students } = await classTermOf(ctx, str(f, "term", 40), str(f, "class", 40));
  const rows = students.filter((x) => f.has(`c_${x.id}`)).map((x) => ({ schoolId: ctx.sid, studentId: x.id, termId: term.id, teacherComment: str(f, `c_${x.id}`, 600) || null }));
  if (!rows.length) return { ok: "Nothing to save." };
  await ctx.db.transaction(async (tx) => { for (const r of rows) await tx.insert(s.reportComments).values(r).onConflictDoUpdate({ target: [s.reportComments.studentId, s.reportComments.termId], set: { teacherComment: r.teacherComment } }); });
  await audit(ctx, "Saved report comments", `${cls.name}, ${term.name}: ${rows.length}`); revalidatePath("/app/report-cards", "layout");
  return { ok: `Comments saved for ${rows.length} pupils.` };
});
