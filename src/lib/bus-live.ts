import "server-only";
import { after } from "next/server";
import { and, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import type { Ctx } from "./core";
import { notify } from "./alerts";
import { sendBusSms, smsAuto } from "./sms";
import { translator } from "./i18n";
import { OFF_ROAD_MS, STALE_MS, WATCH_ALL_ROLES, addToTrail, isPoint, ROAD, metres, minutesAway, nearNow, stopsHere, type Point } from "./bus";
import { knownOf, knownWays, learn, real } from "./bus-learned";
import { stopName } from "./places";
import { ROADS_EVERY_MS, ROADS_FRESH_MS, roadTimes, roadWay, routing, waysTo, type Road, type Way } from "./routing";

/* Where the bus is: the database side of lib/bus.ts. */

const T = s.transportAllocations;
const today = (tb: typeof T, day: string) => and(lte(tb.fromDay, day), or(isNull(tb.toDay), gte(tb.toDay, day)));
const fresh = () => sql`coalesce(${s.busTrips.at}, ${s.busTrips.createdAt}) > ${new Date(Date.now() - OFF_ROAD_MS)}`;

/** The children who ride a route today, with their pick-up points. */
export const ridersOf = (db: DB, sid: string, day: string, routeIds: string[]) => (routeIds.length ? db.select({ id: T.id, routeId: T.routeId, studentId: T.studentId, stop: T.stop, lat: T.lat, lng: T.lng, name: s.students.firstName, last: s.students.lastName })
  .from(T).innerJoin(s.students, eq(s.students.id, T.studentId)).where(and(eq(T.schoolId, sid), inArray(T.routeId, routeIds), today(T, day), eq(s.students.status, "active"))).orderBy(s.students.firstName) : Promise.resolve([]));

/** Trips on the road now, newest first. */
export const openTrips = (db: DB, sid: string, routeIds?: string[]) => (routeIds && !routeIds.length ? Promise.resolve([]) : db.select({ trip: s.busTrips, route: s.routes.name, plate: s.vehicles.plate }).from(s.busTrips)
  .innerJoin(s.routes, eq(s.routes.id, s.busTrips.routeId)).leftJoin(s.vehicles, eq(s.vehicles.id, s.busTrips.vehicleId))
  .where(and(eq(s.busTrips.schoolId, sid), isNull(s.busTrips.endedAt), fresh(), routeIds ? inArray(s.busTrips.routeId, routeIds) : undefined)).orderBy(desc(s.busTrips.createdAt)));

/** The driver's own trip on the road, if any. */
export async function myTrip(ctx: Ctx) {
  return (await ctx.db.select().from(s.busTrips).where(and(eq(s.busTrips.schoolId, ctx.sid), eq(s.busTrips.driverUserId, ctx.user.id), isNull(s.busTrips.endedAt), fresh())).orderBy(desc(s.busTrips.createdAt)).limit(1))[0] ?? null;
}

/** What this person may see now: the school sees every bus; a family only the buses of its children's routes, and its own children's pick-up points. */
export async function liveFor(ctx: Ctx) {
  const all = WATCH_ALL_ROLES.includes(ctx.role);
  const mine = all ? [] : ctx.children.length ? await ctx.db.select({ id: T.id, routeId: T.routeId, studentId: T.studentId, stop: T.stop, lat: T.lat, lng: T.lng }).from(T).where(and(eq(T.schoolId, ctx.sid), inArray(T.studentId, ctx.children.map((c) => c.id)), today(T, ctx.today))) : [];
  const trips = (await openTrips(ctx.db, ctx.sid, all ? undefined : [...new Set(mine.map((m) => m.routeId))])).filter((x) => all || !childrenDone(x.trip)); /* families don't follow the driver home */ const now = Date.now();
  const name = new Map(ctx.children.map((c) => [c.id, c.firstName]));
  const kids = all && trips.length ? await ridersOf(ctx.db, ctx.sid, ctx.today, [...new Set(trips.map((x) => x.trip.routeId))]) : []; const places = new Map(kids.map((r) => [r.id, stopName(r, ctx.t)])), riders = new Map(kids.map((r) => [r.id, [r.name, places.get(r.id)].filter(Boolean).join(" · ")])); // the child, and the name of the place
  const way = (trip: Trip) => (trip.plan ? { line: trip.plan.line, road: trip.plan.road, jams: trip.plan.jams ?? null, start: trip.plan.start, end: trip.plan.end ?? null, stops: all ? trip.plan.stops.map((p, i) => ({ id: p.id, n: i + 1, at: p.at, done: !!trip.plan!.done?.includes(p.id), name: riders.get(p.id) ?? "", place: places.get(p.id) ?? "" })) : [] } : null); // a family sees the way, not the other children
  return {
    now, mapbox: routing()?.kind === "mapbox",
    trips: trips.map(({ trip, route, plate }) => ({ id: trip.id, routeId: trip.routeId, route, plate, kind: trip.kind, source: trip.source, plan: way(trip), driver: trip.driverName, lat: trip.lat, lng: trip.lng, speed: trip.speed, at: trip.at?.getTime() ?? null, stale: !trip.at || now - trip.at.getTime() > STALE_MS, trail: trip.trail })),
    spots: mine.map((m) => {
      const trip = trips.find((x) => x.trip.routeId === m.routeId)?.trip; const here = m.lat !== null && m.lng !== null; const bus = trip && trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null;
      const away = here && bus ? metres(bus, { lat: m.lat!, lng: m.lng! }) : null; const road = trip && bus && here ? byRoad(trip, m.id, now, away) : null;
      const order = trip?.plan?.stops.findIndex((p) => p.id === m.id) ?? -1;
      return { id: m.id, passed: !!trip?.plan?.done?.includes(m.id), child: name.get(m.studentId) ?? "", place: stopName(m, ctx.t), routeId: m.routeId, lat: m.lat, lng: m.lng, road: !!road, stop: order >= 0 ? { n: order + 1, of: trip!.plan!.stops.length } : null, metres: road ? road.m : away === null ? null : Math.round(away), minutes: road ? road.min : away === null ? null : minutesAway(away, trip?.speed) };
    }),
  };
}

export type Fix = Point & { accuracy: number | null; speed: number | null };
type Trip = typeof s.busTrips.$inferSelect;

/** The road answer for one pick-up point, while it is fresh. It was asked up to a minute ago: with the straight line now, it shrinks as the
    bus comes closer (`line` metres now, against the straight line when asked); without, the time since it was asked comes off. */
export function byRoad(trip: Pick<Trip, "roads" | "roadsAt">, placeId: string, now = Date.now(), line?: number | null) {
  const r = trip.roads?.[placeId]; if (!r || !trip.roadsAt) return null; const age = now - trip.roadsAt.getTime(); if (age > ROADS_FRESH_MS) return null;
  if (typeof line === "number" && r.d && r.d > 0) { const k = Math.min(1.5, line / r.d); return { m: Math.round(r.m * k), min: Math.max(1, Math.round((r.s * k) / 60)) }; }
  return { m: r.m, min: Math.max(1, Math.round((r.s - age / 1000) / 60)) };
}

/** A position from the driver's phone. Moves the bus, and tells the families whose pick-up point it just came near. */
export async function recordPosition(ctx: Ctx, tripId: string, p: Fix, now = new Date()) {
  if (!isPoint(p.lat, p.lng)) return { ok: false as const, why: "bad point" };
  const r = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [trip] = await db.select().from(s.busTrips).where(and(eq(s.busTrips.id, tripId), eq(s.busTrips.schoolId, ctx.sid))).for("update");
    if (!trip || trip.driverUserId !== ctx.user.id) return { ok: false as const, why: "not yours" };
    if (trip.endedAt) return { ok: false as const, ended: true };
    return { ok: true as const, told: await moveBus(db, ctx.sid, ctx.today, trip, p, {}, now) };
  });
  if (r.ok) await roadsSoon(ctx.db, ctx.sid, tripId, ctx.today);
  return r;
}

