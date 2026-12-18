import Link from "next/link";
import { Eye, FileText, Radio } from "lucide-react";
import { Columns } from "@/components/client";
import { Ranked } from "@/components/ranked";
import { Empty, Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { fmtDay, fmtNum } from "@/lib/format";
import { guard } from "@/lib/nav";
import { PERIODS, visitStats, type Period } from "@/lib/visits";
export const metadata = { title: "Website visitors" };

const NAMES: Record<Period, string> = { today: "Today", week: "Last 7 days", month: "Last 30 days", year: "Last 12 months" };
const DEVICES: Record<string, string> = { phone: "Phone", computer: "Computer", tablet: "Tablet" };

/** Who opens the school's own website: how many, which pages, from where and on what. */
export default async function WebsiteVisitors({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const ctx = await requireSchool(guard("website-visitors")); const { t, lang } = ctx; const q = (await searchParams).p; const period: Period = q && q in PERIODS ? (q as Period) : "week";
  const v = await visitStats(ctx.db, period, ctx.sid); const home = `/s/${ctx.school.slug}`; const region = new Intl.DisplayNames([lang, "en"], { type: "region" });
  const pageName = (path: string) => { const rest = path.slice(home.length).split("/").filter(Boolean); return !rest.length ? t("Home page") : rest.length === 1 ? t("News") : t("A news story"); };
  const labels = v.series.map((x) => (v.byHour ? `${x.at}h` : v.byMonth ? new Date(`${x.at}-01T00:00:00Z`).toLocaleString(lang, { month: "short", timeZone: "UTC" }) : period === "week" ? new Date(`${x.at}T00:00:00Z`).toLocaleString(lang, { weekday: "short", day: "numeric", timeZone: "UTC" }) : x.at.slice(8)));
  const tiles = [[t("On the site now"), v.now, t("In the last 5 minutes"), Radio, "green"], [t("Visitors"), v.total.people, t(NAMES[period]), Eye, "sky"], [t("Pages seen"), v.total.views, t(NAMES[period]), FileText, "coral"]] as const;
  const unit = t("Visitors").toLowerCase();
  return <><Head title={t("Website visitors")} back="/app/website" backLabel={t("School website")}><nav className="row tabs" aria-label={t("Period")}>{(Object.keys(PERIODS) as Period[]).map((k) => <Link key={k} href={`/app/website-visitors?p=${k}`} className={`btn slim${k === period ? " primary" : ""}`} aria-current={k === period ? "page" : undefined}>{t(NAMES[k])}</Link>)}</nav></Head>
    <p className="muted small">{t("People who opened your school's website. Each person is counted once a day, robots are left out, and no one's address is kept.")}</p>
    <div className="tiles">{tiles.map(([l, n, sub, Icon, tone]) => <div key={l} className={`tile ${tone}`}><b>{fmtNum(n)}</b><span>{l}</span><small>{sub}</small><Icon size={92} strokeWidth={1.6} aria-hidden /></div>)}</div>
    {v.total.views === 0 ? <section className="card stack-s"><Empty>{t("Nobody has opened your website in this period yet. Share its address with parents on WhatsApp or Facebook, and visits show up here within a minute.")}</Empty><p className="small" style={{ textAlign: "center" }}><a href={home} target="_blank" rel="noreferrer">{t("See my website")}</a></p></section> : <>
      <section className="card"><h2>{v.byHour ? t("Visitors by hour, today") : v.byMonth ? t("Visitors by month") : `${t("Visitors by day")}, ${fmtDay(v.from, lang)} – ${fmtDay(v.end, lang)}`}</h2><Columns caption={t("Visitors")} tableLabel={t("Show as a table")} labels={labels} series={[{ name: t("Visitors"), color: "#0e8a55", values: v.series.map((x) => x.people) }]} /></section>
      <div className="grid-2">
        <section className="card flush"><h2>{t("Pages they opened")}</h2><Ranked head={[t("Page"), t("Visitors"), t("Times seen")]} unit={unit} empty={t("No visits yet.")} rows={v.pages.map((p) => ({ name: pageName(p.path), people: p.people, extra: fmtNum(p.views) }))} /></section>
        <section className="card flush"><h2>{t("Where they came from")}</h2><Ranked head={[t("Came from"), t("Visitors")]} unit={unit} empty={t("No visits yet.")} rows={v.sources.map((r) => ({ name: r.name === "Direct" ? t("Typed the address or a shared link") : r.name, people: r.people }))} /></section>
        <section className="card flush"><h2>{t("Countries")}</h2><Ranked head={[t("Country"), t("Visitors")]} unit={unit} empty={t("No visits yet.")} rows={v.countries.map((r) => ({ name: r.name ? region.of(r.name) ?? r.name : t("Unknown"), people: r.people }))} /></section>
        <section className="card flush"><h2>{t("Phone or computer")}</h2><Ranked head={[t("Device"), t("Visitors")]} unit={unit} empty={t("No visits yet.")} rows={v.devices.map((r) => ({ name: t(DEVICES[r.name] ?? r.name), people: r.people }))} /></section>
      </div>
    </>}</>;
}
