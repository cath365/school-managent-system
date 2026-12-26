import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { s } from "@/db";
import { endTrip, saveSpot, startTrip } from "@/app/actions/bus";
import { BusDriver } from "@/components/bus";
import { ActionForm, Submit } from "@/components/client";
import { Head } from "@/components/ui";
import { requireSchool } from "@/lib/core";
import { PAGES, guard } from "@/lib/nav";
import { BUS_KINDS, WATCH_ALL_ROLES, busWords, kindAt } from "@/lib/bus";
import { myTrip, openTrips, ridersOf } from "@/lib/bus-live";
export const metadata = { title: "Drive the bus" };
export default async function Drive() {
  const ctx = await requireSchool(guard("bus/drive")); const { t } = ctx; const w = busWords(t); const trip = await myTrip(ctx);
  if (trip) {
    const [[route], riders] = await Promise.all([ctx.db.select({ name: s.routes.name }).from(s.routes).where(eq(s.routes.id, trip.routeId)), ridersOf(ctx.db, ctx.sid, ctx.today, [trip.routeId])]);
    return <><Head title={`${t("Drive the bus")}: ${route?.name ?? ""}`} /><p className="muted">{t(BUS_KINDS[trip.kind as keyof typeof BUS_KINDS] ?? BUS_KINDS.pickup)}</p>
      <BusDriver trip={{ id: trip.id, route: route?.name ?? "", kind: trip.kind }} riders={riders.map((r) => ({ id: r.id, name: `${r.name} ${r.last}`, stop: r.stop, lat: r.lat, lng: r.lng }))} w={w} end={endTrip} save={saveSpot} /></>;
  }
  const [routes, others] = await Promise.all([
    ctx.db.select({ id: s.routes.id, name: s.routes.name, plate: s.vehicles.plate, driverId: s.vehicles.driverId }).from(s.routes).leftJoin(s.vehicles, eq(s.vehicles.id, s.routes.vehicleId)).where(eq(s.routes.schoolId, ctx.sid)).orderBy(asc(s.routes.name)),
    WATCH_ALL_ROLES.includes(ctx.role) ? openTrips(ctx.db, ctx.sid) : Promise.resolve([]),
  ]);
  const mine = routes.filter((r) => ctx.staffId && r.driverId === ctx.staffId); const list = [...mine, ...routes.filter((r) => !mine.includes(r))];
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: ctx.tz }).format(new Date())); const kind = kindAt(hour);
  return <><Head title={t("Drive the bus")} {...(PAGES.bus.roles.includes(ctx.role) && { back: "/app/bus", backLabel: t("Where is the bus") })} />
    <p className="muted">{t("Start a trip when the bus leaves. This phone then shows parents where the bus is, and tells each family when the bus comes near their child.")}</p>
    {!list.length ? <p className="note">{t("No transport routes yet.")} <Link href="/app/routes">{t("Transport routes")}</Link></p>
      : <section className="card"><ActionForm action={startTrip}>
        <div className="fields"><div><label htmlFor="trip-route">{t("Route")}</label><select id="trip-route" name="route" defaultValue={list[0].id} required>{list.map((r) => <option key={r.id} value={r.id}>{r.name}{r.plate ? ` · ${r.plate}` : ""}{mine.includes(r) ? ` (${t("your bus")})` : ""}</option>)}</select></div></div>
        <fieldset className="row" style={{ border: 0, padding: 0, margin: 0, flexWrap: "wrap" }}><legend className="label">{t("Trip")}</legend>{Object.entries(BUS_KINDS).map(([k, v]) => <label key={k} className="check"><input type="radio" name="kind" value={k} defaultChecked={k === kind} /> {t(v)}</label>)}</fieldset>
        <div><Submit className="btn primary big">{t("Start the trip")}</Submit></div></ActionForm></section>}
    {others.length > 0 && <section className="card stack-s"><h2>{t("On the road now")}</h2>{others.map(({ trip: x, route, plate }) => <div key={x.id} className="bus-rider"><span><b>{route}</b>{plate && ` · ${plate}`} <span className="muted">· {x.driverName}</span></span>
      <ActionForm action={endTrip} className="row" confirm={w.endSure}><input type="hidden" name="trip" value={x.id} /><Submit className="btn slim">{w.end}</Submit></ActionForm></div>)}</section>}
  </>;
}