/** Moves a trip the caller holds locked, from the phone or the tracker, and tells who it came near. How many families were told. */
export async function moveBus(db: DB, sid: string, day: string, trip: Trip, p: Fix, more: Partial<Trip> = {}, now = new Date()) {
  const riders = await ridersOf(db, sid, day, [trip.routeId]);
  const near = nearNow(p, riders, trip.told);
  const here = trip.plan ? stopsHere(p, trip.plan.stops, trip.plan.done ?? []) : [];
  const leg = await learn(db, trip, p, here, now);
  await db.update(s.busTrips).set({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, speed: p.speed, at: new Date(), leg, trail: addToTrail(trip.trail, p), ...(here.length && { plan: { ...trip.plan!, done: [...(trip.plan!.done ?? []), ...here] } }), ...more, ...(near.length && { told: [...trip.told, ...near.map((n) => n.id)] }) }).where(eq(s.busTrips.id, trip.id));
  if (near.length) await tellNear(db, sid, trip, near.map((n) => ({ studentId: n.studentId, name: n.name, minutes: byRoad(trip, n.id, Date.now(), n.metres)?.min ?? minutesAway(n.metres, p.speed), placeId: n.id })));
  return near.length;
}

/** Asks the routing service again, at most once a minute a trip, after the answer to the phone or tracker. Nothing without a service. */
export async function roadsSoon(db: DB, sid: string, tripId: string, day: string) {
  if (!routing()) return; const run = () => refreshRoads(db, sid, tripId, day).catch((e) => console.error("road times", e));
  try { after(run); } catch { await run(); } // outside a request (tests): now
}

