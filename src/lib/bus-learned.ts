import "server-only";
import { and, between, desc, eq, inArray, isNotNull, lt } from "drizzle-orm";
import { s, type DB } from "@/db";
import type { TripPlan } from "@/db/schema";
import { metres, type Point } from "./bus";
import { ENOUGH_ROAD, KEEP, SAME, nextLeg, realLegs, sameRoad, slowPlaces, usedRoads, usualFactor, type DrivenLeg, type Known } from "./bus-learn";
import { viaWay, type Way } from "./routing";

/* What the bus learned, in the database: lib/bus-learn.ts has the rules. No child's or driver's name is kept with it. */

type Trip = typeof s.busTrips.$inferSelect; const L = s.busLegs;
const OLD_DAYS = 180; const BOX = 0.0011; // a little over 100 metres, in degrees
const box = (p: Point) => [between(L.toLat, p.lat - BOX, p.lat + BOX), between(L.toLng, p.lng - BOX, p.lng + BOX)];
const at = (x: [number, number]): Point => ({ lat: x[0], lng: x[1] });

/** The drives known of a route, mornings or afternoons, the newest first. */
export async function knownOf(db: DB, sid: string, routeId: string, kind: string): Promise<Known[]> {
  const rows = await db.select({ trip: L.tripId, a: L.fromLat, b: L.fromLng, c: L.toLat, d: L.toLng, seconds: L.seconds, est: L.est, road: L.road, wait: L.wait }).from(L).where(and(eq(L.schoolId, sid), eq(L.routeId, routeId), eq(L.kind, kind))).orderBy(desc(L.createdAt)).limit(600);
  return rows.map(({ a, b, c, d, ...x }) => ({ ...x, from: { lat: a, lng: b }, to: { lat: c, lng: d } }));
}

/** A position came in: what to keep on the trip, after saving the part of the way that just ended. `here`: the stops reached with it. */
export async function learn(db: DB, trip: Trip, p: Point & { accuracy: number | null; speed: number | null }, here: string[], now: Date) {
  const plan = trip.plan; if (!plan) return null; const done = [...(plan.done ?? []), ...here];
  const stop = plan.stops.find((x) => here.includes(x.id)); const school = !stop && plan.end && !done.includes("school") && plan.stops.every((x) => done.includes(x.id)) && (p.speed ?? 0) <= 5 && metres(at(plan.end), p) <= SAME ? plan.end : null;
  const { leg, driven } = nextLeg(trip.leg, p, Math.round(now.getTime() / 1000), stop?.at ?? school, done.length ? null : plan.start);
  if (driven) await keep(db, trip, plan, driven);
  return school || (trip.kind === "dropoff" && plan.stops.every((x) => done.includes(x.id))) ? null : leg; // after the last child nothing more is followed: the driver's way home is private
}
/** What the service said for this part, when it was the next one on the plan. */
function saidFor(plan: TripPlan, x: DrivenLeg): number | null {
  const all = [...plan.stops.map((p) => ({ at: p.at, raw: p.raw })), ...(plan.end ? [{ at: plan.end, raw: plan.endRaw }] : [])];
  const i = all.findIndex((q, k) => { const b = k ? all[k - 1].at : plan.start; return !!b && metres(at(q.at), at(x.to)) <= 1 && metres(at(b), at(x.from)) <= SAME; }); return i < 0 ? null : all[i].raw ?? null;
}
async function keep(db: DB, trip: Trip, plan: TripPlan, x: DrivenLeg) {
  await db.insert(L).values({ schoolId: trip.schoolId, routeId: trip.routeId, tripId: trip.id, kind: trip.kind, fromLat: x.from[0], fromLng: x.from[1], toLat: x.to[0], toLng: x.to[1], seconds: x.seconds, est: saidFor(plan, x), road: plan.road, wait: x.wait, metres: x.metres, line: x.line });
  const mine = and(eq(L.schoolId, trip.schoolId), eq(L.routeId, trip.routeId), eq(L.kind, trip.kind)); const [from, to] = [at(x.from), at(x.to)];
  const same = await db.select({ id: L.id }).from(L).where(and(mine, ...box(to), between(L.fromLat, from.lat - BOX, from.lat + BOX), between(L.fromLng, from.lng - BOX, from.lng + BOX))).orderBy(desc(L.createdAt)).offset(KEEP).limit(200);
  if (same.length) await db.delete(L).where(inArray(L.id, same.map((r) => r.id)));
  await db.delete(L).where(and(mine, lt(L.createdAt, new Date(Date.now() - OLD_DAYS * 86400_000))));
}

