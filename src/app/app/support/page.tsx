import Link from "next/link";
import { and, asc, desc, eq } from "drizzle-orm";
import { s } from "@/db";
import { openTicket, replyTicket } from "@/app/actions/school";
import { ActionForm, Submit } from "@/components/client";
import { Thread } from "@/components/thread";
import { Area, Badge, Head, Input, Table } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtMoment, isUuid } from "@/lib/format";
export const metadata = { title: "Get help" };
export default async function Support({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const ctx = await requireSchool({ roles: ["admin"], evenIfClosed: true }); const { t, db, platform } = ctx; const id = (await searchParams).open; const label: Record<string, string> = { open: "Waiting for an answer", answered: "Answered", closed: "Closed" };
  const [one] = isUuid(id) ? await db.select().from(s.tickets).where(and(eq(s.tickets.id, id), eq(s.tickets.schoolId, ctx.sid))) : [];
  if (one) { const replies = await db.select().from(s.ticketReplies).where(eq(s.ticketReplies.ticketId, one.id)).orderBy(asc(s.ticketReplies.createdAt)); return <><Head title={one.subject} back="/app/support" backLabel={t("Get help")}><Badge value={one.status}>{t(label[one.status])}</Badge></Head><section className="card stack"><Thread replies={replies} tz={ctx.tz} lang={ctx.lang} us={platform.name} /><ActionForm action={replyTicket} resetOnOk><input type="hidden" name="id" value={one.id} /><Area label={t("Reply")} name="body" required /><div><Submit>{t("Send reply")}</Submit></div></ActionForm></section></>; }
  const rows = await db.select().from(s.tickets).where(eq(s.tickets.schoolId, ctx.sid)).orderBy(desc(s.tickets.updatedAt));
  return <><Head title={t("Get help")} />{(platform.supportEmail || platform.supportPhone) && <p>{t("Reach us at")} {[platform.supportEmail, platform.supportPhone].filter(Boolean).join(" · ")}</p>}<section className="card"><h2>{t("Ask a question")}</h2><ActionForm action={openTicket}><Input label={t("Subject")} name="subject" required /><Area label={t("Message")} name="body" required /><div><Submit>{t("Send")}</Submit></div></ActionForm></section>
    <section className="card flush"><h2>{t("Your questions")}</h2><Table head={[t("Subject"), t("Updated"), t("Status")]} empty={t("No questions yet.")} rows={rows.map((r) => [<Link key="a" href={`?open=${r.id}`}><b>{r.subject}</b></Link>, fmtMoment(r.updatedAt, ctx.tz, ctx.lang), <Badge key="b" value={r.status}>{t(label[r.status])}</Badge>])} /></section></>;
}
