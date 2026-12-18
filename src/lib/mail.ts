import "server-only";
import { after } from "next/server";
import nodemailer from "nodemailer";
import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, s, type DB } from "@/db";
import { UserError } from "./core";
import { kindLabel, type AlertKind } from "./alerts";
import { translator } from "./i18n";

/* Emails to parents. News is put in a queue and sent once the page has answered, so nobody waits for the mail service.
   Several pieces of news for one parent go out as one email. What fails is tried again, for up to a day. */

export type MailSettings = typeof s.mailSettings.$inferSelect;
export const SERVICES = { gmail: { label: "Gmail", host: "smtp.gmail.com", port: 465 }, resend: { label: "Resend", host: "smtp.resend.com", port: 465 }, other: { label: "Another mail service", host: "", port: 587 } } as const;
export type Service = keyof typeof SERVICES;
const okEmail = (x: string | null | undefined): x is string => !!x && x.length <= 200 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(x);

export const mailSettings = async (db: DB) => (await db.select().from(s.mailSettings).where(eq(s.mailSettings.id, 1)))[0] ?? null;

const local = (host: string) => ["localhost", "127.0.0.1"].includes(host);
const connect = (m: Pick<MailSettings, "host" | "port" | "username" | "password">) => nodemailer.createTransport({
  host: m.host, port: m.port, secure: m.port === 465, requireTLS: m.port !== 465 && !local(m.host), auth: { user: m.username, pass: m.password },
  pool: true, maxConnections: 3, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
});
/** What went wrong, in words the owner can act on. */
function why(e: unknown, m: Pick<MailSettings, "service" | "host">) {
  const x = e as { code?: string; response?: string; message?: string };
  if (x.code === "EAUTH") return m.service === "gmail" ? "Gmail did not accept the address and app password. Use an app password (16 letters), not your normal Gmail password." : "The mail service did not accept the user name and password.";
  if (["ECONNECTION", "ETIMEDOUT", "EDNS", "ESOCKET", "ECONNREFUSED", "ENOTFOUND"].includes(x.code ?? "")) return `Couldn't reach ${m.host}. Check the server name and port.`;
  return `The mail service answered: ${(x.response ?? x.message ?? "unknown problem").slice(0, 200)}`;
}

/** Saves the mail account after proving that it works by sending a test email. */
export async function saveMailSettings(db: DB, f: FormData, site: string) {
  const text = (k: string, n = 200) => String(f.get(k) ?? "").trim().slice(0, n); const old = await mailSettings(db);
  if (f.get("off") === "on") { if (old) await db.update(s.mailSettings).set({ enabled: false, updatedAt: new Date() }).where(eq(s.mailSettings.id, 1)); return { off: true as const }; }
  const service = text("service", 10) as Service; if (!Object.hasOwn(SERVICES, service)) throw new UserError("Choose a mail service.");
  const fromEmail = text("fromEmail").toLowerCase(); const testTo = text("testTo").toLowerCase() || fromEmail;
  if (!okEmail(fromEmail)) throw new UserError("Enter the full email address to send from."); if (!okEmail(testTo)) throw new UserError("Enter a full email address for the test.");
  const other = service === "other"; const host = other ? text("host").toLowerCase() : SERVICES[service].host; const port = other ? Number(text("port", 5)) : SERVICES[service].port;
  if (!/^[a-z0-9.-]{3,200}$/.test(host) || !(port > 0 && port < 65536)) throw new UserError("Enter the mail server's name and port.");
  const username = service === "gmail" ? fromEmail : service === "resend" ? "resend" : text("username") || fromEmail;
  const typed = text("password", 300); const same = old?.service === service && old.host === host && old.username === username; // a saved password is never sent to a different server
  const password = service === "gmail" ? typed.replace(/\s/g, "") || (same ? old!.password : "") : typed || (same ? old!.password : "");
  if (!password) throw new UserError(service === "gmail" ? "Enter the app password from your Google account." : "Enter the password or key of the mail service.");
  const v = { service, fromEmail, host, port, username, password, site, enabled: true, error: null, updatedAt: new Date() };
  const mail = connect(v);
  try { await mail.sendMail({ from: { name: "School system", address: fromEmail }, to: testTo, subject: "Your school system can send emails", text: "This is a test. Parents will now get emails about their children.\n\nYou don't need to do anything." }); }
  catch (e) { throw new UserError(why(e, v)); } finally { mail.close(); }
  await db.insert(s.mailSettings).values({ id: 1, ...v }).onConflictDoUpdate({ target: s.mailSettings.id, set: v });
  return { off: false as const, testTo };
}

/* ------------------------------------------------------------------------ queue */

