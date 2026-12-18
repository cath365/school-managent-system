"use server";
import { smsAbsence } from "@/lib/sms";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, action, audit, requireSchool, saveFile, str, teacherClassIds, type Ctx, leadClassIds } from "@/lib/core";
import { guard } from "@/lib/nav";
import { addDays, fmtDay, isDay, isUuid } from "@/lib/format";
import { deleteFiles } from "@/lib/storage";
import { tellFamily } from "@/lib/family";

async function checkClass(ctx: Ctx, id: string) {
  if (!isUuid(id)) throw new UserError("Choose a class.");
  const [c] = await ctx.db.select().from(s.classes).where(and(eq(s.classes.id, id), eq(s.classes.schoolId, ctx.sid)));
  if (!c) throw new UserError("Choose a class.");
  const mine = await teacherClassIds(ctx);
  if (mine && !mine.includes(id)) throw new UserError("You can only do this for your own classes.");
  return c;
}
const STATUSES = ["present", "absent", "late", "excused"];

export const saveAttendance = action(async (f) => {
  const ctx = await requireSchool(guard("attendance")); if (!ctx.isStaff) throw new UserError("Only staff can take attendance.");
  const cls = await checkClass(ctx, str(f, "class", 40)); const day = str(f, "day", 10);
  if (!isDay(day) || day > ctx.today) throw new UserError("Choose today or an earlier date.");
  const students = await ctx.db.select({ id: s.students.id }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, cls.id), eq(s.students.status, "active")));
  const rows = students.flatMap(({ id }) => { const status = str(f, `s_${id}`, 10); return STATUSES.includes(status) ? [{ schoolId: ctx.sid, studentId: id, classId: cls.id, day, status, note: str(f, `n_${id}`, 200) || null }] : []; });
  if (!rows.length) throw new UserError("Mark at least one student.");
  const before = new Map((await ctx.db.select({ id: s.attendance.studentId, status: s.attendance.status }).from(s.attendance).where(and(eq(s.attendance.schoolId, ctx.sid), eq(s.attendance.day, day), inArray(s.attendance.studentId, rows.map((r) => r.studentId))))).map((r) => [r.id, r.status]));
  await ctx.db.insert(s.attendance).values(rows).onConflictDoUpdate({ target: [s.attendance.studentId, s.attendance.day], set: { status: sql`excluded.status`, note: sql`excluded.note`, classId: sql`excluded.class_id` } });
  // Parents hear about a missing or late child once, and not about registers filled in long after the day
  if (day >= addDays(ctx.today, -3)) for (const kind of ["absent", "late"] as const) await tellFamily(ctx.db, { schoolId: ctx.sid, kind, from: ctx.user.name, skip: ctx.user.id }, rows.filter((r) => r.status === kind && before.get(r.studentId) !== kind).map((r) => ({ studentId: r.studentId, title: [fmtDay(day, ctx.school.lang), r.note].filter(Boolean).join(": "), href: "/app/attendance" })));
  await audit(ctx, "Took attendance", `${cls.name}, ${day}`); revalidatePath("/app", "layout");
  if (day === ctx.today) await smsAbsence(ctx.db, ctx.sid, rows.filter((r) => r.status === "absent").map((r) => r.studentId), day).catch((e) => console.error("absence sms", e));
  return { ok: `Attendance saved for ${rows.length} students.` };
});
export const saveStaffAttendance = action(async (f) => {
  const ctx = await requireSchool(guard("staff-attendance")); const day = str(f, "day", 10);
  if (!isDay(day) || day > ctx.today) throw new UserError("Choose today or an earlier date.");
  const list = await ctx.db.select({ id: s.staff.id }).from(s.staff).where(and(eq(s.staff.schoolId, ctx.sid), eq(s.staff.status, "active")));
  const rows = list.flatMap(({ id }) => { const status = str(f, `s_${id}`, 10); return STATUSES.includes(status) ? [{ schoolId: ctx.sid, staffId: id, day, status, note: str(f, `n_${id}`, 200) || null }] : []; });
  if (!rows.length) throw new UserError("Mark at least one person.");
  await ctx.db.insert(s.staffAttendance).values(rows).onConflictDoUpdate({ target: [s.staffAttendance.staffId, s.staffAttendance.day], set: { status: sql`excluded.status`, note: sql`excluded.note` } });
  await audit(ctx, "Took staff attendance", day); revalidatePath("/app", "layout");
  return { ok: `Attendance saved for ${rows.length} staff.` };
});

/* ------------------------------------------------------------------- timetable */

