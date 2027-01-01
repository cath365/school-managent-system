import "server-only";
import { after } from "next/server";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { and, count, desc, eq, gt, inArray, isNull, lt } from "drizzle-orm";
import { getDb, s, type DB } from "@/db";
import { translator } from "@/lib/i18n";

/* Notifications: each one rings and pops up for one person until they open it. While the site is open the page asks for
   new ones every few seconds. Phones and computers that allowed it also get them while the site is closed (web push). */

/** The heading of each kind, shown in the reader's language. */
export const ALERT_KINDS = {
  message: "New message", homework: "New homework", exam: "New online exam", class: "You were given a class",
  marked: "Homework marked", absent: "Absent from school", late: "Late to school", results: "Exam results are out", live: "New live class", material: "New study material",
  invoice: "New school fees invoice", paid: "Payment received", behaviour: "Behaviour note", health: "Health visit", book: "Book borrowed", place: "Hostel or transport place", bus: "School bus", plan: "School fees payment plan",
  leave: "Leave request to answer", leaveYes: "Your leave was approved", leaveNo: "Your leave was turned down",
  pay: "Payment to check", payYes: "Your payment was confirmed", payNo: "Your payment was turned down",
  support: "Support message", school: "New school signed up", statement: "New platform statement",
  approval: "Expense to approve", approvalYes: "Your expense was approved", approvalNo: "Your expense was turned down", toPay: "Expense to pay",
  bigExpense: "Large expense", finance: "Money record changed",
  feesReady: "Parents can now pay fees by phone", feesNeeds: "Bila needs something more from the school", feesStopped: "Paying fees by phone was stopped",
} as const;
export type AlertKind = keyof typeof ALERT_KINDS;
export const kindLabel = (k: string) => ALERT_KINDS[k as AlertKind] ?? "Notifications";
type New = { userId: string | null | undefined; href: string; title?: string };

/** Records notifications and sends them to phones once the page has answered. Never stops the work that caused them. */
export async function notify(db: DB, v: { schoolId: string; kind: AlertKind; title?: string; from: string; skip?: string }, to: New[]) {
  const rows = [...new Map(to.filter((x) => x.userId && x.userId !== v.skip).map((x) => ({ schoolId: v.schoolId, userId: x.userId!, kind: v.kind, title: (x.title ?? v.title ?? "").slice(0, 200), fromName: v.from, href: x.href })).map((x) => [`${x.userId}|${x.title}|${x.href}`, x])).values()];
  const ids: string[] = [];
  for (let i = 0; i < rows.length; i += 500) ids.push(...(await db.insert(s.alerts).values(rows.slice(i, i + 500)).returning({ id: s.alerts.id })).map((r) => r.id));
  // Runs after the answer is sent, so after the save is final. Outside a page (scripts, tests) there is nothing to run it.
  if (ids.length) try { after(() => push(ids).catch((e) => console.error("push", e))); } catch { /* not in a page */ }
  return ids;
}

/** Tells the owners of the platform, for example that a school sent a payment to check. */
export async function notifyOwners(db: DB, v: { schoolId: string; kind: AlertKind; title: string; from: string }, href: string) {
  try {
    const owners = await db.select({ id: s.users.id }).from(s.users).where(and(isNull(s.users.schoolId), eq(s.users.active, true)));
    return await notify(db, v, owners.map((o) => ({ userId: o.id, href })));
  } catch (e) { console.error("notify owners", e); return []; }
}
/** Tells the people of a school who hold these roles, for example the administrators and the accountant. */
export async function notifyRoles(db: DB, v: { schoolId: string; kind: AlertKind; title: string; from: string; skip?: string }, roles: string[], href: string) {
  try {
    const people = await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.schoolId, v.schoolId), inArray(s.users.role, roles), eq(s.users.active, true)));
    return await notify(db, v, people.map((p) => ({ userId: p.id, href })));
  } catch (e) { console.error("notify roles", e); return []; }
}

/** The logins of a class: its students and their parents. */
export async function classPeople(db: DB, schoolId: string, classId: string) {
  const rows = await db.select({ student: s.students.userId, parent: s.parents.userId }).from(s.students).leftJoin(s.parents, eq(s.parents.id, s.students.parentId))
    .where(and(eq(s.students.schoolId, schoolId), eq(s.students.classId, classId), eq(s.students.status, "active")));
  return [...new Set(rows.flatMap((r) => [r.student, r.parent]).filter((x): x is string => !!x))];
}

