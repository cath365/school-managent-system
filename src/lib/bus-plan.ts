import "server-only";
import { after } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import type { TripPlan } from "@/db/schema";
import { notify, notifyRoles } from "./alerts";
import { sendSms, smsAuto } from "./sms";
import { translator } from "./i18n";
import { BUS_KINDS, WATCH_ALL_ROLES, orderStops, straightLegs, type Point } from "./bus";
import { ridersOf } from "./bus-live";
import { roadWay } from "./routing";

/* The way a trip will go, and "the bus has left". The driver chooses where the trip starts on Drive the bus (kept on the route for next
   time); a tracker's trip starts where the bus drove off. The pick-up points follow, the nearest next each time. With a routing service
   the line follows the roads and the times are the road's; without, straight lines and a guess. */

/** Works out the way and keeps it on the trip. */
export async function planTrip(db: DB, sid: string, day: string, tripId: string, start: Point | null): Promise<TripPlan | null> {
  const [trip] = await db.select().from(s.busTrips).where(and(eq(s.busTrips.id, tripId), eq(s.busTrips.schoolId, sid))); if (!trip) return null;
  const spots = (await ridersOf(db, sid, day, [trip.routeId])).flatMap((r) => (r.lat !== null && r.lng !== null ? [{ id: r.id, lat: r.lat, lng: r.lng }] : []));
  const order = orderStops(start, spots); const points: Point[] = [...(start ? [start] : []), ...order];
  const way = points.length >= 2 ? await roadWay(points) : null; const legs = way?.legs ?? straightLegs(points);
  let t = 0; const stops = order.map((p, i) => { t += (start ? legs[i] : i ? legs[i - 1] : 0) ?? 0; return { id: p.id, at: [p.lat, p.lng] as [number, number], s: t }; });
  const plan: TripPlan = { start: start ? [start.lat, start.lng] : null, stops, line: way?.line ?? points.map((p) => [p.lat, p.lng] as [number, number]), road: !!way };
  await db.update(s.busTrips).set({ plan }).where(eq(s.busTrips.id, trip.id)); return plan;
}

/** "The bus has left", once a trip: each family on the route (when it should reach their child), and the people who watch the buses. */
export async function tellStart(db: DB, sid: string, day: string, tripId: string) {
  const [trip] = await db.update(s.busTrips).set({ told: sql`${s.busTrips.told} || '["start"]'::jsonb` })
    .where(and(eq(s.busTrips.id, tripId), eq(s.busTrips.schoolId, sid), sql`not (${s.busTrips.told} @> '["start"]'::jsonb)`)).returning(); if (!trip) return 0;
  const [[x], [route], riders] = await Promise.all([db.select().from(s.schools).where(eq(s.schools.id, sid)), db.select({ name: s.routes.name }).from(s.routes).where(eq(s.routes.id, trip.routeId)), ridersOf(db, sid, day, [trip.routeId])]);
  if (!x) return 0; const t = translator(x.lang); const drop = trip.kind === "dropoff"; const at = new Map((trip.plan?.stops ?? []).map((p) => [p.id, p.s]));
  const fam = riders.length ? await db.select({ id: s.students.id, userId: s.parents.userId, phone: s.parents.phone }).from(s.students).innerJoin(s.parents, eq(s.parents.id, s.students.parentId)).where(and(eq(s.students.schoolId, sid), inArray(s.students.id, riders.map((r) => r.studentId)))) : [];
  const known = !!trip.plan?.start; // without where the bus starts, how long to the first stop isn't known
  const text = (r: (typeof riders)[number]) => { const sec = known ? at.get(r.id) : undefined; const min = sec === undefined || sec > 3 * 3600 ? null : String(Math.max(1, Math.round(sec / 60))); // hours away: a start picked by mistake, so no minutes
    const m = drop ? (min ? "The bus has left school with {child}. It should be home in about {min} minutes." : "The bus has left school with {child}. Follow it on Where is the bus.")
      : min ? "The bus has left for the morning pick-up. It should reach {child}'s pick-up point in about {min} minutes." : "The bus for {child} has left for the morning pick-up. Follow it on Where is the bus.";
    return t(m).replace("{child}", r.name).replace("{min}", min ?? ""); };
  const to = riders.flatMap((r) => { const f = fam.find((y) => y.id === r.studentId); return f ? [{ ...f, r, title: text(r) }] : []; });
  await notify(db, { schoolId: sid, kind: "bus", from: x.name }, to.map((y) => ({ userId: y.userId, title: y.title, href: "/app/bus" })));
  await notifyRoles(db, { schoolId: sid, kind: "bus", from: x.name, skip: trip.driverUserId ?? undefined, title: t("The bus has left on {route}: {kind}.").replace("{route}", route?.name ?? "").replace("{kind}", t(BUS_KINDS[drop ? "dropoff" : "pickup"]).toLowerCase()) }, WATCH_ALL_ROLES, "/app/bus");
  if (smsAuto(x.sms).busStart && to.length) await sendSms(db, x, to.map((y) => ({ to: y.phone, kind: "bus", ref: `busstart:${trip.id}:${y.r.id}`, body: `${x.name}: ${y.title}` })), "Transport", true);
  return to.length;
}

/** For a trip just started: the way, then the messages, after the answer (now, outside a request). */
export async function startedSoon(db: DB, sid: string, day: string, tripId: string, start: Point | null, planned = false) {
  const run = async () => { try { if (!planned) await planTrip(db, sid, day, tripId, start); await tellStart(db, sid, day, tripId); } catch (e) { console.error("bus started", e); } };
  try { after(run); } catch { await run(); }
}
