"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, count, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError, action, audit, requireSchool, saveFile, str, teacherClassIds, underLimit } from "@/lib/core";
import { notify, notifyOwners } from "@/lib/alerts";
import { dueText, tellFamily } from "@/lib/family";
import { queueMail } from "@/lib/mail";
import { checkStudentLimit, freeNumber } from "@/lib/engine";
import { ALL_STAFF_ROLES, CYCLES, type Cycle } from "@/lib/access";
import { CURRENCIES } from "@/lib/currencies";
import { parseCsv } from "@/lib/csv";
import { deleteFiles } from "@/lib/storage";
import { isDay, isUuid, round2, safeTz } from "@/lib/format";
import { LANGS } from "@/lib/i18n";
import { guard } from "@/lib/nav";
import { mayWriteTo } from "@/lib/people";

/* --------------------------------------------------------------------- library */

export const lendBook = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "librarian"], module: "library" });
  const bookId = str(f, "book", 40); const studentId = str(f, "student", 40) || null; const staffId = str(f, "staff", 40) || null; const dueOn = str(f, "due", 10);
  if (!isUuid(bookId)) throw new UserError("Choose a book."); if (!!studentId === !!staffId) throw new UserError("Choose one student or one staff member.");
  if (!isDay(dueOn) || dueOn < ctx.today) throw new UserError("Choose a return date from today on.");
  await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [book] = await db.select().from(s.books).where(and(eq(s.books.id, bookId), eq(s.books.schoolId, ctx.sid))).for("update"); if (!book) throw new UserError("Choose a book.");
    const who: any = studentId ? s.students : s.staff; const whoId = (studentId ?? staffId)!;
    const [person] = isUuid(whoId) ? await db.select({ id: who.id }).from(who).where(and(eq(who.id, whoId), eq(who.schoolId, ctx.sid), eq(who.status, "active"))) : []; if (!person) throw new UserError("Choose who is borrowing the book.");
    const out = await db.select().from(s.bookLoans).where(and(eq(s.bookLoans.bookId, bookId), isNull(s.bookLoans.returnedOn)));
    if (out.some((l) => l.studentId === whoId || l.staffId === whoId)) throw new UserError("This person already has a copy of this book.");
    if (out.length >= book.copies) throw new UserError("Every copy of this book is out on loan.");
    await db.insert(s.bookLoans).values({ schoolId: ctx.sid, bookId, studentId, staffId, issuedOn: ctx.today, dueOn }); await audit({ ...ctx, db }, "Lent a book", book.title);
    if (studentId) await tellFamily(db, { schoolId: ctx.sid, kind: "book", from: ctx.user.name, skip: ctx.user.id, student: true }, [{ studentId, title: `${book.title}. ${dueText(dueOn, ctx.school.lang)}`, href: "/app/book-loans" }]);
  });
  revalidatePath("/app", "layout"); return { ok: "Book lent." };
});
export const returnBook = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin", "librarian"], module: "library" }); const id = str(f, "id", 40); const raw = str(f, "fine", 12) || "0";
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(raw)) throw new UserError("Enter the fine as a number, or leave it empty.");
  const [l] = isUuid(id) ? await ctx.db.update(s.bookLoans).set({ returnedOn: ctx.today, fine: Number(raw) }).where(and(eq(s.bookLoans.id, id), eq(s.bookLoans.schoolId, ctx.sid), isNull(s.bookLoans.returnedOn))).returning() : [];
  if (!l) throw new UserError("This book was already returned.");
  if (l.fine > 0) await ctx.db.insert(s.otherIncome).values({ schoolId: ctx.sid, title: "Library fine", amount: l.fine, receivedOn: ctx.today, source: "Library" });
  revalidatePath("/app", "layout"); return { ok: "Book returned." };
});

/* -------------------------------------------------------------------- messages */

