import "server-only";
import { after } from "next/server";
import { and, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import type { Ctx } from "./core";
import { notify } from "./alerts";
import { sendSms, smsAuto } from "./sms";
import { translator } from "./i18n";
import { OFF_ROAD_MS, STALE_MS, WATCH_ALL_ROLES, addToTrail, isPoint, metres, minutesAway, nearNow, type Point } from "./bus";
import { ROADS_EVERY_MS, ROADS_FRESH_MS, roadTimes, routing } from "./routing";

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
  const mine = all ? [] : ctx.children.length ? await ctx.db.select({ id: T.id, routeId: T.routeId, studentId: T.studentId, lat: T.lat, lng: T.lng }).from(T).where(and(eq(T.schoolId, ctx.sid), inArray(T.studentId, ctx.children.map((c) => c.id)), today(T, ctx.today))) : [];
  const trips = await openTrips(ctx.db, ctx.sid, all ? undefined : [...new Set(mine.map((m) => m.routeId))]); const now = Date.now();
  const name = new Map(ctx.children.map((c) => [c.id, c.firstName]));
  const riders = all && trips.length ? new Map((await ridersOf(ctx.db, ctx.sid, ctx.today, [...new Set(trips.map((x) => x.trip.routeId))])).map((r) => [r.id, r.name])) : new Map<string, string>();
  const way = (trip: Trip) => (trip.plan ? { line: trip.plan.line, road: trip.plan.road, start: trip.plan.start, stops: all ? trip.plan.stops.map((p, i) => ({ id: p.id, n: i + 1, at: p.at, name: riders.get(p.id) ?? "" })) : [] } : null); // a family sees the way, not the other children
  return {
    now,
    trips: trips.map(({ trip, route, plate }) => ({ id: trip.id, routeId: trip.routeId, route, plate, kind: trip.kind, source: trip.source, plan: way(trip), driver: trip.driverName, lat: trip.lat, lng: trip.lng, speed: trip.speed, at: trip.at?.getTime() ?? null, stale: !trip.at || now - trip.at.getTime() > STALE_MS, trail: trip.trail })),
    spots: mine.map((m) => {
      const trip = trips.find((x) => x.trip.routeId === m.routeId)?.trip; const here = m.lat !== null && m.lng !== null; const bus = trip && trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null;
      const away = here && bus ? metres(bus, { lat: m.lat!, lng: m.lng! }) : null; const road = trip && bus && here ? byRoad(trip, m.id, now, away) : null;
      const order = trip?.plan?.stops.findIndex((p) => p.id === m.id) ?? -1;
      return { id: m.id, child: name.get(m.studentId) ?? "", routeId: m.routeId, lat: m.lat, lng: m.lng, road: !!road, stop: order >= 0 ? { n: order + 1, of: trip!.plan!.stops.length } : null, metres: road ? road.m : away === null ? null : Math.round(away), minutes: road ? road.min : away === null ? null : minutesAway(away, trip?.speed) };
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
export async function recordPosition(ctx: Ctx, tripId: string, p: Fix) {
  if (!isPoint(p.lat, p.lng)) return { ok: false as const, why: "bad point" };
  const r = await ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [trip] = await db.select().from(s.busTrips).where(and(eq(s.busTrips.id, tripId), eq(s.busTrips.schoolId, ctx.sid))).for("update");
    if (!trip || trip.driverUserId !== ctx.user.id) return { ok: false as const, why: "not yours" };
    if (trip.endedAt) return { ok: false as const, ended: true };
    return { ok: true as const, told: await moveBus(db, ctx.sid, ctx.today, trip, p) };
  });
  if (r.ok) await roadsSoon(ctx.db, ctx.sid, tripId, ctx.today);
  return r;
}

/** Moves a trip the caller holds locked, from the phone or the tracker, and tells who it came near. How many families were told. */
export async function moveBus(db: DB, sid: string, day: string, trip: Trip, p: Fix, more: Partial<Trip> = {}) {
  const riders = await ridersOf(db, sid, day, [trip.routeId]);
  const near = nearNow(p, riders, trip.told);
  await db.update(s.busTrips).set({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, speed: p.speed, at: new Date(), trail: addToTrail(trip.trail, p), ...more, ...(near.length && { told: [...trip.told, ...near.map((n) => n.id)] }) }).where(eq(s.busTrips.id, trip.id));
  if (near.length) await tellNear(db, sid, trip, near.map((n) => ({ studentId: n.studentId, name: n.name, minutes: byRoad(trip, n.id, Date.now(), n.metres)?.min ?? minutesAway(n.metres, p.speed), placeId: n.id })));
  return near.length;
}

/** Asks the routing service again, at most once a minute a trip, after the answer to the phone or tracker. Nothing without a service. */
export async function roadsSoon(db: DB, sid: string, tripId: string, day: string) {
  if (!routing()) return; const run = () => refreshRoads(db, sid, tripId, day).catch((e) => console.error("road times", e));
  try { after(run); } catch { await run(); } // outside a request (tests): now
}

/** By road from where the bus is to each child's pick-up point on its route, nearest first. Claimed first, so two positions don't both ask. */
export async function refreshRoads(db: DB, sid: string, tripId: string, day: string) {
  const [trip] = await db.update(s.busTrips).set({ roadsAt: new Date() }).where(and(eq(s.busTrips.id, tripId), eq(s.busTrips.schoolId, sid), isNull(s.busTrips.endedAt),
    or(isNull(s.busTrips.roadsAt), lt(s.busTrips.roadsAt, new Date(Date.now() - ROADS_EVERY_MS))))).returning();
  if (!trip || trip.lat === null || trip.lng === null) return false; const bus = { lat: trip.lat, lng: trip.lng };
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
  if (smsAuto(x.sms).bus) await sendSms(db, x, to.map((y) => ({ to: y.phone, kind: "bus", ref: `bus:${trip.id}:${y.k.placeId}`, body: `${x.name}: ${y.title}` })), "Transport", true);
}
