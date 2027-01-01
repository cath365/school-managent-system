import Link from "next/link";
import { ArrowRight, Newspaper } from "lucide-react";
import type { T } from "@/lib/i18n";
import type { SiteAt } from "@/lib/site-data";
import { photo } from "./site";
export type News = { id: string; title: string; body: string; publishOn: string; picture: string | null };
export function NewsCard({ y, news, lang, t }: { y: News; news: string; lang: string; t: T }) {
  const d = new Date(`${y.publishOn}T12:00:00Z`); const month = new Intl.DateTimeFormat(lang, { month: "short", timeZone: "UTC" }).format(d).replace(".", "");
  return <article><Link href={`${news}/${y.id}`} className="w-pic c0" tabIndex={-1} aria-hidden>{y.picture ? <img src={photo(y.picture)} alt="" loading="lazy" /> : <Newspaper size={84} strokeWidth={1} />}<time dateTime={y.publishOn}><b>{d.getUTCDate()}</b>{month}</time></Link><h3>{y.title}</h3><p>{y.body.length > 130 ? `${y.body.slice(0, 127).trim()}…` : y.body}</p><Link className="w-more" href={`${news}/${y.id}`}>{t("Read more")} <ArrowRight size={15} aria-hidden /></Link></article>;
}
/** The menu, with only the parts this school has filled in. */
export const siteNav = ({ home, news }: SiteAt, t: T, has: { about: boolean; facilities: boolean; programmes: boolean; news: boolean; admissions: boolean }) => [{ href: `${home}#top`, label: t("Home") }, ...(has.about ? [{ href: `${home}#about`, label: t("About us") }] : []), ...(has.facilities ? [{ href: `${home}#facilities`, label: t("Facilities") }] : []), ...(has.programmes ? [{ href: `${home}#programmes`, label: t("Programmes") }] : []), ...(has.news ? [{ href: news, label: t("News") }] : []), ...(has.admissions ? [{ href: `${home}#apply`, label: t("Admissions") }] : []), { href: `${home}#contact`, label: t("Contact us") }];
