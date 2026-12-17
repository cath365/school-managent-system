import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { AlertSettings, MarkAllSeen } from "@/components/alerts";
import { Empty, Head } from "@/components/ui";
import { kindLabel } from "@/lib/alerts";
import { requireOwner } from "@/lib/core";
import { fmtMoment } from "@/lib/format";
export const metadata = { title: "Notifications" };
/** What schools sent the owner: payments to check, money received, support questions and new schools. */
export default async function OwnerAlerts() {
  const { db, user } = await requireOwner();
  const rows = await db.select().from(s.alerts).where(eq(s.alerts.userId, user.id)).orderBy(desc(s.alerts.createdAt)).limit(60);
  return <><Head title="Notifications">{rows.some((r) => !r.seenAt) && <MarkAllSeen>Mark all as read</MarkAllSeen>}</Head>
    <section className="card stack-s"><h2>On this phone or computer</h2><AlertSettings words={{ sound: "Ring when something new comes", test: "Test the ring", push: "Also ring when this site is closed", setup: "Setting up this device. The first time can take a minute…", pushHint: "Your phone or computer shows the notification by itself.", blocked: "Notifications are blocked for this site. Allow them in your browser's settings, then try again.", failed: "This device could not be set up. Check the internet connection and try again.", iphone: "On an iPhone or iPad: tap Share, then Add to Home Screen. Open SchoolDesk from the new icon and come back to this page to turn on notifications.", none: "This browser can't show notifications when the site is closed. Try Chrome, Edge or Firefox." }} tones={{ tone: "Ringtone", bell: "Bell", chime: "Chime", marimba: "Marimba", digital: "Digital", soft: "Soft", alarm: "Alarm", own: "My own sound", pick: "Choose a sound from this device", ownHint: "A short sound, under 1 MB.", tooBig: "This sound is too big. Choose one under 1 MB.", cantPlay: "This file can't be played. Choose another sound.", phone: "When the site is closed, your phone or computer plays its own notification sound. You can change it in the device's settings." }} /></section>
    <section className="card flush">{rows.length ? <div className="feed">{rows.map((r) => <Link key={r.id} href={r.href} prefetch={false} style={{ textDecoration: "none", color: "inherit" }}><span className="row between"><span style={{ fontWeight: r.seenAt ? 500 : 700 }}>{kindLabel(r.kind)}: {r.title}</span><span className="small muted">{fmtMoment(r.createdAt, "Africa/Lusaka", "en")}</span></span><span className="small muted">{r.fromName}</span></Link>)}</div> : <Empty>No notifications yet. When a school sends a payment, buys something or asks for help, it rings here.</Empty>}</section></>;
}
