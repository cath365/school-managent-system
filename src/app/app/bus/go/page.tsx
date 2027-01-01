import Link from "next/link";
import { eq } from "drizzle-orm";
import { s } from "@/db";
import { BusGo } from "@/components/bus-go";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { PAGES, guard } from "@/lib/nav";
import { busWords, guideWords } from "@/lib/bus";
import { translator } from "@/lib/i18n";
import { routing } from "@/lib/routing";
export const metadata = { title: "Find the way" };
export default async function Go() {
  const ctx = await requireSchool(guard("bus/go")); const { t } = ctx; const [home] = await ctx.db.select({ name: s.schools.name, lat: s.schools.lat, lng: s.schools.lng }).from(s.schools).where(eq(s.schools.id, ctx.sid)); const drives = PAGES["bus/drive"].roles.includes(ctx.role);
  return <><Head title={t("Find the way")} {...(PAGES.bus.roles.includes(ctx.role) ? { back: "/app/bus", backLabel: t("Where is the bus") } : { back: "/app/bus/drive", backLabel: t("Drive the bus") })}>{drives && <Link className="btn" href="/app/bus/drive">{t("Drive the bus")}</Link>}</Head>
    <p className="muted">{t("Type where you are going. The map shows the best road and the names of the places, and the voice guides you there. Parents don't see this: for a school trip, use Drive the bus.")}</p>
    <BusGo school={home?.lat !== null && home?.lng !== null && home ? { name: home.name, kind: "school", area: "", lat: home.lat, lng: home.lng } : null} mapbox={routing()?.kind === "mapbox"} w={busWords(t)} voice={{ lang: ctx.lang === "fr" ? "fr-FR" : "en-GB", w: guideWords(translator(ctx.lang === "fr" ? "fr" : "en")) }} /></>;
}
