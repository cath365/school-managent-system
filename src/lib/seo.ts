import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import type { Metadata } from "next";
import { ownHost } from "./domain";
import type { Lang } from "./i18n";

/* What search engines (Google, Bing and the others) are told: the site's one true address, which pages there are (app/sitemap.ts), which ones are nobody's
   business (app/robots.ts), and what each page is about. docs/search-engines.md */

/** The address search engines should show: APP_URL, else the one asked for. Not the one Vercel names as the project's: that may one day be a school's own domain. */
export async function webAddress() {
  const env = process.env.APP_URL?.trim(); if (env) return env.replace(/\/+$/, "");
  const h = await headers(); return `${(h.get("x-forwarded-proto") ?? "http").split(",")[0]}://${h.get("x-forwarded-host") ?? h.get("host") ?? "localhost"}`;
}
/** The school's own address this was asked at, or null on the platform's: lib/domain.ts */
export async function schoolHost() {
  try { return ownHost((await headers()).get("host"), process.env.APP_URL); } catch (e) { unstable_rethrow(e); return null; } // asked by nobody: the tests
}
/** The home page in each language has an address of its own, or a search engine would only ever see the English one. proxy.ts */
export const HOME: Record<Lang, string> = { en: "/", fr: "/fr", sw: "/sw" };
/** The page for schools in Zambia, in English only. */
export const ZAMBIA = "/zambia";
/** The name on the public pages. Others abroad are called SchoolDesk too, so ours says where it is from. Inside the system, and in the terms, it is the plain name. */
export const publicName = (name: string) => (/zambia/i.test(name) ? name : `${name} Zambia`);
/** Signed-in pages and the addresses only machines use. */
export const PRIVATE = ["/app/", "/app$", "/platform", "/auth/", "/momo/", "/tracker", "/email/", "/visit"];

/** Schools whose website stays open to anyone with the link but is kept out of search engines: the demo school, whose data is made up. */
export const UNLISTED = ["denuel"];
export const unlisted = (path: string) => UNLISTED.some((x) => path === `/s/${x}` || path.startsWith(`/s/${x}/`));

/** A public page: its words, its one address, and the picture shown when someone shares it. */
export const pageFor = (path: string, title: Metadata["title"], description: string | undefined, image?: { url: string; alt?: string } | null): Metadata => {
  const plain = typeof title === "string" ? title : title && "absolute" in title ? title.absolute ?? undefined : undefined;
  return { title, description, ...(unlisted(path) && { robots: { index: false } }), alternates: { canonical: path }, openGraph: { type: "website", url: path, title: plain, description, ...(image && { images: [image] }) }, twitter: { card: "summary_large_image", title: plain, description, ...(image && { images: [image] }) } };
};
/** Facts for search engines, in the form they read (schema.org). */
export const factsOf = (x: object) => ({ type: "application/ld+json", dangerouslySetInnerHTML: { __html: JSON.stringify({ "@context": "https://schema.org", ...x }).replace(/</g, "\\u003c") } });

type Told = { about: string | null; motto?: string | null }; type Shown = { intro?: string; hero?: string | null; facilities: unknown[]; programmes: unknown[] };
/** Has this school made its website yet? An empty one isn't offered to search engines. */
export const hasSite = (x: Told, site: Shown) => !!(x.about?.trim() || site.intro?.trim() || site.hero || site.facilities.length || site.programmes.length);
