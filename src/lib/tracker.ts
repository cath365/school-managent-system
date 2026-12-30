import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull, isNotNull, sql } from "drizzle-orm";
import { s, type DB } from "@/db";
import { modulesFor, rentState } from "./access";
import { OFF_ROAD_MS, isPoint, kindAt, metres } from "./bus";
import { moveBus, roadsSoon } from "./bus-live";
import { startedSoon } from "./bus-plan";
import { safeTz, today } from "./format";

/* GPS trackers: where the bus is without the driver's phone page. Two kinds send here (src/app/tracker/route.ts):
   - the free Traccar Client app on a phone in the bus, which keeps sending with the screen locked. Its device identifier is a long code the
     school makes on GPS trackers, which nobody can guess, so it sends straight to this site;
   - a tracker box wired into the bus. Boxes speak their own protocols over TCP, which this site can't take, so they send to a Traccar
     server (the tracker relay, docs/gps-tracker.md), which passes each position on with TRACKER_KEY. A box is known by its IMEI.
   A bus with a tracker starts a trip by itself when it moves on a school day, and ends it when it has stood still for a while. */

export type TrackerFix = { id: string; lat: number; lng: number; speed: number | null; accuracy: number | null; at: Date };

export const START_SPEED = 3; // metres a second (about 11 km/h): the bus is driving
export const START_MOVE = 200; // metres from where it was parked
export const STILL_M = 150; // closer than this to where it stopped counts as standing still
export const STILL_MS = 20 * 60_000; // standing still this long ends a trip the tracker started
export const REST_MS = 30 * 60_000; // no new trip this soon after the last one ended (parking at school after the trip)
export const OLD_MS = 10 * 60_000; // a position older than this (sent late, after a time with no network) doesn't move the bus
export const HOURS = [5, 19] as const; // school days, from 05:00 to 19:00 at the school, trips start by themselves
const KNOT = 0.514444;

