import type { MetadataRoute } from "next";
import { PRIVATE, webAddress } from "@/lib/seo";
export const dynamic = "force-dynamic";
/** /robots.txt: search engines may read every public page, and where the list of them is. */
export default async function robots(): Promise<MetadataRoute.Robots> { return { rules: { userAgent: "*", allow: "/", disallow: PRIVATE }, sitemap: `${await webAddress()}/sitemap.xml` }; }
