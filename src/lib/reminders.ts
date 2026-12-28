import "server-only";
/* Texts set for later through the AI assistant. The AI only prepares one ("proposed"): it goes nowhere until the person who set it
   taps Approve, and then it goes once, at its time. Until then it can be cancelled. School staff text their parents and staff
   (paid from the school's SMS, like the SMS page); the platform owner texts schools (paid from the owner's Zambox wallet).
   Due texts are sent when any open page checks in (app/app/alerts/check), so one goes within a few minutes of its time while
   anyone is using SchoolDesk, and otherwise as soon as someone opens it. */
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { smsNumber, smsParts } from "./sms-count";
import { sendOwnerSms, sendSms, smsLeft } from "./sms";

/** Who may set texts through the assistant: the people of the SMS page, and the proprietor (who has no SMS page, so their texts are listed on the assistant page). */
export const REMIND_ROLES = ["admin", "accountant", "receptionist", "proprietor"];
const MAX_WAITING = 50, MAX_DAYS = 90, MAX_CHARS = 459; // three SMS parts at most

/** "2026-12-30T08:00" as it reads on a clock in a time zone, as a moment. */
export function clockToDate(local: string, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(local.trim()); if (!m) return null;
  const want = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]); if (Number.isNaN(want)) return null;
  const shift = (at: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at; };
  const guess = want - shift(want); return new Date(want - shift(guess));
}
/** A moment as the clock shows it in a time zone: "Wednesday 2026-12-30 08:00". */
export const onClock = (d: Date, tz: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", weekday: "long", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};
const ending = (phone: string) => `…${phone.replace(/\D/g, "").slice(-3)}`;
type Found = { kind: "parent" | "staff" | "school"; id: string; name: string; phone: string | null; about?: string };

/** What the AI is told about a prepared text. The phone number itself is never given, only its last three digits. */
const shown = (r: typeof s.smsReminders.$inferSelect, tz: string) => ({ id: r.id, to: r.toName, phoneEnds: ending(r.toPhone), message: r.body, sendsAt: onClock(r.sendAt, tz), smsParts: smsParts(r.body), status: r.status });

/** Checks a text and its time, and saves it as proposed. Several matching people: the AI is given them to ask which one. */
async function propose(db: DB, o: { schoolId: string | null; userId: string; byName: string; tz: string; country: string | null; found: Found[]; message: string; sendAt: string }) {
  const body = o.message.trim(); if (!body) return { error: "Write the message first." };
  if (body.length > MAX_CHARS) return { error: `The message is too long: keep it under ${MAX_CHARS} characters (it is ${body.length}).` };
  if (!o.found.length) return { error: "Nobody matches that name." };
  if (o.found.length > 1) return { ask: "More than one matches. Ask the person which one they mean.", choices: o.found.slice(0, 8).map((f) => ({ name: f.name, ...(f.about && { about: f.about }) })) };
  const who = o.found[0]; const phone = smsNumber(who.phone, o.country);
  if (!phone) return { error: `${who.name} has no phone number saved that can receive SMS. Add one on their page first.` };
  const at = o.sendAt.trim().toLowerCase() === "now" ? new Date() : clockToDate(o.sendAt, o.tz);
  if (!at) return { error: "Give the time as YYYY-MM-DDTHH:MM, or now." };
  if (at.getTime() < Date.now() - 5 * 60_000) return { error: "That time has already passed. Choose a later time, or now." };
  if (at.getTime() > Date.now() + MAX_DAYS * 864e5) return { error: `A text can be set at most ${MAX_DAYS} days ahead.` };
  const R = s.smsReminders;
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(R).where(and(o.schoolId ? eq(R.schoolId, o.schoolId) : isNull(R.schoolId), inArray(R.status, ["proposed", "approved"])));
  if (n >= MAX_WAITING) return { error: `There are already ${MAX_WAITING} texts waiting. Cancel some first.` };
  const [r] = await db.insert(R).values({ schoolId: o.schoolId, userId: o.userId, byName: o.byName, toKind: who.kind, toId: who.id, toName: who.name, toPhone: phone, body, sendAt: at }).returning();
  return { prepared: shown(r, o.tz), note: "Not sent. A card with Approve and Cancel is shown under your answer; it goes only once the person taps Approve. Never say it was sent or approved." };
}

/** A school's parents or staff matching a name (a parent also by their child's name). */
async function schoolPeople(db: DB, sid: string, kind: "parent" | "staff", name: string, classIds: string[] | null): Promise<Found[]> {
  const q = `%${name.trim().replace(/[%_\\]/g, "")}%`;
  if (kind === "staff") {
    const rows = await db.select({ id: s.staff.id, first: s.staff.firstName, last: s.staff.lastName, phone: s.staff.phone, role: s.staff.role }).from(s.staff)
      .where(and(eq(s.staff.schoolId, sid), eq(s.staff.status, "active"), sql`(${s.staff.firstName} || ' ' || ${s.staff.lastName}) ilike ${q}`)).limit(9);
    return rows.map((r) => ({ kind, id: r.id, name: `${r.first} ${r.last}`, phone: r.phone, about: r.role }));
  }
  const rows = await db.select({ id: s.parents.id, name: s.parents.name, phone: s.parents.phone, child: s.students.firstName, last: s.students.lastName, classId: s.students.classId }).from(s.parents)
    .innerJoin(s.students, and(eq(s.students.parentId, s.parents.id), eq(s.students.status, "active")))
    .where(and(eq(s.parents.schoolId, sid), sql`(${s.parents.name} || ' ' || ${s.students.firstName} || ' ' || ${s.students.lastName}) ilike ${q}`)).limit(40);
  const out = new Map<string, Found>();
  for (const r of rows) { if (classIds && !classIds.includes(r.classId ?? "")) continue; const f = out.get(r.id); if (f) f.about += `, ${r.child} ${r.last}`; else out.set(r.id, { kind, id: r.id, name: r.name, phone: r.phone, about: `parent of ${r.child} ${r.last}` }); }
  return [...out.values()];
}

/** School staff: prepares a text to one parent or member of staff. */
export async function proposeSchoolText(db: DB, who: { sid: string; userId: string; byName: string; role: string; tz: string; country: string | null }, input: { to: "parent" | "staff"; name: string; message: string; sendAt: string }) {
  if (!REMIND_ROLES.includes(who.role)) return { error: "Your role can't send texts." };
  const found = await schoolPeople(db, who.sid, input.to, input.name, null);
  return propose(db, { schoolId: who.sid, userId: who.userId, byName: who.byName, tz: who.tz, country: who.country, found, message: input.message, sendAt: input.sendAt });
}
/** The platform owner: prepares a text to one school's phone. */
export async function proposeOwnerText(db: DB, who: { userId: string; byName: string; tz: string }, input: { school: string; message: string; sendAt: string }) {
  const q = `%${input.school.trim().replace(/[%_\\]/g, "")}%`;
  const rows = await db.select({ id: s.schools.id, name: s.schools.name, phone: s.schools.phone, country: s.schools.country }).from(s.schools).where(sql`${s.schools.name} ilike ${q}`).limit(9);
  return propose(db, { schoolId: null, userId: who.userId, byName: who.byName, tz: who.tz, country: rows[0]?.country ?? null, found: rows.map((r) => ({ kind: "school" as const, id: r.id, name: r.name, phone: r.phone })), message: input.message, sendAt: input.sendAt });
}

type Who = { userId: string; schoolId: string | null; role: string };
/** One of this person's texts: the one who set it, in the same school (or the owner's own). */
const theirs = (who: Who, id: string) => and(eq(s.smsReminders.id, id), who.schoolId ? eq(s.smsReminders.schoolId, who.schoolId) : isNull(s.smsReminders.schoolId));

/** Approve: only by the person who set it, and only while it is proposed. A school must have the SMS for it. A text due now goes at once. */
export async function approveText(db: DB, who: Who, id: string) {
  const R = s.smsReminders; const [r] = await db.select().from(R).where(and(theirs(who, id), eq(R.userId, who.userId)));
  if (!r) return { error: "That text wasn't found." };
  if (r.status !== "proposed") return { status: r.status };
  if (r.schoolId) { if (!REMIND_ROLES.includes(who.role)) return { error: "Your role can't send texts." };
    const left = await smsLeft(db, r.schoolId); if (left < smsParts(r.body)) return { error: `Not enough SMS: this needs ${smsParts(r.body)} and your school has ${Math.max(0, left)}. Buy more under SMS.` }; }
  const [a] = await db.update(R).set({ status: "approved", approvedAt: new Date() }).where(and(eq(R.id, id), eq(R.status, "proposed"))).returning();
  if (!a) return { status: "changed" };
  if (a.sendAt.getTime() <= Date.now() + 60_000) await sendDueTexts(db);
  const [now] = await db.select({ status: R.status, error: R.error }).from(R).where(eq(R.id, id));
  return { status: now.status, error: now.error ?? undefined };
}
/** Cancel, before it goes: the person who set it, or a school's administrator. */
export async function cancelText(db: DB, who: Who, id: string) {
  const R = s.smsReminders;
  const [r] = await db.update(R).set({ status: "cancelled", doneAt: new Date() }).where(and(theirs(who, id), inArray(R.status, ["proposed", "approved"]), who.role === "admin" || who.role === "owner" ? undefined : eq(R.userId, who.userId))).returning({ id: R.id });
  return r ? { status: "cancelled" } : { error: "It can't be cancelled: it has gone already, or isn't yours." };
}
/** The texts still to go, soonest first: a school's or the owner's for the SMS pages, or one person's for the assistant page. */
export const waitingTexts = (db: DB, schoolId: string | null, userId?: string) => db.select().from(s.smsReminders)
  .where(and(schoolId ? eq(s.smsReminders.schoolId, schoolId) : isNull(s.smsReminders.schoolId), eq(s.smsReminders.status, "approved"), userId ? eq(s.smsReminders.userId, userId) : undefined)).orderBy(asc(s.smsReminders.sendAt)).limit(50);

let lastRun = 0;
/** Sends every approved text whose time has come, once each: claiming one ("sending") is a single update, so two checks at once can't both send it. */
export async function sendDueTexts(db: DB, every = 0) {
  if (every && Date.now() - lastRun < every) return 0; lastRun = Date.now();
  const R = s.smsReminders;
  const due = await db.update(R).set({ status: "sending" }).where(and(eq(R.status, "approved"), lte(R.sendAt, new Date()))).returning();
  for (const r of due) {
    try {
      if (r.schoolId) {
        const [school] = await db.select({ id: s.schools.id, country: s.schools.country }).from(s.schools).where(eq(s.schools.id, r.schoolId));
        await sendSms(db, school, [{ to: r.toPhone, body: r.body, kind: "later", ref: `text:${r.id}` }], r.byName);
      } else {
        const [school] = await db.select({ id: s.schools.id, phone: s.schools.phone, country: s.schools.country }).from(s.schools).where(eq(s.schools.id, r.toId ?? ""));
        if (!school) throw new Error("The school is no longer there.");
        await sendOwnerSms(db, [{ school: { ...school, phone: r.toPhone }, body: r.body }], r.byName);
      }
      await db.update(R).set({ status: "sent", doneAt: new Date() }).where(eq(R.id, r.id));
    } catch (e) {
      await db.update(R).set({ status: "failed", doneAt: new Date(), error: (e instanceof Error ? e.message : "Not sent").slice(0, 200) }).where(eq(R.id, r.id));
    }
  }
  return due.length;
}
