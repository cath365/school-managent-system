"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, isNull, like, lt, sql } from "drizzle-orm";
import { s } from "@/db";
import type { ExamEvent } from "@/db/schema";
import { UserError, action, audit, requireSchool, saveFile, str, teacherClassIds, type Ctx } from "@/lib/core";
import { isUuid } from "@/lib/format";
import { deleteFiles } from "@/lib/storage";
import { tellFamily } from "@/lib/family";
import { photoEvery, PHOTO_DAYS } from "@/lib/exam-rules";

async function ownQuiz(ctx: Ctx, id: string) {
  const [q] = isUuid(id) ? await ctx.db.select().from(s.quizzes).where(and(eq(s.quizzes.id, id), eq(s.quizzes.schoolId, ctx.sid))) : [];
  if (!q) throw new UserError("This exam no longer exists.");
  const mine = await teacherClassIds(ctx);
  if (mine && !mine.includes(q.classId)) throw new UserError("You can only do this for your own classes.");
  return q;
}
const started = async (ctx: Ctx, quizId: string) => (await ctx.db.select({ id: s.quizAttempts.id }).from(s.quizAttempts).where(and(eq(s.quizAttempts.schoolId, ctx.sid), eq(s.quizAttempts.quizId, quizId))).limit(1)).length > 0;
const points = (f: FormData) => { const n = Number(str(f, "points", 3)); if (!(Number.isInteger(n) && n >= 1 && n <= 100)) throw new UserError("Points must be a whole number from 1 to 100."); return n; };

export const addQuestion = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const q = await ownQuiz(ctx, str(f, "quiz", 40));
  if (await started(ctx, q.id)) throw new UserError("Students have already started, so the questions can't change.");
  const prompt = str(f, "prompt", 3000); if (!prompt) throw new UserError("Write the question.");
  if (str(f, "kind", 10) === "written") {
    await ctx.db.insert(s.questions).values({ schoolId: ctx.sid, quizId: q.id, kind: "written", prompt, options: [], answer: -1, points: points(f), guide: str(f, "guide", 3000) || null });
    revalidatePath("/app/online-exams", "layout"); return { ok: "Question added." };
  }
  const given = [0, 1, 2, 3].map((i) => str(f, `o${i}`, 500)); const right = Number(str(f, "answer", 1) || -1);
  if (given.filter(Boolean).length < 2) throw new UserError("Give at least two answers to choose from.");
  if (!given[right]) throw new UserError("Choose which answer is right.");
  const pts = points(f); const options = given.filter(Boolean); // blank lines are dropped, so find where the right answer ended up
  await ctx.db.insert(s.questions).values({ schoolId: ctx.sid, quizId: q.id, prompt, options, answer: given.slice(0, right).filter(Boolean).length, points: pts });
  revalidatePath("/app/online-exams", "layout"); return { ok: "Question added." };
});
export const removeQuestion = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const q = await ownQuiz(ctx, str(f, "quiz", 40)); const id = str(f, "id", 40);
  if (await started(ctx, q.id)) throw new UserError("Students have already started, so the questions can't change.");
  if (isUuid(id)) await ctx.db.delete(s.questions).where(and(eq(s.questions.id, id), eq(s.questions.quizId, q.id)));
  revalidatePath("/app/online-exams", "layout"); return null;
});

/* ------------------------------------------------------------ writing the exam */