export type News = { parentId: string; child: string; title: string; href: string };
/** Puts news for parents in the queue. Nothing is kept while email is off, so switching it on never sends old news. */
export async function queueMail(db: DB, v: { schoolId: string; kind: AlertKind; from: string }, news: News[]) {
  if (!news.length) return 0; const cfg = await mailSettings(db); if (!cfg?.enabled) return 0;
  const [school] = await db.select({ on: s.schools.emailParents }).from(s.schools).where(eq(s.schools.id, v.schoolId)); if (!school?.on) return 0;
  const people = new Map<string, string>(); const ids = [...new Set(news.map((n) => n.parentId))];
  for (let i = 0; i < ids.length; i += 1000) for (const p of await db.select({ id: s.parents.id, email: s.parents.email }).from(s.parents).where(and(eq(s.parents.schoolId, v.schoolId), inArray(s.parents.id, ids.slice(i, i + 1000)), eq(s.parents.emailOff, false)))) if (okEmail(p.email)) people.set(p.id, p.email);
  const rows = news.filter((n) => people.has(n.parentId)).map((n) => ({ schoolId: v.schoolId, parentId: n.parentId, toEmail: people.get(n.parentId)!, kind: v.kind, child: n.child.slice(0, 200), title: n.title.slice(0, 300), fromName: v.from.slice(0, 120), href: n.href }));
  for (let i = 0; i < rows.length; i += 500) await db.insert(s.emails).values(rows.slice(i, i + 500));
  if (rows.length) laterSend(); return rows.length;
}
/** Sends the queue after the page has answered. Outside a page (scripts, tests) it simply stays queued. */
function laterSend() { try { after(async () => { await sendQueue(await getDb()).catch((e) => console.error("mail", e)); }); } catch { /* not in a page */ } }
let looked = 0;
/** Called often by open pages: once a minute it also picks up emails that could not be sent before. */
export function nudgeQueue() { if (Date.now() - looked < 60_000) return; looked = Date.now(); laterSend(); }

const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
type Row = typeof s.emails.$inferSelect;
/** One email with all the news in `rows` for one parent. */
export function buildMail(v: { school: string; lang: string; parent: string; hasLogin: boolean; token: string; site: string }, rows: Row[]) {
  const t = translator(v.lang); const children = [...new Set(rows.flatMap((r) => r.child.split(", ")).filter(Boolean))].join(", "); const stop = `${v.site}/email/stop/${v.token}`;
  const head = (r: Row) => `${t(kindLabel(r.kind))}${r.kind === "message" && r.fromName ? `: ${r.fromName}` : r.child ? `: ${r.child}` : ""}`;
  const subject = rows.length === 1 ? head(rows[0]) : `${t("News about")} ${children || v.school} (${rows.length})`;
  const hello = `${t("Dear")} ${v.parent},`; const noLogin = t("Ask the school for a login to see more and to reply."); const reason = children ? `${t("You get this email because you are the parent or guardian of")} ${children} (${v.school}).` : `${t("You get this email because you are a parent at")} ${v.school}.`;
  const text = [hello, "", ...rows.flatMap((r) => [head(r), r.title, ...(v.hasLogin ? [`${v.site}${r.href}`] : []), ""]), ...(v.hasLogin ? [] : [noLogin, ""]), reason, `${t("Stop these emails")}: ${stop}`].join("\n");
  const html = `<!doctype html><html lang="${esc(v.lang)}"><body style="margin:0;background:#f4f6f9;font-family:Arial,Helvetica,sans-serif;color:#18212f"><div style="max-width:560px;margin:0 auto;padding:24px 16px"><div style="background:#1e2637;color:#fff;padding:16px 22px;border-radius:10px 10px 0 0;font-size:18px;font-weight:bold">${esc(v.school)}</div><div style="background:#fff;padding:22px;border-radius:0 0 10px 10px"><p style="margin:0 0 16px">${esc(hello)}</p>${
    rows.map((r) => `<div style="border:1px solid #dce2ea;border-left:4px solid #37b27c;border-radius:8px;padding:14px 16px;margin:0 0 14px"><p style="margin:0 0 4px;font-size:13px;color:#566175">${esc(head(r))}</p><p style="margin:0;font-size:16px;font-weight:bold">${esc(r.title)}</p>${v.hasLogin ? `<p style="margin:12px 0 0"><a href="${esc(v.site + r.href)}" style="display:inline-block;background:#0b7a4b;color:#fff;text-decoration:none;padding:9px 18px;border-radius:6px;font-weight:bold">${esc(t("Open"))}</a></p>` : ""}</div>`).join("")
  }${v.hasLogin ? "" : `<p style="margin:0">${esc(noLogin)}</p>`}</div><p style="font-size:12px;color:#566175;line-height:1.5;margin:16px 4px 0">${esc(reason)} <a href="${esc(stop)}" style="color:#566175">${esc(t("Stop these emails"))}</a></p></div></body></html>`;
  return { subject: subject.replace(/[\r\n]+/g, " ").slice(0, 200), text, html, stop };
}