export const sendMessage = action(async (f) => {
  const ctx = await requireSchool(); const subject = str(f, "subject", 150); const body = str(f, "body", 10000); const to = str(f, "to", 40); const group = str(f, "group", 60);
  if (!subject || !body) throw new UserError("Write a subject and a message.");
  if (!(await underLimit(`msg:${ctx.user.id}`, 60, 60))) throw new UserError("You have sent many messages this hour. Please wait a while.");
  let ids: string[] = [];
  if (group) {
    const own = await teacherClassIds(ctx); const cls = group.replace(/^[sd]:/, ""); const office = ["admin", "receptionist"].includes(ctx.role);
    if (group.startsWith("d:") ? !ctx.isStaff : !office && !(own && isUuid(cls) && own.includes(cls))) throw new UserError("Only the office can write to a whole group.");
    const base = and(eq(s.users.schoolId, ctx.sid), eq(s.users.active, true));
    if (group === "staff") ids = (await ctx.db.select({ id: s.users.id }).from(s.users).where(and(base, inArray(s.users.role, ALL_STAFF_ROLES)))).map((r) => r.id);
    else if (group === "parent" || group === "student") ids = (await ctx.db.select({ id: s.users.id }).from(s.users).where(and(base, eq(s.users.role, group)))).map((r) => r.id);
    else if (group.startsWith("d:") && isUuid(cls)) ids = (await ctx.db.select({ id: s.users.id }).from(s.users).innerJoin(s.staff, eq(s.staff.userId, s.users.id)).where(and(base, eq(s.staff.departmentId, cls), eq(s.staff.schoolId, ctx.sid), eq(s.staff.status, "active")))).map((r) => r.id);
    else if (group.startsWith("s:") && isUuid(cls)) ids = (await ctx.db.select({ id: s.users.id }).from(s.users).innerJoin(s.students, eq(s.students.userId, s.users.id)).where(and(base, eq(s.students.classId, cls), eq(s.students.schoolId, ctx.sid), eq(s.students.status, "active")))).map((r) => r.id);
    else if (isUuid(group)) ids = (await ctx.db.select({ id: s.users.id }).from(s.users).innerJoin(s.parents, eq(s.parents.userId, s.users.id)).innerJoin(s.students, eq(s.students.parentId, s.parents.id)).where(and(base, eq(s.students.classId, group), eq(s.students.schoolId, ctx.sid), eq(s.students.status, "active")))).map((r) => r.id);
    ids = [...new Set(ids)].filter((i) => i !== ctx.user.id); if (!ids.length) throw new UserError("Nobody in this group has a login yet.");
  } else {
    if (!isUuid(to)) throw new UserError("Choose who to write to.");
    // A reply is always allowed, even to someone outside the usual list
    const [u] = await ctx.db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.id, to), eq(s.users.schoolId, ctx.sid), or(await mayWriteTo(ctx), inArray(s.users.id, ctx.db.select({ id: s.messages.senderId }).from(s.messages).where(and(eq(s.messages.schoolId, ctx.sid), eq(s.messages.recipientId, ctx.user.id)))))));
    if (!u) throw new UserError("Choose who to write to."); ids = [u.id];
  }
  const sent = await ctx.db.insert(s.messages).values(ids.map((recipientId) => ({ schoolId: ctx.sid, senderId: ctx.user.id, recipientId, subject, body }))).returning({ id: s.messages.id, to: s.messages.recipientId });
  await notify(ctx.db, { schoolId: ctx.sid, kind: "message", title: subject, from: ctx.user.name, skip: ctx.user.id }, sent.map((m) => ({ userId: m.to, href: `/app/messages?open=${m.id}` })));
  const parents = new Map((await ctx.db.select({ id: s.parents.id, userId: s.parents.userId }).from(s.parents).where(and(eq(s.parents.schoolId, ctx.sid), inArray(s.parents.userId, ids)))).map((p) => [p.userId, p.id]));
  await queueMail(ctx.db, { schoolId: ctx.sid, kind: "message", from: ctx.user.name }, sent.flatMap((m) => { const parentId = parents.get(m.to); return parentId ? [{ parentId, child: "", title: subject, href: `/app/messages?open=${m.id}` }] : []; }));
  revalidatePath("/app/messages"); return { ok: ids.length === 1 ? "Message sent." : `Message sent to ${ids.length} people.` };
});

/* ---------------------------------------------------------------------- import */