async function studentQuiz(ctx: Ctx, id: string) {
  const me = ctx.children[0]; const [q] = isUuid(id) ? await ctx.db.select().from(s.quizzes).where(and(eq(s.quizzes.id, id), eq(s.quizzes.schoolId, ctx.sid), eq(s.quizzes.published, true))) : [];
  if (!q || !me || q.classId !== me.classId) throw new UserError("This exam is for another class.");
  return { q, me };
}
export const startQuiz = action(async (f) => {
  const ctx = await requireSchool({ roles: ["student"], module: "learning" }); const { q, me } = await studentQuiz(ctx, str(f, "quiz", 40));
  if (ctx.today < q.opensOn || ctx.today > q.closesOn) throw new UserError("This exam isn't open today.");
  const [any] = await ctx.db.select({ id: s.questions.id }).from(s.questions).where(eq(s.questions.quizId, q.id)).limit(1); if (!any) throw new UserError("This exam has no questions yet.");
  await ctx.db.insert(s.quizAttempts).values({ schoolId: ctx.sid, quizId: q.id, studentId: me.id }).onConflictDoNothing();
  redirect(`/app/online-exams/${q.id}/take`);
});
export const submitQuiz = action(async (f) => {
  const ctx = await requireSchool({ roles: ["student"], module: "learning" }); const { q, me } = await studentQuiz(ctx, str(f, "quiz", 40));
  const mine = and(eq(s.quizAttempts.quizId, q.id), eq(s.quizAttempts.studentId, me.id), isNull(s.quizAttempts.submittedAt));
  const [a] = await ctx.db.select().from(s.quizAttempts).where(mine); if (!a) throw new UserError("You have already handed in this exam.");
  const late = Date.now() > a.startedAt.getTime() + q.minutes * 60_000 + 30_000; // 30 seconds for a slow connection
  const qs = await ctx.db.select().from(s.questions).where(eq(s.questions.quizId, q.id)); const answers: Record<string, number> = {}; const written: Record<string, string> = {}; let score = 0;
  for (const x of qs) {
    if (late) break;
    if (x.kind === "written") { const v = str(f, `w_${x.id}`, 10000); if (v) written[x.id] = v; continue; }
    const v = str(f, `q_${x.id}`, 2); if (v !== "" && Number(v) in x.options) { answers[x.id] = Number(v); if (Number(v) === x.answer) score += x.points; }
  }
  // Written answers wait for the teacher. A blank one gets 0 now, so it doesn't hold up the result.
  const toMark = qs.filter((x) => x.kind === "written"); const marks = Object.fromEntries(toMark.filter((x) => !written[x.id]).map((x) => [x.id, 0]));
  const done = toMark.every((x) => x.id in marks);
  await ctx.db.update(s.quizAttempts).set({ submittedAt: new Date(), answers, written, marks, choiceScore: score, score, maxScore: qs.reduce((n, x) => n + x.points, 0), markedAt: done ? new Date() : null }).where(mine);
  redirect(`/app/online-exams/${q.id}/take${late ? "?late=1" : ""}`);
});

/** The attempt a student is writing now, while there is still time (and a little more for a slow line). */
async function writing(ctx: Ctx, quizId: string) {
  const { q, me } = await studentQuiz(ctx, quizId);
  const [a] = await ctx.db.select().from(s.quizAttempts).where(and(eq(s.quizAttempts.quizId, q.id), eq(s.quizAttempts.studentId, me.id), isNull(s.quizAttempts.submittedAt)));
  if (!a || Date.now() > a.startedAt.getTime() + q.minutes * 60_000 + 120_000) return null;
  return { q, a };
}

export const examPhoto = action(async (f) => {
  const ctx = await requireSchool({ roles: ["student"], module: "learning" }); const w = await writing(ctx, str(f, "quiz", 40));
  if (!w || !w.q.camera) return null;
  const photo = f.get("photo"); const reason = ["start", "timer", "back"].includes(str(f, "reason", 10)) ? str(f, "reason", 10) : "timer";
  if (!(photo instanceof File) || photo.type !== "image/jpeg" || !photo.size || photo.size > 300_000) return null;
  // Enough for one photo per interval, plus the ones taken on coming back to the page
  const [{ n }] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(s.examPhotos).where(eq(s.examPhotos.attemptId, w.a.id));
  if (n >= Math.ceil((w.q.minutes * 60) / photoEvery(w.q.minutes)) + 40) return null;
  const fileId = await saveFile({ db: ctx.db, sid: ctx.sid, user: ctx.user }, new File([photo], `exam-photo-${w.a.id}.jpg`, { type: "image/jpeg" }), { access: "staff", image: true });
  if (fileId) await ctx.db.insert(s.examPhotos).values({ schoolId: ctx.sid, attemptId: w.a.id, fileId, reason });
  if (reason === "start") await clearOldPhotos(ctx).catch((e) => console.error("Old exam photos were not cleared:", e));
  return null;
});

