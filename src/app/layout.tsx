import "./globals.css";
import type { Metadata } from "next";
import { getLang, getPlatform } from "@/lib/core";
import { Visit } from "@/components/visit";
import { webAddress } from "@/lib/seo";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const p = await getPlatform();
  const [google, bing, yandex] = ["GOOGLE", "BING", "YANDEX"].map((k) => process.env[`${k}_SITE_VERIFICATION`]?.trim()); // proves to them that the site is yours: docs/search-engines.md
  return { metadataBase: new URL(await webAddress()), applicationName: p.name, title: { default: `${p.name}: school management system`, template: `%s | ${p.name}` }, description: "Run your whole school in one place: students, attendance, exams, fees, staff, library and more.",
    verification: { google, yandex, ...(bing && { other: { "msvalidate.01": bing } }) } };
}
export default async function Root({ children }: { children: React.ReactNode }) {
  return <html lang={await getLang()}><body>{children}<Visit /></body></html>;
}
