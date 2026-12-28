import { desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { cancelOwnerText, sendSchoolsSms } from "@/app/actions/owner-sms";
import { onClock, waitingTexts } from "@/lib/reminders";
import { ZONE } from "@/lib/revenue";
import { ActionForm, Submit } from "@/components/client";
import { Area, Badge, Head, Select, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { fmtMoment } from "@/lib/format";
import { OWNER, pickSchools, smsMode } from "@/lib/sms";
import { smsNumber } from "@/lib/sms-count";
export const metadata = { title: "Text schools" };
export default async function TextSchools() {
  const { db, platform } = await requireOwner(); const mode = smsMode();
  const [schools, log] = await Promise.all([db.select().from(s.schools).orderBy(s.schools.name),
    db.select({ m: s.smsMessages, school: s.schools.name }).from(s.smsMessages).innerJoin(s.schools, eq(s.schools.id, s.smsMessages.schoolId)).where(eq(s.smsMessages.kind, OWNER)).orderBy(desc(s.smsMessages.createdAt)).limit(60)]);
  const reach = (to: string) => pickSchools(schools, to, platform.graceDays).filter((x) => smsNumber(x.phone, x.country)).length;
  const options = [{ id: "all", label: `Every school (${reach("all")})` }, { id: "trial", label: `Schools on a free trial (${reach("trial")})` }, { id: "paying", label: `Paying schools (${reach("paying")})` },
    ...schools.map((x) => ({ id: `school:${x.id}`, label: `${x.name}${smsNumber(x.phone, x.country) ? ` (${x.phone})` : " (no phone number)"}` }))];
  const status: Record<string, string> = { queued: "Sending", sent: "Sent", failed: "Not sent", practice: "Practice" };
  const later = await waitingTexts(db, null);
  return <><Head title="Text schools" /><p className="muted">Send an SMS to the phone number each school signed up with. These come out of your own Zambox wallet, not the schools&apos; SMS.</p>
    {mode !== "live" && <p className="note">{mode === "practice" ? "Practice mode: messages are recorded here but not sent." : "Sending SMS isn't switched on: put your Zambox key in ZAMBOX_API_KEY on Vercel and redeploy."}</p>}
    <section className="card"><h2>New message</h2><ActionForm action={sendSchoolsSms} resetOnOk confirm="Send this SMS now?"><div className="fields"><Select label="Send to" name="to" options={options} defaultValue="all" /><Area label="Message" name="message" required maxLength={700} hint="Write {school} where the school's name should go. One SMS is up to 160 letters." /></div><div><Submit>Send</Submit></div></ActionForm></section>
    {later.length > 0 && <section className="card flush" id="later"><h2>Texts set for later</h2><Table head={["When (Lusaka)", "School", "Message", ""]} rows={later.map((r) => [onClock(r.sendAt, ZONE), r.toName, <span key="b" className="clip">{r.body}</span>,
      <ActionForm key="c" action={cancelOwnerText} confirm="Cancel this text?"><input type="hidden" name="id" value={r.id} /><Submit className="btn slim">Cancel</Submit></ActionForm>])} /></section>}
    <section className="card flush"><h2>Sent to schools</h2><Table head={["When", "School", "To", "Message", { num: "SMS" }, "Status"]} empty="No messages yet." rows={log.map(({ m, school }) => [fmtMoment(m.createdAt, "UTC", "en", false), school, m.to, <span key="b" className="clip">{m.body}</span>, m.parts, <span key="s"><Badge value={m.status === "failed" ? "failed" : m.status === "queued" ? "pending" : "good"}>{status[m.status] ?? m.status}</Badge>{m.error && <><br /><span className="small muted">{m.error}</span></>}</span>])} /></section></>;
}