/** Seconds and metres by road from the bus to each stop on the way, through the stops before it. */
export function roadsOf(bus: Point, stops: (Point & { id: string })[], way: Way): Record<string, Road> {
  let sec = 0, m = 0; let at = bus;
  return Object.fromEntries(stops.map((p, i) => { sec += way.legs[i]; m += way.dists?.[i] ?? Math.round(metres(at, p) * ROAD); at = p; return [p.id, { s: sec, m, d: Math.round(metres(bus, p)) }]; }));
}
const left = (trip: Pick<Trip, "plan">) => (trip.plan?.stops ?? []).filter((p) => !trip.plan!.done?.includes(p.id)).map((p) => ({ id: p.id, lat: p.at[0], lng: p.at[1] }));

/** Nobody is left to bring: every child is home, or the bus has been to the school. */
export const childrenDone = (trip: Pick<Trip, "plan">) => !!trip.plan && trip.plan.stops.length > 0 && !left(trip).length && (!trip.plan.end || !!trip.plan.done?.includes("school"));
/** Where the bus goes at the end of the day: where the route's morning starts, else the school. */
async function homeOf(ctx: Ctx, trip: Trip) {
  const [[r], [x]] = await Promise.all([ctx.db.select({ lat: s.routes.startLat, lng: s.routes.startLng }).from(s.routes).where(eq(s.routes.id, trip.routeId)), ctx.db.select({ lat: s.schools.lat, lng: s.schools.lng }).from(s.schools).where(eq(s.schools.id, ctx.sid))]);
  for (const p of [r, x]) if (p && p.lat !== null && p.lng !== null) return { lat: p.lat, lng: p.lng }; return null;
}

/** What the driver needs now: the way from the bus through the stops that are left, the minutes to each, and (when asked) the ways to the next stop to choose from. */
export async function driverWay(ctx: Ctx, tripId: string, choices: boolean, at?: (Point & { dir?: number | null }) | null) {
  const mine = await myTrip(ctx); if (!mine || mine.id !== tripId) return null;
  if (routing()) await refreshRoads(ctx.db, ctx.sid, tripId, ctx.today).catch((e) => console.error("road times", e));
  const trip = (await myTrip(ctx)) ?? mine; const plan = trip.plan; const bus = trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null; const stops = left(trip);
  const end = plan?.end ? { lat: plan.end[0], lng: plan.end[1] } : null; const home = plan && childrenDone(trip) ? await homeOf(ctx, trip) : null;
  const next = stops[0] ?? (end && !plan!.done?.includes("school") ? { id: "school", ...end } : home ? { id: "home", ...home } : null); const from = at ?? bus;
  const said = choices && from && next ? await waysTo(from, next, ctx.lang) : null; const ways = said && from && next && next.id !== "home" ? await knownWays(ctx.db, ctx.sid, trip.routeId, trip.kind, from, next, said, ctx.lang) : said;
  return { plan: plan ? { line: plan.line, road: plan.road, jams: plan.jams ?? null, start: plan.start, end: plan.end ?? null, order: plan.stops.map((p) => p.id), done: plan.done ?? [] } : null, next, ways, minutes: Object.fromEntries(stops.map((p) => [p.id, byRoad(trip, p.id, Date.now(), bus && metres(bus, p))?.min ?? null])), service: routing()?.kind ?? null };
}

/** By road from where the bus is to each child's pick-up point on its route: along the way it will go, drawn again past the traffic of this minute; for a trip
    without a way, straight to each, nearest first. Claimed first, so two positions don't both ask. */