export const addLesson = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "attendance" }); const cls = await checkClass(ctx, str(f, "class", 40));
  const v = { subjectId: str(f, "subject", 40), staffId: str(f, "staff", 40) || null, sectionId: str(f, "section", 40) || null, day: Number(str(f, "day", 1)), startsAt: str(f, "startsAt", 5), endsAt: str(f, "endsAt", 5), room: str(f, "room", 60) || null };
  if (!(v.day >= 1 && v.day <= 7)) throw new UserError("Choose a day.");
  if (!/^\d\d:\d\d$/.test(v.startsAt) || !/^\d\d:\d\d$/.test(v.endsAt) || v.endsAt <= v.startsAt) throw new UserError("The lesson must end after it starts.");
  const own = async (t: any, id: string | null, what: string, more?: any) => { if (!id) return; const [r] = isUuid(id) ? await ctx.db.select({ id: t.id }).from(t).where(and(eq(t.id, id), eq(t.schoolId, ctx.sid), more)) : []; if (!r) throw new UserError(what); };
  if (!v.subjectId) throw new UserError("Choose a subject.");
  if (ctx.role === "teacher" && v.staffId !== ctx.staffId && !(await leadClassIds(ctx)).includes(cls.id)) throw new UserError("Only the class teacher can add lessons for other teachers. Choose yourself as the teacher.");
  await own(s.subjects, v.subjectId, "Choose a subject."); await own(s.staff, v.staffId, "Choose a teacher."); await own(s.sections, v.sectionId, "Choose a section of this class.", eq(s.sections.classId, cls.id));
  const same = and(eq(s.timetable.schoolId, ctx.sid), eq(s.timetable.day, v.day), sql`${s.timetable.startsAt} < ${v.endsAt}::time and ${s.timetable.endsAt} > ${v.startsAt}::time`);
  const clash = async (w: any) => (await ctx.db.select({ c: s.classes.name, a: s.timetable.startsAt, b: s.timetable.endsAt }).from(s.timetable).innerJoin(s.classes, eq(s.classes.id, s.timetable.classId)).where(and(same, w)).limit(1))[0];
  const time = (x: { a: string; b: string }) => `${x.a.slice(0, 5)}–${x.b.slice(0, 5)}`;
  const c1 = await clash(and(eq(s.timetable.classId, cls.id), v.sectionId ? or(isNull(s.timetable.sectionId), eq(s.timetable.sectionId, v.sectionId)) : undefined));
  if (c1) throw new UserError(`${cls.name} already has a lesson then (${time(c1)}).`);
  if (v.staffId) { const c2 = await clash(eq(s.timetable.staffId, v.staffId)); if (c2) throw new UserError(`This teacher is already teaching ${c2.c} then (${time(c2)}).`); }
  if (v.room) { const c3 = await clash(sql`lower(${s.timetable.room}) = lower(${v.room})`); if (c3) throw new UserError(`${v.room} is already used by ${c3.c} then (${time(c3)}).`); }
  await ctx.db.insert(s.timetable).values({ schoolId: ctx.sid, classId: cls.id, ...v }); revalidatePath("/app/timetable");
  return { ok: "Lesson added." };
});
export const removeLesson = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "attendance" }); const id = str(f, "id", 40); const mine = await teacherClassIds(ctx);
  if (mine && !mine.length) throw new UserError("You can only do this for your own classes.");
  const lead = await leadClassIds(ctx); // others may remove only their own lessons
  if (isUuid(id)) await ctx.db.delete(s.timetable).where(and(eq(s.timetable.id, id), eq(s.timetable.schoolId, ctx.sid), mine ? or(lead.length ? inArray(s.timetable.classId, lead) : sql`false`, and(inArray(s.timetable.classId, mine), eq(s.timetable.staffId, ctx.staffId!))) : undefined));
  revalidatePath("/app/timetable"); return null;
});

/* ----------------------------------------------------------------------- marks */

