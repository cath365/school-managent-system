import { Suspense } from "react";
import Link from "next/link";
import { and, eq, sql } from "drizzle-orm";
import { AlertCircle, Building2, Clock, GraduationCap, Receipt, Wallet } from "lucide-react";
import { s } from "@/db";
import { Columns } from "@/components/client";
import { OwnerGuide } from "@/components/owner-guide";
import { Badge, Head, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { fmtMoney, fmtMoment, fmtNum } from "@/lib/format";
import { monthNames } from "@/lib/ledger";
import { STATE_LABEL, allSchools } from "@/lib/schools";
export default async function Platform() {
  const { db, platform } = await requireOwner(); const year = new Date().getUTCFullYear(); const r = s.rentPayments;
  const [schools, money, [wait]] = await Promise.all([allSchools(db, platform.graceDays), db.select({ m: sql<number>`extract(month from ${r.decidedAt})::int`, n: sql<number>`sum(${r.amount})::float8` }).from(r).where(and(eq(r.status, "approved"), eq(r.currency, platform.currency), sql`extract(year from ${r.decidedAt}) = ${year}`)).groupBy(sql`1`), db.select({ n: sql<number>`count(*)::int` }).from(r).where(eq(r.status, "pending"))]);
  const n = (k: string) => schools.filter((x) => x.rent.state === k).length; const total = money.reduce((a, b) => a + b.n, 0); const soon = schools.filter((x) => x.rent.open && x.rent.daysLeft <= 7).sort((a, b) => +a.rent.end - +b.rent.end); const joined = Array.from({ length: 12 }, (_, i) => schools.filter((x) => x.x.createdAt.getUTCFullYear() === year && x.x.createdAt.getUTCMonth() === i).length);
  const tiles = [["Schools", schools.length, "Signed up in total", "/platform/schools", Building2, "coral"], ["Free trial", n("trial"), "Trying the system now", "/platform/schools?state=trial", Clock, "sky"], ["Paying", n("active") + n("grace"), "With a paid subscription", "/platform/schools?state=active", Wallet, "green"], ["Ended", n("expired"), "Trial or subscription over", "/platform/schools?state=expired", AlertCircle, "coral"], ["Payments to check", wait.n, "Waiting for you", "/platform/payments", Receipt, "blue"], ["Students", fmtNum(schools.reduce((a, b) => a + b.students, 0)), "Across every school", "/platform/schools", GraduationCap, "green"], ["Received", fmtMoney(total, platform.currency), `In ${year}`, "/platform/payments", Wallet, "sky"]] as const;
  return <><Head title="Dashboard" /><Suspense fallback={<section className="card"><h2>Setup guide</h2><p className="muted small">Checking your set-up…</p></section>}><OwnerGuide db={db} currency={platform.currency} prices={platform.designPrices.sms} /></Suspense><div className="tiles">{tiles.map(([l, v, sub, h, Icon, tone]) => <Link key={l} href={h} className={`tile ${tone} ${String(v).length > 7 ? "long" : ""}`}><b>{v}</b><span>{l}</span><small>{sub}</small><Icon size={92} strokeWidth={1.6} aria-hidden /></Link>)}</div>
    <div className="grid-2"><section className="card"><h2>Rent received, {year}</h2><Columns caption="Rent received" tableLabel="Show as a table" labels={monthNames("en")} format={{ currency: platform.currency }} series={[{ name: "Received", color: "#0e8a55", values: Array.from({ length: 12 }, (_, i) => money.find((x) => x.m === i + 1)?.n ?? 0) }]} /></section><section className="card"><h2>New schools, {year}</h2><Columns caption="New schools" tableLabel="Show as a table" labels={monthNames("en")} series={[{ name: "New schools", color: "#1f6fb2", values: joined }]} /></section></div>
    <section className="card flush"><h2>Ending in the next 7 days</h2><Table head={["School", "Status", "Ends", "Phone"]} empty="No school is about to run out." rows={soon.map((x) => [<Link key="a" href={`/platform/schools/${x.x.id}`}><b>{x.x.name}</b></Link>, <Badge key="b" value={x.rent.state}>{STATE_LABEL[x.rent.state]}</Badge>, fmtMoment(x.rent.end, "UTC", "en", false), x.x.phone && <a key="p" href={`tel:${x.x.phone}`}>{x.x.phone}</a>])} /></section></>;
}
