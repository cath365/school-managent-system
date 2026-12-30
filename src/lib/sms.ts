import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { and, desc, eq, gte, inArray, like, ne, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { UserError } from "./core";
import { smsNumber, smsParts } from "./sms-count";
import { notifyRoles } from "./alerts";
import { freeTrial, rentState } from "./access";
import type { Prospect } from "./prospects";

/* Text messages to parents and staff, sent through Zambox (zambox.zambrite.com), which reaches MTN, Airtel and Zamtel.
   The owner has one Zambox account (ZAMBOX_API_KEY, and ZAMBOX_SENDER once a sender name is approved). Schools buy
   SMS from the owner; every message part they send is counted against what they bought. */

/** A setting as it was pasted: quotation marks and spaces around it, and a "Bearer " or "Authorization:" in front, are left out. */
export const cleanSetting = (x?: string | null) => (x ?? "").trim().replace(/^["'`]+|["'`]+$/g, "").trim().replace(/^(authorization:\s*)?bearer\s+/i, "").trim();
const key = () => cleanSetting(process.env.ZAMBOX_API_KEY) || null;
const sender = () => cleanSetting(process.env.ZAMBOX_SENDER) || null;
/** What the owner may see about the saved key when Zambox refuses it: its length and how it starts, never the key. */
export function zamboxKeyShape() {
  const k = key() ?? ""; return { length: k.length, kind: k.startsWith("omk_test_") ? "test" : k.startsWith("omk_") ? "live" : "other", shortened: /…|\.\.\./.test(k), spaces: /\s/.test(k) } as const;
}
// SMS_TEST_URL is only for the automatic tests, which answer in place of Zambox. It is ignored online.
const endpoint = () => `${(!process.env.DATABASE_URL && process.env.SMS_TEST_URL) || "https://zambox.zambrite.com"}/api/messaging/v1/sms/send`;
/** "live": real messages. "practice": recorded but not sent (only on a computer, never online). "off": not set up. */
export const smsMode = () => (key() ? "live" : process.env.DATABASE_URL ? "off" : "practice");

/** Messages the owner sends to a school. The owner pays Zambox for them, so they never use up the school's own SMS. */
export const OWNER = "owner";
/** What a school has left: bundles bought minus every part not refused, leaving out the owner's messages to it. */
export async function smsLeft(db: DB, sid: string) {
  const [[b], [u]] = await Promise.all([db.select({ n: sql<number>`coalesce(sum(substring(${s.designPurchases.item} from 5)::int), 0)::int` }).from(s.designPurchases).where(and(eq(s.designPurchases.schoolId, sid), eq(s.designPurchases.status, "approved"), like(s.designPurchases.item, "sms-%"))),
    db.select({ n: sql<number>`coalesce(sum(${s.smsMessages.parts}), 0)::int` }).from(s.smsMessages).where(and(eq(s.smsMessages.schoolId, sid), sql`${s.smsMessages.status} <> 'failed'`, ne(s.smsMessages.kind, OWNER)))]);
  return b.n - u.n;
}

/** shown: what the list of sent messages keeps instead of the body, so a password goes to the phone and nowhere else. */
type Out = { to: string | null | undefined; body: string; kind: string; ref?: string; shown?: string };
/** Records the messages and sends them once the page has answered. With quiet, a shortage or a missing set-up skips them instead of stopping the work that caused them; with "fit", as many go as the SMS left allow. */
export async function sendSms(db: DB, school: { id: string; country: string | null }, list: Out[], by: string, quiet: boolean | "fit" = false) {
  const mode = smsMode(); if (mode === "off") { if (quiet) return 0; throw new UserError("Sending SMS isn't switched on yet. Please contact us."); }
  const real = new Map<string, string>(); // id -> the body that is sent, when the list keeps another
  const seen = new Set<string>(); const rows = list.flatMap((m) => { const to = smsNumber(m.to, school.country); const body = m.body.trim().slice(0, 918); if (!to || !body || seen.has(to + body)) return []; seen.add(to + body); const id = randomUUID(); if (m.shown) real.set(id, body); return [{ id, schoolId: school.id, to, body: m.shown ?? body, parts: smsParts(body), kind: m.kind, ref: m.ref ?? null, userName: by, status: mode === "live" ? "queued" : "practice" }]; });
  if (!rows.length) { if (quiet) return 0; throw new UserError("None of them has a phone number that can receive SMS."); }
  const saved = await db.transaction(async (tx) => {
    const t = tx as unknown as DB; await t.execute(sql`select 1 from schools where id = ${school.id} for update`); // one at a time, so the same credit isn't spent twice
    const refs = rows.flatMap((r) => r.ref ?? []); const done = refs.length ? new Set((await t.select({ ref: s.smsMessages.ref }).from(s.smsMessages).where(and(eq(s.smsMessages.schoolId, school.id), inArray(s.smsMessages.ref, refs)))).map((r) => r.ref)) : new Set();
    let todo = rows.filter((r) => !r.ref || !done.has(r.ref)); if (!todo.length) return [];
    const left = await smsLeft(t, school.id); if (quiet === "fit") { let n = 0; todo = todo.filter((r) => (n + r.parts <= left ? !!(n += r.parts) : false)); if (!todo.length) return []; }
    const need = todo.reduce((n, r) => n + r.parts, 0);
    if (need > left) { if (quiet) return []; throw new UserError(`Not enough SMS: this needs ${need} and your school has ${Math.max(0, left)}. Buy more under SMS.`); }
    return t.insert(s.smsMessages).values(todo).returning({ id: s.smsMessages.id, to: s.smsMessages.to, body: s.smsMessages.body, status: s.smsMessages.status });
  });
  const go = saved.filter((r) => r.status === "queued").map((r) => ({ ...r, body: real.get(r.id) ?? r.body })); if (go.length) { try { after(() => deliver(db, go)); } catch { await deliver(db, go); } }
  return saved.length;
}
/** The owner's own messages to schools, one per school's phone. Paid from the owner's Zambox wallet, not from a school's SMS, and kept out of the school's list. */
export async function sendOwnerSms(db: DB, list: { school: { id: string; phone: string | null; country: string | null }; body: string }[], by: string) {
  const mode = smsMode(); if (mode === "off") throw new UserError("Sending SMS isn't switched on: put your Zambox key in ZAMBOX_API_KEY on Vercel and redeploy.");
  const seen = new Set<string>(); const rows = list.flatMap(({ school, body }) => { const to = smsNumber(school.phone, school.country); const text = body.trim().slice(0, 918); if (!to || !text || seen.has(to)) return []; seen.add(to); return [{ schoolId: school.id, to, body: text, parts: smsParts(text), kind: OWNER, userName: by, status: mode === "live" ? "queued" : "practice" }]; });
  if (!rows.length) throw new UserError("None of these schools has a phone number that can receive SMS.");
  const saved = await db.insert(s.smsMessages).values(rows).returning({ id: s.smsMessages.id, to: s.smsMessages.to, body: s.smsMessages.body, status: s.smsMessages.status });
  const go = saved.filter((r) => r.status === "queued"); if (go.length) { try { after(() => deliver(db, go)); } catch { await deliver(db, go); } }
  return { sent: saved.length, skipped: list.length - saved.length };
}
/** Who the owner can text: every school that isn't suspended, those on a free trial, those that pay, or one school. */
export const pickSchools = <T extends { id: string; trialEndsAt: Date; paidUntil: Date | null; suspendedAt: Date | null }>(rows: T[], to: string, graceDays: number, now = new Date()) =>
  rows.filter((x) => { const r = rentState(x, graceDays, now); if (to.startsWith("school:")) return x.id === to.slice(7); if (r.state === "suspended") return false; return to === "all" || (to === "trial" ? freeTrial(r) : to === "paying" && r.paid && r.open); });

/** Hands the messages to Zambox, a few at a time. A refused message gives its credit back. */
async function deliver(db: DB, list: { id: string; to: string; body: string }[]) {
  const k = key(); if (!k) return; let i = 0;
  const one = async () => { for (let m = list[i++]; m; m = list[i++]) {
    try { const r = await fetch(endpoint(), { method: "POST", headers: { Authorization: `Bearer ${k}`, "Content-Type": "application/json" }, body: JSON.stringify({ to: m.to, body: m.body, senderId: sender() }), signal: AbortSignal.timeout(20_000) }); const j: any = await r.json().catch(() => null);
      if (!r.ok || !j?.id) throw new Error(String(j?.message ?? j?.error ?? `answered ${r.status}`).slice(0, 200)); await db.update(s.smsMessages).set({ status: "sent", outsideId: String(j.id) }).where(eq(s.smsMessages.id, m.id)); }
    catch (e) { await db.update(s.smsMessages).set({ status: "failed", error: (e instanceof Error ? e.message : "not sent").slice(0, 200) }).where(eq(s.smsMessages.id, m.id)); }
  } };
  await Promise.all(Array.from({ length: Math.min(6, list.length) }, one));
}
/** The school's own choices for messages that go out by themselves. "The bus is near" goes until the school switches it off; the others once it switches them on. */
export const smsAuto = (raw: unknown) => { const x = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>; return { absence: x.absence === true, receipts: x.receipts === true, bus: x.bus !== false, busStart: x.busStart === true, plans: x.plans === true }; };

/** Bus messages: nobody has to write or press anything. When the school's SMS run out, those that fit still go, and the administrators hear it once a day. */
export async function sendBusSms(db: DB, x: { id: string; name: string; country: string | null; lang: string }, list: Out[]) {
  const n = await sendSms(db, x, list, "Transport", "fit"); if (smsMode() === "off") return n;
  const refs = list.flatMap((m) => (m.ref && smsNumber(m.to, x.country) ? [m.ref] : [])); if (!refs.length || n >= refs.length) return n;
  const went = await db.select({ ref: s.smsMessages.ref }).from(s.smsMessages).where(and(eq(s.smsMessages.schoolId, x.id), inArray(s.smsMessages.ref, refs))); if (new Set(went.map((r) => r.ref)).size >= new Set(refs).size) return n;
  const [ever] = await db.select({ id: s.smsMessages.id }).from(s.smsMessages).where(and(eq(s.smsMessages.schoolId, x.id), ne(s.smsMessages.kind, OWNER))).limit(1); if (!ever) return n; // a school that never used SMS isn't bothered
  const title = translator(x.lang)("Your school's SMS are finished, so some parents didn't get a text about the bus. Buy more under SMS.");
  const [said] = await db.select({ id: s.alerts.id }).from(s.alerts).where(and(eq(s.alerts.schoolId, x.id), eq(s.alerts.title, title), gte(s.alerts.createdAt, new Date(Date.now() - 20 * 3600_000)))).limit(1);
  if (!said) await notifyRoles(db, { schoolId: x.id, kind: "bus", from: x.name, title }, ["admin"], "/app/sms"); return n;
}

/* ------------------------------------------------------------- who receives */
type Ctx = { db: DB; sid: string; school: { currency: string } };
/** Every family with an active child: the parent, their children, their classes and what is still owed. */
export async function smsFamilies(ctx: Ctx) {
  const [rows, owed] = await Promise.all([ctx.db.select({ pid: s.parents.id, name: s.parents.name, phone: s.parents.phone, child: s.students.firstName, classId: s.students.classId, sid: s.students.id }).from(s.students).innerJoin(s.parents, eq(s.parents.id, s.students.parentId)).where(and(eq(s.students.schoolId, ctx.sid), eq(s.students.status, "active"))),
    ctx.db.select({ sid: s.invoices.studentId, n: sql<number>`sum(${s.invoices.total} - ${s.invoices.paid})::float8` }).from(s.invoices).where(and(eq(s.invoices.schoolId, ctx.sid), eq(s.invoices.cancelled, false))).groupBy(s.invoices.studentId)]);
  const due = new Map(owed.map((o) => [o.sid, o.n])); const out = new Map<string, { name: string; phone: string | null; children: string[]; classes: Set<string>; balance: number }>();
  for (const r of rows) { const f = out.get(r.pid) ?? out.set(r.pid, { name: r.name, phone: r.phone, children: [], classes: new Set(), balance: 0 }).get(r.pid)!; f.children.push(r.child); if (r.classId) f.classes.add(r.classId); f.balance += Math.max(0, due.get(r.sid) ?? 0); }
  return [...out.values()];
}
export const staffPhones = (ctx: Ctx) => ctx.db.select({ name: s.staff.firstName, phone: s.staff.phone }).from(s.staff).where(and(eq(s.staff.schoolId, ctx.sid), eq(s.staff.status, "active")));
/** People who enquired or applied for a place, newest first, applications before enquiries so a parent who did both is named with the child. */
export async function smsProspects(ctx: Ctx): Promise<Prospect[]> {
  const [apps, asks] = await Promise.all([
    ctx.db.select({ id: s.applications.id, name: s.applications.parentName, child: s.applications.firstName, phone: s.applications.parentPhone, status: s.applications.status, at: s.applications.createdAt }).from(s.applications).where(eq(s.applications.schoolId, ctx.sid)).orderBy(desc(s.applications.createdAt)),
    ctx.db.select({ id: s.enquiries.id, name: s.enquiries.name, phone: s.enquiries.phone, status: s.enquiries.status, at: s.enquiries.createdAt }).from(s.enquiries).where(eq(s.enquiries.schoolId, ctx.sid)).orderBy(desc(s.enquiries.createdAt))]);
  return [...apps.map((x) => ({ ...x, kind: "application" as const })), ...asks.map((x) => ({ ...x, child: "", kind: "enquiry" as const }))];
}

/* -------------------------------------------------------- messages that go by themselves */
import { fmtDay, fmtMoney } from "./format";
import { translator } from "./i18n";
const both = (l: string[], and: string) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} ${and} ${l.at(-1)}` : l[0] ?? "");
/** "Chanda was absent today", to the parents of the children just marked absent. Once per child and day. */
export async function smsAbsence(db: DB, sid: string, ids: string[], day: string) {
  const [x] = await db.select().from(s.schools).where(eq(s.schools.id, sid)); if (!x || !smsAuto(x.sms).absence || !ids.length) return;
  const t = translator(x.lang); const kids = await db.select({ id: s.students.id, name: s.students.firstName, phone: s.parents.phone }).from(s.students).innerJoin(s.parents, eq(s.parents.id, s.students.parentId)).where(and(eq(s.students.schoolId, sid), inArray(s.students.id, ids)));
  await sendSms(db, x, kids.map((k) => ({ to: k.phone, kind: "absence", ref: `absence:${k.id}:${day}`, body: `${x.name}: ${k.name} ${t("was marked absent on")} ${fmtDay(day, x.lang)}. ${t("Please contact the school if this is a mistake.")}` })), "Attendance", true);
}
/** A receipt by SMS when fees are paid. */
export async function smsReceipt(db: DB, paymentId: string) {
  const [r] = await db.select({ p: s.payments, i: s.invoices, child: s.students.firstName, phone: s.parents.phone, x: s.schools }).from(s.payments).innerJoin(s.invoices, eq(s.invoices.id, s.payments.invoiceId)).innerJoin(s.students, eq(s.students.id, s.payments.studentId)).innerJoin(s.parents, eq(s.parents.id, s.students.parentId)).innerJoin(s.schools, eq(s.schools.id, s.payments.schoolId)).where(eq(s.payments.id, paymentId));
  if (!r || !smsAuto(r.x.sms).receipts) return; const t = translator(r.x.lang); const money = (n: number) => fmtMoney(n, r.x.currency);
  await sendSms(db, r.x, [{ to: r.phone, kind: "receipt", ref: `receipt:${paymentId}`, body: `${r.x.name}: ${t("we received")} ${money(r.p.amount)} ${t("for")} ${r.child}, ${t("receipt")} ${r.p.number}. ${t("Still to pay on this invoice")}: ${money(Math.max(0, r.i.total - r.i.paid))}. ${t("Thank you.")}` }], "Payments", true);
}
export { both as joinNames };
/** The owner's balance at Zambox, for the owner's settings page. Null when not connected; a string when Zambox refused. */
export async function zamboxWallet(): Promise<{ available: number; currency: string } | string | null> {
  const k = key(); if (!k) return null;
  try { const r = await fetch(`${(!process.env.DATABASE_URL && process.env.SMS_TEST_URL) || "https://zambox.zambrite.com"}/api/billing/v1/wallet`, { headers: { Authorization: `Bearer ${k}` }, cache: "no-store", signal: AbortSignal.timeout(8000) }); const j: any = await r.json().catch(() => null); return r.ok && j ? { available: Number(j.available ?? j.balance ?? 0), currency: String(j.currency ?? "ZMW") } : String(j?.message ?? j?.error ?? r.status); } catch { return "no answer"; }
}