const COLS: Record<string, string[]> = { first: ["first_name", "firstname", "first"], last: ["last_name", "lastname", "surname", "last"], no: ["admission_no", "admission_number", "admission"], gender: ["gender", "sex"], birth: ["birth_date", "date_of_birth", "dob"], cls: ["class"], section: ["section"], phone: ["phone"], address: ["address"], pname: ["parent_name", "parent"], pphone: ["parent_phone"], pemail: ["parent_email"] };
export const importStudents = action(async (f) => {
  const ctx = await requireSchool(guard("student-import")); const file = f.get("file"); if (!(file instanceof File) || !file.size) throw new UserError("Choose a CSV file."); if (file.size > 2_000_000) throw new UserError("That file is too large. Split it into smaller files.");
  const rows = parseCsv(await file.text()); const head = (rows.shift() ?? []).map((h) => h.toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "")); const at = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
  if (at.first < 0 || at.last < 0 || at.cls < 0) throw new UserError("The first row must have the columns first_name, last_name and class. Download the template to see an example."); if (!rows.length) throw new UserError("The file has no students in it."); if (rows.length > 2000) throw new UserError("Import up to 2,000 students at a time.");
  const mine = await teacherClassIds(ctx); const [classes, sections] = await Promise.all([ctx.db.select().from(s.classes).where(and(eq(s.classes.schoolId, ctx.sid), mine ? (mine.length ? inArray(s.classes.id, mine) : sql`false`) : undefined)), ctx.db.select().from(s.sections).where(eq(s.sections.schoolId, ctx.sid))]); const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const problems: string[] = []; const ready = rows.map((r, i) => {
    const v = (k: string) => (at[k] >= 0 ? (r[at[k]] ?? "").slice(0, 300) : ""); const line = i + 2; const cls = classes.find((c) => same(c.name, v("cls"))); const section = v("section") ? sections.find((x) => x.classId === cls?.id && same(x.name, v("section"))) : undefined; const g = v("gender").toLowerCase();
    if (!v("first") || !v("last")) problems.push(`Row ${line}: first and last name are needed.`); else if (!cls) problems.push(`Row ${line}: there is no class called “${v("cls")}”.`); else if (v("section") && !section) problems.push(`Row ${line}: ${cls.name} has no section called “${v("section")}”.`); else if (v("birth") && !isDay(v("birth"))) problems.push(`Row ${line}: write the date of birth as 2015-04-30.`);
    return { firstName: v("first"), lastName: v("last"), no: v("no"), gender: /^(f|female)$/.test(g) ? "female" : /^(m|male)$/.test(g) ? "male" : null, birthDate: v("birth") || null, classId: cls?.id, sectionId: section?.id ?? null, phone: v("phone") || null, address: v("address") || null, pname: v("pname"), pphone: v("pphone"), pemail: v("pemail").toLowerCase() };
  });
  const given = ready.map((r) => r.no).filter(Boolean); const twice = given.find((n, i) => given.indexOf(n) !== i); if (twice) problems.push(`Admission number ${twice} is in the file twice.`);
  if (given.length) for (const t of await ctx.db.select({ no: s.students.admissionNo }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), inArray(s.students.admissionNo, given)))) problems.push(`Admission number ${t.no} is already used.`);
  if (problems.length) throw new UserError(`Nothing was imported. ${problems.slice(0, 5).join(" ")}${problems.length > 5 ? ` And ${problems.length - 5} more.` : ""}`);
  await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB; await checkStudentLimit({ ...ctx, db }, db, ready.length); const parents = new Map((await db.select().from(s.parents).where(eq(s.parents.schoolId, ctx.sid))).filter((p) => p.phone).map((p) => [p.phone!.replace(/\D/g, ""), p.id]));
    for (const { no, pname, pphone, pemail, ...r } of ready) {
      let parentId: string | null = null; const key = pphone.replace(/\D/g, "");
      if (pname) { parentId = (key && parents.get(key)) || null; if (!parentId) { const [p] = await db.insert(s.parents).values({ schoolId: ctx.sid, name: pname, phone: pphone || null, email: pemail || null }).returning(); parentId = p.id; if (key) parents.set(key, p.id); } }
      await db.insert(s.students).values({ ...r, schoolId: ctx.sid, parentId, admissionNo: no || (await freeNumber(ctx, db, "student", "", s.students, "admissionNo")), admittedOn: ctx.today });
    }
    await audit({ ...ctx, db }, "Imported students", String(ready.length));
  });
  revalidatePath("/app", "layout"); return { ok: `${ready.length} students imported.` };
});

/* -------------------------------------------------------- settings and rental */

