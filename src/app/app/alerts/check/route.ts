import { getDb } from "@/db";
import { getLang, getSession } from "@/lib/core";
import { markSeen, pushHostOk, pushKeys, removePush, savePush, unseen } from "@/lib/alerts";
import { isUuid } from "@/lib/format";
import { after } from "next/server";
import { nudgeQueue } from "@/lib/mail";
import { remindPlans } from "@/lib/plans";
import { sendDueTexts } from "@/lib/reminders";

const none = { n: 0, items: [] };
const word = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : "");

/** Asked by every open page, of a school or of the owner, for new notifications. It can also mark some as seen, or add or remove this device. */
export async function POST(req: Request) {
  const me = await getSession(); if (!me?.user) return Response.json(none, { status: 401 });
  if (me.supportBy) return Response.json(none); // a support visit must not answer for the administrator
  let b: Record<string, unknown> = {}; try { b = JSON.parse((await req.text()).slice(0, 5000)) ?? {}; } catch { /* just a check */ }
  const db = await getDb(); const lang = await getLang();
  if (b.want === "key") return Response.json({ key: (await pushKeys(db)).publicKey });
  const p = b.push as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
  if (p) {
    const sub = { endpoint: word(p.endpoint, 1000), p256dh: word(p.keys?.p256dh, 200), auth: word(p.keys?.auth, 100) };
    if (!pushHostOk(sub.endpoint) || !sub.p256dh || !sub.auth) return Response.json({ ok: false }, { status: 400 });
    await savePush(db, { userId: me.user.id, sessionId: me.id, lang }, sub); return Response.json({ ok: true });
  }
  if (b.unpush) { await removePush(db, me.user.id, word(b.unpush, 1000)); return Response.json({ ok: true }); }
  const ids = Array.isArray(b.seen) ? b.seen.filter(isUuid).slice(0, 50) : [];
  if (b.all === true) await markSeen(db, me.user.id, { all: true }); else if (ids.length) await markSeen(db, me.user.id, { ids });
  const at = word(b.at, 300); if (at.startsWith(me.user.schoolId ? "/app/" : "/platform/")) await markSeen(db, me.user.id, { href: at }); // the page is already open
  nudgeQueue(); // emails that could not be sent before get another try
  const sid = me.user.schoolId; if (sid) after(() => remindPlans(db, sid).catch((e) => console.error("plan reminders", e))); // at most once an hour a school
  after(() => sendDueTexts(db, 30_000).then(() => undefined, (e) => console.error("texts set for later", e))); // approved texts whose time has come, at most twice a minute
  return Response.json(await unseen(db, me.user.id, lang));
}
