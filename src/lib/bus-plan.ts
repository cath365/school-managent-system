import "server-only";
import { after } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import type { TripPlan } from "@/db/schema";
import { notify, notifyRoles } from "./alerts";
import { sendBusSms, smsAuto } from "./sms";
import { translator } from "./i18n";
import { BUS_KINDS, WATCH_ALL_ROLES, bestOrder, metres, straightLegs, ROAD, type BusKind, type Point } from "./bus";
import { ridersOf, roadsOf } from "./bus-live";
import { realLegs, type Known } from "./bus-learn";
import { drivenOrders, knownOf, knownWays, learnedOf, real } from "./bus-learned";
import { stopName } from "./places";
import { roadOrder, roadWay, waysTo, type Way } from "./routing";

/* The way a trip will go, and "the bus has left". The driver chooses where the trip starts on Drive the bus (kept on the route for next
   time); a tracker's trip starts where the bus drove off. The pick-up points follow in the fastest order, and in
   the morning the school. With a routing service the line follows the roads, past the traffic where it knows it; without, straight lines and a guess. */

/** Seconds for the whole way. */
const total = (x: Way) => x.legs.reduce((n, s) => n + s, 0);
/** The stops in the fastest order. Straight lines give one order; the routing service, which knows the roads and the traffic, may give others: each is
    driven on the map and the fastest wins, with the times the bus really needs (`known`) and the orders it drove before (`before`) in the race. Children at
    the same gate are one stop for this. */