export async function refreshRoads(db: DB, sid: string, tripId: string, day: string) {
  const [trip] = await db.update(s.busTrips).set({ roadsAt: new Date() }).where(and(eq(s.busTrips.id, tripId), eq(s.busTrips.schoolId, sid), isNull(s.busTrips.endedAt),
    or(isNull(s.busTrips.roadsAt), lt(s.busTrips.roadsAt, new Date(Date.now() - ROADS_EVERY_MS))))).returning();
  if (!trip || trip.lat === null || trip.lng === null) return false; const bus = { lat: trip.lat, lng: trip.lng };
  const stops = left(trip); if (childrenDone(trip)) { await db.update(s.busTrips).set({ roads: {} }).where(eq(s.busTrips.id, trip.id)); return true; } // on the way home nobody waits
  const end = trip.plan?.end; const points = [bus, ...stops, ...(end ? [{ lat: end[0], lng: end[1] }] : [])]; const [said, known] = await Promise.all([points.length > 1 ? roadWay(points) : null, knownOf(db, sid, trip.routeId, trip.kind)]); const way = said && real(known, points, said, trip.leg ? { lat: trip.leg.from[0], lng: trip.leg.from[1] } : undefined);
  if (way) return db.transaction(async (tx) => { // the bus may have reached a stop, or the driver changed the order, while the service was asked: then the next minute draws it
    const [now] = await tx.select({ plan: s.busTrips.plan }).from(s.busTrips).where(eq(s.busTrips.id, trip.id)).for("update"); if (!now?.plan || left(now).map((p) => p.id).join() !== stops.map((p) => p.id).join()) return false;
    const { jams: _, ...plan } = now.plan; await tx.update(s.busTrips).set({ roads: roadsOf(bus, stops, way), plan: { ...plan, line: way.line, road: true, ...(way.jams && { jams: way.jams }) } }).where(eq(s.busTrips.id, trip.id)); return true;
  });
  const spots = (await ridersOf(db, sid, day, [trip.routeId])).flatMap((r) => (r.lat !== null && r.lng !== null ? [{ id: r.id, lat: r.lat, lng: r.lng, d: metres(bus, { lat: r.lat, lng: r.lng }) }] : [])).sort((x, y) => x.d - y.d);
  const got = await roadTimes(bus, spots); if (!got) { await db.update(s.busTrips).set({ roads: {} }).where(eq(s.busTrips.id, trip.id)); return false; } // no answer: the straight-line guess, not an old answer
  const roads = Object.fromEntries(spots.flatMap((p, i) => (got[i] ? [[p.id, { ...got[i]!, d: Math.round(p.d) }]] : [])));
  await db.update(s.busTrips).set({ roads }).where(eq(s.busTrips.id, trip.id)); return true;
}

/** "The bus is about 4 minutes from Chanda's pick-up point", in the app and on the phone; by SMS too when the school switched it on. */
async function tellNear(db: DB, sid: string, trip: Trip, kids: { studentId: string; name: string; minutes: number; placeId: string }[]) {
  const [x] = await db.select().from(s.schools).where(eq(s.schools.id, sid)); if (!x) return; const t = translator(x.lang);
  const fam = await db.select({ id: s.students.id, userId: s.parents.userId, phone: s.parents.phone }).from(s.students).innerJoin(s.parents, eq(s.parents.id, s.students.parentId)).where(and(eq(s.students.schoolId, sid), inArray(s.students.id, kids.map((k) => k.studentId))));
  const text = (k: (typeof kids)[number]) => t(trip.kind === "dropoff" ? "The bus with {child} is about {min} minutes from home." : "The bus is about {min} minutes from {child}'s pick-up point.").replace("{child}", k.name).replace("{min}", String(k.minutes));
  const to = kids.flatMap((k) => { const f = fam.find((y) => y.id === k.studentId); return f ? [{ ...f, k, title: text(k) }] : []; });
  await notify(db, { schoolId: sid, kind: "bus", from: x.name }, to.map((y) => ({ userId: y.userId, title: y.title, href: "/app/bus" })));
  if (smsAuto(x.sms).bus) await sendBusSms(db, x, to.map((y) => ({ to: y.phone, kind: "bus", ref: `bus:${trip.id}:${y.k.placeId}`, body: `${x.name}: ${y.title}` })));
}
