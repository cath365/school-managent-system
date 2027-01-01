import type { MetadataRoute } from "next";
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { getDb, s } from "@/db";
import { rentState } from "@/lib/access";
import { getPlatform } from "@/lib/core";
import { today } from "@/lib/format";
import { HOME, UNLISTED, ZAMBIA, hasSite, schoolHost, webAddress } from "@/lib/seo";
import { siteOf } from "@/lib/site";
import { liveDomain } from "@/lib/site-data";
export const dynamic = "force-dynamic";
/** /sitemap.xml: every page a search engine should know. The schools' own websites too, once the school has written something on it, with their public news.
    A school whose website opens at its own address is listed there instead: the same list, asked for at that address, has that school's pages only. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [base, platform, db] = [await webAddress(), await getPlatform(), await getDb()]; const at = (p: string) => base + (p === "/" ? "" : p); const own = await schoolHost();
  const languages = { ...Object.fromEntries(Object.entries(HOME).map(([k, p]) => [k, at(p)])), "x-default": at("/") };
  const rows = await db.select().from(s.schools).where(own ? eq(s.schools.domain, own) : undefined); const home = (x: { slug: string }) => (own ? `https://${own}` : at(`/s/${encodeURIComponent(x.slug)}`)); const open = rows.filter((x) => (own || !liveDomain(x)) && rentState(x, platform.graceDays).open && !UNLISTED.includes(x.slug) && hasSite(x, siteOf(x.site))); const by = new Map(open.map((x) => [x.id, x]));
  const news = open.length ? await db.select({ id: s.notices.id, schoolId: s.notices.schoolId, on: s.notices.publishOn }).from(s.notices).where(and(eq(s.notices.audience, "public"), inArray(s.notices.schoolId, [...by.keys()]), lte(s.notices.publishOn, new Date(Date.now() + 864e5).toISOString().slice(0, 10)))).orderBy(desc(s.notices.publishOn)).limit(5000) : [];
  return [...(own ? [] : Object.values(HOME)).map((p) => ({ url: at(p), changeFrequency: "weekly" as const, priority: p === "/" ? 1 : 0.9, alternates: { languages } })),
    ...(own ? [] : [[ZAMBIA, 0.9], ["/signup", 0.8], ["/login", 0.6], ["/privacy", 0.2], ["/terms", 0.2]]).map(([p, priority]) => ({ url: at(p as string), priority: priority as number })),
    ...open.map((x) => ({ url: home(x), changeFrequency: "weekly" as const, priority: 0.7 })),
    ...news.flatMap((y) => { const x = by.get(y.schoolId)!; return y.on <= today(x.timezone) ? [{ url: `${home(x)}/news/${y.id}`, lastModified: y.on, priority: 0.4 }] : []; })];
}
