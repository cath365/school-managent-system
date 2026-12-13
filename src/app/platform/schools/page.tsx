import Link from "next/link";
import { AutoForm } from "@/components/client";
import { Badge, Head, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { fmtMoment } from "@/lib/format";
import { STATE_LABEL, allSchools } from "@/lib/schools";
export default async function Schools({ searchParams }: { searchParams: Promise<{ q?: string; state?: string }> }) {
  const { db, platform } = await requireOwner(); const { q = "", state = "" } = await searchParams; const find = q.trim().toLowerCase(); const rows = (await allSchools(db, platform.graceDays)).filter((r) => (!state || r.rent.state === state) && (!find || [r.x.name, r.x.email, r.x.phone, r.x.city, r.x.country].some((v) => v?.toLowerCase().includes(find))));
  return <><Head title="Schools" /><AutoForm><div className="grow"><label htmlFor="q">Search</label><input id="q" type="search" name="q" defaultValue={q} /></div><div><label htmlFor="state">Status</label><select id="state" name="state" defaultValue={state}><option value="">All</option>{Object.entries(STATE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div><button className="btn">Search</button></AutoForm>
    <section className="card flush"><Table head={["School", "Status", "Plan", "Open until", { num: "Students" }, "Last used", "Joined"]} empty={find || state ? "No school matches." : "No schools yet. Share your sign-up page to get the first one."} rows={rows.map((r) => [<span key="a"><Link href={`/platform/schools/${r.x.id}`}><b>{r.x.name}</b></Link><br /><span className="small muted">{[r.x.city, r.x.country].filter(Boolean).join(", ")}</span></span>, <Badge key="b" value={r.rent.state}>{STATE_LABEL[r.rent.state]}</Badge>, r.plan?.name ?? "", fmtMoment(r.rent.end, "UTC", "en", false), r.students, r.seen ? fmtMoment(new Date(r.seen), "UTC", "en", false) : "Never", fmtMoment(r.x.createdAt, "UTC", "en", false)])} /></section></>;
}
