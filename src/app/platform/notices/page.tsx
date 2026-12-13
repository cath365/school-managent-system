import { desc } from "drizzle-orm";
import { s } from "@/db";
import { removeNotice, saveNotice } from "@/app/actions/platform";
import { ActionForm, Submit } from "@/components/client";
import { Area, Head, Input, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { fmtDay, fmtMoment } from "@/lib/format";
export default async function Notices() {
  const { db } = await requireOwner(); const rows = await db.select().from(s.platformNotices).orderBy(desc(s.platformNotices.createdAt));
  return <><Head title="Notices to schools" /><p className="muted">The newest notice is shown at the top of the screen to every school administrator.</p><section className="card"><h2>New notice</h2><ActionForm action={saveNotice} resetOnOk><div className="fields"><Input label="Title" name="title" required /><Input label="Show until" name="until" type="date" hint="Leave empty to show it until you remove it" /><Area label="Message" name="body" required maxLength={1000} /></div><div><Submit>Publish notice</Submit></div></ActionForm></section>
    <section className="card flush"><Table head={["Title", "Message", "Published", "Until", ""]} empty="No notices yet." rows={rows.map((r) => [<b key="t">{r.title}</b>, r.body, fmtMoment(r.createdAt, "UTC", "en", false), fmtDay(r.activeUntil), <ActionForm key="f" action={removeNotice} confirm="Remove this notice?"><input type="hidden" name="id" value={r.id} /><Submit className="btn slim danger">Remove</Submit></ActionForm>])} /></section></>;
}
