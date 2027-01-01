import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { saveSchoolPlace, saveSpot, saveSpots } from "@/app/actions/bus";
import { SpotPicker } from "@/components/bus";
import { ActionForm, Submit } from "@/components/client";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { PAGES, guard } from "@/lib/nav";
import { busWords } from "@/lib/bus";
import { nice } from "@/lib/bus-guide";
import { ridersOf } from "@/lib/bus-live";
import { atHome, guessStops, nameOf, stopName, townOf } from "@/lib/places";
export const metadata = { title: "Pick-up points" };
export default async function Spots({ searchParams }: { searchParams: Promise<{ route?: string; child?: string }> }) {
  const ctx = await requireSchool(guard("bus/spots")); const { t } = ctx; const w = busWords(t); const q = await searchParams;
  const routes = await ctx.db.select({ id: s.routes.id, name: s.routes.name }).from(s.routes).where(eq(s.routes.schoolId, ctx.sid)).orderBy(asc(s.routes.name));
  const [home] = await ctx.db.select({ lat: s.schools.lat, lng: s.schools.lng, city: s.schools.city, country: s.schools.country, currency: s.schools.currency }).from(s.schools).where(eq(s.schools.id, ctx.sid)); const mayPlace = ["admin", "receptionist"].includes(ctx.role);
  const route = routes.find((r) => r.id === q.route) ?? routes[0]; const everyone = await ridersOf(ctx.db, ctx.sid, ctx.today, routes.map((r) => r.id)); const riders = everyone.filter((r) => r.routeId === route?.id); const counts = (id: string) => { const l = everyone.filter((r) => r.routeId === id); return [l.filter((r) => r.lat !== null).length, l.length]; }; const left = everyone.filter((r) => r.lat === null).length;
  const near = home && home.lat !== null && home.lng !== null ? { lat: home.lat, lng: home.lng } : townOf(home?.city ?? null); const middle = riders.find((r) => r.lat !== null && r.lng !== null); const found = guessStops(riders, near, atHome(home, near ?? (middle ? { lat: middle.lat!, lng: middle.lng! } : null))); const lost = riders.filter((r) => r.lat === null);
  const others = riders.flatMap((r) => (r.lat !== null && r.lng !== null ? [{ id: r.id, lat: r.lat, lng: r.lng, kind: "spot" as const, label: [r.name, stopName(r, t)].filter(Boolean).join(" · ") }] : []));
  return <><Head title={t("Pick-up points")} {...(PAGES.bus.roles.includes(ctx.role) ? { back: "/app/bus", backLabel: t("Where is the bus") } : { back: "/app/bus/drive", backLabel: t("Drive the bus") })} />
    <p className="muted">{t("Where the bus picks each child up. With a point on the map, the family is told when the bus comes near. Parents can also set their own child's, and the driver can save one when the bus is there.")}</p>
    {mayPlace && <details className="card" id="school-place"><summary><b>{t("Where the school is")}</b> <span className={home?.lat === null ? "badge warn" : "badge good"}>{home?.lat === null ? t("Not on the map yet") : t("On the map")}</span></summary>
      <div className="stack-s" style={{ marginTop: ".8rem" }}><p className="small muted">{t("The morning trip ends at the school and the afternoon trip starts there, so the best way can be worked out. Tap the map at the school gate.")}</p>
        <SpotPicker place="school" pin="school" name={t("School")} lat={home?.lat ?? null} lng={home?.lng ?? null} others={others} w={{ ...w, tap: "", spot: w.school, save: t("Save where the school is"), removeSure: t("Remove where the school is?") }} save={saveSchoolPlace} /></div></details>}
    {!route ? <p className="note">{t("No transport routes yet.")} <Link href="/app/routes">{t("Transport routes")}</Link></p> : <>
      <div className="row" style={{ flexWrap: "wrap" }}>{routes.map((r) => <Link key={r.id} className={r.id === route.id ? "btn primary slim" : "btn slim"} href={`/app/bus/spots?route=${r.id}`} data-ready={counts(r.id)[0] === counts(r.id)[1] || undefined}>{r.name} · {counts(r.id).join("/")}</Link>)}</div>
      {everyone.length > 0 && <p className={left ? "note" : "note good"} id="routes-ready">{left ? t("Children without a place on the map: {n}. The way of their route leaves them out until they have one.").replace("{n}", String(left)) : t("Every child on every route has a place on the map: the bus can follow every route, place by place.")}</p>}
      <p className="small muted">{riders.filter((r) => r.lat !== null).length} / {riders.length} {t("children have a pick-up point.")}</p>
      {lost.length > 0 && <section className="card stack-s" id="found-places"><h2>{t("Found by their names")}</h2><p className="small muted">{t("The school wrote these pick-up points in words. This is where they are on the map. Tick the ones that are right: the bus goes there, and the family is told when it is near.")}</p>
        <ActionForm key={lost.map((r) => r.id).join()} action={saveSpots}><div className="bus-riders">{lost.map((r) => { const g = found.get(r.id); return <div key={r.id} className="bus-rider" data-found={r.id}>
          <label className="check" style={{ flex: 1 }}>{g && <input type="checkbox" name="ok" value={r.id} defaultChecked={g.sure} />}<span><b>{r.name} {r.last}</b>{r.stop && <> · {r.stop}</>}<br /><span className="small muted">{g ? <>→ <b>{g.name}</b>{g.area && ` · ${g.area}`}{g.m !== undefined && home.lat !== null && ` · ${nice(g.m)} ${t("from the school")}`}{!g.sure && <> <span className="badge warn">{t("Check this one")}</span></>}</> : r.stop ? t("No place with this name was found.") : t("No pick-up point is written.")}</span></span></label>
          {g && <input type="hidden" name={`at-${r.id}`} value={`${g.lat},${g.lng}`} />}<Link className="btn slim" href={`/app/bus/spots?route=${r.routeId}&child=${r.id}#spot-${r.id}`}>{t("Choose on the map")}</Link></div>; })}</div>
          {found.size > 0 && <div><Submit className="btn primary">{t("Save the ticked places")}</Submit></div>}</ActionForm></section>}
      {!riders.length && <p className="note">{t("No children ride this route today.")} <Link href="/app/transport-allocations">{t("Transport places")}</Link></p>}
      {riders.map((r) => <details key={r.id} className="card" id={`spot-${r.id}`} open={q.child === r.id || undefined}><summary><b>{r.name} {r.last}</b>{stopName(r, t) && <span className="muted"> · {stopName(r, t)}</span>} <span className={r.lat === null ? "badge warn" : "badge good"}>{r.lat === null ? w.noSpotYet : w.spotSet}</span></summary>
        <div style={{ marginTop: ".8rem" }}>{r.stop && r.lat !== null && r.lng !== null && nameOf({ lat: r.lat, lng: r.lng }) && <p className="small muted">{t("On the map this is near {place}.").replace("{place}", nameOf({ lat: r.lat, lng: r.lng })!)}</p>}<SpotPicker place={r.id} name={r.name} lat={r.lat} lng={r.lng} others={others.filter((o) => o.id !== r.id)} w={w} save={saveSpot} /></div></details>)}
    </>}
  </>;
}
