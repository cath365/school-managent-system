"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, action, audit, issueLogin, requireSchool, str, teacherClassIds, type Ctx } from "@/lib/core";
import { notify } from "@/lib/alerts";
import { checkStudentLimit, deleteRecord, freeNumber, openResource, saveRecord } from "@/lib/engine";
import { isUuid, today } from "@/lib/format";
import { addDepartments } from "@/lib/setup";
import { translator } from "@/lib/i18n";
import { sendSms } from "@/lib/sms";
import { fillSms, smsNumber } from "@/lib/sms-count";
import { siteUrl } from "@/lib/social";

async function open(f: FormData) {
  const o = await openResource(str(f, "_res", 40), "add");
  if (!o) throw new UserError("That page doesn't exist.");
  return o;
}
export const saveRecordAction = action(async (f) => {
  const { ctx, res } = await open(f); const id = str(f, "_id", 40) || null;
  const row = await saveRecord(ctx, res, id, f);
  revalidatePath("/app", "layout");
  redirect(str(f, "_next") === "new" ? `/app/${res.key}/new?added=1` : `/app/${res.key}/${row.id}`);
});
export const deleteRecordAction = action(async (f) => {
  const { ctx, res } = await open(f);
  try { await deleteRecord(ctx, res, str(f, "_id", 40)); }
  catch (e) {
    const code = (e as any)?.cause?.code ?? (e as any)?.code;
    if (code === "23503") throw new UserError(`${ctx.t("Other records still use this, so it can't be removed.")} ${res.removeHint ? ctx.t(res.removeHint) : ""}`);
    throw e;
  }
  redirect(`/app/${res.key}`);
});

/* ---------------------------------------------------------------------- logins */

async function loginFor(ctx: Ctx, kind: string, id: string) {
  const { db, sid } = ctx;
  if (!isUuid(id)) throw new UserError("This record no longer exists.");
  if (kind === "staff") {
    const [r] = await db.select().from(s.staff).where(and(eq(s.staff.id, id), eq(s.staff.schoolId, sid)));
    if (!r) throw new UserError("This record no longer exists.");
    if (r.status !== "active") throw new UserError("This person has left. Set them to Active first.");
    const login = r.email ?? r.phone; if (!login && !r.userId) throw new UserError("Add an email or phone number first. It becomes their login.");
    const out = await issueLogin(ctx, { userId: r.userId, login: login ?? "", name: `${r.firstName} ${r.lastName}`, role: r.role });
    await db.update(s.staff).set({ userId: out.userId }).where(eq(s.staff.id, id)); return { ...out, name: `${r.firstName} ${r.lastName}`, phone: r.phone };
  }
  if (kind === "parents") {
    const [r] = await db.select().from(s.parents).where(and(eq(s.parents.id, id), eq(s.parents.schoolId, sid)));
    if (!r) throw new UserError("This record no longer exists.");
    const login = r.email ?? r.phone; if (!login && !r.userId) throw new UserError("Add an email or phone number first. It becomes their login.");
    const out = await issueLogin(ctx, { userId: r.userId, login: login ?? "", name: r.name, role: "parent" });
    await db.update(s.parents).set({ userId: out.userId }).where(eq(s.parents.id, id)); return { ...out, name: r.name, phone: r.phone };
  }
  if (kind === "students") {
    const [r] = await db.select().from(s.students).where(and(eq(s.students.id, id), eq(s.students.schoolId, sid)));
    if (!r) throw new UserError("This record no longer exists.");
    if (r.status !== "active") throw new UserError("Only active students can have a login.");
    const out = await issueLogin(ctx, { userId: r.userId, login: `${r.admissionNo}@${ctx.school.slug}`.replace(/\s+/g, ""), name: `${r.firstName} ${r.lastName}`, role: "student" });
    await db.update(s.students).set({ userId: out.userId }).where(eq(s.students.id, id)); const [p] = !r.phone && r.parentId ? await db.select({ phone: s.parents.phone }).from(s.parents).where(and(eq(s.parents.id, r.parentId), eq(s.parents.schoolId, sid))) : [];
    return { ...out, name: `${r.firstName} ${r.lastName}`, phone: r.phone || p?.phone || null }; // a child without a phone: to the parent
  }
  throw new UserError("That page doesn't exist.");
}
export const giveLogin = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher"] });
  if (ctx.role === "teacher") { // only for students of their own classes
    const [st] = str(f, "kind", 20) === "students" && isUuid(str(f, "id", 40)) ? await ctx.db.select({ c: s.students.classId }).from(s.students).where(and(eq(s.students.id, str(f, "id", 40)), eq(s.students.schoolId, ctx.sid))) : [];
    if (!st?.c || !((await teacherClassIds(ctx)) ?? []).includes(st.c)) throw new UserError("You can only do this for your own classes.");
  }
  const out = await loginFor(ctx, str(f, "kind", 20), str(f, "id", 40));
  await audit(ctx, "Created or reset a login", out.login);
  const sms = f.get("sms") === "on" ? await loginBySms(ctx, out) : null;
  revalidatePath("/app", "layout");
  return { secret: { login: out.login, password: out.password }, ...sms };
});
/** Sends the new login to the person's phone. The list of sent messages keeps it without the password.
    If it can't go, the login is still made and shown, with the reason. */