export const saveMarks = action(async (f) => {
  const ctx = await requireSchool(guard("marks")); const cls = await checkClass(ctx, str(f, "class", 40));
  const examId = str(f, "exam", 40); const subjectId = str(f, "subject", 40); const max = Number(str(f, "max", 8));
  if (!isUuid(examId) || !isUuid(subjectId)) throw new UserError("Choose the exam and the subject.");
  const [exam] = await ctx.db.select().from(s.exams).where(and(eq(s.exams.id, examId), eq(s.exams.schoolId, ctx.sid))); if (!exam) throw new UserError("Choose an exam.");
  const [cs] = await ctx.db.select().from(s.classSubjects).where(and(eq(s.classSubjects.schoolId, ctx.sid), eq(s.classSubjects.classId, cls.id), eq(s.classSubjects.subjectId, subjectId)));
  if (!cs) throw new UserError("This class doesn't take that subject.");
  if (ctx.role === "teacher") {
    if (cs.staffId !== ctx.staffId) throw new UserError("Only the teacher of this subject can enter its marks.");
    if (exam.published) throw new UserError("These results are published. Ask the administrator to unpublish the exam before changing marks.");
  }
  if (!(max > 0 && max <= 1000)) throw new UserError("“Marks out of” must be between 1 and 1000.");
  const students = await ctx.db.select({ id: s.students.id, n: s.students.firstName, l: s.students.lastName }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, cls.id), eq(s.students.status, "active")));
  const put: (typeof s.marks.$inferInsert)[] = []; const clear: string[] = [];
  for (const st of students) {
    const key = `m_${st.id}`; if (!f.has(key)) continue; const raw = str(f, key, 10);
    if (!raw) { clear.push(st.id); continue; }
    const score = Number(raw); if (!/^\d+(\.\d{1,2})?$/.test(raw) || score > max) throw new UserError(`${st.n} ${st.l}: enter a mark from 0 to ${max}.`);
    put.push({ schoolId: ctx.sid, examId, classId: cls.id, subjectId, studentId: st.id, score, maxScore: max, remark: str(f, `r_${st.id}`, 200) || null });
  }
  const here = and(eq(s.marks.schoolId, ctx.sid), eq(s.marks.examId, examId), eq(s.marks.subjectId, subjectId));
  await ctx.db.transaction(async (tx) => {
    if (clear.length) await tx.delete(s.marks).where(and(here, inArray(s.marks.studentId, clear)));
    if (put.length) await tx.insert(s.marks).values(put).onConflictDoUpdate({ target: [s.marks.examId, s.marks.studentId, s.marks.subjectId], set: { score: sql`excluded.score`, maxScore: sql`excluded.max_score`, remark: sql`excluded.remark`, classId: sql`excluded.class_id` } });
    await audit({ ...ctx, db: tx as unknown as DB }, "Saved marks", `${exam.name}, ${cls.name}: ${put.length} students`);
  });
  revalidatePath("/app", "layout"); return { ok: `Marks saved for ${put.length} students.` };
});
export const saveComment = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "exams" }); const studentId = str(f, "student", 40); const termId = str(f, "term", 40);
  if (!isUuid(studentId) || !isUuid(termId)) throw new UserError("This record no longer exists.");
  const [st] = await ctx.db.select().from(s.students).where(and(eq(s.students.id, studentId), eq(s.students.schoolId, ctx.sid)));
  const [term] = await ctx.db.select().from(s.terms).where(and(eq(s.terms.id, termId), eq(s.terms.schoolId, ctx.sid)));
  if (!st || !term) throw new UserError("This record no longer exists."); await checkClass(ctx, st.classId ?? "");
  const set = { teacherComment: str(f, "teacherComment", 600) || null, ...(ctx.role === "admin" ? { headComment: str(f, "headComment", 600) || null } : {}) };
  await ctx.db.insert(s.reportComments).values({ schoolId: ctx.sid, studentId, termId, ...set }).onConflictDoUpdate({ target: [s.reportComments.studentId, s.reportComments.termId], set });
  revalidatePath("/app/report-cards", "layout"); return { ok: "Comments saved." };
});

/* -------------------------------------------------------------------- homework */