const MINUTES = 60_000; const TRIES = 3;
/** Sends what is waiting. Safe when several servers do it at once: each row is taken by one of them. */
export async function sendQueue(db: DB) {
  const cfg = await mailSettings(db); if (!cfg?.enabled) return { sent: 0, failed: 0 }; const until = Date.now() + 200_000; let sent = 0, failed = 0;
  await db.update(s.emails).set({ status: "failed", error: "Not sent within a day." }).where(and(inArray(s.emails.status, ["queued", "sending"]), lt(s.emails.createdAt, new Date(Date.now() - 1440 * MINUTES))));
  const site = (process.env.APP_URL || cfg.site).replace(/\/+$/, ""); const mail = connect(cfg);
  try {
    while (Date.now() < until) {
      const pause = new Date(Date.now() - 10 * MINUTES); const e = s.emails;
      const rows = await db.transaction(async (tx) => {
        const take = await tx.select({ id: e.id }).from(e).where(and(inArray(e.status, ["queued", "sending"]), or(isNull(e.claimedAt), lt(e.claimedAt, pause)))).orderBy(asc(e.parentId), asc(e.createdAt)).limit(200).for("update", { skipLocked: true });
        return take.length ? tx.update(e).set({ status: "sending", claimedAt: new Date(), tries: sql`${e.tries} + 1` }).where(inArray(e.id, take.map((r) => r.id))).returning() : [];
      });
      if (!rows.length) break;
      const who = new Map((await db.select({ p: s.parents, school: s.schools }).from(s.parents).innerJoin(s.schools, eq(s.schools.id, s.parents.schoolId)).where(inArray(s.parents.id, [...new Set(rows.map((r) => r.parentId))]))).map((x) => [x.p.id, x]));
      const groups = Object.values(Object.groupBy(rows, (r) => `${r.parentId}|${r.toEmail}`)) as Row[][]; let stopped: string | null = null;
      for (let i = 0; i < groups.length; i += 3) await Promise.all(groups.slice(i, i + 3).map(async (g) => {
        const mine = inArray(e.id, g.map((r) => r.id)); const x = who.get(g[0].parentId);
        if (!x || x.p.emailOff) { await db.delete(e).where(mine); return; } // stopped in the meantime
        if (stopped) { await db.update(e).set({ status: "queued", tries: sql`${e.tries} - 1` }).where(mine); return; }
        const m = buildMail({ school: x.school.name, lang: x.school.lang, parent: x.p.name, hasLogin: !!x.p.userId, token: x.p.emailToken, site }, g.sort((a, b) => +a.createdAt - +b.createdAt));
        try {
          await mail.sendMail({ from: { name: x.school.name, address: cfg.fromEmail }, replyTo: okEmail(x.school.email) ? x.school.email : undefined, to: g[0].toEmail, subject: m.subject, text: m.text, html: m.html, headers: { "List-Unsubscribe": `<${m.stop}/now>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
          await db.update(e).set({ status: "sent", sentAt: new Date(), error: null }).where(mine); sent += 1;
        } catch (err) {
          const error = why(err, cfg); const code = (err as { responseCode?: number }).responseCode; const gone = (err as { code?: string }).code === "EENVELOPE" && code === 550 && !/limit|quota/i.test(error); failed += 1;
          if (["EAUTH", "ECONNECTION", "ETIMEDOUT", "EDNS"].includes((err as { code?: string }).code ?? "") || /daily|limit|quota/i.test(error)) stopped = error; // the account itself has a problem: leave the rest for later
          await db.update(e).set(stopped ? { status: "queued", error, tries: sql`${e.tries} - 1` } : { status: gone || g[0].tries >= TRIES ? "failed" : "queued", error }).where(mine);
        }
      }));
      if (stopped) { await db.update(s.mailSettings).set({ error: stopped }).where(eq(s.mailSettings.id, 1)); break; }
      if (cfg.error && sent) { cfg.error = null; await db.update(s.mailSettings).set({ error: null }).where(eq(s.mailSettings.id, 1)); }
    }
  } finally { mail.close(); }
  await db.delete(s.emails).where(lt(s.emails.createdAt, new Date(Date.now() - 90 * 1440 * MINUTES))); // the list is kept for 90 days
  return { sent, failed };
}