async function loginBySms(ctx: Ctx, out: { login: string; password: string; name: string; phone: string | null }) {
  if (!out.phone) return { error: "There is no phone number, so it was not sent by SMS." };
  if (!smsNumber(out.phone, ctx.school.country)) return { error: "This phone number can't receive SMS, so it was not sent by SMS." };
  const t = translator(ctx.school.lang); const v = { school: ctx.school.name, name: out.name, login: out.login, site: `${(await siteUrl()).replace(/^https?:\/\//, "")}/login` };
  const text = t("{school}: a login for {name}. Login: {login} Password: {password} Sign in at {site} and choose your own password.");
  try { await sendSms(ctx.db, ctx.school, [{ to: out.phone, kind: "login", body: fillSms(text, { ...v, password: out.password }), shown: fillSms(text, { ...v, password: "******" }) }], ctx.user.name); }
  catch (e) { if (e instanceof UserError) return { error: `${ctx.t("It was not sent by SMS")}: ${ctx.t(e.message)}` }; throw e; }
  return { ok: "It was also sent by SMS." };
}
export const toggleLogin = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"] }); const id = str(f, "id", 40);
  if (!isUuid(id) || id === ctx.user.id) throw new UserError("You can't switch off your own login.");
  const [u] = await ctx.db.select().from(s.users).where(and(eq(s.users.id, id), eq(s.users.schoolId, ctx.sid)));
  if (!u) throw new UserError("This login no longer exists.");
  await ctx.db.update(s.users).set({ active: !u.active }).where(eq(s.users.id, id));
  if (u.active) await ctx.db.delete(s.userSessions).where(eq(s.userSessions.userId, id));
  await audit(ctx, u.active ? "Switched off a login" : "Switched on a login", u.login);
  revalidatePath("/app/users");
  return { ok: u.active ? "Login switched off." : "Login switched on." };
});

/* ------------------------------------------------------------------ admissions */

/** Turns an application into a student, and links or creates the parent. */
export const admit = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "receptionist"], module: "frontoffice" }); const id = str(f, "id", 40);
  if (!isUuid(id)) throw new UserError("This record no longer exists.");
  const studentId = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [a] = await db.select().from(s.applications).where(and(eq(s.applications.id, id), eq(s.applications.schoolId, ctx.sid))).for("update");
    if (!a) throw new UserError("This record no longer exists.");
    if (a.studentId) throw new UserError("This applicant has already been admitted.");
    if (!a.classId) throw new UserError("Choose the class first: edit the application and set “Class applied for”.");
    await checkStudentLimit({ ...ctx, db }, db, 1);
    let [parent] = await db.select().from(s.parents).where(and(eq(s.parents.schoolId, ctx.sid), eq(s.parents.phone, a.parentPhone))).limit(1);
    if (!parent) [parent] = await db.insert(s.parents).values({ schoolId: ctx.sid, name: a.parentName, phone: a.parentPhone, email: a.parentEmail, address: a.address }).returning();
    const [st] = await db.insert(s.students).values({
      schoolId: ctx.sid, admissionNo: await freeNumber(ctx, db, "student", "", s.students, "admissionNo"), firstName: a.firstName, lastName: a.lastName, gender: a.gender, birthDate: a.birthDate,
      classId: a.classId, parentId: parent.id, address: a.address, previousSchool: a.previousSchool, admittedOn: today(ctx.tz),
    }).returning();
    await db.update(s.applications).set({ status: "admitted", studentId: st.id }).where(eq(s.applications.id, id));
    await audit({ ...ctx, db }, "Admitted a student", `${st.firstName} ${st.lastName} (${st.admissionNo})`);
    return st.id;
  });
  redirect(`/app/students/${studentId}`);
});

/* ------------------------------------------------------------------- promotion */

