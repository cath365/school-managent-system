"use server";
import { revalidatePath } from "next/cache";
import { and, eq, isNull, ne } from "drizzle-orm";
import { s } from "@/db";
import { UserError, action, audit, requireSchool, str } from "@/lib/core";
import { guard } from "@/lib/nav";
import { isUuid } from "@/lib/format";
import { DRIVE_ROLES, busKind, isPoint, onRoad } from "@/lib/bus";
import { cleanTracker, newAppCode, trackerOk } from "@/lib/tracker";
import { planTrip, startedSoon } from "@/lib/bus-plan";

const done = () => { revalidatePath("/app/bus"); revalidatePath("/app/bus/drive"); };

/** The driver starts sharing where the bus is, from where they chose to start (kept on the route for next time). One bus on the road per
    route at a time. The way is worked out now, so the driver sees the order of the pick-up points; then every family and the school are told. */
export const startTrip = action(async (f) => {
  const ctx = await requireSchool(guard("bus/drive")); if (ctx.supportBy) throw new UserError("A trip can't be started during a support visit.");
  const routeId = str(f, "route", 40); const [route] = isUuid(routeId) ? await ctx.db.select().from(s.routes).where(and(eq(s.routes.id, routeId), eq(s.routes.schoolId, ctx.sid))) : [];
  if (!route) throw new UserError("Choose the route.");
  const open = await ctx.db.select().from(s.busTrips).where(and(eq(s.busTrips.schoolId, ctx.sid), eq(s.busTrips.routeId, route.id), isNull(s.busTrips.endedAt)));
  const other = open.find((x) => onRoad(x) && x.driverUserId !== ctx.user.id); if (other) throw new UserError(`${ctx.t("This route already has a bus on the road, shared by")} ${other.driverName}.`);
  await ctx.db.update(s.busTrips).set({ endedAt: new Date() }).where(and(eq(s.busTrips.schoolId, ctx.sid), isNull(s.busTrips.endedAt), eq(s.busTrips.driverUserId, ctx.user.id))); // one trip a driver
  for (const x of open.filter((y) => !onRoad(y))) await ctx.db.update(s.busTrips).set({ endedAt: x.at ?? x.createdAt }).where(eq(s.busTrips.id, x.id)); // forgotten ones
  const [lat, lng] = [Number(str(f, "lat", 20)), Number(str(f, "lng", 20))]; const chosen = str(f, "lat", 20) && isPoint(lat, lng) ? { lat, lng } : null;
  const start = chosen ?? (route.startLat !== null && route.startLng !== null ? { lat: route.startLat, lng: route.startLng } : null);
  if (chosen) await ctx.db.update(s.routes).set({ startLat: chosen.lat, startLng: chosen.lng }).where(eq(s.routes.id, route.id));
  const [trip] = await ctx.db.insert(s.busTrips).values({ schoolId: ctx.sid, routeId: route.id, vehicleId: route.vehicleId, driverUserId: ctx.user.id, driverName: ctx.user.name, kind: busKind(str(f, "kind", 10)), ...(start && { lat: start.lat, lng: start.lng }) }).returning();
  await planTrip(ctx.db, ctx.sid, ctx.today, trip.id, start); await startedSoon(ctx.db, ctx.sid, ctx.today, trip.id, start, true);
  await audit(ctx, "Started a bus trip", route.name); done(); return { ok: "The trip has started. The families on the route are told." };
});

/** The trip is over: parents stop seeing the bus. The driver ends their own; the school can end any, for one left on. */
export const endTrip = action(async (f) => {
  const ctx = await requireSchool({ roles: DRIVE_ROLES, module: "transport" }); const id = str(f, "trip", 40);
  const [trip] = isUuid(id) ? await ctx.db.select().from(s.busTrips).where(and(eq(s.busTrips.id, id), eq(s.busTrips.schoolId, ctx.sid), isNull(s.busTrips.endedAt))) : [];
  if (!trip) return { ok: "The trip has ended." };
  if (trip.driverUserId !== ctx.user.id && ctx.role === "driver") throw new UserError("Only the driver who started it, or the school, can end this trip.");
  await ctx.db.update(s.busTrips).set({ endedAt: new Date() }).where(eq(s.busTrips.id, trip.id)); await audit(ctx, "Ended a bus trip"); done(); return { ok: "The trip has ended." };
});

/** A child's pick-up point on the map. The school and the driver set any; a parent sets their own child's. Empty clears it. */
export const saveSpot = action(async (f) => {
  const ctx = await requireSchool({ roles: [...DRIVE_ROLES, "parent"], module: "transport" }); if (ctx.supportBy) throw new UserError("Pick-up points can't be changed during a support visit.");
  const id = str(f, "place", 40); const T = s.transportAllocations;
  const [place] = isUuid(id) ? await ctx.db.select().from(T).where(and(eq(T.id, id), eq(T.schoolId, ctx.sid))) : [];
  if (!place || (ctx.role === "parent" && !ctx.children.some((c) => c.id === place.studentId))) throw new UserError("This transport place no longer exists.");
  const raw = [str(f, "lat", 20), str(f, "lng", 20)]; const clear = !raw[0] && !raw[1]; const [lat, lng] = raw.map(Number);
  if (!clear && !isPoint(lat, lng)) throw new UserError("Choose the place on the map.");
  await ctx.db.update(T).set(clear ? { lat: null, lng: null } : { lat, lng }).where(eq(T.id, place.id));
  await audit(ctx, clear ? "Removed a pick-up point" : "Set a pick-up point"); done(); revalidatePath("/app/bus/spots");
  return { ok: clear ? "The pick-up point was removed." : "The pick-up point is saved." };
});

/** A bus's GPS tracker: a box's IMEI typed in, a new code for the Traccar Client app, or none. One tracker, one bus, across every school. */
export const saveTracker = action(async (f) => {
  const ctx = await requireSchool(guard("bus/trackers")); if (ctx.supportBy) throw new UserError("Trackers can't be changed during a support visit.");
  const id = str(f, "vehicle", 40); const [v] = isUuid(id) ? await ctx.db.select().from(s.vehicles).where(and(eq(s.vehicles.id, id), eq(s.vehicles.schoolId, ctx.sid))) : [];
  if (!v) throw new UserError("This vehicle no longer exists.");
  const how = str(f, "do", 10); const tracker = how === "remove" ? null : how === "code" ? newAppCode() : cleanTracker(str(f, "tracker", 80));
  if (tracker !== null && !trackerOk(tracker)) throw new UserError("Type the tracker's IMEI or ID: letters and numbers, 4 to 64 of them.");
  if (tracker && (await ctx.db.select({ id: s.vehicles.id }).from(s.vehicles).where(and(eq(s.vehicles.tracker, tracker), ne(s.vehicles.id, v.id)))).length) throw new UserError("Another bus already has this tracker.");
  await ctx.db.update(s.vehicles).set({ tracker, ...(tracker !== v.tracker && { seenLat: null, seenLng: null, seenSpeed: null, seenAccuracy: null, seenAt: null }) }).where(eq(s.vehicles.id, v.id));
  await audit(ctx, tracker ? "Set a bus's GPS tracker" : "Removed a bus's GPS tracker", v.plate); revalidatePath("/app/bus/trackers");
  return { ok: tracker ? (how === "code" ? "A new code is made. Type it in the Traccar Client app as the device identifier." : "The tracker is saved.") : "The tracker was removed." };
});