export const saveSettings = action(async (f) => {
  const ctx = await requireSchool(guard("settings")); const name = str(f, "name", 120); const email = str(f, "email", 200).toLowerCase(); const currency = str(f, "currency", 3); const lang = str(f, "lang", 2); const website = str(f, "website", 200);
  if (name.length < 3) throw new UserError("Enter the school's name."); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("Enter a full email address."); if (!(currency in CURRENCIES) || !(lang in LANGS)) throw new UserError("Choose a currency and a language."); if (website && !/^https?:\/\/\S+$/i.test(website)) throw new UserError("The website must start with https://");
  const logo = await saveFile(ctx, f.get("logo"), { access: "public", image: true }); const or0 = (k: string, n = 300) => str(f, k, n) || null;
  await ctx.db.update(s.schools).set({ name, email, currency, lang, website: website || null, phone: or0("phone", 40), address: or0("address"), city: or0("city"), country: or0("country"), motto: or0("motto"), about: or0("about", 5000), timezone: safeTz(str(f, "timezone", 60)), admissionsOpen: f.get("admissionsOpen") === "on", emailParents: f.get("emailParents") === "on", ...(logo ? { logoId: logo } : {}) }).where(eq(s.schools.id, ctx.sid));
  if (logo && ctx.school.logoId) await deleteFiles(ctx.db, ctx.sid, [ctx.school.logoId]);
  await audit(ctx, "Changed school settings"); revalidatePath("/", "layout"); return { ok: "Settings saved." };
});
export const payRent = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true }); if (ctx.rent.state === "suspended") throw new UserError("This account is paused. Please contact us first."); if (ctx.supportBy) throw new UserError("Payments can't be sent during a support visit. Record it from the platform instead.");
  const planId = str(f, "plan", 40); const cycle = str(f, "cycle", 10) as Cycle; const reference = str(f, "reference", 100); const method = str(f, "method", 10);
  const [plan] = isUuid(planId) ? await ctx.db.select().from(s.plans).where(and(eq(s.plans.id, planId), eq(s.plans.active, true))) : []; if (!plan || !(cycle in CYCLES)) throw new UserError("Choose a plan and how long to pay for."); if (!reference) throw new UserError("Enter the payment reference, so we can find your payment.");
  const [{ n }] = await ctx.db.select({ n: count() }).from(s.students).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.status, "active"))); if (plan.studentLimit && n > plan.studentLimit) throw new UserError(`You have ${n} active students and the ${plan.name} plan covers ${plan.studentLimit}. Choose a larger plan.`);
  const proofId = await saveFile(ctx, f.get("proof"), { access: "platform" });
  await ctx.db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from schools where id = ${ctx.sid} for update`); const [open] = await tx.select({ id: s.rentPayments.id }).from(s.rentPayments).where(and(eq(s.rentPayments.schoolId, ctx.sid), eq(s.rentPayments.status, "pending"))); if (open) throw new UserError("We are already checking a payment from you. You can send the next one after that.");
    await tx.insert(s.rentPayments).values({ schoolId: ctx.sid, planId, planName: plan.name, cycle, amount: round2({ monthly: plan.monthlyPrice, term: plan.termPrice, yearly: plan.yearlyPrice }[cycle]), currency: ctx.platform.currency, method, reference, proofId }); await audit({ ...ctx, db: tx as unknown as DB }, "Sent a subscription payment", `${plan.name}, ${cycle}`);
  });
  await notifyOwners(ctx.db, { schoolId: ctx.sid, kind: "pay", title: `${plan.name}, ${ctx.platform.currency} ${round2({ monthly: plan.monthlyPrice, term: plan.termPrice, yearly: plan.yearlyPrice }[cycle])}`, from: ctx.school.name }, "/platform/payments");
  revalidatePath("/app/subscription"); return { ok: "Thank you. We will check the payment and confirm it here." };
});
export const openTicket = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true }); const subject = str(f, "subject", 150); const body = str(f, "body", 8000); if (!subject || !body) throw new UserError("Write a subject and a message.");
  const id = await ctx.db.transaction(async (tx) => { const [k] = await tx.insert(s.tickets).values({ schoolId: ctx.sid, userId: ctx.user.id, subject }).returning(); await tx.insert(s.ticketReplies).values({ ticketId: k.id, authorName: ctx.user.name, body }); return k.id; });
  await notifyOwners(ctx.db, { schoolId: ctx.sid, kind: "support", title: subject, from: ctx.school.name }, `/platform/support?open=${id}`);
  redirect(`/app/support?open=${id}`);
});
export const replyTicket = action(async (f) => {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true }); const id = str(f, "id", 40); const body = str(f, "body", 8000); if (!body) throw new UserError("Write a message.");
  const [k] = isUuid(id) ? await ctx.db.update(s.tickets).set({ status: "open", updatedAt: new Date() }).where(and(eq(s.tickets.id, id), eq(s.tickets.schoolId, ctx.sid))).returning() : []; if (!k) throw new UserError("This conversation no longer exists.");
  await ctx.db.insert(s.ticketReplies).values({ ticketId: id, authorName: ctx.user.name, body });
  await notifyOwners(ctx.db, { schoolId: ctx.sid, kind: "support", title: k.subject, from: ctx.school.name }, `/platform/support?open=${id}`);
  revalidatePath("/app/support"); return { ok: "Sent." };
});
