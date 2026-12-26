import "server-only";
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import type { Ctx } from "./core";
import { notify } from "./alerts";
import { sendSms, smsAuto } from "./sms";
import { translator } from "./i18n";
import { OFF_ROAD_MS, STALE_MS, WATCH_ALL_ROLES, addToTrail, isPoint, metres, minutesAway, nearNow, type Point } from "./bus";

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
  return {
    now,
    trips: trips.map(({ trip, route, plate }) => ({ id: trip.id, routeId: trip.routeId, route, plate, kind: trip.kind, driver: trip.driverName, lat: trip.lat, lng: trip.lng, speed: trip.speed, at: trip.at?.getTime() ?? null, stale: !trip.at || now - trip.at.getTime() > STALE_MS, trail: trip.trail })),
    spots: mine.map((m) => {
      const trip = trips.find((x) => x.trip.routeId === m.routeId)?.trip; const here = m.lat !== null && m.lng !== null; const bus = trip && trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null;
      const away = here && bus ? metres(bus, { lat: m.lat!, lng: m.lng! }) : null;
      return { id: m.id, child: name.get(m.studentId) ?? "", routeId: m.routeId, lat: m.lat, lng: m.lng, metres: away === null ? null : Math.round(away), minutes: away === null ? null : minutesAway(away, trip?.speed) };
    }),
  };
}

/** A position from the driver's phone. Moves the bus, and tells the families whose pick-up point it just came near. */
export async function recordPosition(ctx: Ctx, tripId: string, p: Point & { accuracy: number | null; speed: number | null }) {
  if (!isPoint(p.lat, p.lng)) return { ok: false as const, why: "bad point" };
  return ctx.db.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const [trip] = await db.select().from(s.busTrips).where(and(eq(s.busTrips.id, tripId), eq(s.busTrips.schoolId, ctx.sid))).for("update");
    if (!trip || trip.driverUserId !== ctx.user.id) return { ok: false as const, why: "not yours" };
    if (trip.endedAt) return { ok: false as const, ended: true };
    const riders = await ridersOf(db, ctx.sid, ctx.today, [trip.routeId]);
    const near = nearNow(p, riders, trip.told);
    await db.update(s.busTrips).set({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, speed: p.speed, at: new Date(), trail: addToTrail(trip.trail, p), ...(near.length && { told: [...trip.told, ...near.map((n) => n.id)] }) }).where(eq(s.busTrips.id, trip.id));
    if (near.length) await tellNear(db, ctx.sid, trip, near.map((n) => ({ studentId: n.studentId, name: n.name, minutes: minutesAway(n.metres, p.speed), placeId: n.id })));
    return { ok: true as const, told: near.length };
  });
}

/** "The bus is about 4 minutes from Chanda's pick-up point", in the app and on the phone; by SMS too when the school switched it on. */
async function tellNear(db: DB, sid: string, trip: typeof s.busTrips.$inferSelect, kids: { studentId: string; name: string; minutes: number; placeId: string }[]) {
  const [x] = await db.select().from(s.schools).where(eq(s.schools.id, sid)); if (!x) return; const t = translator(x.lang);
  const fam = await db.select({ id: s.students.id, userId: s.parents.userId, phone: s.parents.phone }).from(s.students).innerJoin(s.parents, eq(s.parents.id, s.students.parentId)).where(and(eq(s.students.schoolId, sid), inArray(s.students.id, kids.map((k) => k.studentId))));
  const text = (k: (typeof kids)[number]) => t(trip.kind === "dropoff" ? "The bus with {child} is about {min} minutes from home." : "The bus is about {min} minutes from {child}'s pick-up point.").replace("{child}", k.name).replace("{min}", String(k.minutes));
  const to = kids.flatMap((k) => { const f = fam.find((y) => y.id === k.studentId); return f ? [{ ...f, k, title: text(k) }] : []; });
  await notify(db, { schoolId: sid, kind: "bus", from: x.name }, to.map((y) => ({ userId: y.userId, title: y.title, href: "/app/bus" })));
  if (smsAuto(x.sms).bus) await sendSms(db, x, to.map((y) => ({ to: y.phone, kind: "bus", ref: `bus:${trip.id}:${y.k.placeId}`, body: `${x.name}: ${y.title}` })), "Transport", true);
}
