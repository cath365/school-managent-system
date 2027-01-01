import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { endTrip, goNext, orderAgain, saveSpot, startTrip, stopDone } from "@/app/actions/bus";
import { BusDriver, TripStart } from "@/components/bus";
import { ActionForm, Submit } from "@/components/client";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { PAGES, guard } from "@/lib/nav";
import { BUS_KINDS, WATCH_ALL_ROLES, busWords, guideWords, kindAt } from "@/lib/bus";
import { translator } from "@/lib/i18n";
import { myTrip, openTrips, ridersOf } from "@/lib/bus-live";
import { learnedOf } from "@/lib/bus-learned";
import { atHome, guessStops, stopName, townOf } from "@/lib/places";
export const metadata = { title: "Drive the bus" };
export default async function Drive() {
  const ctx = await requireSchool(guard("bus/drive")); const { t } = ctx; const w = busWords(t); const trip = await myTrip(ctx);
  if (trip) {
    const [[route], riders, learned] = await Promise.all([ctx.db.select({ name: s.routes.name }).from(s.routes).where(eq(s.routes.id, trip.routeId)), ridersOf(ctx.db, ctx.sid, ctx.today, [trip.routeId]), learnedOf(ctx.db, ctx.sid, trip.routeId, trip.kind)]);
    const [x] = await ctx.db.select({ lat: s.schools.lat, lng: s.schools.lng, city: s.schools.city, country: s.schools.country, currency: s.schools.currency }).from(s.schools).where(eq(s.schools.id, ctx.sid)); const near = x.lat !== null && x.lng !== null ? { lat: x.lat, lng: x.lng } : trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : townOf(x.city);
    const guess = guessStops(riders, near, atHome(x, near)); const spoken = translator(ctx.lang === "fr" ? "fr" : "en");
    return <><Head title={`${t("Drive the bus")}: ${route?.name ?? ""}`} /><p className="muted">{t(BUS_KINDS[trip.kind as keyof typeof BUS_KINDS] ?? BUS_KINDS.pickup)}</p>
      <BusDriver slow={learned.slow} trip={{ id: trip.id, route: route?.name ?? "", kind: trip.kind, plan: trip.plan ? { line: trip.plan.line, road: trip.plan.road, jams: trip.plan.jams ?? null, start: trip.plan.start, end: trip.plan.end ?? null, order: trip.plan.stops.map((p) => p.id), done: trip.plan.done ?? [] } : null }} riders={riders.map((r) => ({ id: r.id, name: `${r.name} ${r.last}`, place: stopName(r, t), say: stopName(r, spoken), guess: guess.get(r.id) ?? null, lat: r.lat, lng: r.lng }))} w={w} end={endTrip} save={saveSpot} stopDone={stopDone} again={orderAgain} first={goNext} voice={{ lang: ctx.lang === "fr" ? "fr-FR" : "en-GB", w: guideWords(spoken) }} /></>;
  }
  const [routes, others, [home]] = await Promise.all([
    ctx.db.select({ id: s.routes.id, name: s.routes.name, plate: s.vehicles.plate, driverId: s.vehicles.driverId, startLat: s.routes.startLat, startLng: s.routes.startLng }).from(s.routes).leftJoin(s.vehicles, eq(s.vehicles.id, s.routes.vehicleId)).where(eq(s.routes.schoolId, ctx.sid)).orderBy(asc(s.routes.name)),
    WATCH_ALL_ROLES.includes(ctx.role) ? openTrips(ctx.db, ctx.sid) : Promise.resolve([]),
    ctx.db.select({ lat: s.schools.lat, lng: s.schools.lng }).from(s.schools).where(eq(s.schools.id, ctx.sid)),
  ]);
  const spots = await ridersOf(ctx.db, ctx.sid, ctx.today, routes.map((r) => r.id)); // shown on the map where the driver picks the start
  const stopsOf = (id: string) => spots.flatMap((r) => (r.routeId === id && r.lat !== null && r.lng !== null ? [{ id: r.id, lat: r.lat, lng: r.lng, name: [`${r.name} ${r.last}`, stopName(r, t)].filter(Boolean).join(" · ") }] : []));
  const without = (id: string) => spots.filter((r) => r.routeId === id && r.lat === null).map((r) => (r.stop ? `${r.name} (${r.stop})` : r.name));
  const mine = routes.filter((r) => ctx.staffId && r.driverId === ctx.staffId); const list = [...mine, ...routes.filter((r) => !mine.includes(r))];
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: ctx.tz }).format(new Date())); const kind = kindAt(hour);
  return <><Head title={t("Drive the bus")} {...(PAGES.bus.roles.includes(ctx.role) && { back: "/app/bus", backLabel: t("Where is the bus") })}><Link className="btn" href="/app/bus/go">{t("Find the way")}</Link></Head>
    <p className="muted">{t("Start a trip when the bus leaves. This phone then shows parents where the bus is, and tells each family when the bus comes near their child.")}</p>
    {!list.length ? <p className="note">{t("No transport routes yet.")} <Link href="/app/routes">{t("Transport routes")}</Link></p>
      : <TripStart routes={list.map((r) => ({ id: r.id, label: `${r.name}${r.plate ? ` · ${r.plate}` : ""}${mine.includes(r) ? ` (${t("your bus")})` : ""}`, start: r.startLat !== null && r.startLng !== null ? [r.startLat, r.startLng] as [number, number] : null, stops: stopsOf(r.id), without: without(r.id) }))}
        kinds={Object.entries(BUS_KINDS).map(([k, v]) => [k, t(v)] as [string, string])} kind={kind} school={home && home.lat !== null && home.lng !== null ? [home.lat, home.lng] : null} w={w} start={startTrip} />}
    {others.length > 0 && <section className="card stack-s"><h2>{t("On the road now")}</h2>{others.map(({ trip: x, route, plate }) => <div key={x.id} className="bus-rider"><span><b>{route}</b>{plate && ` · ${plate}`} <span className="muted">· {x.driverName}</span></span>
      <ActionForm action={endTrip} className="row" confirm={w.endSure}><input type="hidden" name="trip" value={x.id} /><Submit className="btn slim">{w.end}</Submit></ActionForm></div>)}</section>}
  </>;
}