/** A way with the times this bus really needs. `base` keeps what the service said. */
export const real = (known: Known[], points: Point[], way: Way, from?: Point): Way => ({ ...way, legs: realLegs(known, points, way.legs, true, from), base: way.legs });

/** The orders in which these same stops were driven on the last trips, the most usual first: two at most, to be compared with the others. */
export async function drivenOrders<T extends { id: string }>(db: DB, sid: string, routeId: string, kind: string, spots: T[]): Promise<T[][]> {
  if (spots.length < 2) return []; const by = new Map(spots.map((p) => [p.id, p]));
  const trips = await db.select({ plan: s.busTrips.plan }).from(s.busTrips).where(and(eq(s.busTrips.schoolId, sid), eq(s.busTrips.routeId, routeId), eq(s.busTrips.kind, kind), isNotNull(s.busTrips.endedAt))).orderBy(desc(s.busTrips.createdAt)).limit(10);
  const seen = new Map<string, { o: T[]; n: number }>();
  for (const { plan } of trips) { const o = [...new Set(plan?.done ?? [])].flatMap((id) => by.get(id) ?? []); if (o.length !== spots.length) continue; const k = o.map((p) => p.id).join(); const x = seen.get(k); if (x) x.n++; else seen.set(k, { o, n: 1 }); }
  return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, 2).map((x) => x.o);
}

/** The ways to the next stop with what the bus knows: real times, and the road its drivers use when the service didn't suggest it. The fastest first, three at most. */
export async function knownWays(db: DB, sid: string, routeId: string, kind: string, from: Point & { dir?: number | null }, to: Point, ways: Way[], lang: string): Promise<Way[]> {
  if (!ways.length) return ways;
  const [known, rows] = await Promise.all([knownOf(db, sid, routeId, kind), db.select({ trip: L.tripId, line: L.line }).from(L).where(and(eq(L.schoolId, sid), eq(L.routeId, routeId), eq(L.kind, kind), ...box(to))).orderBy(desc(L.createdAt)).limit(40)]);
  if (!known.length) return ways; const used = usedRoads(rows, from), k = usualFactor(known, true); // the route's own factor: a shortcut the drivers take must not make the other road look fast
  const met = new Set<number>(); const late = (w: Way) => Math.max(0, w.late ?? 0);
  const out: Way[] = ways.map((w) => { const i = used.findIndex((u) => sameRoad(u.line, w.line)); if (i < 0) return { ...w, legs: [Math.round(w.legs[0] * k)] }; met.add(i); return { ...w, legs: [used[i].seconds + late(w)], known: used[i].n, usual: used[i].seconds }; });
  const best = Math.min(...out.map((w) => w.legs[0])); const other = used.find((u, i) => !met.has(i) && u.n >= ENOUGH_ROAD && u.seconds < best);
  if (other) { const w = await viaWay(from, to, other.line, lang); const same = w && sameRoad(w.line, other.line); // turns to say only when the service really follows this road
    out.push(same ? { ...w, legs: [other.seconds + late(w)], known: other.n, usual: other.seconds, own: true } : { line: other.line, legs: [other.seconds], dists: [Math.round(other.line.slice(1).reduce((n, q, i) => n + metres(at(other.line[i]), at(q)), 0))], known: other.n, usual: other.seconds, own: true }); }
  return out.sort((a, b) => a.legs[0] - b.legs[0]).slice(0, 3);
}

/** What the driver is told before and on the way: how many trips were learned from, and the places that are often slow at this time. */
export async function learnedOf(db: DB, sid: string, routeId: string, kind: string) {
  const rows = await db.select({ trip: L.tripId, line: L.line }).from(L).where(and(eq(L.schoolId, sid), eq(L.routeId, routeId), eq(L.kind, kind))).orderBy(desc(L.createdAt)).limit(150);
  return { trips: new Set(rows.map((r) => r.trip)).size, slow: slowPlaces(rows) };
}
