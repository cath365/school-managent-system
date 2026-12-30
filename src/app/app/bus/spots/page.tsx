import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { saveSchoolPlace, saveSpot } from "@/app/actions/bus";
import { SpotPicker } from "@/components/bus";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { PAGES, guard } from "@/lib/nav";
import { busWords } from "@/lib/bus";
import { ridersOf } from "@/lib/bus-live";
export const metadata = { title: "Pick-up points" };
export default async function Spots({ searchParams }: { searchParams: Promise<{ route?: string }> }) {
  const ctx = await requireSchool(guard("bus/spots")); const { t } = ctx; const w = busWords(t); const q = await searchParams;
  const routes = await ctx.db.select({ id: s.routes.id, name: s.routes.name }).from(s.routes).where(eq(s.routes.schoolId, ctx.sid)).orderBy(asc(s.routes.name));
  const [home] = await ctx.db.select({ lat: s.schools.lat, lng: s.schools.lng }).from(s.schools).where(eq(s.schools.id, ctx.sid)); const mayPlace = ["admin", "receptionist"].includes(ctx.role);
  const route = routes.find((r) => r.id === q.route) ?? routes[0]; const riders = route ? await ridersOf(ctx.db, ctx.sid, ctx.today, [route.id]) : [];
  const others = riders.flatMap((r) => (r.lat !== null && r.lng !== null ? [{ id: r.id, lat: r.lat, lng: r.lng, kind: "spot" as const, label: r.name }] : []));
  return <><Head title={t("Pick-up points")} {...(PAGES.bus.roles.includes(ctx.role) ? { back: "/app/bus", backLabel: t("Where is the bus") } : { back: "/app/bus/drive", backLabel: t("Drive the bus") })} />
    <p className="muted">{t("Where the bus picks each child up. With a point on the map, the family is told when the bus comes near. Parents can also set their own child's, and the driver can save one when the bus is there.")}</p>
    {mayPlace && <details className="card" id="school-place"><summary><b>{t("Where the school is")}</b> <span className={home?.lat === null ? "badge warn" : "badge good"}>{home?.lat === null ? t("Not on the map yet") : t("On the map")}</span></summary>
      <div className="stack-s" style={{ marginTop: ".8rem" }}><p className="small muted">{t("The morning trip ends at the school and the afternoon trip starts there, so the best way can be worked out. Tap the map at the school gate.")}</p>
        <SpotPicker place="school" pin="school" name={t("School")} lat={home?.lat ?? null} lng={home?.lng ?? null} others={others} w={{ ...w, tap: "", spot: w.school, save: t("Save where the school is"), removeSure: t("Remove where the school is?") }} save={saveSchoolPlace} /></div></details>}
    {!route ? <p className="note">{t("No transport routes yet.")} <Link href="/app/routes">{t("Transport routes")}</Link></p> : <>
      <div className="row" style={{ flexWrap: "wrap" }}>{routes.map((r) => <Link key={r.id} className={r.id === route.id ? "btn primary slim" : "btn slim"} href={`/app/bus/spots?route=${r.id}`}>{r.name}</Link>)}</div>
      <p className="small muted">{riders.filter((r) => r.lat !== null).length} / {riders.length} {t("children have a pick-up point.")}</p>
      {!riders.length && <p className="note">{t("No children ride this route today.")} <Link href="/app/transport-allocations">{t("Transport places")}</Link></p>}
      {riders.map((r) => <details key={r.id} className="card" id={`spot-${r.id}`}><summary><b>{r.name} {r.last}</b>{r.stop && <span className="muted"> · {r.stop}</span>} <span className={r.lat === null ? "badge warn" : "badge good"}>{r.lat === null ? w.noSpotYet : w.spotSet}</span></summary>
        <div style={{ marginTop: ".8rem" }}><SpotPicker place={r.id} name={r.name} lat={r.lat} lng={r.lng} others={others.filter((o) => o.id !== r.id)} w={w} save={saveSpot} /></div></details>)}
    </>}
  </>;
}
