import Link from "next/link";
import { Eye, FileText, Radio, School } from "lucide-react";
import { Columns } from "@/components/client";
import { Empty, Head, Table } from "@/components/ui";
import { requireOwner } from "@/lib/core";
import { fmtDay, fmtNum } from "@/lib/format";
import { PERIODS, visitStats, type Period } from "@/lib/visits";
export const metadata = { title: "Visitors" };

const NAMES: Record<Period, string> = { today: "Today", week: "Last 7 days", month: "Last 30 days", year: "Last 12 months" };
const PAGES: Record<string, string> = { "/": "Front page", "/signup": "Sign-up page", "/login": "Sign-in page", "/privacy": "Privacy page", "/terms": "Terms page" };
const DEVICES: Record<string, string> = { phone: "Phone", computer: "Computer", tablet: "Tablet" };
const region = new Intl.DisplayNames(["en"], { type: "region" });
const pageName = (path: string, school: string | null) => PAGES[path] ?? (school ? `${school} website${path.split("/").length > 3 ? `: ${path.split("/").slice(3).join(" / ")}` : ""}` : path);

/** A ranked list: each row's share is drawn as a thin bar, and the exact number is written next to it. */
function Ranked({ rows, empty, head }: { rows: { name: React.ReactNode; people: number; extra?: React.ReactNode }[]; empty: string; head: string[] }) {
  const max = Math.max(1, ...rows.map((r) => r.people));
  return <Table head={head.map((h, i) => (i === 0 ? h : { num: h }))} empty={empty} rows={rows.map((r) => [<span key="n" className="rank" title={`${fmtNum(r.people)} visitors`}><span>{r.name}</span><i style={{ width: `${Math.max(2, (r.people / max) * 100)}%` }} aria-hidden /></span>, fmtNum(r.people), ...(r.extra !== undefined ? [r.extra] : [])])} />;
}

/** Who visits the public pages: the front page, sign-up and the school websites. */
export default async function Visitors({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { db } = await requireOwner(); const q = (await searchParams).p; const period: Period = q && q in PERIODS ? (q as Period) : "week";
  const v = await visitStats(db, period);
  const labels = v.series.map((x) => (v.byHour ? `${x.at}h` : v.byMonth ? new Date(`${x.at}-01T00:00:00Z`).toLocaleString("en", { month: "short", timeZone: "UTC" }) : period === "week" ? new Date(`${x.at}T00:00:00Z`).toLocaleString("en", { weekday: "short", day: "numeric", timeZone: "UTC" }) : x.at.slice(8)));
  const tiles = [["On the site now", v.now, "In the last 5 minutes", Radio, "green"], ["Visitors", v.total.people, NAMES[period], Eye, "sky"], ["Pages seen", v.total.views, NAMES[period], FileText, "coral"], ["Schools signed up", v.joined, NAMES[period], School, "blue"]] as const;
  return <><Head title="Visitors"><nav className="row tabs" aria-label="Period">{(Object.keys(PERIODS) as Period[]).map((k) => <Link key={k} href={`/platform/visitors?p=${k}`} className={`btn slim${k === period ? " primary" : ""}`} aria-current={k === period ? "page" : undefined}>{NAMES[k]}</Link>)}</nav></Head>
    <p className="muted small">People who opened your front page, the sign-up page or a school&apos;s website. Each person is counted once a day, robots are left out, and no one&apos;s address is kept. Schools using the system are not counted here.</p>
    <div className="tiles">{tiles.map(([l, n, sub, Icon, tone]) => <div key={l} className={`tile ${tone}`}><b>{fmtNum(n)}</b><span>{l}</span><small>{sub}</small><Icon size={92} strokeWidth={1.6} aria-hidden /></div>)}</div>
    {v.total.views === 0 ? <section className="card"><Empty>Nobody has visited in this period yet. Share your website link on WhatsApp or Facebook, and visits show up here within a minute.</Empty></section> : <>
      <section className="card"><h2>Visitors {v.byHour ? "by hour, today" : v.byMonth ? "by month" : `by day, ${fmtDay(v.from)} to ${fmtDay(v.end)}`}</h2><Columns caption="Visitors" tableLabel="Show as a table" labels={labels} series={[{ name: "Visitors", color: "#0e8a55", values: v.series.map((x) => x.people) }]} /></section>
      <div className="grid-2">
        <section className="card flush"><h2>Pages they opened</h2><Ranked head={["Page", "Visitors", "Times seen"]} empty="No pages yet." rows={v.pages.map((p) => ({ name: pageName(p.path, p.school), people: p.people, extra: fmtNum(p.views) }))} /></section>
        <section className="card flush"><h2>Where they came from</h2><Ranked head={["Came from", "Visitors"]} empty="No visits yet." rows={v.sources.map((r) => ({ name: r.name === "Direct" ? "Typed the address or a shared link" : r.name, people: r.people }))} /></section>
        <section className="card flush"><h2>Countries</h2><Ranked head={["Country", "Visitors"]} empty="No visits yet." rows={v.countries.map((r) => ({ name: r.name ? region.of(r.name) ?? r.name : "Unknown", people: r.people }))} /></section>
        <section className="card flush"><h2>Phone or computer</h2><Ranked head={["Device", "Visitors"]} empty="No visits yet." rows={v.devices.map((r) => ({ name: DEVICES[r.name] ?? r.name, people: r.people }))} /></section>
      </div>
      <section className="card flush"><h2>School websites</h2><Ranked head={["School", "Visitors", "Pages seen"]} empty="No one has opened a school website in this period." rows={v.schools.map((r) => ({ name: <Link href={`/platform/schools/${r.id}`}>{r.name}</Link>, people: r.people, extra: fmtNum(r.views) }))} /></section>
    </>}</>;
}
