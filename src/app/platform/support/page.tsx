import Link from "next/link";
import { asc, desc, eq, sql } from "drizzle-orm";
import { s } from "@/db";
import { answerTicket } from "@/app/actions/platform";
import { ActionForm, Submit } from "@/components/client";
import { Thread } from "@/components/thread";
import { Area, Badge, Head, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { fmtMoment, isUuid } from "@/lib/format";
export default async function Support({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const { db, platform } = await requireOwner(); const id = (await searchParams).open; const label: Record<string, string> = { open: "Waiting for you", answered: "Answered", closed: "Closed" };
  const [one] = isUuid(id) ? await db.select({ k: s.tickets, school: s.schools.name }).from(s.tickets).innerJoin(s.schools, eq(s.schools.id, s.tickets.schoolId)).where(eq(s.tickets.id, id)) : [];
  if (one) { const replies = await db.select().from(s.ticketReplies).where(eq(s.ticketReplies.ticketId, one.k.id)).orderBy(asc(s.ticketReplies.createdAt)); return <><Head title={one.k.subject} back="/platform/support" backLabel="Support"><Badge value={one.k.status}>{label[one.k.status]}</Badge></Head><section className="card stack"><p>From <Link href={`/platform/schools/${one.k.schoolId}`}>{one.school}</Link></p><Thread replies={replies} tz="UTC" lang="en" us={platform.name} /><ActionForm action={answerTicket} resetOnOk><input type="hidden" name="id" value={one.k.id} /><Area label="Reply" name="body" /><div className="row"><Submit>Send reply</Submit><Submit className="btn" name="close" value="1">Close this question</Submit></div></ActionForm></section></>; }
  const rows = await db.select({ k: s.tickets, school: s.schools.name }).from(s.tickets).innerJoin(s.schools, eq(s.schools.id, s.tickets.schoolId)).orderBy(sql`${s.tickets.status} = 'open' desc`, desc(s.tickets.updatedAt)).limit(200);
  return <><Head title="Support" /><section className="card flush"><Table head={["Subject", "School", "Updated", "Status"]} empty="No questions from schools yet." rows={rows.map(({ k, school }) => [<Link key="a" href={`?open=${k.id}`}><b>{k.subject}</b></Link>, school, fmtMoment(k.updatedAt), <Badge key="b" value={k.status}>{label[k.status]}</Badge>])} /></section></>;
}