export const promote = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"] });
  const from = str(f, "from", 40); const to = str(f, "to", 40); const picks = f.getAll("pick").map(String).filter(isUuid);
  if (!picks.length) throw new UserError("Tick at least one student.");
  const classes = await ctx.db.select().from(s.classes).where(eq(s.classes.schoolId, ctx.sid));
  const a = classes.find((c) => c.id === from); const b = classes.find((c) => c.id === to);
  if (!a || (to !== "alumni" && !b)) throw new UserError("Choose the class to move to.");
  if (a.id === to) throw new UserError("Choose a different class to move to.");
  const [year] = await ctx.db.select().from(s.years).where(and(eq(s.years.schoolId, ctx.sid), eq(s.years.isCurrent, true)));
  const n = await ctx.db.transaction(async (tx) => {
    const who = and(eq(s.students.schoolId, ctx.sid), eq(s.students.classId, a.id), eq(s.students.status, "active"), inArray(s.students.id, picks));
    const rows = await tx.select({ id: s.students.id, userId: s.students.userId }).from(s.students).where(who);
    if (!rows.length) return 0;
    await tx.insert(s.promotions).values(rows.map((r) => ({ schoolId: ctx.sid, studentId: r.id, yearName: year?.name ?? ctx.today.slice(0, 4), fromClass: a.name, toClass: b?.name ?? "Graduated", outcome: b ? "promoted" : "graduated" })));
    await tx.update(s.students).set(b ? { classId: b.id, sectionId: null } : { status: "alumni", sectionId: null, graduationYear: Number((year?.endsOn ?? ctx.today).slice(0, 4)) }).where(who);
    const logins = rows.flatMap((r) => r.userId ?? []);
    if (!b && logins.length) { await tx.update(s.users).set({ active: false }).where(inArray(s.users.id, logins)); await tx.delete(s.userSessions).where(inArray(s.userSessions.userId, logins)); }
    await audit({ ...ctx, db: tx as unknown as DB }, "Promoted students", `${rows.length}: ${a.name} to ${b?.name ?? "alumni"}`);
    return rows.length;
  });
  revalidatePath("/app", "layout");
  return { ok: b ? `${n} students moved to ${b.name}.` : `${n} students graduated and are now alumni.` };
});

/* ------------------------------------------------------- departments and positions */

/** Gives many workers their department and position at once. People who were not changed are skipped. */
export const placeWorkers = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"] });
  const n = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; const mine = (t: any) => eq(t.schoolId, ctx.sid);
    const people = await db.select().from(s.staff).where(and(mine(s.staff), eq(s.staff.status, "active")));
    const deps = new Set((await db.select({ id: s.departments.id }).from(s.departments).where(mine(s.departments))).map((d) => d.id)); const jobs = new Map((await db.select().from(s.positions).where(mine(s.positions))).map((p) => [p.id, p]));
    let done = 0;
    for (const p of people) {
      if (!f.has(`d_${p.id}`)) continue; const departmentId = str(f, `d_${p.id}`, 40); const positionId = str(f, `p_${p.id}`, 40); const name = `${p.firstName} ${p.lastName}`;
      if (departmentId === (p.departmentId ?? "") && positionId === (p.positionId ?? "")) continue; // not touched
      const job = jobs.get(positionId);
      if (!deps.has(departmentId) || !job || (job.departmentId && job.departmentId !== departmentId)) throw new UserError(`${name}: choose a department and a position.`);
      await db.update(s.staff).set({ departmentId, positionId }).where(and(eq(s.staff.id, p.id), mine(s.staff))); done++;
    }
    if (done) await audit({ ...ctx, db }, "Placed workers", String(done));
    return done;
  });
  if (!n) throw new UserError("Nothing has changed yet. Choose a department and a position first.");
  revalidatePath("/app", "layout"); return { ok: `${n} workers placed.` };
});
export const addUsualDepartments = action(async () => {
  const ctx = await requireSchool({ roles: ["admin"] });
  await ctx.db.transaction(async (tx) => { const db = tx as unknown as DB; await addDepartments(db, ctx.sid); await audit({ ...ctx, db }, "Added the usual departments and positions"); });
  revalidatePath("/app", "layout"); return { ok: "Departments and positions added." };
});

/** Approves or turns down a leave request. The administrator decides any; a head of department, those of their own workers. */
export const decideLeave = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "teacher", "accountant", "librarian", "receptionist", "hostel_manager", "driver", "support"], module: "hr" });
  const id = str(f, "id", 40); const decision = str(f, "decision", 10); const reply = str(f, "reply", 300) || null;
  if (!isUuid(id) || !["approved", "rejected"].includes(decision)) throw new UserError("This record no longer exists.");
  const [l] = await ctx.db.select({ l: s.leaves, dep: s.staff.departmentId, name: s.staff.firstName, login: s.staff.userId }).from(s.leaves).innerJoin(s.staff, eq(s.staff.id, s.leaves.staffId)).where(and(eq(s.leaves.id, id), eq(s.leaves.schoolId, ctx.sid)));
  if (!l) throw new UserError("This record no longer exists.");
  if (ctx.role !== "admin" && (!l.dep || !ctx.headOf.includes(l.dep) || l.l.staffId === ctx.staffId)) throw new UserError("Only the administrator or the head of their department can decide this.");
  if (l.l.status !== "pending") throw new UserError("This request has already been answered, so it can't be changed.");
  await ctx.db.update(s.leaves).set({ status: decision, decision: reply }).where(and(eq(s.leaves.id, id), eq(s.leaves.schoolId, ctx.sid)));
  await notify(ctx.db, { schoolId: ctx.sid, kind: decision === "approved" ? "leaveYes" : "leaveNo", title: [`${l.l.fromDay} – ${l.l.toDay}`, reply].filter(Boolean).join(": "), from: ctx.user.name, skip: ctx.user.id }, [{ userId: l.login, href: `/app/leave/${id}` }]);
  await audit(ctx, decision === "approved" ? "Approved leave" : "Turned down leave", l.name);
  revalidatePath("/app", "layout"); return { ok: decision === "approved" ? "Leave approved." : "Leave turned down." };
});