const KINDS: ExamEvent["kind"][] = ["away", "camera-off", "opened", "no-camera"];
export const examEvent = action(async (f) => {
  const ctx = await requireSchool({ roles: ["student"], module: "learning" }); const w = await writing(ctx, str(f, "quiz", 40)); if (!w) return null;
  const kind = KINDS.find((k) => k === str(f, "kind", 20)); if (!kind) return null;
  const seconds = Math.min(86_400, Math.max(0, Math.round(Number(str(f, "seconds", 6)) || 0)));
  if (kind === "away" && seconds < 2) return null; // a blink, such as a notification sliding down
  const ev: ExamEvent = { at: new Date().toISOString(), kind, ...(kind === "away" || kind === "camera-off" ? { seconds } : {}) };
  const away = kind === "away" ? 1 : 0;
  await ctx.db.update(s.quizAttempts).set({
    events: sql`case when jsonb_array_length(${s.quizAttempts.events}) < 300 then ${s.quizAttempts.events} || ${JSON.stringify([ev])}::jsonb else ${s.quizAttempts.events} end`,
    awayCount: sql`${s.quizAttempts.awayCount} + ${away}`, awaySeconds: sql`${s.quizAttempts.awaySeconds} + ${away ? seconds : 0}`,
  }).where(eq(s.quizAttempts.id, w.a.id));
  return null;
});

/** Exam photos are kept for a while, then removed, so they don't fill the school's storage. */
async function clearOldPhotos(ctx: Ctx) {
  const before = new Date(Date.now() - PHOTO_DAYS * 86_400_000);
  const old = await ctx.db.select({ id: s.files.id }).from(s.files).where(and(eq(s.files.schoolId, ctx.sid), like(s.files.name, "exam-photo-%"), lt(s.files.createdAt, before))).limit(500);
  await ctx.db.delete(s.examPhotos).where(and(eq(s.examPhotos.schoolId, ctx.sid), lt(s.examPhotos.takenAt, before)));
  await deleteFiles(ctx.db, ctx.sid, old.map((x) => x.id));
}

/* -------------------------------------------------------------------- marking */

async function attemptOf(ctx: Ctx, id: string) {
  const [a] = isUuid(id) ? await ctx.db.select().from(s.quizAttempts).where(and(eq(s.quizAttempts.id, id), eq(s.quizAttempts.schoolId, ctx.sid))) : [];
  if (!a) throw new UserError("This exam no longer exists."); return { a, q: await ownQuiz(ctx, a.quizId) };
}
export const markWritten = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const { a, q } = await attemptOf(ctx, str(f, "attempt", 40));
  if (!a.submittedAt) throw new UserError("The student is still writing. Mark it once it is handed in.");
  const qs = await ctx.db.select().from(s.questions).where(and(eq(s.questions.quizId, q.id), eq(s.questions.kind, "written")));
  const marks: Record<string, number> = { ...a.marks };
  for (const x of qs) {
    const v = str(f, `m_${x.id}`, 6); if (v === "") { delete marks[x.id]; continue; }
    const n = Number(v); if (!(Number.isInteger(n) && n >= 0 && n <= x.points)) throw new UserError("Each mark must be a whole number from 0 to the question's points.");
    marks[x.id] = n;
  }
  const done = qs.every((x) => x.id in marks); const score = (a.choiceScore ?? 0) + qs.reduce((n, x) => n + (marks[x.id] ?? 0), 0);
  await ctx.db.update(s.quizAttempts).set({ marks, score, markedAt: done ? a.markedAt ?? new Date() : null }).where(eq(s.quizAttempts.id, a.id));
  if (done && !a.markedAt) await tellFamily(ctx.db, { schoolId: ctx.sid, kind: "marked", from: ctx.user.name, skip: ctx.user.id, student: true }, [{ studentId: a.studentId, title: `${q.title}: ${score} / ${a.maxScore}`, href: "/app/online-exams" }]);
  revalidatePath("/app/online-exams", "layout"); return { ok: done ? "Marks saved. The result is ready." : "Marks saved. Some written answers still need a mark." };
});

export const removeExamPhotos = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const q = await ownQuiz(ctx, str(f, "quiz", 40));
  const tries = await ctx.db.select({ id: s.quizAttempts.id }).from(s.quizAttempts).where(and(eq(s.quizAttempts.quizId, q.id), eq(s.quizAttempts.schoolId, ctx.sid)));
  if (!tries.length) return { ok: "There are no photos." };
  const gone = await ctx.db.delete(s.examPhotos).where(and(eq(s.examPhotos.schoolId, ctx.sid), inArray(s.examPhotos.attemptId, tries.map((x) => x.id)))).returning({ fileId: s.examPhotos.fileId });
  await deleteFiles(ctx.db, ctx.sid, gone.map((x) => x.fileId));
  await audit(ctx, "Deleted exam photos", `${q.title}: ${gone.length}`);
  revalidatePath("/app/online-exams", "layout"); return { ok: `${gone.length} photos deleted.` };
});