export async function fastest<T extends Point>(start: Point | null, spots: T[], end: Point | null, known: Known[] = [], before: T[][] = []): Promise<{ order: T[]; way: Way | null }> {
  const at = new Map<string, T[]>(); for (const p of spots) { const k = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`; at.set(k, [...(at.get(k) ?? []), p]); }
  const places = [...at.values()].map((l) => ({ lat: l[0].lat, lng: l[0].lng, l })); const flat = (o: typeof places) => o.flatMap((p) => p.l);
  const orders = [bestOrder(start, places, end)];
  if (start) { const got = await roadOrder([start, ...orders[0], ...(end ? [end] : [])], !!end); if (got) { const o = got.filter((i) => i > 0 && i <= places.length).map((i) => orders[0][i - 1]); orders.push(o); if (!end) orders.push([...o].reverse()); } } // a round trip can be driven either way
  const seen = new Set<string>(); const tries = [...orders.map(flat), ...(start ? before : [])].filter((o) => { const k = o.map((p) => spots.indexOf(p)).join(); return seen.has(k) ? false : !!seen.add(k); });
  const ways = await Promise.all(tries.map(async (o) => { const pts: Point[] = [...(start ? [start] : []), ...o, ...(end ? [end] : [])]; const w = pts.length >= 2 ? await roadWay(pts) : null; return w && real(known, pts, w); }));
  let k = 0; ways.forEach((w, i) => { if (w && (!ways[k] || total(w) < total(ways[k]!))) k = i; });
  return { order: tries[k], way: ways[k] };
}

/** What a trip would be, before it starts: the ways to the first stop, the order of the children, and how long it all takes. Nothing is saved. */
export async function previewTrip(db: DB, sid: string, day: string, routeId: string, kind: BusKind, start: Point, lang: string) {
  const [riders, [school]] = await Promise.all([ridersOf(db, sid, day, [routeId]), db.select({ lat: s.schools.lat, lng: s.schools.lng }).from(s.schools).where(eq(s.schools.id, sid))]);
  const spots = riders.flatMap((r) => (r.lat !== null && r.lng !== null ? [{ id: r.id, lat: r.lat, lng: r.lng, name: `${r.name} ${r.last}`, place: stopName(r, translator(lang)) }] : [])); if (!spots.length) return null;
  const end = kind === "pickup" && school && school.lat !== null && school.lng !== null ? { lat: school.lat, lng: school.lng } : null;
  const [known, before, learned] = await Promise.all([knownOf(db, sid, routeId, kind), drivenOrders(db, sid, routeId, kind, spots), learnedOf(db, sid, routeId, kind)]);
  const { order, way } = await fastest(start, spots, end, known, before); const points: Point[] = [start, ...order, ...(end ? [end] : [])]; const legs = way?.legs ?? realLegs(known, points, straightLegs(points), false); const first = order[0];
  return { ways: await knownWays(db, sid, routeId, kind, start, first, await waysTo(start, first, lang), lang), learned, first, order: order.map((p) => (p.place ? `${p.name} (${p.place})` : p.name)), line: way?.line ?? points.map((p) => [p.lat, p.lng] as [number, number]), road: !!way, seconds: legs.reduce((n, x) => n + x, 0),
    metres: way?.dists ? way.dists.reduce((n, x) => n + x, 0) : Math.round(points.slice(1).reduce((n, p, i) => n + metres(points[i], p) * ROAD, 0)) };
}

/** Works out the way and keeps it on the trip. With `again`, for a trip on the road: from where the bus is now, through the stops that are left; `first`: this child's before the others. */
export async function planTrip(db: DB, sid: string, day: string, tripId: string, from: Point | null, again = false, first = ""): Promise<TripPlan | null> {
  const [[trip], [school]] = await Promise.all([db.select().from(s.busTrips).where(and(eq(s.busTrips.id, tripId), eq(s.busTrips.schoolId, sid))), db.select({ lat: s.schools.lat, lng: s.schools.lng }).from(s.schools).where(eq(s.schools.id, sid))]); if (!trip) return null;
  const home = school && school.lat !== null && school.lng !== null ? { lat: school.lat, lng: school.lng } : null; const drop = trip.kind === "dropoff";
  const start = from ?? (drop ? home : null); const end = drop ? null : home; const old = again ? trip.plan : null; const done = old?.done ?? [];
  const spots = (await ridersOf(db, sid, day, [trip.routeId])).flatMap((r) => (r.lat !== null && r.lng !== null && !done.includes(r.id) ? [{ id: r.id, lat: r.lat, lng: r.lng }] : []));
  const [known, before] = await Promise.all([knownOf(db, sid, trip.routeId, trip.kind), again ? [] : drivenOrders(db, sid, trip.routeId, trip.kind, spots)]);
  const lead = spots.find((p) => p.id === first);
  const led = async (p: (typeof spots)[number]) => { const rest = spots.filter((x) => x !== p); const o = [p, ...(rest.length ? (await fastest(p, rest, end, known)).order : [])]; const pts: Point[] = [...(start ? [start] : []), ...o, ...(end ? [end] : [])]; const w = pts.length > 1 ? await roadWay(pts) : null; return { order: o, way: w && real(known, pts, w) }; };
  const { order, way } = lead ? await led(lead) : await fastest(start, spots, end, known, before); const points: Point[] = [...(start ? [start] : []), ...order, ...(end ? [end] : [])]; const straight = straightLegs(points), legs = way?.legs ?? realLegs(known, points, straight, false);
  const said = way?.base ?? straight; const rawAt = (i: number) => (start ? (again && !i ? undefined : said[i]) : said[i - 1]); // from the middle of a road isn't a whole part
  let t = 0; const stops = order.map((p, i) => { t += (start ? legs[i] : i ? legs[i - 1] : 0) ?? 0; const raw = rawAt(i); return { id: p.id, at: [p.lat, p.lng] as [number, number], s: t, ...(raw !== undefined && { raw }) }; }); const endRaw = end ? rawAt(order.length) : undefined;
  const begun = again ? old?.start ?? null : start ? [start.lat, start.lng] as [number, number] : null;
  const make = (now: string[], was: TripPlan["stops"]): TripPlan => ({ start: begun, stops: [...was, ...stops], line: way?.line ?? points.map((p) => [p.lat, p.lng] as [number, number]), road: !!way, ...(end && { end: [end.lat, end.lng] as [number, number] }), ...(endRaw !== undefined && { endRaw }), ...(now.length && { done: now }), ...(way?.jams && { jams: way.jams }) });
  const roads = start && way ? roadsOf(start, order, way) : null;
  return db.transaction(async (tx) => { // a stop may have been ticked off while the service was asked
    const [now] = await tx.select({ plan: s.busTrips.plan }).from(s.busTrips).where(eq(s.busTrips.id, trip.id)).for("update"); const ticked = again ? now?.plan?.done ?? [] : [];
    const plan = make(ticked, (old?.stops ?? []).filter((p) => done.includes(p.id)));
    await tx.update(s.busTrips).set({ plan, ...(roads && { roads, roadsAt: new Date() }) }).where(eq(s.busTrips.id, trip.id)); return plan;
  });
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
  if (smsAuto(x.sms).busStart && to.length) await sendBusSms(db, x, to.map((y) => ({ to: y.phone, kind: "bus", ref: `busstart:${trip.id}:${y.r.id}`, body: `${x.name}: ${y.title}` })));
  return to.length;
}

/** For a trip just started: the way, then the messages, after the answer (now, outside a request). */
export async function startedSoon(db: DB, sid: string, day: string, tripId: string, start: Point | null, planned = false) {
  const run = async () => { try { if (!planned) await planTrip(db, sid, day, tripId, start); await tellStart(db, sid, day, tripId); } catch (e) { console.error("bus started", e); } };
  try { after(run); } catch { await run(); }
}
