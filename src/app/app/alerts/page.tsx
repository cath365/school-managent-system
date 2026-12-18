import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { AlertSettings, MarkAllSeen } from "@/components/alerts";
import { Empty, Head } from "@/components/ui";
import { kindLabel } from "@/lib/alerts";
import { requireSchool } from "@/lib/core";
import { fmtMoment } from "@/lib/format";
export const metadata = { title: "Notifications" };
export default async function AlertsPage() {
  const ctx = await requireSchool(); const { t, db } = ctx;
  const rows = await db.select().from(s.alerts).where(and(eq(s.alerts.userId, ctx.user.id), eq(s.alerts.schoolId, ctx.sid))).orderBy(desc(s.alerts.createdAt)).limit(60);
  const [mum] = ctx.role === "parent" ? await db.select().from(s.parents).where(and(eq(s.parents.userId, ctx.user.id), eq(s.parents.schoolId, ctx.sid))) : [];
  return <><Head title={t("Notifications")}>{rows.some((r) => !r.seenAt) && !ctx.supportBy && <MarkAllSeen>{t("Mark all as read")}</MarkAllSeen>}</Head>
    <section className="card stack-s"><h2>{t("On this phone or computer")}</h2><AlertSettings words={{ sound: t("Ring when something new comes"), test: t("Test the ring"), push: t("Also ring when this site is closed"), setup: t("Setting up this device. The first time can take a minute…"), pushHint: t("Your phone or computer shows the notification by itself."), blocked: t("Notifications are blocked for this site. Allow them in your browser's settings, then try again."), failed: t("This device could not be set up. Check the internet connection and try again."), iphone: t("On an iPhone or iPad: tap Share, then Add to Home Screen. Open the school from the new icon and come back to this page to turn on notifications."), none: t("This browser can't show notifications when the site is closed. Try Chrome, Edge or Firefox.") }}  tones={{ tone: t("Ringtone"), bell: t("Bell"), chime: t("Chime"), marimba: t("Marimba"), digital: t("Digital"), soft: t("Soft"), alarm: t("Alarm"), own: t("My own sound"), pick: t("Choose a sound from this device"), ownHint: t("A short sound, under 1 MB."), tooBig: t("This sound is too big. Choose one under 1 MB."), cantPlay: t("This file can't be played. Choose another sound."), phone: t("When the site is closed, your phone or computer plays its own notification sound. You can change it in the device's settings.") }} /></section>
    {mum?.email && <section className="card row between"><p>{t(mum.emailOff ? "Emails about your child are off for this address:" : "Emails about your child are on for this address:")} <b>{mum.email}</b></p><Link className="btn" href={`/email/stop/${mum.emailToken}`}>{t("Change")}</Link></section>}
    <section className="card flush">{rows.length ? <div className="feed">{rows.map((r) => <Link key={r.id} href={r.href} prefetch={false} style={{ textDecoration: "none", color: "inherit" }}><span className="row between"><span style={{ fontWeight: r.seenAt ? 500 : 700 }}>{t(kindLabel(r.kind))}: {r.title}</span><span className="small muted">{fmtMoment(r.createdAt, ctx.tz, ctx.lang)}</span></span><span className="small muted">{r.fromName}</span></Link>)}</div> : <Empty>{t("No notifications yet.")}</Empty>}</section></>;
}