export const handIn = action(async (f) => {
  const ctx = await requireSchool({ roles: ["student"], module: "learning" }); const me = ctx.children[0]; const id = str(f, "id", 40);
  const [a] = isUuid(id) ? await ctx.db.select().from(s.assignments).where(and(eq(s.assignments.id, id), eq(s.assignments.schoolId, ctx.sid))) : [];
  if (!a || !me || a.classId !== me.classId) throw new UserError("This homework is for another class.");
  const [old] = await ctx.db.select().from(s.submissions).where(and(eq(s.submissions.assignmentId, id), eq(s.submissions.studentId, me.id)));
  if (old?.marks != null) throw new UserError("This has already been marked, so it can't be changed.");
  const body = str(f, "body", 20000) || null; const fileId = (await saveFile(ctx, f.get("file"), { access: "staff" })) ?? old?.fileId ?? null;
  if (!body && !fileId) throw new UserError("Write an answer or add a file.");
  const set = { body, fileId, submittedAt: new Date() };
  await ctx.db.insert(s.submissions).values({ schoolId: ctx.sid, assignmentId: id, studentId: me.id, ...set }).onConflictDoUpdate({ target: [s.submissions.assignmentId, s.submissions.studentId], set });
  if (old?.fileId && old.fileId !== fileId) await deleteFiles(ctx.db, ctx.sid, [old.fileId]);
  revalidatePath("/app/homework", "layout"); return { ok: "Handed in." };
});
export const gradeHomework = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const id = str(f, "id", 40);
  const [r] = isUuid(id) ? await ctx.db.select({ sub: s.submissions, a: s.assignments }).from(s.submissions).innerJoin(s.assignments, eq(s.assignments.id, s.submissions.assignmentId)).where(and(eq(s.submissions.id, id), eq(s.submissions.schoolId, ctx.sid))) : [];
  if (!r) throw new UserError("This record no longer exists."); await checkClass(ctx, r.a.classId);
  const raw = str(f, "marks", 8); const marks = raw ? Number(raw) : null;
  if (marks !== null && !(marks >= 0 && marks <= r.a.maxMarks)) throw new UserError(`Enter a mark from 0 to ${r.a.maxMarks}.`);
  await ctx.db.update(s.submissions).set({ marks, feedback: str(f, "feedback", 2000) || null }).where(eq(s.submissions.id, id));
  if (marks !== null && marks !== r.sub.marks) await tellFamily(ctx.db, { schoolId: ctx.sid, kind: "marked", from: ctx.user.name, skip: ctx.user.id, student: true }, [{ studentId: r.sub.studentId, title: `${r.a.title}: ${marks} / ${r.a.maxMarks}`, href: `/app/homework/${r.a.id}/submissions` }]);
  revalidatePath("/app/homework", "layout"); return { ok: "Saved." };
});

/* ---------------------------------------------------------------- online exams */

async function ownQuiz(ctx: Ctx, id: string) {
  const [q] = isUuid(id) ? await ctx.db.select().from(s.quizzes).where(and(eq(s.quizzes.id, id), eq(s.quizzes.schoolId, ctx.sid))) : [];
  if (!q) throw new UserError("This exam no longer exists."); await checkClass(ctx, q.classId); return q;
}
const started = async (ctx: Ctx, quizId: string) => (await ctx.db.select({ id: s.quizAttempts.id }).from(s.quizAttempts).where(and(eq(s.quizAttempts.schoolId, ctx.sid), eq(s.quizAttempts.quizId, quizId))).limit(1)).length > 0;
export const addQuestion = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const q = await ownQuiz(ctx, str(f, "quiz", 40));
  if (await started(ctx, q.id)) throw new UserError("Students have already started, so the questions can't change.");
  const prompt = str(f, "prompt", 3000); const given = [0, 1, 2, 3].map((i) => str(f, `o${i}`, 500)); const right = Number(str(f, "answer", 1) || -1); const points = Number(str(f, "points", 3));
  if (!prompt) throw new UserError("Write the question.");
  if (given.filter(Boolean).length < 2) throw new UserError("Give at least two answers to choose from.");
  if (!given[right]) throw new UserError("Choose which answer is right.");
  if (!(Number.isInteger(points) && points >= 1 && points <= 100)) throw new UserError("Points must be a whole number from 1 to 100.");
  const options = given.filter(Boolean); // blank lines are dropped, so find where the right answer ended up
  await ctx.db.insert(s.questions).values({ schoolId: ctx.sid, quizId: q.id, prompt, options, answer: given.slice(0, right).filter(Boolean).length, points });
  revalidatePath("/app/online-exams", "layout"); return { ok: "Question added." };
});
export const removeQuestion = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"], module: "learning" }); const q = await ownQuiz(ctx, str(f, "quiz", 40)); const id = str(f, "id", 40);
  if (await started(ctx, q.id)) throw new UserError("Students have already started, so the questions can't change.");
  if (isUuid(id)) await ctx.db.delete(s.questions).where(and(eq(s.questions.id, id), eq(s.questions.quizId, q.id)));
  revalidatePath("/app/online-exams", "layout"); return null;
});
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
  const qs = await ctx.db.select().from(s.questions).where(eq(s.questions.quizId, q.id)); const answers: Record<string, number> = {}; let score = 0;
  for (const x of qs) { const v = str(f, `q_${x.id}`, 2); if (!late && v !== "" && Number(v) in x.options) { answers[x.id] = Number(v); if (Number(v) === x.answer) score += x.points; } }
  await ctx.db.update(s.quizAttempts).set({ submittedAt: new Date(), answers, score, maxScore: qs.reduce((n, x) => n + x.points, 0) }).where(mine);
  redirect(`/app/online-exams/${q.id}/take${late ? "?late=1" : ""}`);
});
