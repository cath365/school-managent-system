import "./globals.css";
import type { Metadata } from "next";
import { getLang, getPlatform } from "@/lib/core";
import { Visit } from "@/components/visit";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const p = await getPlatform();
  return { title: { default: `${p.name}: school management system`, template: `%s | ${p.name}` }, description: "Run your whole school in one place: students, attendance, exams, fees, staff, library and more." };
}
export default async function Root({ children }: { children: React.ReactNode }) {
  return <html lang={await getLang()}><body>{children}<Visit /></body></html>;
}
