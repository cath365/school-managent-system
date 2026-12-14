import type { MetadataRoute } from "next";
import { getPlatform } from "@/lib/core";
export const dynamic = "force-dynamic";
/** Lets people add the school to their phone's home screen. iPhones need that before they allow notifications. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const p = await getPlatform();
  return { name: p.name, short_name: p.name.slice(0, 12), start_url: "/app", scope: "/", display: "standalone", background_color: "#1e2637", theme_color: "#1e2637", icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }] };
}