/* ------------------------------------------------------------------- for the page */

const mine = (userId: string) => and(eq(s.alerts.userId, userId), isNull(s.alerts.seenAt));
export async function unseen(db: DB, userId: string, lang: string) {
  const t = translator(lang);
  const [[{ n }], rows] = await Promise.all([db.select({ n: count() }).from(s.alerts).where(mine(userId)), db.select().from(s.alerts).where(mine(userId)).orderBy(desc(s.alerts.createdAt)).limit(3)]);
  return { n, items: rows.map((r) => ({ id: r.id, kind: t(kindLabel(r.kind)), title: r.title, from: r.fromName ?? "", href: r.href })) };
}
/** Marks notifications as seen: some, those of one page, or all. Only ever the person's own. */
export async function markSeen(db: DB, userId: string, what: { ids?: string[]; href?: string; all?: boolean }) {
  const which = what.all ? undefined : what.ids?.length ? inArray(s.alerts.id, what.ids) : what.href ? eq(s.alerts.href, what.href) : null;
  if (which !== null) await db.update(s.alerts).set({ seenAt: new Date() }).where(and(mine(userId), which));
}

/* ------------------------------------------------------------------- phones (web push) */

/** The site's signing keys, made the first time they are needed. */
export async function pushKeys(db: DB) {
  const read = async () => (await db.select().from(s.pushKeys).where(eq(s.pushKeys.id, 1)))[0];
  const have = await read(); if (have) return have;
  const k = generateVAPIDKeys(); await db.insert(s.pushKeys).values({ id: 1, publicKey: k.publicKey, privateKey: k.privateKey }).onConflictDoNothing();
  return (await read())!;
}
/** The address comes from the browser, so only the real notification services of the browser makers are accepted. */
export function pushHostOk(endpoint: string) {
  try { const u = new URL(endpoint); return u.protocol === "https:" && !u.port && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(u.hostname); } catch { return false; }
}
export async function savePush(db: DB, who: { userId: string; sessionId: string; lang: string }, sub: { endpoint: string; p256dh: string; auth: string }) {
  const v = { ...who, ...sub };
  await db.insert(s.pushSubscriptions).values(v).onConflictDoUpdate({ target: s.pushSubscriptions.endpoint, set: v });
}
export const removePush = (db: DB, userId: string, endpoint: string) => db.delete(s.pushSubscriptions).where(and(eq(s.pushSubscriptions.endpoint, endpoint), eq(s.pushSubscriptions.userId, userId)));

async function push(ids: string[]) {
  const db = await getDb(); const keys = await pushKeys(db); const site = process.env.APP_URL?.startsWith("https://") ? process.env.APP_URL : "https://example.com";
  for (let i = 0; i < ids.length; i += 500) {
    const jobs = await db.select({ a: s.alerts, p: s.pushSubscriptions }).from(s.alerts).innerJoin(s.pushSubscriptions, eq(s.pushSubscriptions.userId, s.alerts.userId))
      .innerJoin(s.userSessions, eq(s.userSessions.id, s.pushSubscriptions.sessionId)).innerJoin(s.users, eq(s.users.id, s.alerts.userId))
      .where(and(inArray(s.alerts.id, ids.slice(i, i + 500)), isNull(s.alerts.seenAt), gt(s.userSessions.expiresAt, new Date()), eq(s.users.active, true)));
    for (let j = 0; j < jobs.length; j += 25) await Promise.all(jobs.slice(j, j + 25).map(async ({ a, p }) => {
      const t = translator(p.lang);
      const note = { id: a.id, title: a.fromName ? `${t(kindLabel(a.kind))}: ${a.fromName}` : t(kindLabel(a.kind)), body: a.title, href: a.href };
      try {
        await sendNotification({ endpoint: p.endpoint, keys: { p256dh: p.p256dh, auth: p.auth } }, JSON.stringify(note),
          { vapidDetails: { subject: site, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 86_400, urgency: "high", timeout: 10_000 });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode; // the phone was reset, or notifications were switched off there
        if (code === 404 || code === 410) await db.delete(s.pushSubscriptions).where(eq(s.pushSubscriptions.id, p.id)); else console.error("push", code ?? e);
      }
    }));
  }
  await db.delete(s.alerts).where(lt(s.alerts.createdAt, new Date(Date.now() - 90 * 86_400_000))); // old ones are not kept
}
