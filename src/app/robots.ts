import type { MetadataRoute } from "next";
import { PRIVATE, schoolHost, webAddress } from "@/lib/seo";
export const dynamic = "force-dynamic";
/** /robots.txt: search engines may read every public page, and where the list of them is. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const own = await schoolHost(); if (own) return { rules: { userAgent: "*", allow: "/" }, sitemap: `https://${own}/sitemap.xml` }; // a school's own address has only its website
  return { rules: { userAgent: "*", allow: "/", disallow: PRIVATE }, sitemap: `${await webAddress()}/sitemap.xml` };
}
