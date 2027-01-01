import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFrame, photo } from "@/components/site";
import { NewsCard, siteNav } from "@/components/site-news";
import { fmtDay, isUuid } from "@/lib/format";
import { pageFor, unlisted, publicName } from "@/lib/seo";
import { schoolSite, siteArticle, siteNews } from "@/lib/site-data";
type P = { params: Promise<{ slug: string; id: string }> };
const load = async (params: P["params"]) => { const { slug, id } = await params; const w = await schoolSite(slug); const y = w && isUuid(id) ? await siteArticle(w.db, w.x.id, w.day, id) : null; return w && y ? { ...w, y } : null; };
export async function generateMetadata({ params }: P) { const w = await load(params); return w ? { ...pageFor(`${w.address ?? `/s/${w.x.slug}`}/news/${w.y.id}`, { absolute: `${w.y.title} | ${w.x.name}` }, w.y.body.slice(0, 180), w.y.picture ? { url: photo(w.y.picture) } : null), ...(unlisted(`/s/${w.x.slug}`) && { robots: { index: false } }) } : { title: { absolute: "School not found" } }; }
export default async function Article({ params }: P) {
  const w = await load(params); if (!w) notFound(); const { db, x, at, site, front, platform, lang, t, day, y } = w; const more = (await siteNews(db, x.id, day, 4)).filter((z) => z.id !== y.id).slice(0, 3); const open = front && x.admissionsOpen;
  return <SiteFrame x={x} at={at} site={site} lang={lang} t={t} apply={open ? `${at.home}#apply` : null} programmes={site.programmes.map((p) => p.title)} by={publicName(platform.name)} nav={siteNav(at, t, { about: !!(x.about || site.head.text), facilities: site.facilities.length > 0, programmes: site.programmes.length > 0, news: true, admissions: open })}>
    <article className="w-sec w-page"><div className="w-in w-article"><p><Link href={at.news}>← {t("News")}</Link></p><h1>{y.title}</h1><p className="w-date">{fmtDay(y.publishOn, lang)}</p>{y.picture && <img src={photo(y.picture)} alt="" />}<p className="pre">{y.body}</p>{y.fileId && !y.picture && <p><a className="w-btn line" href={photo(y.fileId)}>{t("Open the file")}: {y.fileName}</a></p>}</div></article>
    {more.length > 0 && <section className="w-sec w-pale"><div className="w-in"><h2>{t("More news")}</h2><div className="w-news">{more.map((z) => <NewsCard key={z.id} y={z} news={at.news} lang={lang} t={t} />)}</div></div></section>}</SiteFrame>;
}
