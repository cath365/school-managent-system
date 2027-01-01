import { notFound } from "next/navigation";
import { More, SiteFrame } from "@/components/site";
import { NewsCard, siteNav } from "@/components/site-news";
import { unlisted, publicName } from "@/lib/seo";
import { newsCount, schoolSite, siteNews } from "@/lib/site-data";
type P = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> };
export async function generateMetadata({ params }: P) { const w = await schoolSite((await params).slug); return { title: { absolute: w ? `${w.t("News")} | ${w.x.name}` : "School not found" }, ...(w && { alternates: { canonical: `${w.address ?? `/s/${w.x.slug}`}/news` }, ...(unlisted(`/s/${w.x.slug}`) && { robots: { index: false } }) }) }; }
export default async function News({ params, searchParams }: P) {
  const w = await schoolSite((await params).slug); if (!w) notFound(); const { db, x, at, site, front, platform, lang, t, day } = w; const page = Math.max(1, Math.min(500, Math.trunc(Number((await searchParams).page)) || 1)); const [rows, total] = await Promise.all([siteNews(db, x.id, day, 9, (page - 1) * 9), newsCount(db, x.id, day)]); const open = front && x.admissionsOpen;
  return <SiteFrame x={x} at={at} site={site} lang={lang} t={t} apply={open ? `${at.home}#apply` : null} programmes={site.programmes.map((p) => p.title)} by={publicName(platform.name)} nav={siteNav(at, t, { about: !!(x.about || site.head.text), facilities: site.facilities.length > 0, programmes: site.programmes.length > 0, news: true, admissions: open })}>
    <section className="w-sec w-page"><div className="w-in"><h1>{t("News")}</h1>{rows.length ? <div className="w-news">{rows.map((y) => <NewsCard key={y.id} y={y} news={at.news} lang={lang} t={t} />)}</div> : <p>{t("No news yet.")}</p>}<div className="w-row">{page > 1 && <More href={`${at.news}?page=${page - 1}`}>{t("Newer")}</More>}{total > page * 9 && <More href={`${at.news}?page=${page + 1}`}>{t("Older")}</More>}</div></div></section></SiteFrame>;
}