/** A code for the Traccar Client app: long and random, so it can send without the relay. */
export const newAppCode = () => `bus-${randomBytes(15).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
/** A code made here, not a box's IMEI: only these may send without the relay key. */
export const isAppCode = (x: string | null | undefined) => !!x && x.length >= 16 && /[a-z]/i.test(x);
/** What the school types: letters, digits and - _ . only. */
export const cleanTracker = (x: string) => x.trim().replace(/\s+/g, "");
export const trackerOk = (x: string) => /^[A-Za-z0-9._-]{4,64}$/.test(x);

const num = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN; return Number.isFinite(n) ? n : null; };
/** Unix seconds or milliseconds, an ISO time, or Traccar's "2026-12-28 07:15:00" (UTC). */
export function readTime(v: unknown): Date | null {
  const n = num(v); if (n !== null) return new Date(n < 1e11 ? n * 1000 : n);
  if (typeof v !== "string" || !v.trim()) return null; const t = v.trim(); const d = new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(t) ? `${t.replace(" ", "T")}Z` : t);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The positions in one request. The OsmAnd way (what Traccar Client and Traccar's forwarding send: id, lat, lon, speed in knots...,
    in the address or the form), Traccar Client's JSON, and Traccar's JSON forwarding ({ position, device }). Bad ones are left out. */
export function readFixes(params: URLSearchParams, body: string, now = new Date()): TrackerFix[] {
  const out: TrackerFix[] = [];
  const add = (id: unknown, lat: unknown, lng: unknown, speed: number | null, accuracy: unknown, at: unknown) => {
    const la = num(lat), ln = num(lng); if (typeof id !== "string" && typeof id !== "number") return; const key = cleanTracker(String(id));
    if (!trackerOk(key) || la === null || ln === null || !isPoint(la, ln)) return;
    const acc = num(accuracy); const time = readTime(at) ?? now;
    out.push({ id: key, lat: la, lng: ln, speed: speed !== null && speed >= 0 ? speed : null, accuracy: acc !== null && acc >= 0 ? acc : null, at: time.getTime() > now.getTime() + 60_000 ? now : time });
  };
  const fromParams = (p: URLSearchParams) => {
    const id = p.get("id") ?? p.get("deviceid") ?? p.get("device_id") ?? p.get("uniqueId"); let lat: unknown = p.get("lat") ?? p.get("latitude"), lng: unknown = p.get("lon") ?? p.get("lng") ?? p.get("longitude");
    const loc = p.get("location"); if ((lat === null || lng === null) && loc) [lat, lng] = loc.split(",");
    const knots = num(p.get("speed")); const hdop = num(p.get("hdop"));
    add(id, lat, lng, knots === null ? null : knots * KNOT, p.get("accuracy") ?? (hdop !== null ? hdop * 5 : null), p.get("timestamp") ?? p.get("fixTime") ?? p.get("time"));
  };
  const text = body.trim();
  if (text.startsWith("{") || text.startsWith("[")) {
    let j: unknown = null; try { j = JSON.parse(text); } catch { return out; }
    for (const x of (Array.isArray(j) ? j : [j]).slice(0, 50) as Record<string, any>[]) {
      if (!x || typeof x !== "object") continue;
      if (x.position && typeof x.position === "object") { const p = x.position; add(x.device?.uniqueId ?? p.deviceId, p.latitude, p.longitude, num(p.speed) === null ? null : num(p.speed)! * KNOT, p.accuracy, p.fixTime ?? p.deviceTime); continue; }
      if (x.location) { for (const l of (Array.isArray(x.location) ? x.location : [x.location]).slice(0, 50)) { const c = l?.coords ?? {}; add(x.device_id ?? params.get("id"), c.latitude, c.longitude, num(c.speed), c.accuracy, l?.timestamp); } continue; } // m/s here
      const p = new URLSearchParams(); for (const [k, v] of Object.entries(x)) if (typeof v === "string" || typeof v === "number") p.set(k, String(v)); for (const [k, v] of params) if (!p.has(k)) p.set(k, v); fromParams(p);
    }
    return out;
  }
  const p = new URLSearchParams(params); if (text.includes("=")) for (const [k, v] of new URLSearchParams(text)) p.set(k, v); fromParams(p);
  return out;
}

/** The school's hour and whether it is a school day (Monday to Friday), at the school. */
export function schoolClock(tz: string, at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", weekday: "short", timeZone: safeTz(tz) }).formatToParts(at);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0); const day = parts.find((p) => p.type === "weekday")?.value ?? "";
  return { hour, weekday: !["Sat", "Sun"].includes(day) };
}

export type TrackerResult = { ok: true; did: "moved" | "started" | "ended" | "parked" | "old" } | { ok: false; why: "unknown" | "relay" | "off" };

/** One position from a tracker: moves the bus's trip, starts one when the bus drives off on a school day, ends a tracker's trip that stood still. */
export async function trackerFix(db: DB, fix: TrackerFix, relay: boolean, now = new Date(), clock = schoolClock): Promise<TrackerResult> {
  const [v0] = await db.select({ id: s.vehicles.id }).from(s.vehicles).where(eq(s.vehicles.tracker, fix.id)); if (!v0) return { ok: false, why: "unknown" };
  const r = await db.transaction(async (tx): Promise<TrackerResult & { trip?: string; sid?: string; day?: string }> => {
    const db = tx as unknown as DB;
    const [v] = await db.select().from(s.vehicles).where(eq(s.vehicles.id, v0.id)).for("update"); if (!v) return { ok: false, why: "unknown" };
    if (!relay && !isAppCode(v.tracker)) return { ok: false, why: "relay" }; // a box's IMEI comes only through the relay
    const [row] = await db.select({ school: s.schools, plan: s.plans }).from(s.schools).leftJoin(s.plans, eq(s.plans.id, s.schools.planId)).where(eq(s.schools.id, v.schoolId)); if (!row) return { ok: false, why: "unknown" };
    const [platform] = await db.select({ graceDays: s.platformSettings.graceDays }).from(s.platformSettings).limit(1);
    if (!modulesFor(rentState(row.school, platform?.graceDays ?? 5, now), row.plan?.modules).includes("transport")) return { ok: false, why: "off" };
    if (v.seenAt && fix.at.getTime() <= v.seenAt.getTime()) return { ok: true, did: "old" }; // sent again, or out of order
    const before = v.seenAt && v.seenLat !== null && v.seenLng !== null ? { lat: v.seenLat, lng: v.seenLng, at: v.seenAt } : null;
    await db.update(s.vehicles).set({ seenLat: fix.lat, seenLng: fix.lng, seenSpeed: fix.speed, seenAccuracy: fix.accuracy, seenAt: fix.at }).where(eq(s.vehicles.id, v.id));
    if (now.getTime() - fix.at.getTime() > OLD_MS) return { ok: true, did: "old" };
    const sid = v.schoolId; const day = today(row.school.timezone); const p = { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, speed: fix.speed };
    const fresh = sql`coalesce(${s.busTrips.at}, ${s.busTrips.createdAt}) > ${new Date(now.getTime() - OFF_ROAD_MS)}`;
    const [trip] = await db.select().from(s.busTrips).where(and(eq(s.busTrips.schoolId, sid), eq(s.busTrips.vehicleId, v.id), isNull(s.busTrips.endedAt), fresh)).orderBy(desc(s.busTrips.createdAt)).limit(1).for("update");
    if (trip) {
      if (trip.source !== "tracker") { await moveBus(db, sid, day, trip, p, {}, fix.at); return { ok: true, did: "moved", trip: trip.id, sid, day }; } // the driver's phone trip: the tracker keeps it going
      const rest = trip.restLat !== null && trip.restLng !== null ? { lat: trip.restLat, lng: trip.restLng } : null;
      if (!rest || metres(rest, fix) > STILL_M) { await moveBus(db, sid, day, trip, p, { restLat: fix.lat, restLng: fix.lng, movedAt: now }, fix.at); return { ok: true, did: "moved", trip: trip.id, sid, day }; }
      if (now.getTime() - (trip.movedAt ?? trip.createdAt).getTime() > STILL_MS) { await db.update(s.busTrips).set({ endedAt: now }).where(eq(s.busTrips.id, trip.id)); return { ok: true, did: "ended" }; }
      await moveBus(db, sid, day, trip, p, {}, fix.at); return { ok: true, did: "moved", trip: trip.id, sid, day };
    }
    // Not on a trip: start one if the bus drives off, on a school day, in school hours, not just after the last trip.
    const moving = (fix.speed ?? 0) > START_SPEED || (!!before && now.getTime() - before.at.getTime() < OLD_MS && metres(before, fix) > START_MOVE);
    const at = clock(row.school.timezone, now); if (!moving || !at.weekday || at.hour < HOURS[0] || at.hour >= HOURS[1]) return { ok: true, did: "parked" };
    const [last] = await db.select({ endedAt: s.busTrips.endedAt }).from(s.busTrips).where(and(eq(s.busTrips.vehicleId, v.id), isNotNull(s.busTrips.endedAt))).orderBy(desc(s.busTrips.endedAt)).limit(1);
    if (last?.endedAt && now.getTime() - last.endedAt.getTime() < REST_MS) return { ok: true, did: "parked" };
    const [route] = await db.select().from(s.routes).where(and(eq(s.routes.schoolId, sid), eq(s.routes.vehicleId, v.id))).orderBy(s.routes.name).limit(1); if (!route) return { ok: true, did: "parked" };
    const busy = await db.select({ id: s.busTrips.id }).from(s.busTrips).where(and(eq(s.busTrips.routeId, route.id), isNull(s.busTrips.endedAt), fresh)).limit(1); if (busy.length) return { ok: true, did: "parked" }; // a phone shares this route already
    const [driver] = v.driverId ? await db.select({ userId: s.staff.userId, first: s.staff.firstName, last: s.staff.lastName }).from(s.staff).where(eq(s.staff.id, v.driverId)) : [];
    const [made] = await db.insert(s.busTrips).values({ schoolId: sid, routeId: route.id, vehicleId: v.id, driverUserId: driver?.userId ?? null, driverName: v.driverName || (driver ? `${driver.first} ${driver.last}` : "GPS tracker"),
      kind: kindAt(at.hour), source: "tracker", restLat: fix.lat, restLng: fix.lng, movedAt: now }).returning();
    await moveBus(db, sid, day, made, p); return { ok: true, did: "started", trip: made.id, sid, day };
  });
  if (r.ok && r.did === "started" && r.trip && r.sid && r.day) await startedSoon(db, r.sid, r.day, r.trip, { lat: fix.lat, lng: fix.lng }); // the way from where it drove off, and "the bus has left"
  if (r.ok && r.trip && r.sid && r.day) await roadsSoon(db, r.sid, r.trip, r.day);
  const { trip: _t, sid: _s, day: _d, ...out } = r as TrackerResult & { trip?: string; sid?: string; day?: string }; return out as TrackerResult;
}
